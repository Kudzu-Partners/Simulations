# Eureka Express — Open Simulation Player

A standalone, zero-backend player for **Eureka Express business simulations**. Each simulation is a single self-contained JSON file; this player provides an open implementation of the runtime they need, entirely in the browser. No account and no cookies; the sims themselves make no network calls. On the hosted site the player counts anonymous visits and offers an opt-in score comparison (see [Analytics and benchmarking](#analytics-and-benchmarking)).

**License: [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)** — simulations and player code © Eureka Simulations / Kudzu Partners, shared for non-commercial use with attribution, share-alike. The case studies in `../cases/` are the exception: all rights reserved (see [`LICENSE.md`](../LICENSE.md)).

## Quick start

**▶ Hosted player: [open.eurekasimulations.com/player](https://open.eurekasimulations.com/player/)** — this repository is published with GitHub Pages, so the player is live as-is. Nothing to install.

Deep links: [`?sim=015`](https://open.eurekasimulations.com/player/?sim=015) loads a catalog sim by external id; `?src=https://…/sim.json` loads one from any CORS-enabled URL; `?lang=es` opens the player *and* the simulation in Spanish ([`?sim=015&lang=es`](https://open.eurekasimulations.com/player/?sim=015&lang=es)). `?taster=1` is for a business school's admissions taster (Eureka's `/taster/<slug>/` pages embed the player): it hides "← Catalog" and "Request access for my class", so the applicant stays in the one simulation.

The catalog's filters, search and sort live in the URL too, so a filtered view can be bookmarked or shared: [`?area=A4&theme=C2&lang=es`](https://open.eurekasimulations.com/player/?area=A4&theme=C2&lang=es) is marketing simulations with a digital theme, in Spanish. Parameters: `area` (`A1`–`A12`), `theme` (`C1`–`C10`), `prog` (`secondary`, `ug`, `master`, `exec`), `time` (`60`, `80`, `90`), `sector` (`healthcare`, `retail`, `professional-services`…), `level`, `rounds` (`1-2`, `3-4`, `5+`), `simlang`, `q` (search text), `sort` (`name`, `rounds`) and `col` (a [collection](#collections), e.g. `?col=start`). A value the catalog doesn't offer is ignored.

The language choice is remembered (`eureka-lang` in `localStorage`, shared with the landing page), so it carries from link to link. Without it the player follows the browser language, falling back to English.

To run it locally instead (development, offline use):

```bash
# from the repository root (the folder containing player/ and jsons/)
python -m http.server 8000
# then open http://localhost:8000/player/
```

Or simply open `player/index.html` from disk and **drag & drop** any simulation JSON onto the page (the catalog and charts need HTTP, but drag & drop works from `file://` too).

## What's in the box

```
player/
  index.html           the player: markup only, links css/player.css + js/player.js — three views (catalog grid, preview, play)
  css/player.css        chrome styles (catalog grid, preview screen, top bar, welcome screen)
  js/player.js           host logic: catalog browsing/filtering, preview routing, driving sims
  js/usf-shim.js         the USF runtime, fetched as text and injected into each sim's iframe
  js/config.js           Umami + Supabase settings, and the hosts they're allowed on
  js/analytics.js        anonymous Umami events (eurekaTrack)
  js/benchmark.js        the opt-in "Compare your run" card
  manifest.json        generated catalog index (id, name, category, level, rounds, langs, case…)
  collections.json     curated collections of sims, written by hand; the build checks them and copies them into the manifest
  build_manifest.py    regenerates manifest.json from a folder of sim JSONs
  build_sitemap.py     regenerates ../sitemap.xml from manifest.json (one URL per sim and language)
  vendor/chart.umd.min.js   Chart.js 4.4.0 (MIT), inlined into each sim for charts
  vendor/marked.min.js      marked 9.1.6 (MIT), renders the case studies in the host page
  test/check_catalog.py     static check: JSON format, banned code, generated files up to date
  test/headless_replay.js   jsdom smoke test that auto-plays sims round by round
  test/telemetry_test.js    jsdom test of the analytics events and the opt-in comparison card
  test/seed_test.js         runs the Supabase migrations and seed in an in-memory Postgres
  test/sandbox_test.js      real-browser test that a hostile sim can't reach the network
jsons/                 the simulation catalog — one JSON per simulation
svgs/                  optional cover illustrations, matched by external id
cases/                 optional case studies, {externalid}.md — all rights reserved
```

## The simulation format

A simulation is one JSON object:

| Field | Type | Purpose |
|---|---|---|
| `externalid` | string | Stable unique id (e.g. `"015"`) |
| `name` | string | Display title |
| `description` | string | What you'll play and learn |
| `category` | string | `business`, `finance`, `education`, `sustainability`, … |
| `sector` | string | Optional. The industry the sim is set in (`healthcare`, `financial-services`, `retail`…), or `skills-training` / `cross-sector` when it is set in none |
| `level` | string | `basic` / `intermediate` / `advanced` |
| `max_periods` | int | Number of rounds |
| `view` | HTML | The simulation's UI (uses `data-i18n` keys for text) |
| `css` | CSS | Scoped styles for the view |
| `js` | JS | The simulation model: a class extending `USF.SimulationAdapter` |

The `js` payload registers itself on `DOMContentLoaded`:

```js
class MySimAdapter extends USF.SimulationAdapter {
    initialize(state)            { /* seed state.domainState */ }
    setupUI(uiManager)           { /* uiManager.bind(elementId, 'domainState.kpi', fmt) */ }
    validateDecisions(decisions) { /* read inputs; return false to block the round */ }
    calculateResults(state)      { /* advance the model; return results object */ }
    getTranslations()            { return { en: {...}, es: {...} }; }
    getChartConfig()             { /* {canvasId: Chart.js config} or null */ }
    getChartData(state)          { /* fresh labels/datasets per round */ }
    getHistoryTableConfig()      { /* columns for #usfHistoryTable */ }
    getHint(state, results)      { /* coaching string or null */ }
    getPerformanceSummary(hist)  { /* final verdict object */ }
}
document.addEventListener('DOMContentLoaded', function () {
    window.mySimulation = new USF.SimulationFramework();
    window.mySimulation.initialize(new MySimAdapter(), { maxPeriods: 5 });
});
```

The view must include a `#nextPeriodBtn` (submit round) and conventionally `#undoBtn`, `#currentDay`, `#maxPeriods`, and `#usfHistoryTable`. Translations use `data-i18n` / `data-i18n-placeholder` attributes.

The **USF runtime shim** (`js/usf-shim.js`) implements this contract: i18n with live language switching, data bindings, the round loop with undo, Chart.js charts, the history table, hints, notifications, and an end-of-game summary. `js/player.js` fetches it as text and inlines it into each sim's iframe — it never runs in the host page itself. Sims run inside a sandboxed iframe (`sandbox="allow-scripts"`, opaque origin) behind a Content Security Policy that blocks every load and connection, and talk to the player chrome only via `postMessage` — a community-contributed JSON can't touch your page or storage, and can't use the network (one known gap, WebRTC, is described in [`SECURITY.md`](../SECURITY.md#what-the-sandbox-guarantees)). It also means a sim can't use a remote image, font or script: everything has to be inside its JSON.

The shim follows the Express engine in Archimedes (`usf-engine.js`, `usf-adapter.js`, `usf-infrastructure.js`, `vc_i18n.js`; December 2026), which can't run here as it is: it saves through the server or `localStorage`, and the sandbox has neither. What it carries over:
- the base adapter's defaults, among them the written closing for a sim that has none (tier, rounds played, message, key takeaways, in the sim's language);
- `window.vcI18n`, the event bus and its events (`framework:initialized`, `period:submitted`, `period:undone`, `language:changed`, `simulation:complete`);
- `isRunComplete()`;
- the last round not counted past `maxPeriods`;
- the history table with its round column;
- the inputs locked at the end;
- the platform's labels in every language the catalog ships.

Where it differs, the reason is in the header of the file: nothing is saved, undo is always on, and a round whose model fails is not recorded.

## Player features

Catalog search (case- and accent-insensitive) and filters — **discipline**, **sector**, **theme**, **program**, **class time**, difficulty, rounds and **language** — cover thumbnails, random pick, round progress, on-demand hints from the sim's own coach logic, restart, fullscreen, and **session export** (downloads your decisions, per-round results, and final summary as JSON — handy for classroom debriefs).

The read-only **preview** runs the sim in its own sandboxed frame, so it opens in the page language with the opening briefing and KPIs filled in. A guard script swallows every click, key and focus before the sim sees it (the mouse wheel still scrolls), so nothing can be played there, and it pins the view to the top. Until the runtime shim has loaded, a static render of the `view` stands in, with designer defaults stripped (lists render blank; boxes and radios unticked; disabled mandatory items keep their state) so it never shows an option as if it had already been chosen.

Next to Play, **Request access for my class** links to Eureka's licensing page (`utm_medium=player`, `utm_content=sim-{id}`): classroom use is the licensed part.

### Languages

`build_manifest.py` reads each sim's `getTranslations()` and records the languages it ships as `langs` in `manifest.json`, so the catalog knows what's available before anything loads:

- **Filter** the catalog down to the sims you can teach in (`Any language` → `English` / `Spanish`).
- Each catalog row carries an `EN·ES` badge listing what that sim ships.
- A sim **starts in your language** — the player sets `<html lang>` on the sandboxed frame and the shim picks it up — instead of always opening in English.
- The per-sim buttons in the top bar switch a running sim live; the chrome follows, so the page never ends up half-translated.
- The choice persists (`eureka-lang`) and is reflected in the URL (`?lang=`), so a link you paste into a syllabus opens the way you left it.

A sim that doesn't ship the preferred language (only reachable via `?src=`) falls back to English and says so in a notice.

The JSON's `name` and `description` ship in one language each, whichever the author wrote in. The catalog entry in every language lives in the sim's `teaching` block instead (version 1.2, `title` and `summary`, each a map of language to text): a title, and a summary of who the player is, in which organization and what they decide. `build_manifest.py` records them as `names` and `descs`, and cards, the preview, the play bar and sorting by name use the page language, falling back to English. Search matches every language, so a query finds a sim whichever language the page is in, and a match in the description shows a snippet from the summary that matched.

A sim whose block has no `title` falls back to the older source for `names`: the translation of the i18n key on the view's first `<h1>`, the title the sim shows once it runs. A sim with no `summary` keeps `desc`, its own description cut to 200 characters.

### Case studies

A catalog sim can have a companion case, `cases/{externalid}.md`: the teaching case it is built on (protagonist, company, baseline numbers, what the player controls). `build_manifest.py` records it as `case` (relative path) and `caseLang` (the case's language, detected from its text: cases ship in one language) in `manifest.json`, and counts them in the top-level `cases` field.

- The preview screen shows **📄 Case study** next to Play, and the top bar shows **📄 Case** while playing. Catalog cards with a case carry a 📄 marker.
- When `caseLang` differs from the page language the button says so, e.g. *Caso (en inglés)*.
- The case opens in a reader dialog in the host page, rendered with `vendor/marked.min.js`. Raw HTML in the Markdown is shown as text, never rendered; links open in a new tab. Esc, the ✕ button or a click on the backdrop closes it.
- The reader states above every case that it is all rights reserved and not covered by the CC license.
- The catalogue header a case opens with — the fenced `Case Code: … Keywords: …` block, or the bold `**Case Code:** …` / `**Time required: …**` lines — is library bookkeeping, so the reader leaves it out and shows only the subtitle.
- The preview reads the teacher-facing fields from that header — `Level`, `Time required` (or `Tiempo de clase`), `Discipline(s)` — plus the numbered `## Learning Objectives`, and shows them under the hero, noting the case's language when it differs from the page's. Cases that have none of them show nothing. **Copy objectives** puts them on the clipboard as a numbered list under the sim's name, ready for a syllabus.
- `## Learning Objectives` and `## Appendix: Simulation Linkage` (round mapping, pre-read timing, debrief prompts) are written for the teacher, so the reader moves them out of the story into a closed **For the teacher** block at the end.

### Teaching facts

The filters and the preview's teaching facts come from two sources, the first that has a fact winning:

1. **The sim's `teaching` block** — an optional top-level key of the simulation JSON, written in the Express library (spec and JSON Schema in kudzu: `Express/Express_Teaching_Block_Spec_Oct2026.md`, `Express_Teaching_Block.schema.json`). It classifies the sim in the MECE case-method taxonomy (one primary Axis A sub-discipline such as `A12.3`, Axis B capabilities, audience, class minutes) and carries the learning objectives in every language the sim ships. The preview shows them in the page language, falling back to English per objective and saying so.
2. **The case header** (above), until a sim has a block.

### Sector

Discipline says what a sim teaches; `sector` says where it is set, for people who search by industry: a hospital group's training team, or a teacher on a hospitality program who needs a finance sim set in a hotel. It is a top-level key of the simulation JSON, one slug from a fixed vocabulary of seventeen, assigned in the Express library by reading each sim's description and case against a written rubric (kudzu: `Express/testing/sector_readings.csv` and `sector_readings_rubric.md`). `build_manifest.py` copies it into the manifest, and the Sector filter and the pill on each card read it from there.

Two values are not industries. `skills-training` is a sim that trains a skill or a method of the individual (business writing, a regression lab), where any company it names is only a backdrop. `cross-sector` is an organization of no particular industry, such as a diversified group. They are kept apart because nobody searching by sector is looking for the first.

The filter replaced the earlier Category one, whose six values mixed disciplines with sectors and put 59% of the catalog under "business". `category` is still in the JSON, and the landing page's counts still use it.

### Teaching facts in the manifest

`build_manifest.py` records four facts per sim for the catalog filters:

- `area` — the Axis A discipline (`A1`–`A12`): the top level of the block's `discipline.primary`, else the case code prefix mapped onto it (`STR`→`A7`, `FIN`→`A2`, `MKT`→`A4`, `OPS`→`A5`, `ORG`→`A8`, `ENT`→`A10`, `SUS`→`A11`, `RSK`→`A12`; approximate, RSK most of all). Every sim has one.
- `themes` — the block's Axis C cross-cutting themes (`C1`–`C10`: sustainability, digital and AI, innovation, crisis…), zero to three per sim. Optional in the block and absent from case headers, so only part of the catalog has them. They replace the player's earlier keyword-matched topics, which counted a sim as "marketing" for mentioning a market.
- `minutes` — the block's `duration.class_minutes`, else the case's class time.
- `programs` — `secondary`, `ug`, `master`, `exec`: the block's `audience` grouped, else the case's `Level` line.

Theme, program and class time are only known where a block or the case states them, and their dropdowns say how many sims that is. Cards show the class time next to the rounds. The build reports how many sims carry a block.

Cases are copied verbatim from the Express source library; they are not edited here.

## Analytics and benchmarking

Both live in the host page and only listen to messages the sim frame already sends, so no simulation JSON changes.
They're configured in `js/config.js` and are off on any host not listed in `hosts` (forks, mirrors, `localhost`). To
try them locally, run `localStorage.setItem('eureka-telemetry-dev', '1')` in the console and reload.

**Umami events** (`js/analytics.js`, cookieless, skipped under Do Not Track / Global Privacy Control). Page views
drop the query string. A sim loaded from a file or `?src=` is reported as `custom`.

| Event | Data |
| --- | --- |
| `sim_preview` | `sim`, `via` (`catalog`, `link`, `random`, `file`, `url`) |
| `sim_play` | `sim`, `lang`, `level` |
| `sim_round` | `sim`, `round`, `of` |
| `sim_finish` | `sim`, `lang`, `rounds`, `score` |
| `sim_restart` | `sim`, `from` (`bar` or `summary`), `round` |
| `sim_lang`, `hint`, `case_open`, `session_export` | `sim`, plus `to` / `from` |
| `access_click` | `sim`, `lang` — the **Request access for my class** button |
| `objectives_copy` | `sim` |
| `bench_shown`, `bench_submit`, `bench_decline` | `sim`, plus `level` and `cohort` on submit |

**Compare your run** (`js/benchmark.js`). When a catalog sim finishes, a card offers to compare the score. Only if
the player presses *Compare my run* does it call the Supabase function `submit_run()`, which stores the run and returns
percentiles for everyone, the player's level, and their class (with a lecturer's class code). Backend, security model,
and class codes: [`../supabase/README.md`](../supabase/README.md).

**The score.** The shim's `finished` message carries `score`: the first finite `overallScore`, then `score`, found in
the summary, `domainState.performance`, or the last round's results. A sim with none gets no comparison card.
`headless_replay.js` prints `score=` for each completed run and `NO-SCORE` when a finished sim has none.

**Tests.** From `player/test` (after `npm ci`):

```bash
node telemetry_test.js
node headless_replay.js --force --require-score --all
```

- `telemetry_test.js` loads the real player in jsdom with Umami and Supabase stubbed, so nothing is sent. It checks:
  - which events fire, with what data, and that a custom sim's name or URL never appears in them;
  - that nothing is sent until the player presses Compare, and exactly what is sent then;
  - every error answer from Supabase (unknown or wrong class code, rate limited, offline, server error);
  - that forks and `localhost` load and send nothing;
  - Do Not Track, a blocked Umami script, and the Spanish card.
- `--force` accepts any inputs, so every sim reaches its summary. `--require-score` fails a sim that finishes with no
  score field. A NaN score under `--force` is reported but not failed, because forced inputs can be ones the model
  rejects.

## Adding or updating simulations

1. Drop the new `{externalid}.json` into `jsons/` (and its case, if it has one, as `cases/{externalid}.md`).
2. Regenerate the catalog: `cd player && python build_manifest.py` — it reports any sim that ships fewer than two languages.
3. Regenerate the sitemap: `python build_sitemap.py` (still in `player/`, after the manifest) — see [Search engines](#search-engines).
4. Refresh the benchmark allowlist, from the repository root: `python supabase/gen_seed.py`, then apply `supabase/seed.sql` (see [`../supabase/README.md`](../supabase/README.md)).
5. Smoke-test: `cd player/test && npm ci && node headless_replay.js <id>` — it plays every round headlessly and reports runtime errors. Add `--lang es` for one language, or `--lang all` to replay each sim once per language it ships.
6. `python player/test/check_catalog.py` and `node player/test/seed_test.js` say whether steps 2 to 4 were done. CI runs both, with the full replay, on every push and pull request (`.github/workflows/quality-gate.yml`).

## Collections

A collection is a short, ordered list of simulations chosen by a person: somewhere to start in a catalog of hundreds. The catalog shows them as a strip above the grid while nothing is filtered; opening one lists its sims in the collection's own order, with every other filter still working inside it, and `?col=<id>` links to it.

They live in `player/collections.json`, the one catalog file here that is written by hand:

```json
[
  {
    "id": "start",
    "title": { "en": "Ten to start with", "es": "Diez para empezar" },
    "blurb": { "en": "…", "es": "…" },
    "sims": ["210", "182", "616"]
  }
]
```

- `id` — a lower-case slug; it is the `?col=` value, so changing it breaks links people have shared.
- `title`, `blurb` — language maps. `en` is required; a language that is missing falls back to English.
- `sims` — external ids as strings, in the order to show them.

`python build_manifest.py` checks the file and copies it into `manifest.json` as `collections`. It refuses to write the manifest when a collection names a sim the catalog doesn't have, lists one twice, or lacks an English title or blurb. That is deliberate: withdrawing a sim from `jsons/` fails the build until the collections that named it are edited.

## Search engines

Every simulation has its own address, `player/index.html?sim={externalid}&lang={en|es}`, and search engines see it as its own page:

- `player/index.html` has no static canonical. Its first script, `eurekaHead()`, writes the `canonical` and the `hreflang` alternates (en, es, x-default) for what the URL shows. A sim's canonical is its own URL with its language. The catalog's is the bare player URL, or the one with `?lang=` when the URL has it. `player.js` calls it again whenever the URL changes, and also sets the tab title and the meta description to the sim's own title and summary in the page language.
- `sitemap.xml` (repo root, named in `robots.txt`) lists the landing page, the catalog and every sim in both languages, each with the same alternates `eurekaHead()` writes. `lastmod` is the date of the last commit that touched the sim's JSON or its case, so rebuilding without content changes leaves the file unchanged.
- A case study opens inside its sim's page and has no URL of its own; the sim's URL covers it.

Rebuild it after `build_manifest.py` whenever sims are added, withdrawn or changed: `cd player && python build_sitemap.py`. If the URL scheme in `eurekaHead()` ever changes, change `build_sitemap.py` with it, or the two will disagree and search engines ignore the alternates.

## Hosting (GitHub Pages)

The player is served with **GitHub Pages** straight from this repository, at the custom domain `open.eurekasimulations.com` (the repo-root `CNAME` file). Everything is static and relative — no build step. Forks deploy the same way: keep `player/`, `jsons/`, and `svgs/` intact, remove/replace the `CNAME` file, enable Pages on your fork, and the player works from any path.

## Attribution

Created by [Eureka Simulations](https://www.eurekasimulations.com/) (Kudzu Partners S.L.). Chart.js and marked are © their contributors, MIT-licensed. If you remix or redistribute, keep the attribution and the CC BY-NC-SA 4.0 terms.
