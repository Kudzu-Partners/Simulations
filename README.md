# Eureka Express — Open Simulations

Playable business simulations by [Eureka Simulations](https://www.eurekasimulations.com/) (Kudzu Partners S.L.), shared openly with a standalone player. Each simulation is a single self-contained JSON file — model, UI, styles, and translations included. The player runs them entirely in your browser: no account, no cookies. We count anonymous visits, and comparing your score with other players is opt-in — see [Privacy](#privacy).

**License: [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)** — free to use, share, and adapt for **personal, non-commercial purposes** with attribution. Classroom and institutional teaching deployment is commercial use under the NC clause ([details](LICENSE.md)). For licensing — class runs, corporate training, LMS integration — [contact Eureka Simulations](https://www.eurekasimulations.com/).

**Exception — case studies:** the cases in `cases/` are © Kudzu Partners / Eureka Express, **all rights reserved**. They are here to be read alongside the simulations in the player, and are not covered by the CC license ([details](LICENSE.md#exception-case-studies-cases--all-rights-reserved)).

## Play

**▶ [Play in your browser — open.eurekasimulations.com/player](https://open.eurekasimulations.com/player/)** — hosted with GitHub Pages. No install, no account.

Deep links work too: [`player/?sim=015`](https://open.eurekasimulations.com/player/?sim=015) (by external id), `player/?src=<url>` (any CORS-enabled JSON), or `?lang=es` to open the player and the simulation in Spanish — [`player/?sim=015&lang=es`](https://open.eurekasimulations.com/player/?sim=015&lang=es).

Every simulation ships in **English and Spanish**. The player records which languages each one supports, lets you filter the catalog by language, and starts a simulation in your language rather than defaulting to English; the choice follows you across the site and into shared links.

Most simulations come with the **case study** they are built on: a short teaching case that sets the scene: who you are, what you run, where things stand and what you control. Open it with **📄 Case study** on the simulation's page or from the top bar while you play. A case opens in your language when it has been translated (`cases/{externalid}.{lang}.md`); otherwise you get the original, and the button says which language it is in.

Prefer to run it locally (development, offline evaluation)?

```bash
git clone https://github.com/Kudzu-Partners/Simulations.git
cd Simulations
python -m http.server 8000
# open http://localhost:8000/player/
```

Or open `player/index.html` directly from disk and drag & drop any JSON from `jsons/` onto it.

## Teach this with a real class

The player above is single-learner, in your browser. To teach any of these simulations with a real cohort — LTI launch inside Moodle/Canvas, rosters, class mode with teams and competition, decision-level analytics, auto-debrief, and grade passback — Eureka runs it for you, class-ready:

**🎓 [Teach this with a real class →](https://www.eurekasimulations.com/basics/?utm_source=github&utm_medium=readme&utm_campaign=open_simulations)**

## What's here

```
player/    the standalone player: catalog browser + open USF runtime + headless test
jsons/     the simulations — one JSON per simulation
svgs/      cover illustrations
cases/     case studies, {externalid}.md (original) + {externalid}.{lang}.md (translations) — all rights reserved, see LICENSE.md
supabase/  backend for the opt-in score comparison: migrations and one seed
```

This catalog is seeded progressively as simulations pass our quality-review lifecycle; the full Express library holds 2,000+ simulations across business, finance, education, sustainability, hospitality, and tourism. Watch or star the repo to follow new drops.

## The format, in short

A simulation JSON carries metadata (`externalid`, `name`, `description`, `category`, `level`, `max_periods`) plus three payloads: `view` (HTML), `css`, and `js` — a class extending `USF.SimulationAdapter` that implements the round loop: `initialize`, `setupUI`, `validateDecisions`, `calculateResults`, charts, history, hints, translations (`en`/`es`), and a final performance summary. The player embeds an open implementation of that runtime and sandboxes each sim in an iframe. Full details in [`player/README.md`](player/README.md).

Round-trip smoke test for any sim, in one language or in every language it ships:

```bash
cd player/test
npm ci
node headless_replay.js 015
node headless_replay.js --lang all 015
node telemetry_test.js                               # analytics + opt-in comparison card
node headless_replay.js --force --require-score --all  # every sim reports a comparable score
```

These run on every push and pull request, with a static check of the catalog and a sandbox test in Chromium, Firefox and WebKit: see [the quality gate](CONTRIBUTING.md#the-quality-gate-what-your-pr-must-pass).

## Privacy

The hosted site at open.eurekasimulations.com collects two things ([full notice](https://open.eurekasimulations.com/privacy.html)):

- **Anonymous visit counts** with [Umami](https://umami.is/), which is cookieless: page views, plus which simulation was opened, played, finished, or restarted, in which language, with the round count and final score. It never sends free text, file names, or `?src=` URLs, and nothing loads if the browser sends Do Not Track or Global Privacy Control.
- **Compare your run**, only if you opt in at the end of a catalog simulation: the score, rounds, language, the level you pick, and an optional nickname and class code go to a locked-down [Supabase](https://supabase.com/) function, which answers with how you compare. Setup and security model: [`supabase/README.md`](supabase/README.md).

Both are configured in [`player/js/config.js`](player/js/config.js) and switch themselves off on any other host, so forks, mirrors, and local runs send nothing. The simulations themselves still make no network calls; they run in a sandboxed frame and can't reach either service.

## Contribute

Bug reports, fixes, localizations, and new simulations are welcome — every contribution goes through the same quality gate as our own releases (format validation → headless replay in both languages → human review). See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`GOVERNANCE.md`](GOVERNANCE.md). Citing the catalog in a syllabus or paper? Use [`CITATION.cff`](CITATION.cff).

## Attribution

© 2026 Kudzu Partners S.L. / Eureka Simulations · Simulations and player shared under CC BY-NC-SA 4.0 ([full terms](LICENSE.md)) · Case studies in `cases/` © Kudzu Partners / Eureka Express, all rights reserved · Chart.js and marked (bundled in `player/vendor/`) are MIT-licensed by their contributors.
