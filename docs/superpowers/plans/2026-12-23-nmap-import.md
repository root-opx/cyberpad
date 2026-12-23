# Nmap Import Implementation Plan

**Goal:** Turn an Nmap XML file into one Markdown note.
**Architecture:** Pure logic in `js/core/nmap.js` (`NP.nmap`), the dialog's fields in `js/ui/nmap.js` (`NP.nmapui`), and a small hook in `importFiles` in `js/app.js`.
**Spec:** `docs/superpowers/specs/2026-12-23-nmap-import-design.md`. Executed in the session that wrote it, tests first.

## Tasks

- [x] **1. Reader** (`js/core/nmap.js`, `tests/nmap.test.js`): `isNmap(text) -> boolean`; `parse(text) -> { ok: true, scan } | { ok: false, error }`; `LIMITS`. Tests: IPv4, IPv6, UDP, entities, wrong document types, truncation at every position, malformed files, limits, time on hostile input.
- [x] **2. Note** (same files): `summary(scan)`; `toMarkdown(scan, { scripts, openFiltered, lang }) -> { title, text, hosts, ports, leftOut }`. Tests: the whole note for one scan, both languages, hostile banners through the real preview parser and report builder, size limits.
- [x] **3. Page** (`js/ui/nmap.js`, `js/app.js`, `js/core/store.js`, `index.html`): 20 MB for `.xml` only when it is an Nmap file; dialog; plain and encrypted note; command. Tests: `checkImportFile`, static checks on locks.
- [x] **4. README, full suite, check in the browser.**

## Review focus

1. A scan stopped with Ctrl+C has no closing tags: complete hosts come in, with a warning.
2. Hosts that are up with no open port must not vanish.
3. Files written by masscan have the same root element and no `<status>`.
4. An ordinary XML file must still become an XML note.
5. A lock while the dialog or the passphrase is open must create nothing.
