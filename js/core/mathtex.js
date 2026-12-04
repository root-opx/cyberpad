/*
 * A small LaTeX math reader: text in, a plain tree of nodes out. It produces no markup: the page turns the tree
 * into MathML elements by name (js/ui/mathml.js).
 *
 * Bounds: at most LIMITS.length characters, LIMITS.depth levels of nesting and LIMITS.steps steps. One pass, one
 * token of look-ahead, no backtracking, no regular expression built from the input. Every command is looked up in
 * a frozen table by OWN property; there are no macros, nothing that loads or links, no colours and no HTML.
 * `parse` never throws: it returns { ok: true, tree } or { ok: false, error, at, what }.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.NP = root.NP || {}).mathtex = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = Object.freeze({ length: 2000, depth: 20, steps: 20000, rows: 30, columns: 30 });

  /** The only node types a tree can hold. */
  const NODE_TYPES = Object.freeze(['row', 'ident', 'num', 'op', 'text', 'space', 'func', 'frac', 'sqrt', 'script', 'accent', 'fenced', 'table']);

  const own = (table, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
  const table = (entries) => Object.freeze(Object.assign(Object.create(null), entries));
  /** 'name:X name:Y' to { name: 'X', ... }. The tables below are written by hand; nothing from a note reaches this. */
  const pairs = (spec) => {
    const out = {};
    for (const item of spec.split(' ')) {
      if (!item) continue;
      const cut = item.indexOf(':');
      out[item.slice(0, cut)] = item.slice(cut + 1);
    }
    return table(out);
  };

  // Lower-case Greek is an italic identifier; upper-case Greek is upright, as in LaTeX.
  const GREEK_LOWER = pairs('alpha:α beta:β gamma:γ delta:δ epsilon:ϵ varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ iota:ι kappa:κ '
    + 'lambda:λ mu:μ nu:ν xi:ξ omicron:ο pi:π varpi:ϖ rho:ρ varrho:ϱ sigma:σ varsigma:ς tau:τ upsilon:υ phi:ϕ varphi:φ chi:χ psi:ψ omega:ω');
  const GREEK_UPPER = pairs('Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ Omega:Ω');

  // Named symbols that behave like a letter (no operator spacing).
  const SYMBOLS_ORD = pairs('infty:∞ partial:∂ nabla:∇ hbar:ℏ ell:ℓ emptyset:∅ varnothing:∅ forall:∀ exists:∃ nexists:∄ aleph:ℵ beth:ℶ '
    + 'Re:ℜ Im:ℑ wp:℘ angle:∠ measuredangle:∡ top:⊤ bot:⊥ prime:′ neg:¬ lnot:¬ imath:ı jmath:ȷ triangle:△ square:□ Box:□ '
    + 'diamondsuit:♢ heartsuit:♡ clubsuit:♣ spadesuit:♠ flat:♭ natural:♮ sharp:♯ dagger:† ddagger:‡ S:§ P:¶ pounds:£ degree:° '
    + 'checkmark:✓ complement:∁ ldots:… dots:… cdots:⋯ vdots:⋮ ddots:⋱ therefore:∴ because:∵ eth:ð mho:℧ bigstar:★ blacksquare:■ lozenge:◊');

  // Named symbols that are operators: binary operators, relations, arrows and punctuation.
  const SYMBOLS_OP = pairs(
    'pm:± mp:∓ times:× div:÷ cdot:⋅ ast:∗ star:⋆ circ:∘ bullet:∙ oplus:⊕ ominus:⊖ otimes:⊗ oslash:⊘ odot:⊙ cup:∪ cap:∩ sqcup:⊔ sqcap:⊓ '
    + 'uplus:⊎ vee:∨ lor:∨ wedge:∧ land:∧ setminus:∖ smallsetminus:∖ wr:≀ amalg:⨿ triangleleft:◁ triangleright:▷ bigtriangleup:△ '
    + 'bigtriangledown:▽ diamond:⋄ ltimes:⋉ rtimes:⋊ dotplus:∔ barwedge:⊼ veebar:⊻ boxplus:⊞ boxminus:⊟ boxtimes:⊠ boxdot:⊡ '
    + 'leq:≤ le:≤ geq:≥ ge:≥ neq:≠ ne:≠ equiv:≡ approx:≈ sim:∼ simeq:≃ cong:≅ propto:∝ ll:≪ gg:≫ prec:≺ succ:≻ preceq:⪯ succeq:⪰ '
    + 'subset:⊂ supset:⊃ subseteq:⊆ supseteq:⊇ nsubseteq:⊈ nsupseteq:⊉ subsetneq:⊊ supsetneq:⊋ sqsubset:⊏ sqsupset:⊐ sqsubseteq:⊑ '
    + 'sqsupseteq:⊒ in:∈ notin:∉ ni:∋ owns:∋ mid:∣ nmid:∤ parallel:∥ nparallel:∦ perp:⟂ vdash:⊢ dashv:⊣ models:⊨ vDash:⊨ nvdash:⊬ '
    + 'asymp:≍ doteq:≐ bowtie:⋈ smile:⌣ frown:⌢ lesssim:≲ gtrsim:≳ lessgtr:≶ gtrless:≷ leqslant:⩽ geqslant:⩾ nleq:≰ ngeq:≱ nless:≮ '
    + 'ngtr:≯ napprox:≉ nsim:≁ ncong:≇ nequiv:≢ triangleq:≜ coloneqq:≔ eqqcolon:≕ approxeq:≊ lt:< gt:> colon:: '
    + 'to:→ rightarrow:→ gets:← leftarrow:← leftrightarrow:↔ Rightarrow:⇒ Leftarrow:⇐ Leftrightarrow:⇔ implies:⟹ impliedby:⟸ iff:⟺ '
    + 'mapsto:↦ longmapsto:⟼ longrightarrow:⟶ longleftarrow:⟵ longleftrightarrow:⟷ Longrightarrow:⟹ Longleftarrow:⟸ '
    + 'Longleftrightarrow:⟺ uparrow:↑ downarrow:↓ updownarrow:↕ Uparrow:⇑ Downarrow:⇓ Updownarrow:⇕ nearrow:↗ searrow:↘ swarrow:↙ '
    + 'nwarrow:↖ hookrightarrow:↪ hookleftarrow:↩ rightharpoonup:⇀ rightharpoondown:⇁ leftharpoonup:↼ leftharpoondown:↽ '
    + 'rightleftharpoons:⇌ leftrightharpoons:⇋ leadsto:⇝ rightsquigarrow:⇝ twoheadrightarrow:↠ twoheadleftarrow:↞ rightarrowtail:↣ '
    + 'nrightarrow:↛ nleftarrow:↚ nRightarrow:⇏ nLeftarrow:⇍ circlearrowleft:↺ circlearrowright:↻ upharpoonright:↾ restriction:↾');

  // Delimiters by name. Outside \left and \right they are drawn at their own size.
  const SYMBOLS_DELIM = pairs('langle:⟨ rangle:⟩ lfloor:⌊ rfloor:⌋ lceil:⌈ rceil:⌉ lvert:| rvert:| lVert:‖ rVert:‖ vert:| Vert:‖ '
    + 'lbrace:{ rbrace:} lbrack:[ rbrack:] backslash:\\');

  // What may follow \left, \right and \middle: a character, or a command written with its backslash.
  const DELIMITERS = table({
    '(': '(', ')': ')', '[': '[', ']': ']', '|': '|', '/': '/', '.': '', '<': '⟨', '>': '⟩',
    '\\{': '{', '\\}': '}', '\\|': '‖', '\\langle': '⟨', '\\rangle': '⟩', '\\lfloor': '⌊', '\\rfloor': '⌋', '\\lceil': '⌈', '\\rceil': '⌉',
    '\\lvert': '|', '\\rvert': '|', '\\lVert': '‖', '\\rVert': '‖', '\\vert': '|', '\\Vert': '‖', '\\lbrace': '{', '\\rbrace': '}',
    '\\lbrack': '[', '\\rbrack': ']', '\\backslash': '\\', '\\uparrow': '↑', '\\downarrow': '↓', '\\updownarrow': '↕',
    '\\Uparrow': '⇑', '\\Downarrow': '⇓', '\\Updownarrow': '⇕',
  });

  // Named functions. `limits`: a subscript goes under the name in a block formula.
  const fn = (text, limits) => Object.freeze({ text, limits });
  const FUNCTIONS = table({
    sin: fn('sin', false), cos: fn('cos', false), tan: fn('tan', false), cot: fn('cot', false), sec: fn('sec', false), csc: fn('csc', false),
    arcsin: fn('arcsin', false), arccos: fn('arccos', false), arctan: fn('arctan', false), sinh: fn('sinh', false), cosh: fn('cosh', false),
    tanh: fn('tanh', false), coth: fn('coth', false), log: fn('log', false), ln: fn('ln', false), lg: fn('lg', false), exp: fn('exp', false),
    dim: fn('dim', false), ker: fn('ker', false), deg: fn('deg', false), arg: fn('arg', false), hom: fn('hom', false),
    lim: fn('lim', true), limsup: fn('lim sup', true), liminf: fn('lim inf', true), max: fn('max', true), min: fn('min', true),
    sup: fn('sup', true), inf: fn('inf', true), det: fn('det', true), gcd: fn('gcd', true), Pr: fn('Pr', true),
  });

  // Big operators. `limits`: the scripts go under and over in a block formula (not for integrals).
  const big = (text, limits) => Object.freeze({ text, limits });
  const BIG_OPERATORS = table({
    sum: big('∑', true), prod: big('∏', true), coprod: big('∐', true), bigcup: big('⋃', true), bigcap: big('⋂', true),
    bigvee: big('⋁', true), bigwedge: big('⋀', true), bigoplus: big('⨁', true), bigotimes: big('⨂', true), bigodot: big('⨀', true),
    bigsqcup: big('⨆', true), biguplus: big('⨄', true),
    int: big('∫', false), iint: big('∬', false), iiint: big('∭', false), oint: big('∮', false),
  });

  // Accents: the mark, whether it goes under, and whether it stretches over what it covers.
  const acc = (mark, under, stretchy) => Object.freeze({ mark, under, stretchy });
  const ACCENTS = table({
    hat: acc('^', false, false), bar: acc('¯', false, false), vec: acc('→', false, false), dot: acc('˙', false, false),
    ddot: acc('¨', false, false), tilde: acc('~', false, false), overline: acc('‾', false, true), underline: acc('_', true, true),
    widehat: acc('^', false, true), widetilde: acc('~', false, true),
  });

  const FONTS = table({ mathrm: 'rm', mathbf: 'bf', mathit: 'it', mathbb: 'bb', mathcal: 'cal' });

  // Spaces, as fixed widths. The keys are command names: a word, or the one character after the backslash.
  const SPACES = table({ ',': '0.1667em', ':': '0.2222em', ';': '0.2778em', '!': '-0.1667em', ' ': '0.25em', quad: '1em', qquad: '2em' });
  const SPACE_WIDTHS = Object.freeze(Object.values(SPACES));

  // A backslash before one of these gives the character itself.
  const ESCAPED_CHARS = table({ '$': '$', '%': '%', '&': '&', '#': '#', _: '_' });

  // Environments: delimiters around the table and how its columns are aligned ('c' all centred, 'l' all left,
  // 'rl' right then left in turn, 'spec' from the column letters that follow \begin{array}).
  const env = (open, close, align, display) => Object.freeze({ open, close, align, display });
  const ENVIRONMENTS = table({
    matrix: env('', '', 'c', false), pmatrix: env('(', ')', 'c', false), bmatrix: env('[', ']', 'c', false),
    Bmatrix: env('{', '}', 'c', false), vmatrix: env('|', '|', 'c', false), Vmatrix: env('‖', '‖', 'c', false),
    cases: env('{', '', 'l', false), aligned: env('', '', 'rl', true), array: env('', '', 'spec', false),
  });
  const COLUMN_LETTERS = table({ l: 'left', c: 'center', r: 'right' });

  // Commands with a structure of their own.
  const STRUCTURES = table({
    frac: 'frac', dfrac: 'frac', tfrac: 'frac', binom: 'binom', sqrt: 'sqrt', left: 'left', middle: 'middle', begin: 'begin',
    text: 'text', operatorname: 'operatorname',
  });

  // Refused by name, so the reason can be said. They would be unknown commands anyway: nothing here defines a
  // macro, reads a file, makes a link, sets a colour or a class, or changes how the text is read.
  const REFUSED = table({
    def: 'macros', gdef: 'macros', edef: 'macros', xdef: 'macros', newcommand: 'macros', renewcommand: 'macros', providecommand: 'macros',
    newenvironment: 'macros', renewenvironment: 'macros', DeclareMathOperator: 'macros', let: 'macros', futurelet: 'macros',
    global: 'macros', expandafter: 'macros', csname: 'macros', endcsname: 'macros', catcode: 'macros', makeatletter: 'macros',
    input: 'files', include: 'files', includegraphics: 'files', usepackage: 'files', require: 'files', documentclass: 'files',
    openin: 'files', openout: 'files', read: 'files', write: 'files', immediate: 'files', special: 'files',
    href: 'links', url: 'links', hyperref: 'links', hyperlink: 'links', hypertarget: 'links',
    class: 'HTML', style: 'HTML', cssId: 'HTML', data: 'HTML', bbox: 'HTML', unicode: 'HTML', verb: 'HTML', mathchoice: 'HTML',
    color: 'colours', textcolor: 'colours', colorbox: 'colours', fcolorbox: 'colours', definecolor: 'colours', pagecolor: 'colours',
    cellcolor: 'colours', rowcolor: 'colours', columncolor: 'colours', boxed: 'boxes', fbox: 'boxes',
  });

  const LETTER = /^\p{L}$/u;
  const isAsciiLetter = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
  const isDigit = (c) => c >= '0' && c <= '9';
  const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';
  /** Control, format (\p{Cf}), line/paragraph separator, surrogate and noncharacter code points are not part of any formula. */
  function forbiddenCode(cp) {
    return cp < 0x20 || (cp >= 0x7f && cp <= 0x9f) || cp === 0xad
      || (cp >= 0x0600 && cp <= 0x0605) || cp === 0x061c || cp === 0x06dd || cp === 0x070f
      || cp === 0x0890 || cp === 0x0891 || cp === 0x08e2 || cp === 0x180e
      || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x2028 && cp <= 0x202e) || (cp >= 0x2060 && cp <= 0x206f)
      || (cp >= 0xd800 && cp <= 0xdfff) || (cp >= 0xfdd0 && cp <= 0xfdef) || cp === 0xfeff
      || (cp >= 0xfff9 && cp <= 0xfffb) || (cp & 0xfffe) === 0xfffe
      || cp === 0x110bd || cp === 0x110cd || (cp >= 0x13430 && cp <= 0x1343f)
      || (cp >= 0x1bca0 && cp <= 0x1bca3) || (cp >= 0x1d173 && cp <= 0x1d17a)
      || cp === 0xe0001 || (cp >= 0xe0020 && cp <= 0xe007f);
  }

  /** Strips forbidden code points and truncates to at most 40 UTF-16 code units without splitting a surrogate pair. */
  function cleanWhat(value) {
    const str = String(value == null ? '' : value);
    let out = '';
    for (let i = 0; i < str.length; ) {
      const cp = str.codePointAt(i);
      const len = cp > 0xffff ? 2 : 1;
      i += len;
      if (forbiddenCode(cp)) continue;
      if (out.length + len > 40) break;
      out += len === 2 ? str.slice(i - 2, i) : str[i - 1];
    }
    return out;
  }

  // Letters and digits in another alphabet are other characters (the Mathematical Alphanumeric Symbols block),
  // not a font attribute. The exceptions are the letters that were in Unicode before that block.
  const FONT_BASE = table({
    bf: Object.freeze({ upper: 0x1d400, lower: 0x1d41a, digit: 0x1d7ce }),
    bb: Object.freeze({ upper: 0x1d538, lower: 0x1d552, digit: 0x1d7d8 }),
    cal: Object.freeze({ upper: 0x1d49c, lower: 0x1d4b6, digit: 0 }),
  });
  const FONT_EXCEPTIONS = table({
    bb: pairs('C:ℂ H:ℍ N:ℕ P:ℙ Q:ℚ R:ℝ Z:ℤ'),
    cal: pairs('B:ℬ E:ℰ F:ℱ H:ℋ I:ℐ L:ℒ M:ℳ R:ℛ e:ℯ g:ℊ o:ℴ'),
    bf: table({}),
  });

  function styled(ch, font) {
    if (!own(FONT_BASE, font)) return ch;
    if (own(FONT_EXCEPTIONS[font], ch)) return FONT_EXCEPTIONS[font][ch];
    const base = FONT_BASE[font];
    const code = ch.charCodeAt(0);
    if (ch >= 'A' && ch <= 'Z') return String.fromCodePoint(base.upper + code - 65);
    if (ch >= 'a' && ch <= 'z') return String.fromCodePoint(base.lower + code - 97);
    if (isDigit(ch) && base.digit) return String.fromCodePoint(base.digit + code - 48);
    return ch;
  }

  class Fail extends Error {
    constructor(message, at, what) {
      super(message);
      this.at = at;
      this.what = what;
    }
  }

  const EOF = 'eof';
  const CHAR = 'char';
  const CMD = 'cmd';

  class Parser {
    constructor(src) {
      this.s = src;
      this.n = src.length;
      this.pos = 0;
      this.tok = null;
      this.steps = 0;
      this.font = null;
    }

    fail(message, at, what) {
      throw new Fail(message, at, cleanWhat(what));
    }

    step(at) {
      if (++this.steps > LIMITS.steps) this.fail('This formula is too complex', at, '');
    }

    /** The next token, not consumed. White space between tokens means nothing. */
    peek() {
      if (this.tok) return this.tok;
      const s = this.s;
      let i = this.pos;
      while (i < this.n && isSpace(s[i])) i++;
      let tok;
      if (i >= this.n) {
        tok = { k: EOF, v: '', at: this.n, end: this.n };
      } else if (s[i] === '\\') {
        if (i + 1 >= this.n) this.fail('A backslash with nothing after it', i, '\\');
        let j = i + 1;
        if (isAsciiLetter(s[j])) {
          while (j < this.n && isAsciiLetter(s[j])) j++;
        } else {
          const cp = s.codePointAt(j);
          if (forbiddenCode(cp) && !isSpace(s[j])) this.fail('A character that cannot be in a formula', j, '');
          j += cp > 0xffff ? 2 : 1;
        }
        const name = s.slice(i + 1, j);
        tok = { k: CMD, v: isSpace(name) ? ' ' : name, at: i, end: j };
      } else {
        const cp = s.codePointAt(i);
        if (forbiddenCode(cp)) this.fail('A character that cannot be in a formula', i, '');
        const len = cp > 0xffff ? 2 : 1;
        tok = { k: CHAR, v: s.slice(i, i + len), at: i, end: i + len };
      }
      this.tok = tok;
      return tok;
    }

    next() {
      const t = this.peek();
      this.step(t.at);
      this.pos = t.end;
      this.tok = null;
      return t;
    }

    isChar(t, c) { return t.k === CHAR && t.v === c; }
    isCmd(t, name) { return t.k === CMD && t.v === name; }
    show(t) { return t.k === EOF ? 'the end' : t.k === CMD ? `\\${t.v}` : t.v; }

    deeper(depth, at) {
      if (depth + 1 > LIMITS.depth) this.fail(`Nested more than ${LIMITS.depth} levels deep`, at, '');
      return depth + 1;
    }

    /** True at a token that ends a row: the caller decides whether it is the one it expected. */
    endsRow(t, bracket) {
      if (t.k === EOF) return true;
      if (t.k === CHAR) return t.v === '}' || t.v === '&' || (bracket && t.v === ']');
      return t.v === '\\' || t.v === 'right' || t.v === 'end';
    }

    row(depth, bracket) {
      const children = [];
      for (;;) {
        const t = this.peek();
        if (this.endsRow(t, bracket)) break;
        children.push(this.scripted(depth));
      }
      return { type: 'row', children };
    }

    /** An atom with what may follow it: ^ _ ' \limits \nolimits. */
    scripted(depth) {
      const first = this.peek();
      if (first.k === CHAR && (first.v === '^' || first.v === '_' || first.v === "'")) {
        this.fail(`Nothing before ${first.v} (write {}${first.v} for an empty base)`, first.at, first.v);
      }
      const base = this.atom(depth, false);
      let sub = null;
      let sup = null;
      let primes = false;
      let limits = base.type === 'op' && base.big ? (base.limits ? 'auto' : false)
        : base.type === 'func' && base.limits ? 'display' : false;
      for (;;) {
        const t = this.peek();
        if (this.isChar(t, '^')) {
          if (sup !== null && !primes) this.fail('Two superscripts on one base (use braces)', t.at, '^');
          this.next();
          const arg = this.argument(depth, '^', t.at);
          sup = primes ? { type: 'row', children: [sup, arg] } : arg;
          primes = false;
        } else if (this.isChar(t, '_')) {
          if (sub !== null) this.fail('Two subscripts on one base (use braces)', t.at, '_');
          this.next();
          sub = this.argument(depth, '_', t.at);
        } else if (this.isChar(t, "'")) {
          if (sup !== null) this.fail('Two superscripts on one base (use braces)', t.at, "'");
          let count = 0;
          while (this.isChar(this.peek(), "'")) { this.next(); count++; }
          sup = { type: 'op', text: '′'.repeat(count) };
          primes = true;
        } else if (t.k === CMD && (t.v === 'limits' || t.v === 'nolimits')) {
          if (!(base.type === 'op' && base.big) && base.type !== 'func') this.fail(`\\${t.v} must follow an operator such as \\sum`, t.at, `\\${t.v}`);
          this.next();
          limits = t.v === 'limits' ? 'always' : false;
        } else break;
      }
      if (sub === null && sup === null) return base;
      return { type: 'script', base, sub, sup, limits };
    }

    /** What a command or a script applies to: a {group} or one token. */
    argument(depth, forWhat, at) {
      const t = this.peek();
      const inner = this.deeper(depth, t.at);
      if (t.k === EOF) this.fail(`Something is missing after ${forWhat}`, at, forWhat);
      if (this.isChar(t, '{')) return this.group(inner);
      if (t.k === CHAR && (t.v === '}' || t.v === '^' || t.v === '_' || t.v === '&' || t.v === "'")) {
        this.fail(`Something is missing after ${forWhat}`, at, forWhat);
      }
      if (t.k === CMD && (t.v === '\\' || t.v === 'right' || t.v === 'end' || t.v === 'limits' || t.v === 'nolimits')) {
        this.fail(`Something is missing after ${forWhat}`, at, forWhat);
      }
      return this.atom(inner, true);
    }

    /** `{ ... }`, already known to start here. `depth` is the depth of what is inside. */
    group(depth) {
      const open = this.next();
      const row = this.row(depth, false);
      const t = this.peek();
      if (!this.isChar(t, '}')) this.fail('A { without its }', open.at, '{');
      this.next();
      return row;
    }

    /** The text between braces, as written: for \text, \operatorname and environment names. */
    rawGroup(forWhat, at, max) {
      const t = this.peek();
      if (!this.isChar(t, '{')) this.fail(`${forWhat} needs braces: ${forWhat}{...}`, at, forWhat);
      this.next();
      const s = this.s;
      let out = '';
      let i = this.pos;
      for (;;) {
        if (i >= this.n) this.fail('A { without its }', t.at, '{');
        const c = s[i];
        if (c === '}') break;
        if (c === '{') this.fail(`Braces cannot be nested inside ${forWhat}`, i, '{');
        if (c === '\\') {
          if (i + 1 >= this.n) this.fail('A backslash with nothing after it', i, '\\');
          const d = s[i + 1];
          if (d === '{' || d === '}' || d === '\\' || d === ' ' || own(ESCAPED_CHARS, d)) { out += d === '\\' ? '\\' : d; i += 2; }
          else {
            const cp = s.codePointAt(i + 1);
            if (forbiddenCode(cp)) this.fail('A character that cannot be in a formula', i + 1, '');
            let j = i + 1;
            if (isAsciiLetter(d)) {
              while (j < this.n && isAsciiLetter(s[j])) j++;
            } else {
              j += cp > 0xffff ? 2 : 1;
            }
            this.fail(`Commands do not work inside ${forWhat}`, i, s.slice(i, j));
          }
        } else {
          const cp = s.codePointAt(i);
          if (c === '\n' || c === '\r' || c === '\t') out += ' ';
          else if (forbiddenCode(cp)) this.fail('A character that cannot be in a formula', i, '');
          else out += cp > 0xffff ? s.slice(i, i + 2) : c;
          i += cp > 0xffff ? 2 : 1;
        }
        if (out.length > max) this.fail(`Too long for ${forWhat}`, t.at, forWhat);
        this.step(i);
      }
      this.pos = i + 1;
      this.tok = null;
      return out;
    }

    delimiter(after, at) {
      const t = this.next();
      const key = t.k === CMD ? `\\${t.v}` : t.v;
      if (t.k === EOF || !own(DELIMITERS, key)) this.fail(`${after} must be followed by a delimiter such as ( [ | or .`, at, `${after}${t.k === EOF ? '' : this.show(t)}`);
      return DELIMITERS[key];
    }

    ident(text, normal) {
      return normal ? { type: 'ident', text, normal: true } : { type: 'ident', text };
    }

    /** One thing: a letter, a number, an operator, a group or a command with its arguments. `single`: one token only. */
    atom(depth, single) {
      const t = this.next();
      if (t.k === EOF) this.fail('The formula ends too soon', t.at, '');
      return t.k === CHAR ? this.charAtom(t, depth, single) : this.command(t, depth);
    }

    charAtom(t, depth, single) {
      const c = t.v;
      const s = this.s;
      if (isDigit(c)) {
        let j = t.end;
        if (!single) {
          while (j < this.n && isDigit(s[j])) j++;
          if (j + 1 < this.n && s[j] === '.' && isDigit(s[j + 1])) {
            j++;
            while (j < this.n && isDigit(s[j])) j++;
          }
          this.pos = j;
        }
        let text = s.slice(t.at, j);
        if (this.font === 'bf' || this.font === 'bb') {
          let mapped = '';
          for (const d of text) mapped += styled(d, this.font);
          text = mapped;
        }
        return { type: 'num', text };
      }
      if (isAsciiLetter(c)) {
        if (this.font === 'rm') {
          let j = t.end;
          if (!single) { while (j < this.n && isAsciiLetter(s[j])) j++; this.pos = j; }
          return this.ident(s.slice(t.at, j), true);
        }
        return this.ident(styled(c, this.font), false);
      }
      switch (c) {
        case '{': {
          // The token is consumed already: read the row and its closing brace here.
          const inner = this.deeper(depth, t.at);
          const row = this.row(inner, false);
          if (!this.isChar(this.peek(), '}')) this.fail('A { without its }', t.at, '{');
          this.next();
          return row;
        }
        case '}': return this.fail('A } without its {', t.at, '}');
        case '^': case '_': case "'": return this.fail(`Nothing before ${c}`, t.at, c);
        case '&': return this.fail('& works only inside a matrix, cases, aligned or array', t.at, '&');
        case '$': return this.fail('A $ inside a formula (write \\$ for a dollar sign)', t.at, '$');
        case '%': return this.fail('% starts a comment in LaTeX (write \\% for a percent sign)', t.at, '%');
        case '#': return this.fail('# is for macros, which are not supported (write \\# for the sign)', t.at, '#');
        case '~': return { type: 'text', text: ' ' };
        case '-': return { type: 'op', text: '−' };
        case '*': return { type: 'op', text: '∗' };
        case '(': case ')': case '[': case ']': return { type: 'op', text: c, stretchy: false };
        case '|': return { type: 'op', text: '|', stretchy: false, tight: true };
        case '/': return { type: 'op', text: '/', tight: true };
        default:
          if (LETTER.test(c)) return this.ident(c, false);
          return { type: 'op', text: c };
      }
    }

    command(t, depth) {
      const name = t.v;
      const shown = `\\${name}`;
      if (own(REFUSED, name) || name.startsWith('html')) {
        this.fail(`${shown} is not supported, by design (no ${own(REFUSED, name) ? REFUSED[name] : 'HTML'})`, t.at, shown);
      }
      if (own(STRUCTURES, name)) return this.structure(STRUCTURES[name], name, t, depth);
      if (own(FONTS, name)) {
        const before = this.font;
        this.font = FONTS[name];
        try {
          return this.argument(depth, shown, t.at);
        } finally {
          this.font = before;
        }
      }
      if (own(ACCENTS, name)) {
        const a = ACCENTS[name];
        return { type: 'accent', body: this.argument(depth, shown, t.at), mark: a.mark, under: a.under, stretchy: a.stretchy };
      }
      if (own(SPACES, name)) return { type: 'space', width: SPACES[name] };
      if (own(FUNCTIONS, name)) return { type: 'func', text: FUNCTIONS[name].text, limits: FUNCTIONS[name].limits };
      if (own(BIG_OPERATORS, name)) return { type: 'op', text: BIG_OPERATORS[name].text, big: true, limits: BIG_OPERATORS[name].limits };
      if (own(GREEK_LOWER, name)) return this.ident(GREEK_LOWER[name], false);
      if (own(GREEK_UPPER, name)) return this.ident(GREEK_UPPER[name], true);
      if (own(SYMBOLS_ORD, name)) return this.ident(SYMBOLS_ORD[name], true);
      if (own(SYMBOLS_OP, name)) return { type: 'op', text: SYMBOLS_OP[name] };
      if (own(SYMBOLS_DELIM, name)) return { type: 'op', text: SYMBOLS_DELIM[name], stretchy: false };
      if (own(ESCAPED_CHARS, name)) return this.ident(ESCAPED_CHARS[name], true);
      if (name === '{' || name === '}') return { type: 'op', text: name, stretchy: false };
      if (name === '|') return { type: 'op', text: '‖', stretchy: false };
      if (name === 'right') return this.fail('\\right without \\left', t.at, shown);
      if (name === 'end') return this.fail('\\end without \\begin', t.at, shown);
      if (name === '\\') return this.fail('\\\\ works only inside a matrix, cases, aligned or array', t.at, '\\\\');
      if (name === 'limits' || name === 'nolimits') return this.fail(`${shown} must follow an operator such as \\sum`, t.at, shown);
      return this.fail('Unknown command', t.at, shown);
    }

    structure(kind, name, t, depth) {
      const shown = `\\${name}`;
      switch (kind) {
        case 'frac': {
          const num = this.argument(depth, shown, t.at);
          const den = this.argument(depth, shown, t.at);
          return { type: 'frac', num, den, line: true, mode: name === 'dfrac' ? 'display' : name === 'tfrac' ? 'text' : null };
        }
        case 'binom': {
          const num = this.argument(depth, shown, t.at);
          const den = this.argument(depth, shown, t.at);
          return { type: 'fenced', open: '(', close: ')', body: { type: 'row', children: [{ type: 'frac', num, den, line: false, mode: null }] } };
        }
        case 'sqrt': {
          let index = null;
          const b = this.peek();
          if (this.isChar(b, '[')) {
            this.next();
            index = this.row(this.deeper(depth, b.at), true);
            if (!this.isChar(this.peek(), ']')) this.fail('A [ without its ] after \\sqrt', b.at, '[');
            this.next();
          }
          return { type: 'sqrt', body: this.argument(depth, shown, t.at), index };
        }
        case 'left': {
          const open = this.delimiter(shown, t.at);
          const body = this.row(this.deeper(depth, t.at), false);
          if (!this.isCmd(this.peek(), 'right')) this.fail('\\left without \\right', t.at, shown);
          const r = this.next();
          const close = this.delimiter('\\right', r.at);
          return { type: 'fenced', open, close, body };
        }
        case 'middle': return { type: 'op', text: this.delimiter(shown, t.at), stretchy: true, fence: true };
        case 'text': {
          let text = this.rawGroup(shown, t.at, LIMITS.length);
          // MathML drops spaces at the ends of a text: keep them as no-break spaces.
          if (text.startsWith(' ')) text = ` ${text.slice(1)}`;
          if (text.endsWith(' ')) text = `${text.slice(0, -1)} `;
          return { type: 'text', text };
        }
        case 'operatorname': {
          const text = this.rawGroup(shown, t.at, 40).trim();
          if (!text) this.fail('\\operatorname needs a name', t.at, shown);
          return { type: 'func', text, limits: false };
        }
        default: return this.environment(t, depth);
      }
    }

    environment(t, depth) {
      const name = this.rawGroup('\\begin', t.at, 20);
      if (!own(ENVIRONMENTS, name)) this.fail('This environment is not supported', t.at, `\\begin{${name}}`);
      const e = ENVIRONMENTS[name];
      let spec = null;
      if (e.align === 'spec') {
        const letters = this.rawGroup('\\begin{array}', t.at, LIMITS.columns + 1);
        if (!letters || letters.length > LIMITS.columns) this.fail(`An array has 1 to ${LIMITS.columns} columns`, t.at, `{${letters}}`);
        spec = [];
        for (const c of letters) {
          if (!own(COLUMN_LETTERS, c)) this.fail('Array columns are l, c or r only', t.at, `{${letters}}`);
          spec.push(COLUMN_LETTERS[c]);
        }
      }
      const inner = this.deeper(depth, t.at);
      const rows = [];
      let cells = [];
      let width = 0;
      for (;;) {
        cells.push(this.row(inner, false));
        if (cells.length > LIMITS.columns) this.fail(`More than ${LIMITS.columns} columns`, t.at, `\\begin{${name}}`);
        const sep = this.peek();
        if (this.isChar(sep, '&')) { this.next(); continue; }
        const last = this.isCmd(sep, 'end');
        if (!last && !this.isCmd(sep, '\\')) {
          if (sep.k === EOF) this.fail(`\\begin{${name}} without \\end{${name}}`, t.at, `\\begin{${name}}`);
          this.fail(`${this.show(sep)} is out of place inside ${name}`, sep.at, this.show(sep));
        }
        this.next();
        // A row break just before \end adds no empty row.
        const empty = cells.length === 1 && cells[0].children.length === 0;
        if (!(last && empty && rows.length > 0)) {
          rows.push(cells);
          width = Math.max(width, cells.length);
          if (rows.length > LIMITS.rows) this.fail(`More than ${LIMITS.rows} rows`, t.at, `\\begin{${name}}`);
        }
        cells = [];
        if (last) {
          const closing = this.rawGroup('\\end', sep.at, 20);
          if (closing !== name) this.fail(`\\begin{${name}} is closed by \\end{${closing}}`, sep.at, `\\end{${closing}}`);
          break;
        }
      }
      const align = [];
      for (let c = 0; c < width; c++) {
        align.push(e.align === 'spec' ? (spec[c] || 'center') : e.align === 'l' ? 'left' : e.align === 'rl' ? (c % 2 === 0 ? 'right' : 'left') : 'center');
      }
      return { type: 'table', rows, align, open: e.open, close: e.close, display: e.display };
    }
  }

  /** Reads a formula. Never throws: any string (or anything else) gives a result object. */
  function parse(source) {
    if (typeof source !== 'string') return { ok: false, error: 'A formula is text', at: 0, what: '' };
    if (source.length > LIMITS.length) {
      return { ok: false, error: `Longer than ${LIMITS.length} characters`, at: LIMITS.length, what: '' };
    }
    const p = new Parser(source);
    try {
      const tree = p.row(0, false);
      const t = p.peek();
      if (t.k !== EOF) {
        if (p.isChar(t, '}')) p.fail('A } without its {', t.at, '}');
        if (p.isChar(t, '&')) p.fail('& works only inside a matrix, cases, aligned or array', t.at, '&');
        if (p.isCmd(t, '\\')) p.fail('\\\\ works only inside a matrix, cases, aligned or array', t.at, '\\\\');
        if (p.isCmd(t, 'right')) p.fail('\\right without \\left', t.at, '\\right');
        if (p.isCmd(t, 'end')) p.fail('\\end without \\begin', t.at, '\\end');
        p.fail('This part is out of place', t.at, p.show(t));
      }
      if (tree.children.length === 0) return { ok: false, error: 'An empty formula', at: 0, what: '' };
      return { ok: true, tree };
    } catch (err) {
      if (err instanceof Fail) return { ok: false, error: err.message, at: err.at, what: err.what };
      // Anything else is a fault in this file. The contract still holds: the formula is shown as its source.
      return { ok: false, error: 'This formula could not be read', at: 0, what: '' };
    }
  }

  return {
    LIMITS, NODE_TYPES, parse,
    TABLES: Object.freeze({
      GREEK_LOWER, GREEK_UPPER, SYMBOLS_ORD, SYMBOLS_OP, SYMBOLS_DELIM, DELIMITERS, FUNCTIONS, BIG_OPERATORS, ACCENTS, FONTS, SPACES,
      ESCAPED_CHARS, ENVIRONMENTS, STRUCTURES, REFUSED,
    }),
    SPACE_WIDTHS,
  };
});
