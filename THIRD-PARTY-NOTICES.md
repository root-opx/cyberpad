# Third-party notices

CyberPad has no runtime dependency. It contains one piece of third-party data, listed here with its licence.

## CVSS v4.0 score tables (FIRST reference calculator)

- **What was copied:** three data tables, `LOOKUP_TABLE` (the scores of the 270 macro-vectors), `MAX_COMPOSED` (the
  highest-severity vectors of each equivalence class) and `MAX_SEVERITY` (the depth of each equivalence class). The
  values are unchanged. No code was copied: the parser and the scoring algorithm in `js/core/cvss4.js` are CyberPad's
  own, written from the CVSS v4.0 specification.
- **Where it is:** `js/core/cvss4data.js`.
- **From:** <https://github.com/RedHatProductSecurity/cvss-v4-calculator>, file `cvss40.js`, commit `b0930b7`.
- **Licence:** BSD 2-Clause (`SPDX-License-Identifier: BSD-2-Clause`).
- **Check:** `tests/cvss4.test.js` pins a SHA-256 of the three tables, so an accidental edit fails the tests.

```
Copyright (c) 2023 FIRST.ORG, Inc., Red Hat, and contributors

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

CVSS is owned by FIRST.Org, Inc. (<https://www.first.org/cvss/>). The test data in
`tests/fixtures/cvss4-reference.json` is a list of vectors with the scores the same reference calculator gives them;
the calculator itself is not part of this repository.
