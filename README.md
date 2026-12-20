# Rețele Quiz · AcadNet

Pregătire pentru olimpiada **AcadNet, secțiunea Rețele, clasele XI-XII**. Rulează complet în browser, fără backend; progresul se salvează în localStorage (cu export și import din pagina Progres).

- **Simulări:** subiectele teoretice reale din 2024-2026 și simulări generate, cronometrate ca la concurs. Sesiunea supraviețuiește unei reîncărcări a paginii.
- **Teorie pe teme:** întrebări pe toate punctele din programa 2027, cu explicații și repetare la intervale.
- **Practic:** laboratoare într-un simulator Cisco IOS, punctate după starea rețelei.
- **Antrenor:** subnetare, VLSM, wildcard, porturi, comenzi.
- **Curs:** câte o lecție scurtă pentru fiecare temă.

## Comenzi

```bash
npm install
npm run dev        # http://localhost:5173
npm run validate   # verifică tot conținutul
npm run check      # validare + teste + lint + build
```

## Conținut nou

Formatul întrebărilor și al lecțiilor este în `docs/CONTRACT.md`, al laboratoarelor în `docs/LABS.md`. Fișierele stau în `src/data/`. Un fișier greșit oprește build-ul, deci nu poate ajunge stricat pe site.

## Publicare

La fiecare push pe `main`, `.github/workflows/deploy.yml` rulează verificările și publică pe GitHub Pages. În repository: Settings → Pages → Source → GitHub Actions. Pentru domeniu propriu, adaugă `public/CNAME`.
