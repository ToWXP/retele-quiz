# Status (updated 2026-12-20)

Everything planned is built and `npm run check` passes.

Done
- [x] 9 papers (390 q), bank (544 q), 58 lessons; blind verification of the bank: 0 disagreements
- [x] theory, timed exams, course, progress, trainer (16 generators, 15 drill sets)
- [x] IOS simulator `src/ios/` + `tests/ios-*.test.js`
- [x] 20 labs in `src/data/labs/`: 10 from past papers (2026 nationala = 5), 10 original
- [x] browser tests in Chrome: all 9 papers walked; all 20 labs solved to 100/100 through the UI, with a reload in between (the scripts were in the session scratchpad, not in the repo)
- [x] original practical files in `public/practic/`, README

Open
- Password recovery exists in the simulator (pseudo-line `!power-cycle`), but the Lab screen has no button for it. No lab needs it.
- Port labels overlap on very short links in the topology drawing (e.g. 2024-judeteana).
- Labs from past papers are reconstructions: reduced topologies, some addresses and placements chosen by us (the .pka files could not be opened).
- UI redesign: later, per the user.

Decisions
- Published at https://towxp.github.io/retele-quiz/ (repo ToWXP/retele-quiz) by GitHub Pages from `main`, root folder; the user does not want GitHub Actions. The build is committed in the root: run `npm run release` before every push.
- Gemini admin panel of quiz-calc not ported (reliability first); ask the user if wanted.
- Contest rule "no partial credit per task" is applied in labs.
- The UI does not force the number of picks in multi questions (2025-nationala-27 needs this).
- Session changes must go through `patch(id, fn)` on the stored session: spreading the rendered one lost answers on fast typing.
- `validateLab` also rejects tasks that already pass on an untouched lab ("configuration saved" is true right after boot).

Do not shut the PC down unless the user asks for it again.
