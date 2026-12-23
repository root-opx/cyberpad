# Nmap import: design

Date: 2026-12-23. Branch: `feature/nmap-import`. Status: approved by the user.

## Why

A tester copies hosts, ports and services from Nmap into notes by hand. Dropping the XML file (`nmap -oX`) on CyberPad should give a note that is ready to work in.

## Approaches

| Approach | For | Against |
| --- | --- | --- |
| **A. One note per scan (chosen by the user)** | One place to look, and two scans can be compared with **Compare two notes** | Long with many hosts |
| B. One note per host | Good for a few targets with much to write | A /24 floods the note list |
| C. Only a table in the open note | Simplest | Loses the script output |

## What the user gets

- **Ways in:** drop the file, **Import a file**, or the new palette command **Import Nmap scan…**. An XML file that is not from Nmap is imported as before.
- **Dialog:** hosts and ports found, folder, language of the headings (English or Italian, as in the pentest report), script output (on), `open|filtered` ports (off), encrypt the note (off).
- **Note:** title with target and date; command, start, hosts up; a table with host, name, port, service and version; one section per host with its details and, per port, the script output in a code block; a list of the hosts without listed ports.
- **Ports:** `open` ones, and `open|filtered` ones on request. The others are only counted.
- **Interrupted scan:** the hosts that are complete are imported and the note says that the file is partial.
- **No findings are created:** an open port is not a vulnerability. The user writes them with `/finding`.

## Security

Everything in the file except the numbers may have been chosen by the target.

- **XML reader:** a small scanner of our own (`DOMParser` is not used in the page). It accepts `<!DOCTYPE nmaprun>` and refuses any other document type declaration, so there are no custom entities and no external references. Only the five standard entities and character numbers are decoded. Nothing is evaluated or fetched.
- **Text from the target:** in tables and lists, anything but plain words is shown as inline code; script output is in a code block whose fence is longer than any run of backticks in it; control, invisible and direction characters are replaced. So it cannot make a link, an image, a heading or a `Finding:`.
- **Limits:** 20 MB for the file (other text files stay at 2 MB), 2,000 table rows, 950,000 characters of note, 20,000 per script output. What is left out is counted in the note.
- **Locking:** the dialog closes on any lock and nothing is created.
- The Content-Security-Policy, the dependencies and the desktop host do not change.

## Not in this version

Burp, Nessus, `-oN` and `-oG` files, merging several scans, creating findings.
