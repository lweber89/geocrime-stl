# dashboard/

The public website, the **St. Louis Crime Data Explorer**: a static, client-side map and charts (plain HTML, CSS, JavaScript and Leaflet).
It contains **no data**. It reads the feed in `../data/web` (see `../data/README.md`).

## Run it locally

    python -m geocrime_stl.utils.web_export     # build data/web from the master dataset (if needed)
    python scripts/serve.py                     # then open http://localhost:8000

## Files

| File | Purpose |
|---|---|
| `index.html`, `app.js` | The crime map: filters, map, table |
| `radius.js` | The distance choices for an address or pin (¼ to 1 mile in quarters), shared by the map and Charts; tested in `tests/js/radius.test.js` |
| `data.js` | Loads the feed and gives every page the same clean records (`window.CRIME`) |
| `when.js` | Turns a period (`when`) into months, labels and its comparison period; Year to date is compared with the same months of the previous year; tested in `tests/js/when.test.js` |
| `when-panel.js` | The "When" button and its panel (quick choices and a month grid), the same on every page (`window.WHENPANEL`) |
| `where.js` | The rules for the place filter: one ward or neighborhood at a time, an address or pin switches both off, the button's wording (`window.WHERE`) |
| `where-panel.js` | The "Where" button and its panel (ward buttons, a neighborhood search and list, the address or pin and its Clear button), the same on every page (`window.WHEREPANEL`) |
| `what.js` | The rules for the What filter: a list of ticked categories, the violent crime shortcut and firearm; groups for the tree; older `cat` and `hide` links (`window.WHAT`) |
| `what-panel.js` | The "What" button and its panel: a tree of groups (Persons, Property, Society, Arrest-only) with a tick box per category, Firearm and Violent crime, worked on as a draft until Show on map; the same on every page (`window.WHATPANEL`) |
| `filters.js` | The one list of filter names (Where, When, What) and the one way to read and write them in the page link (`window.FILTERS`); Hotspots uses it for its links to the other pages, and the Where, When and What panels will build on it (#38); tested in `tests/js/filters.test.js` |
| `style.css` | Base layout and styles, adapted from the crash-map project (see Credits) |
| `crime.css` | Colours (offense-type palette) and the few crime-specific rules |
| `favicon.svg` | Site icon: a white shield with a star on royal blue. The docs site uses a copy at `docs/assets/favicon.svg`; if you change this file, copy it there too (the deploy checks they match) |

## Tests

`node --test tests/js/*.test.js` runs the unit tests and a **smoke test of the map page** (`tests/js/smoke.test.js`). The smoke test runs the real `radius.js`, `geocode.js`, `data.js` and `app.js` against a stand-in page, a stand-in Leaflet and a small fake feed, and walks through address search, the distance slider, pin drag, drop-a-pin and clear. It catches scripts that throw (for example after a variable is removed), which `node --check` cannot. It is not a real browser, so it cannot catch layout problems. If you change the page's element ids or how `app.js` builds the map, update the stand-ins in that file. GitHub runs the same command on every pull request (`.github/workflows/tests.yml`).

## Publishing and monthly updates

The site is published with GitHub Pages from `.github/workflows/docs.yml`: the package docs at the root and this
dashboard at `/dashboard/`, with its data feed rebuilt from the master dataset (`data/processed/*.parquet`) at deploy time.
`data/web/` is therefore not committed.

`.github/workflows/monthly-update.yml` adds each new month. It runs daily from the 5th to the 12th, stops quietly
if the police have not posted last month yet, commits the updated master parquet to `main` and redeploys. If the month never arrives by the 12th the run fails, so GitHub emails the repository owner.
It can also be started by hand from the Actions tab.

## Credits

This site started from a crash-map dashboard by Reddit user **u/autosoap**, who gave permission
to reuse and adapt it. The layout and base stylesheet come from that project.
Crime-mapping practices we adopt are informed by the open work of Grant Drawve
([geographyofcrime.com](https://geographyofcrime.com)).

## Pages

`index.html` (map), `charts.html` and `methodology.html`, plus `hotspots.html` (hexagons and rankings), which is **paused** (see below). Offense category, firearm and period are shared between pages through the page link. The list of masked (location-withheld) offense categories lives in `src/geocrime_stl/utils/web_export.py`.

## Hotspots (paused)

`hotspots.html`, `hotspots.js` and `hotspots-core.js` (and their tests) are kept in the repo but the page is **paused**: nothing links to it, it carries `noindex` and a note saying so, and it is gone from the docs, the Methodology page and the bug and data issue forms. It was paused on 2026-12-14 because each change to the map (pin, report, legend, colors) had to be repeated for a third page. Bring it back when Charts has the ward and neighborhood rankings (#94), the pin question is settled (#98) and the new colors include a scale for the hexagons.

To bring it back: put `<a href="hotspots.html" data-nav="hotspots">Hotspots</a>` back in the `pagenav` of `index.html` and `charts.html` (the map's and Charts' link code in `app.js` and `charts.js` still runs when that link exists) and `<a href="hotspots.html">Hotspots</a>` in `methodology.html`; remove the `noindex` and the `pausenote` from `hotspots.html`; restore the texts below; add Hotspots back to the page lists in `bug.yml` and `data.yml`.

Texts taken out while it is paused:
- Methodology, "How the numbers are made": *Hexagons. The Hotspots map covers the city in hexagons about 250 meters across. Each offense is counted in the hexagon it falls in. Hexagons with fewer than 5 offenses are left blank, so single events do not look like patterns. They are counts, not rates.* Also "Wards, neighborhoods and hexagons are shaded in five groups", "ward, neighborhood and hexagon number", "no place in the Blocks list", "Hexagon and block counts are raw counts ...", and "Hexagons and ranked lists show where offenses are reported, not why ...".
- About page: *Hotspots. Where offenses cluster. Hexagonal cells (250 m across) show density, with rankings by neighborhood, ward and street block, and a comparison with the previous equal-length period.* and "the Charts and Hotspots pages carry the same filters".
- README and docs index: "a free map, charts and hotspots" and "trend charts, and hotspots".

## Ideas for later

- Flag missing times in the pipeline instead of filling midnight.
- A seasonal version of the day/night boundaries in the time-of-day chart.
