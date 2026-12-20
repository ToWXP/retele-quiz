# Data contract

All content is JSON in `src/data/`, imported at build time (a broken file fails the build instead of
silently disappearing at runtime). UI language and all content: **Romanian with correct diacritics (ș ț, comma below)**.
Every file must pass `node scripts/validate.mjs <file>`.

## Question
```jsonc
{
  "id": "2026-judeteana-07",        // globally unique, stable (progress is keyed by it)
  "type": "single",                 // single | multi | order | match | numeric | text
  "topic": "m2-stp",                // id from src/data/topics.json
  "difficulty": 2,                  // 1 easy, 2 medium (județeană), 3 hard (națională)
  "question": "Text. Cod inline cu `backticks`.",
  "code": "optional: config / CLI output, shown monospaced under the question",
  "image": "img/papers/2026-judeteana-08.png",  // optional, relative to public/
  "imageAlt": "required with image: describes what matters in the picture",
  "options": ["...", "..."],        // single/multi/order. Options may contain \n (shown pre-wrap).
  "answers": [0],                   // see below
  "fixedOrder": true,               // optional: never shuffle options ("toate variantele de mai sus", Adevărat/Fals)
  "explanation": "WHY the answer is right and why the tempting wrong one is wrong. 1-4 sentences.",
  "officialAnswers": [2],           // ONLY when the official key is technically wrong/ambiguous
  "keyNote": "required with officialAnswers: what the key says and what is technically right"
}
```
- `single`: exactly one index. `multi`: 1+ indexes; the question text must say how many ("alegeți 2").
- True/False = `single` with options `["Adevărat","Fals"]` and `fixedOrder: true`.
- `order`: `answers` = option indexes in correct order. Store options already scrambled.
- `match`: `left: []`, `right: []` (right may have extra distractors / be reused), `answers[i]` = index in `right` for `left[i]`. No `options`.
- `numeric`: `accept: ["12"]`. `text`: `accept: ["no shutdown","no shut"]` (compared trimmed, case-insensitive, whitespace-collapsed). No `options`/`answers`.
  Add `"cli": true` when the answer is an IOS command: abbreviations are then accepted (names chosen by the admin in UPPERCASE).
- Never mention option letters or positions in an explanation: options are shuffled.
- `answers` is always the technically correct answer. When the official key differs, put it in
  `officialAnswers`; scoring accepts both and the UI shows `keyNote`. (For numeric/text use `officialAccept`.)

## Paper: `src/data/papers/<id>.json`
`{ "id":"2026-judeteana", "title":"Etapa județeană 2026", "stage":"locala|judeteana|nationala", "year":2026,
"grade":"11-12", "durationMin":60, "pointsPerQuestion":2, "questions":[...] }` - original order, ids `<paper>-NN`.

## Bank: `src/data/bank/m<1-4>.json`
`{ "module":1, "questions":[...] }` - original questions, ids `<topicId>-NNN`.

## Lessons: `src/data/lessons/m<1-4>.json`
`{ "module":1, "lessons":[{ "topic":"m1-ipv4", "summary":"1-2 sentences", "sections":[{"heading":"","body":"paragraphs split by \n\n; lines starting with '- ' are bullets; `inline code`","code":"optional IOS/CLI"}], "commands":[{"cmd":"show ip route","desc":"..."}], "traps":["typical exam trap"] }] }`

## Labs: `src/data/labs/<id>.json`
See `docs/LABS.md` (topology, tasks, checks, solutions) - implemented by `src/ios/`.
