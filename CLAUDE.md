# retele-quiz

Training site for the **AcadNet olympiad, Rețele section, grades 11-12** (județeană and națională).
Sister project of `../quiz-calc` (tovv.me, the Calculatoare/USO section), which must not be modified from here.
UI and content are in Romanian; the user writes in English.

User priorities: productivity and reliability of the site first, big UI changes later. React. Subagents welcome.

## Contest facts (acadnet.ro/programa-retele-xi-xii + /regulament, read Dec 2026, 2027 edition)
- Seniors syllabus = 4 modules: CCNA 1, CCNA 2, CCNA 3, and Network Defense + Endpoint Security. All topics are in `src/data/topics.json` with their syllabus numbers.
- Juniors (9-10) = modules 1 and 2 only.
- Past papers: locală/județeană 50 questions x 2p in 60 min; națională 30 x 1p in 30 min.
- Practical: Packet Tracer 9. 2026 națională: 5 subjects x 4 tasks x 5p = 100p, 2 hours, no partial credit per task.
- Națională score = 0.3 theory + 0.7 practical; qualification needs at least 60% and the best score in the county. Tiebreak: practical, theory, theory time.

## Source material (in `..`, read-only)
| Paper id | Theory PDF |
|---|---|
| 2024-locala | barem-locala-rl-11-12.pdf |
| 2024-judeteana | Barem-RL-11-12-judet-teoretic.pdf |
| 2024-nationala | teoretic-retele-nationala-11-12.pdf |
| 2025-locala | RL-11-12-teoretic-barem-locala.pdf |
| 2025-judeteana | RL-11-12-teoretic-barem-judet.pdf |
| 2025-nationala | Proba teoretică - RL 11-12 - Barem.pdf |
| 2026-locala | barem-retele-11-12-locala.pdf |
| 2026-judeteana | Proba teoretică - RL 11-12 - Barem - Judeteana.pdf |
| 2026-nationala | Barem Proba teoretică ... Maghiara.pdf (Hungarian only, translated by us) |

| Practical | Files |
|---|---|
| 2024-judeteana | Barem-RL-11-12-judet-practic.txt, AcadNet-Retele-judet-11-12.pka |
| 2024-nationala | Barem11-12.txt, AcadNet-Retele-Nationala-11-12.pka |
| 2025-judeteana | RL-11-12-practic-barem-judet.txt, Acadnet_Etapa_Judeteana_11-12.pka |
| 2025-nationala | Final_Barem_Nationala_11-12_2025_final.txt, Final_Acadnet_Etapa_Nationala_11-12.pka |
| 2026-judeteana | Barem_Practic_11-12_Judeteana.txt, PKA_Practic_11-12_Judeteana.pka |
| 2026-nationala | Subiecte_Practic_11-12.pdf (statement) + Bareme_Practic_11-12.pdf |

Only 2026-nationala has a written statement; the others' statements are inside the .pka files, so labs are reconstructed from the answer keys.

## Architecture
- Vite + React 19, no other runtime dependency, no backend. Hash routing (`#/...`), progress in localStorage.
- `src/data/` all content as JSON, imported at build time. Formats: `docs/CONTRACT.md`, `docs/LABS.md`.
- `src/ios/` Cisco IOS simulator (counterpart of quiz-calc's `shell.js`), pure JS.
- `src/lib/` pure logic (scoring, storage, sampling, IP maths). `src/screens/`, `src/components/` React.
- `scripts/validate.mjs` content validator, runs before every build. `tests/` use `node --test`.

## Commands
`npm run dev` · `npm run validate` · `npm test` · `npm run check` (validate + test + lint + build; run before calling anything done)

## Publishing
GitHub Pages serves the root of `main`, no Actions workflow. `npm run release` (check + copy the build to the root), then commit and push. Root `index.html`, `assets/`, `img/`, `practic/`, `favicon.svg` are generated; the page source is `src/index.html`.

## Rules
- Official answer keys contain mistakes: `answers` = technically right, `officialAnswers` + `keyNote` = what the key says. Scoring accepts both.
- Question ids are stable: user progress is keyed by them.
- Labs are graded on resulting state, not on typed commands. Their solutions are run by the validator.

## Status
See `docs/STATUS.md`.
