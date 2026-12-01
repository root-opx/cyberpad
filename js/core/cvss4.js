/*
 * CVSS v4.0 vector parsing and scoring, following the FIRST specification
 * (section 8: macro-vectors, lookup, interpolation). The score tables are data
 * in cvss4data.js. Vectors are validated strictly against an allow-list of
 * metrics and values, in the order the specification gives; anything else is
 * rejected, never repaired. No regular expression is built from input and
 * every loop is bounded by the fixed metric list or by MAX_VECTOR.
 */
(function (root, factory) {
  'use strict';
  const deps = typeof module === 'object' && module.exports
    ? { data: require('./cvss4data.js') }
    : { data: root.NP.cvss4data };
  const mod = factory(deps);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).cvss4 = mod;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  const { LOOKUP_TABLE, MAX_COMPOSED, MAX_SEVERITY } = deps.data;

  class CvssError extends Error {
    constructor(message) { super(message); this.name = 'CvssError'; }
  }

  const VERSION = '4.0';
  const PREFIX = 'CVSS:4.0/';
  const MAX_VECTOR = 400;
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  const HLN = { H: 'High', L: 'Low', N: 'None' };
  const REQ = { X: 'Not defined', H: 'High', M: 'Medium', L: 'Low' };
  const withX = (values) => ({ X: 'Not defined', ...values });
  const AV = { N: 'Network', A: 'Adjacent', L: 'Local', P: 'Physical' };
  const AC = { L: 'Low', H: 'High' };
  const AT = { N: 'None', P: 'Present' };
  const PR = { N: 'None', L: 'Low', H: 'High' };
  const UI = { N: 'None', P: 'Passive', A: 'Active' };
  const SUB_SAFETY = { X: 'Not defined', S: 'Safety', H: 'High', L: 'Low', N: 'Negligible' };

  /** Every metric the specification defines, in the order a vector must use. */
  const METRICS = {
    AV: { group: 'base', name: 'Attack vector', values: AV },
    AC: { group: 'base', name: 'Attack complexity', values: AC },
    AT: { group: 'base', name: 'Attack requirements', values: AT },
    PR: { group: 'base', name: 'Privileges required', values: PR },
    UI: { group: 'base', name: 'User interaction', values: UI },
    VC: { group: 'base', name: 'Vulnerable system confidentiality', values: HLN },
    VI: { group: 'base', name: 'Vulnerable system integrity', values: HLN },
    VA: { group: 'base', name: 'Vulnerable system availability', values: HLN },
    SC: { group: 'base', name: 'Subsequent system confidentiality', values: HLN },
    SI: { group: 'base', name: 'Subsequent system integrity', values: HLN },
    SA: { group: 'base', name: 'Subsequent system availability', values: HLN },
    E: { group: 'threat', name: 'Exploit maturity', values: { X: 'Not defined', A: 'Attacked', P: 'Proof of concept', U: 'Unreported' } },
    CR: { group: 'environmental', name: 'Confidentiality requirement', values: REQ },
    IR: { group: 'environmental', name: 'Integrity requirement', values: REQ },
    AR: { group: 'environmental', name: 'Availability requirement', values: REQ },
    MAV: { group: 'environmental', name: 'Modified attack vector', values: withX(AV) },
    MAC: { group: 'environmental', name: 'Modified attack complexity', values: withX(AC) },
    MAT: { group: 'environmental', name: 'Modified attack requirements', values: withX(AT) },
    MPR: { group: 'environmental', name: 'Modified privileges required', values: withX(PR) },
    MUI: { group: 'environmental', name: 'Modified user interaction', values: withX(UI) },
    MVC: { group: 'environmental', name: 'Modified vulnerable system confidentiality', values: withX(HLN) },
    MVI: { group: 'environmental', name: 'Modified vulnerable system integrity', values: withX(HLN) },
    MVA: { group: 'environmental', name: 'Modified vulnerable system availability', values: withX(HLN) },
    MSC: { group: 'environmental', name: 'Modified subsequent system confidentiality', values: { X: 'Not defined', H: 'High', L: 'Low', N: 'Negligible' } },
    MSI: { group: 'environmental', name: 'Modified subsequent system integrity', values: SUB_SAFETY },
    MSA: { group: 'environmental', name: 'Modified subsequent system availability', values: SUB_SAFETY },
    S: { group: 'supplemental', name: 'Safety', values: { X: 'Not defined', N: 'Negligible', P: 'Present' } },
    AU: { group: 'supplemental', name: 'Automatable', values: { X: 'Not defined', N: 'No', Y: 'Yes' } },
    R: { group: 'supplemental', name: 'Recovery', values: { X: 'Not defined', A: 'Automatic', U: 'User', I: 'Irrecoverable' } },
    V: { group: 'supplemental', name: 'Value density', values: { X: 'Not defined', D: 'Diffuse', C: 'Concentrated' } },
    RE: { group: 'supplemental', name: 'Vulnerability response effort', values: { X: 'Not defined', L: 'Low', M: 'Moderate', H: 'High' } },
    U: { group: 'supplemental', name: 'Provider urgency', values: { X: 'Not defined', Clear: 'Clear', Green: 'Green', Amber: 'Amber', Red: 'Red' } },
  };
  const ORDER = Object.keys(METRICS);
  const POSITION = Object.create(null);
  ORDER.forEach((k, i) => { POSITION[k] = i; });
  const inGroup = (g) => ORDER.filter((k) => METRICS[k].group === g);
  const BASE = inGroup('base');
  const THREAT = inGroup('threat');
  const ENVIRONMENTAL = inGroup('environmental');
  const SUPPLEMENTAL = inGroup('supplemental');

  /**
   * How far each value is below the most severe one, in steps. Used for the severity distance to a
   * highest-severity vector. SC has no Safety value, so its High is one step down like SI and SA.
   */
  const STEPS = {
    AV: { N: 0, A: 1, L: 2, P: 3 },
    PR: { N: 0, L: 1, H: 2 },
    UI: { N: 0, P: 1, A: 2 },
    AC: { L: 0, H: 1 },
    AT: { N: 0, P: 1 },
    VC: { H: 0, L: 1, N: 2 },
    VI: { H: 0, L: 1, N: 2 },
    VA: { H: 0, L: 1, N: 2 },
    SC: { H: 1, L: 2, N: 3 },
    SI: { S: 0, H: 1, L: 2, N: 3 },
    SA: { S: 0, H: 1, L: 2, N: 3 },
    CR: { H: 0, M: 1, L: 2 },
    IR: { H: 0, M: 1, L: 2 },
    AR: { H: 0, M: 1, L: 2 },
    E: { A: 0, P: 1, U: 2 },
  };
  const SCORED = Object.keys(STEPS);
  /** The metrics whose distances count for each equivalence class (EQ3 and EQ6 are joined; EQ5 has none). */
  const EQ_METRICS = [['AV', 'PR', 'UI'], ['AC', 'AT'], ['VC', 'VI', 'VA', 'CR', 'IR', 'AR'], ['SC', 'SI', 'SA'], []];
  /** A metric that is not defined counts as its worst case. */
  const WORST = { E: 'A', CR: 'H', IR: 'H', AR: 'H' };
  const IMPACT = ['VC', 'VI', 'VA', 'SC', 'SI', 'SA'];

  function severity(score) {
    if (score === 0) return 'None';
    if (score < 4) return 'Low';
    if (score < 7) return 'Medium';
    if (score < 9) return 'High';
    return 'Critical';
  }

  const clip = (s) => (s.length > 20 ? `${s.slice(0, 20)}…` : s);
  const PART = /^([A-Z]{1,3}):([A-Za-z]{1,5})$/;

  /** { version: '4.0', metrics } for a valid vector; throws CvssError otherwise. Nothing is trimmed or repaired. */
  function parse(input) {
    if (typeof input !== 'string') throw new CvssError('The vector must be text.');
    if (!input) throw new CvssError(`Enter a CVSS vector, for example ${PREFIX}AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N.`);
    if (input.length > MAX_VECTOR) throw new CvssError('That is too long to be a CVSS vector.');
    if (!input.startsWith(PREFIX)) throw new CvssError(`A CVSS 4.0 vector starts with "${PREFIX}".`);
    if (/\s/.test(input)) throw new CvssError('A CVSS vector has no spaces or line breaks.');
    const metrics = Object.create(null);
    const parts = input.slice(PREFIX.length).split('/'); // at most MAX_VECTOR parts
    let last = -1;
    let lastKey = '';
    for (const part of parts) {
      const kv = PART.exec(part);
      if (!kv) throw new CvssError(`"${clip(part)}" is not a valid metric. Each part looks like AV:N.`);
      const key = kv[1];
      const val = kv[2];
      if (!hasOwn(METRICS, key)) throw new CvssError(`${key} is not a CVSS 4.0 metric.`);
      if (hasOwn(metrics, key)) throw new CvssError(`${key} appears more than once.`);
      const allowed = METRICS[key].values;
      if (!hasOwn(allowed, val)) throw new CvssError(`${val} is not a valid value for ${key} (${METRICS[key].name}). Use ${Object.keys(allowed).join(', ')}.`);
      const at = POSITION[key];
      if (at < last) throw new CvssError(`${key} is out of order: CVSS 4.0 metrics follow the order of the specification, and ${key} comes before ${lastKey}.`);
      last = at;
      lastKey = key;
      metrics[key] = val;
    }
    const missing = BASE.filter((k) => !hasOwn(metrics, k));
    if (missing.length) throw new CvssError(`Missing base metric${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`);
    return { version: VERSION, metrics };
  }

  /** Canonical vector string. Optional metrics set to X (not defined) are left out. */
  function buildVector(metrics) {
    if (metrics === null || typeof metrics !== 'object') throw new CvssError('Missing base metric: AV.');
    const parts = [];
    for (const k of ORDER) {
      const v = hasOwn(metrics, k) ? metrics[k] : undefined;
      const base = METRICS[k].group === 'base';
      if (v === undefined || (v === 'X' && !base)) {
        if (base) throw new CvssError(`Missing base metric: ${k}.`);
        continue;
      }
      if (typeof v !== 'string' || !hasOwn(METRICS[k].values, v)) throw new CvssError(`${String(v).slice(0, 5)} is not a valid value for ${k}.`);
      parts.push(`${k}:${v}`);
    }
    return `${PREFIX}${parts.join('/')}`;
  }

  /**
   * The value a metric has for scoring: the modified (environmental) value when one is defined, else the
   * metric's own; a threat or requirement metric that is not defined counts as its worst case.
   */
  function effective(m, k) {
    const own = hasOwn(m, k) ? m[k] : 'X';
    if (own === 'X' && hasOwn(WORST, k)) return WORST[k];
    const mk = `M${k}`;
    if (hasOwn(METRICS, mk) && hasOwn(m, mk) && m[mk] !== 'X') return m[mk];
    return own;
  }

  /** The six equivalence class levels [EQ1, EQ2, EQ3, EQ4, EQ5, EQ6] of a set of effective values. */
  function equivalence(e) {
    const netCount = (e.AV === 'N' ? 1 : 0) + (e.PR === 'N' ? 1 : 0) + (e.UI === 'N' ? 1 : 0);
    let eq1;
    if (netCount === 3) eq1 = 0;
    else if (netCount > 0 && e.AV !== 'P') eq1 = 1;
    else eq1 = 2;

    const eq2 = e.AC === 'L' && e.AT === 'N' ? 0 : 1;

    let eq3;
    if (e.VC === 'H' && e.VI === 'H') eq3 = 0;
    else if (e.VC === 'H' || e.VI === 'H' || e.VA === 'H') eq3 = 1;
    else eq3 = 2;

    let eq4;
    if (e.SI === 'S' || e.SA === 'S') eq4 = 0;
    else if (e.SC === 'H' || e.SI === 'H' || e.SA === 'H') eq4 = 1;
    else eq4 = 2;

    const eq5 = STEPS.E[e.E];

    const eq6 = (e.CR === 'H' && e.VC === 'H') || (e.IR === 'H' && e.VI === 'H') || (e.AR === 'H' && e.VA === 'H') ? 0 : 1;
    return [eq1, eq2, eq3, eq4, eq5, eq6];
  }

  /** The table score of a macro-vector, or null when there is no such macro-vector. */
  function lookup(eq) {
    const key = eq.join('');
    return hasOwn(LOOKUP_TABLE, key) ? LOOKUP_TABLE[key] : null;
  }
  const lowered = (eq, i, j) => eq.map((v, n) => (n === i || n === j ? v + 1 : v));

  /** The score of the next lower macro-vector along each of the five classes; null where there is none. */
  function lowerScores(eq) {
    const eq3 = eq[2];
    const eq6 = eq[5];
    let joined;
    if (eq3 === 0 && eq6 === 0) {
      // Two ways down (EQ3 or EQ6): the higher score counts, and both must exist.
      const a = lookup(lowered(eq, 5));
      const b = lookup(lowered(eq, 2));
      joined = a === null || b === null ? null : Math.max(a, b);
    } else if (eq3 === 1 && eq6 === 0) {
      joined = lookup(lowered(eq, 5));
    } else if (eq3 < 2) {
      joined = lookup(lowered(eq, 2)); // EQ6 is 1: only EQ3 can go lower
    } else {
      joined = null; // EQ3 = 2 is the lowest level
    }
    return [lookup(lowered(eq, 0)), lookup(lowered(eq, 1)), joined, lookup(lowered(eq, 3)), lookup(lowered(eq, 4))];
  }

  function own(table, key, what) {
    if (table === null || typeof table !== 'object' || !hasOwn(table, key)) throw new CvssError(`This vector cannot be scored (${what}).`);
    return table[key];
  }

  /** Adds the steps of a highest-severity fragment such as "AV:N/PR:N/UI:N/" to `into`. */
  function readFragment(fragment, into) {
    const parts = fragment.split('/');
    for (let i = 0; i < parts.length && i < 8; i++) {
      if (!parts[i]) continue;
      const at = parts[i].indexOf(':');
      const k = parts[i].slice(0, at);
      into[k] = own(own(STEPS, k, 'table'), parts[i].slice(at + 1), 'table');
    }
  }

  /**
   * Severity distances (in steps, per metric) from the first highest-severity vector of the macro-vector that is
   * at least as severe as the vector in every metric.
   */
  function distances(eq, e) {
    const mine = Object.create(null);
    for (const k of SCORED) mine[k] = own(STEPS[k], e[k], k);
    const lists = [
      own(MAX_COMPOSED.eq1, eq[0], 'EQ1'),
      own(MAX_COMPOSED.eq2, eq[1], 'EQ2'),
      own(own(MAX_COMPOSED.eq3, eq[2], 'EQ3'), eq[5], 'EQ6'),
      own(MAX_COMPOSED.eq4, eq[3], 'EQ4'),
      own(MAX_COMPOSED.eq5, eq[4], 'EQ5'),
    ];
    // At most 3 * 2 * 5 * 1 * 1 combinations.
    for (const a of lists[0]) {
      for (const b of lists[1]) {
        for (const c of lists[2]) {
          for (const d of lists[3]) {
            for (const f of lists[4]) {
              const max = Object.create(null);
              for (const fragment of [a, b, c, d, f]) readFragment(fragment, max);
              const dist = Object.create(null);
              let ok = true;
              for (const k of SCORED) {
                dist[k] = mine[k] - own(max, k, 'table');
                if (dist[k] < 0) ok = false;
              }
              if (ok) return dist;
            }
          }
        }
      }
    }
    throw new CvssError('This vector cannot be scored (no highest-severity vector).');
  }

  /** Round half up to one decimal; the small addition absorbs binary floating-point error, as FIRST's calculator does. */
  const round1 = (x) => Math.round((x + 1e-6) * 10) / 10;

  function score(m) {
    const e = Object.create(null);
    for (const k of SCORED) e[k] = effective(m, k);
    if (IMPACT.every((k) => e[k] === 'N')) return { score: 0, macroVector: null };

    const eq = equivalence(e);
    const top = lookup(eq);
    if (top === null) throw new CvssError('This vector cannot be scored (no such macro-vector).');
    const lower = lowerScores(eq);
    const dist = distances(eq, e);
    const depth = [
      own(MAX_SEVERITY.eq1, eq[0], 'EQ1'),
      own(MAX_SEVERITY.eq2, eq[1], 'EQ2'),
      own(own(MAX_SEVERITY.eq3eq6, eq[2], 'EQ3'), eq[5], 'EQ6'),
      own(MAX_SEVERITY.eq4, eq[3], 'EQ4'),
      own(MAX_SEVERITY.eq5, eq[4], 'EQ5'),
    ];
    // For each class with a lower macro-vector: the score drop to it, times how far down the class the vector is.
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 5; i++) {
      if (lower[i] === null) continue;
      n++;
      let steps = 0;
      for (const k of EQ_METRICS[i]) steps += dist[k];
      sum += (top - lower[i]) * (steps / depth[i]);
    }
    const mean = n === 0 ? 0 : sum / n;
    return { score: round1(Math.max(0, Math.min(10, top - mean))), macroVector: eq.join('') };
  }

  /**
   * Scores a vector. Result: { version, metrics, vector (canonical), score, severity, nomenclature, macroVector }.
   * `macroVector` is null when no impact metric is set (score 0.0). Supplemental metrics never change the score.
   */
  function calculate(vector) {
    const { metrics: m } = parse(vector);
    const defined = (keys) => keys.some((k) => hasOwn(m, k) && m[k] !== 'X');
    const s = score(m);
    return {
      version: VERSION,
      metrics: { ...m },
      vector: buildVector(m),
      score: s.score,
      severity: severity(s.score),
      nomenclature: `CVSS-B${defined(THREAT) ? 'T' : ''}${defined(ENVIRONMENTAL) ? 'E' : ''}`,
      macroVector: s.macroVector,
    };
  }

  return {
    CvssError, METRICS, ORDER, BASE, THREAT, ENVIRONMENTAL, SUPPLEMENTAL, VERSION, PREFIX, MAX_VECTOR,
    parse, buildVector, calculate, severity,
  };
});
