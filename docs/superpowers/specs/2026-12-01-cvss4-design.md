# CVSS 4.0: design

Date: 2026-12-01. Status: approved as part of "develop every point"; the user approved copying FIRST's score
tables into the repository with the licence notice.

## Goal

The CVSS calculator, the score badge in the preview and the pentest report understand CVSS 4.0 vectors next to
3.0 and 3.1.

## Scoring

- CVSS 4.0 has no closed formula. The score comes from FIRST's lookup table of 270 macro-vector scores, refined by
  the distance to the highest-severity vectors of each equivalence class (specification section 8).
- The three tables (`LOOKUP_TABLE`, `MAX_COMPOSED`, `MAX_SEVERITY`) are copied exactly from FIRST's reference
  calculator, `RedHatProductSecurity/cvss-v4-calculator`, file `cvss40.js`, commit `b0930b7` (2026-09-16),
  BSD-2-Clause, into a new data-only module `js/core/cvss4data.js` with the copyright and licence notice at its
  top. `THIRD-PARTY-NOTICES.md` in the repository root carries the full licence text, and the README mentions it.
  A test pins a SHA-256 of the three tables' canonical JSON so an accidental edit is caught.
- The algorithm is written for CyberPad in `js/core/cvss4.js` (own code, following the specification): parse,
  validate, effective values of the threat and environmental metrics, the five equivalence classes (EQ1 to EQ5,
  EQ3 and EQ6 joined), the lookup, the interpolation, rounding to one decimal. No `eval`, no regular expression
  built from input, bounded loops.
- Result: the score, the severity (None 0.0, Low 0.1 to 3.9, Medium 4.0 to 6.9, High 7.0 to 8.9, Critical 9.0 to
  10.0), and the nomenclature (`CVSS-B`, `CVSS-BT`, `CVSS-BE`, `CVSS-BTE`).

## Vectors

- Prefix `CVSS:4.0/`. Mandatory base metrics in order: AV, AC, AT, PR, UI, VC, VI, VA, SC, SI, SA. Optional: threat
  (E), environmental (CR, IR, AR, MAV, MAC, MAT, MPR, MUI, MVC, MVI, MVA, MSC, MSI, MSA) and supplemental (S, AU,
  R, V, RE, U), each with its allow-list of values (`X` for not defined).
- Validation is strict, as for 3.x: the exact prefix, every base metric present once, no unknown metric, no
  duplicate, only allowed values, at most 400 characters, and the metrics in the order the specification gives
  (the specification requires the order; a vector in another order is refused with a message that says so).
  Nothing is repaired.
- Supplemental metrics are validated and kept but do not change the score, as the specification says.

## Where it shows

- **CVSS calculator** (palette, Security): a version choice at the top, **3.1** (default, as today) or **4.0**.
  With 4.0 the picker shows the base metrics, then Threat, Environmental and Supplemental groups folded by
  default. Opening the calculator on a 4.0 vector (selection or the cursor's line) selects 4.0. Score, severity and
  nomenclature update as you pick. **Update in note** and **Insert** write the 4.0 vector. Switching version in
  the dialog starts a fresh vector of that version (the two metric sets do not map onto each other); it does not
  convert.
- **Preview**: a valid `CVSS:4.0/...` vector gets the same score badge as a 3.x one, labelled "CVSS 4.0", and a
  click opens it in the calculator. Invalid vectors stay plain text, as today.
- **Pentest report**: a 4.0 vector in a finding's CVSS field gives the score and, when no severity is written, the
  severity, exactly as a 3.x vector does. The field label may be `CVSS 4.0`. The `/finding` template keeps
  `CVSS 3.1` (changing it is the user's call per finding).
- The shared entry point `cvss.findVectors` / `cvss.calculate` recognises both versions, so every caller gets 4.0
  without its own code.

## Code

- New: `js/core/cvss4data.js` (tables only), `js/core/cvss4.js` (parser and scorer), `THIRD-PARTY-NOTICES.md`.
- Changed: `js/core/cvss.js` (dispatch by version), `js/app.js` (calculator dialog), `js/core/pentest.js` (label),
  `index.html` (two script tags), README.
- No change to the CSP, `SAFE_ATTR`, the host, the bridge. No runtime dependency: the tables are data in the
  repository, and the app still makes no network access.

## Tests

- The table hash.
- Scores for a fixed list of vectors with their expected scores, generated once at development time by running
  FIRST's reference file on at least 2,000 vectors (every base metric value at least once, threat, environmental
  and supplemental combinations, the lowest and the highest macro-vectors) and stored in the test file as plain
  data. The reference file itself is not committed.
- FIRST's published examples that appear in the specification's documentation, where their expected scores are
  known from the reference run.
- Validation: missing base metric, duplicate, unknown metric, bad value, wrong order, wrong prefix, lower case,
  white space, 401 characters, prototype-polluting input, non-strings; each with its message.
- Calculator and badge: static checks that 4.0 is wired; pentest report: a finding with a 4.0 vector and no
  severity gets the right one.

## Manual checks

- Open the calculator, choose 4.0, pick the base metrics for a known vector
  (`CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H`, which scores 10.0): the score matches FIRST's
  online calculator.
- Put a 4.0 vector in a note: the preview shows the badge; clicking it opens the calculator on 4.0.
