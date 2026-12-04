/*
 * Custom templates: the user's own quick inserts. A template is { name, desc, text }.
 * Everything that arrives (a dialog, the stored state, a backup) is validated here and rejected when it does not
 * fit, never repaired. Names are only ever compared as strings or kept in arrays and Sets: a name such as
 * "constructor" is an ordinary name and never becomes an object key.
 * Placeholders are plain string replacement of five fixed tokens: nothing is evaluated, and no regular expression
 * is built from a template.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).templates = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = Object.freeze({ nameMin: 2, nameMax: 20, desc: 60, text: 20000, count: 30, title: 200 });

  // Lower-case letters, digits and hyphens, starting with a letter: 2 to 20 characters.
  const NAME_RE = /^[a-z][a-z0-9-]{1,19}$/;
  // A description is one line of plain text: no control characters (C0, C1), no invisible or direction-override
  // format characters (\p{Cf}), no lone surrogates (\p{Cs}), and no line or paragraph separator.
  const BAD_DESC_RE = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u;

  const PLACEHOLDERS = Object.freeze(['date', 'time', 'utc', 'title', 'cursor']);

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const has = (list, name) => Array.isArray(list) && list.includes(name);

  function validName(v) {
    return typeof v === 'string' && v.length >= LIMITS.nameMin && v.length <= LIMITS.nameMax && NAME_RE.test(v);
  }

  function validDesc(v) {
    return typeof v === 'string' && v.length <= LIMITS.desc && !BAD_DESC_RE.test(v);
  }

  function validText(v) {
    return typeof v === 'string' && v.length >= 1 && v.length <= LIMITS.text && !v.includes('\u0000');
  }

  /**
   * A template rebuilt from validated own fields, or null. A missing description is the empty one; a description
   * that is present must be valid. Unknown fields are ignored (they are not copied).
   */
  function validateTemplate(raw) {
    if (!isObj(raw) || !hasOwn(raw, 'name') || !hasOwn(raw, 'text')) return null;
    const desc = hasOwn(raw, 'desc') ? raw.desc : '';
    if (!validName(raw.name) || !validDesc(desc) || !validText(raw.text)) return null;
    return { name: raw.name, desc, text: raw.text };
  }

  /**
   * The stored list, validated: each entry on its own (a bad one is dropped, the rest stay), the first of two with
   * one name wins, and nothing past the limit of 30 is kept. Bounded: at most 1,000 entries are looked at.
   */
  function validateTemplates(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    const names = new Set();
    for (const raw of list.slice(0, 1000)) {
      if (out.length >= LIMITS.count) break;
      const t = validateTemplate(raw);
      if (!t || names.has(t.name)) continue;
      names.add(t.name);
      out.push(t);
    }
    return out;
  }

  /**
   * Why a template typed in the dialog cannot be saved, as a sentence for the user, or null when it can.
   * `reserved`: the names of the built-in quick inserts. `taken`: the names of the other templates.
   * `keep`: the template's current name when editing it, so a template whose name later became a built-in can still
   * be edited without forcing a rename. `full`: true when this would be one more template and there are 30 already.
   */
  function problem(candidate, { reserved = [], taken = [], keep = null, full = false } = {}) {
    if (!isObj(candidate)) return 'That is not a template.';
    const { name, desc, text } = candidate;
    if (typeof name !== 'string' || name.length < LIMITS.nameMin || name.length > LIMITS.nameMax) return `The name needs ${LIMITS.nameMin} to ${LIMITS.nameMax} characters.`;
    if (!NAME_RE.test(name)) return 'The name can hold lower-case letters, digits and hyphens, and starts with a letter.';
    if (has(reserved, name) && name !== keep) return `/${name} is a built-in quick insert. Choose another name.`;
    if (has(taken, name)) return `You already have a template named ${name}.`;
    if (typeof desc !== 'string' || desc.length > LIMITS.desc) return `The description can be up to ${LIMITS.desc} characters.`;
    if (BAD_DESC_RE.test(desc)) return 'The description is one line of plain text.';
    if (typeof text !== 'string' || text.length < 1) return 'The template has no text.';
    if (text.length > LIMITS.text) return `The text is ${text.length.toLocaleString('en-US')} characters long. A template holds up to ${LIMITS.text.toLocaleString('en-US')}.`;
    if (text.includes('\u0000')) return 'The text holds a character that cannot be stored.';
    if (full) return `There are ${LIMITS.count} templates already, which is the most CyberPad keeps.`;
    return null;
  }

  /**
   * Templates from a backup joined to the ones held. Each incoming one is validated again; one whose name exists
   * already, is the name of a built-in quick insert, or would be the 31st is skipped and counted.
   */
  function merge(existing, incoming, reserved = []) {
    const out = validateTemplates(existing);
    const names = new Set(out.map((t) => t.name));
    let added = 0;
    let skipped = 0;
    const list = Array.isArray(incoming) ? incoming.slice(0, 1000) : [];
    for (const raw of list) {
      const t = validateTemplate(raw);
      if (!t || names.has(t.name) || has(reserved, t.name) || out.length >= LIMITS.count) { skipped++; continue; }
      names.add(t.name);
      out.push(t);
      added++;
    }
    return { templates: out, added, skipped };
  }

  const find = (list, name) => (Array.isArray(list) && typeof name === 'string' ? list.find((t) => t && t.name === name) || null : null);

  /** A template whose text has more than one line is a block: it starts on a line of its own, like the built-in ones. */
  const isBlock = (tpl) => !!tpl && typeof tpl.text === 'string' && tpl.text.includes('\n');

  /** True when the text asks for that placeholder, so the caller can leave a value it does not need unread. */
  const uses = (text, token) => typeof text === 'string' && PLACEHOLDERS.includes(token) && text.includes(`{{${token}}}`);

  /** The first `max` Unicode code points of `s`, so a surrogate pair (such as an emoji) is never split in half. */
  function cutCodePoints(s, max) {
    let i = 0;
    let n = 0;
    while (i < s.length && n < max) {
      i += s.codePointAt(i) > 0xffff ? 2 : 1;
      n++;
    }
    return s.slice(0, i);
  }

  /**
   * The text to insert and where the cursor lands in it. One pass from left to right: `{{date}}`, `{{time}}`,
   * `{{utc}}` and `{{title}}` are replaced by the strings in `values` (anything that is not a string counts as
   * empty; the title is cut at 200 code points), `{{cursor}}` is taken out and the first one is where the cursor
   * goes (the end of the text when there is none). Anything else in double braces is left as written, and what a
   * placeholder was replaced with is never looked at again.
   */
  function expand(text, values) {
    if (typeof text !== 'string') return { text: '', caret: 0 };
    const v = isObj(values) ? values : {};
    const str = (k) => (hasOwn(v, k) && typeof v[k] === 'string' ? v[k] : '');
    const fill = { date: str('date'), time: str('time'), utc: str('utc'), title: cutCodePoints(str('title'), LIMITS.title) };
    let out = '';
    let caret = -1;
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{{', i);
      if (open < 0) { out += text.slice(i); break; }
      out += text.slice(i, open);
      let hit = null;
      for (const token of PLACEHOLDERS) {
        if (text.startsWith(`${token}}}`, open + 2)) { hit = token; break; }
      }
      if (hit === null) { out += '{'; i = open + 1; continue; } // not a placeholder: one brace goes out as written
      if (hit === 'cursor') { if (caret < 0) caret = out.length; } else out += fill[hit];
      i = open + 2 + hit.length + 2;
    }
    return { text: out, caret: caret < 0 ? out.length : caret };
  }

  /**
   * Where an expansion `{ text, caret, block }` lands in `body` when replacing `[start, end]`, and the exact length
   * the note would have afterwards. A block expansion starts on a line of its own (spaces or tabs before `start` on
   * the same line are absorbed; if text remains on that line, a leading newline is added).
   */
  function place(body, ex, start, end) {
    const v = typeof body === 'string' ? body : '';
    let from = Math.max(0, Math.min(v.length, Number.isInteger(start) ? start : 0));
    const to = Math.max(from, Math.min(v.length, Number.isInteger(end) ? end : from));
    let text = ex && typeof ex.text === 'string' ? ex.text : '';
    let caret = ex && Number.isInteger(ex.caret) ? ex.caret : text.length;
    if (ex && ex.block && from > 0 && v[from - 1] !== '\n') {
      while (from > 0 && (v[from - 1] === ' ' || v[from - 1] === '\t')) from--;
      if (from > 0 && v[from - 1] !== '\n') {
        text = `\n${text}`;
        caret += 1;
      }
    }
    return { start: from, end: to, text, caret: from + caret, length: v.length - (to - from) + text.length };
  }

  return { LIMITS, PLACEHOLDERS, validName, validDesc, validText, validateTemplate, validateTemplates, problem, merge, find, isBlock, uses, expand, place };
});
