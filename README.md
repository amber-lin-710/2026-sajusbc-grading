# 2026 SAJUSBC Grading

Grading site for the USBF Junior Selection Committee: each grader opens a personal link, picks a board, steps through the auction and play on the left, and enters grades on the right. No double-dummy analysis is shown.

- `index.html`, `app.js`, `style.css` — the site (no build step), published with GitHub Pages
- `config.js` — sessions, rubric links, and the Apps Script web app address
- `data/*.json` — hand records with **code names only** (made by `tools/lin2json.py` from a .lin file)
- `apps-script/Code.gs` — script for the private grading Gsheet (grader tokens, assignments, grades)

Grader link: `https://<site>/#k=<token>`. Tokens and assignments live only in the private Gsheet.
Test mode (no Gsheet yet): `#k=demo-7fq2x9mw` grades every seat of the 2024 U26W Final session 4; grades stay in the browser.
