# Astrography

Maps of 8,900 stars within 100 light-years of the Sun, in the browser.

![The 3D map of the stars within 20 light-years](screenshots/3d-map.webp)

- **3D map** – where the stars really are, with distance rings. Pointing at a star shows how far it is above or below their plane.
- **Sky map** – the whole sky unrolled, by right ascension and declination. It goes on past its left and right edges, so any part of the sky can be moved to the middle.
- **Sky globe** – the same sky on a ball, seen from outside.

You can search for a star by any of its names, open its card, and **look at everything from that star** instead of the Sun. The settings choose the distance range, spectral classes, colors and sizes, and add connections between neighbouring stars, crowded, empty and isolated space, the space around each star, seas and continents, interstellar gas clouds, constellations, and the planes of the galaxy, the ecliptic and the equator. All maps can lie on any of these three planes. A route shows the shortest way from star to star in jumps of a limited length. A slider lets the stars drift up to 50,000 years into the past or the future, and seas, cells and empires change with them.

**Presets** show ready-made maps with one click. Everything can be undone: settings, presets, a reset, and changes of empires. A map can be shared as a link or a file. One from elsewhere is only shown at first, so opening it never overwrites the own empires.

**The space around each star** can be shown like the countries of a political map, as a slice, or for a single star. **Star empires** join stars of your choice: the space of all of them becomes one territory with a name, a color and an emblem, which is one of the 88 constellations or a picture of your own.

**Seas and continents** show the landscape within 20 light-years. Almost all empty regions are connected and form one ocean, Oceanus Boötis, with seas behind straits. Most crowded ones form one continent with highlands and mountains, and there are a few islands. The 3D map shows them as solid bodies with their names written on them, together or only the land or the seas, and can cut them open at any height to look inside. Shallow water and coasts can fill the space in between. The average number of stars is the coastline: everywhere below it is water, everywhere above it is land. The sky maps show what lies in each direction, like an atlas. Dashed lines separate the parts of a sea or continent. All names on the maps are Latin, as on maps of the Moon: Mare Persei is the Sea of Perseus. A click on a place lights it up. The landscape came about by chance, but it will stay like this for tens of thousands of years.

![Seas and continents in the 3D map](screenshots/places.webp)

Every map can be saved as PNG or PDF. The 3D map can also be saved as an STL model, or as a kit for 3D printing: one numbered ball for each star system and the tubes between them.

![The sky map](screenshots/sky-map.webp)

## Run it

There is nothing to build. The page loads data files, so it needs a web server:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. GitHub Pages publishes the branch `Konstellation`.

## Check it

Needs Node.js 22 or later, and `npm ci` once.

| Command | What it does |
| --- | --- |
| `npm run lint` | Finds undefined names, unused code and similar mistakes. |
| `npm test` | Checks the files (imports, ids, unused modules), then runs the tests in `tests/` on the real data. |
| `npm run test:browser` | Uses the page in Chromium as a desktop and as a phone. Pictures and downloads go to `artifacts/browser-smoke/`. |
| `npm run presets:pictures` | Takes the pictures of the presets again, after a change of how the maps look. |
| `npm run vendor:check` | Compares the libraries in `vendor/` with the versions in `package.json`. |

`ASTROGRAPHY_BROWSERS=chromium,firefox,webkit npm run test:browser` tests other browsers too, after `npx playwright install`. `ASTROGRAPHY_TARGETS=desktop,cells` runs only some of its parts (`desktop`, `cells`, `files`, `phone`), so that they can run next to each other. GitHub runs all of this after every push.

On Windows PowerShell, write `npm.cmd` instead of `npm` if scripts are blocked.

## Data

| Files | Content |
| --- | --- |
| `data/stars_*.json` | The star catalogue, collected from [stellarcatalog.com](https://www.stellarcatalog.com). |
| `data/preprocessed/` | What the page loads. Made from the catalogue by `npm run data:preprocess`; never edit it by hand. |
| `data/motions.json` | How every star system moves, from [Gaia](https://www.cosmos.esa.int/gaia), Hipparcos and [Stellarium](https://stellarium.org). `scripts/findMotions.mjs` collects it. |
| `data/falseStars.json` | Entries of the catalogue that are not near the Sun, see below. |
| `data/places.json` | The seas and continents of today. Made from the catalogue by the same command. |
| `data/emblems.json` | The 88 constellations as emblems, with their licenses in `emblems.LICENSE.txt`. |
| `data/*_cloud*.json` | The stars behind which each interstellar cloud was found. |
| `constellation_*`, `stellar_class.json` | Boundaries, names and centers of the constellations; look of the spectral classes. |

After changing the catalogue or `src/data/starCorrections.js`, run `npm run data:preprocess`. The tests fail if you forget.

**Corrections.** The catalogue has mistakes, which `src/data/starCorrections.js` repairs. Each one says why. The most important ones:

- 72 stars just south of the celestial equator had lost their minus sign and were on the wrong side. Their Gaia numbers, which contain the position, prove it.
- A few stars had the position of another star, a wrong constellation or the names of another star. Procyon had the number of Canopus. Six objects were listed twice.
- 40 nameless entries are left out. Only the Gaia list of 2018 placed them near the Sun, and the one of 2022 does not.
- 530 more are left out because Gaia mixed up stars in crowded parts of the sky and gave them a wrong distance (`data/falseStars.json`). Nothing but Gaia knows them, their distance is very uncertain, and they hardly move, as only stars far away do. Without them, stars are spread evenly at every distance and in every direction. `scripts/findFalseStars.mjs` has the rule.
- Names are spelled in one way (`V401 Hydrae`, not `V401 Hydra`).

**What is missing.** The catalogue has only 71 stars between 95 and 100 light-years, where about 1,300 would be expected, so the page says that space looks emptier there than it is. About 4,700 stars have no known brightness. They are drawn like typical stars of their class, and their details do not claim a value.

**Unresolved.** The name of these entries does not fit their position, and nothing in the data says which one is wrong: `UPM J0231-5432 A/B` and `RX J0630.9-0011`.

## Code

| Folder | Content |
| --- | --- |
| `src/app/` | Start of the page, the maps, viewpoint, saved settings, export buttons. |
| `src/features/` | One folder for each thing on the maps: filters, connections, routes, density, isolation, places (seas and continents), territories (space around each star), empires, clouds, constellations, planes, labels, export. |
| `src/render/` | Drawing: projections, cameras, stars, lines, names, legend, what the card of a star says. |
| `src/ui/` | Settings, search, map buttons, the card of a star, and tips. |
| `src/data/` | Loading, checking and correcting the star data. |
| `src/shared/` | Helpers without a home of their own. |
| `vendor/`, `src/vendor/` | Three.js, jsPDF, JSZip, and the geometry library for 3D printing. |

Some things worth knowing:

- **One frame for everything.** `src/shared/celestialFrame.js` defines how sky directions become scene axes. It also knows the base plane: the equator, the galaxy or the ecliptic. Data has right ascension and declination, pictures and grids have longitude and latitude along that plane. The frame is right-handed, like space, so models and prints are not mirrored. All maps go through it.
- **Settings come from one list,** `src/features/filters/state/settings.js`: every panel, control, default value and word. `src/ui/sidebar/controls.js` builds each kind of control, so all of its members look and work the same: a switch in the title turns a layer on, joined buttons choose one of a few, a checkbox is a part of a layer, and an amount is a line with a slider. Controls without an effect are left out, and changing something of a layer switches it on.
- **The state of a map** is plain data: settings, hidden stars and empires (`src/app/mapState.js`). Undo (`history.js`), files and links (`sharedMap.js`) all use it, so whatever is added to the settings is part of them without any code of its own. The data of a link stands behind the `#` of the address, which browsers do not send to the server.
- **Few words.** Text is the last resort. A panel has at most one short sentence. Technical words are explained once, in `src/shared/terms.js`, and show it when they are pointed at (`src/ui/tips.js`). `tests/settings.test.mjs` checks their length and that none is missing.
- **A change of settings** runs `src/features/filters/pipeline/filterPipeline.js`: read the form, choose the stars, then `drawMaps.js` redraws only the layers whose signature changed.
- **The three maps are one map in three projections.** `src/app/mapView.js` is the only map class. What differs between them is one small file each in `src/render/projections/`: where stars and lines go, and which camera looks at them. How things look, such as the size of stars, the strength of text, and how both change with the zoom, the distance and the number of stars, is decided once in `src/render/mapStyle.js`.
- **Text is part of the maps.** `src/render/text/` draws names, distances and scales in the same scene as the stars: flat on the sky map, bent along the ground of the globe, and facing the viewer in the 3D map. Names have the color of their star. On the two sky maps (`skyLayout.js`) every text has a fixed place that depends only on the zoom, so moving the map never makes it jump or vanish, and zooming in only adds more. What would overlap is left out. In the 3D map (`spaceLayout.js`), where stars pass in front of each other, the names of nearer stars take precedence: a name is only missing when nearer text or a nearer star is in its way. How visible a name is depends only on the current view: it fades as nearer text comes close and returns as the gap opens, so nothing is left to change when the map stops.
- **Crowded, empty and isolated space** is measured with every star of the catalogue, also those outside the shown range or hidden by a setting. Places are left out when part of what surrounds them lies beyond 95 light-years, where the catalogue ends (`src/features/overlays/cellGrid.js`).
- **Other years.** Every star goes on in a straight line at its measured speed (`src/shared/starMotion.js`), which is right for tens of thousands of years. Stars of one system move as one. `projectStars()` brings every record to the shown year, so all else follows: cells, empires, routes, names and cards. Stars whose motion is unknown are left out, and the page says how many. Where only the motion across the sky was measured, as for most brown dwarfs, a star moves sideways, and its card says so.
- **Seas and continents** come from `src/features/places/findPlaces.js`: those up to 20 light-years around the Sun today from a file, and those of other distances, years and viewpoints from a worker beside the page. A landscape always has the same number of cells, like the pages of an atlas: up to 20 light-years they are one light-year wide, and wider beyond, so small things merge into larger ones. The more space a cell stands for, the smaller the differences between crowded and empty places are. The levels of sea and land come closer to the average by just that much (`getContrast()`), so there is as much of both at every distance. Beyond 92 light-years from the Sun stars are missing, so there the landscape ends. In other years the known stars stand for the lost ones, so that space is as full on average as it is today. It smooths the number of star systems around every point and corrects it for faint stars that are not known yet. Up to 20 light-years, space with less than 0.7 times the average density is water, with more than 1.35 times land. In between, a shelf of shallow water reaches up to the average, and coasts lie above it. What is connected is one body: an ocean, a continent or an island, the shelf and the coast. Shallows are called after the sea, and shores after the land, that is reached first from them. A direction on the sky maps is water if more than half of the space in it is below the average. All other places are volumes inside of a body: seas and highlands around its extremes, straits and isthmuses where it is narrow, deeps and mountains at the extremes themselves. Water is named after the constellation in its direction, land after its best-known star, a deep after the constellation of its loneliest point (`src/shared/latin.js` has the genitives). On the sky maps, `src/features/places/placeParts.js` decides where each part is seen: small splinters join what surrounds them, and every strait, deep or mountain is one area. Compared with random skies, the stars are spread just as chance would spread them, so these are places, not physical structures.
- **Names of seas and continents** run through the middle of what one sees of each place, bent along its shape and as large as it allows. The view is looked at in coarse fields to find the visible areas. The way through the middle of an area from end to end becomes a smooth line (`src/render/text/areaLines.js`), which is laid onto the ground or the skin of a body (`src/render/text/areaText.js`). A name stays there as long as it still fits what one sees. They are a background: names of stars are placed as if they were not there.
- **The space around a star** is every point that is closer to its system than to any other one, its Voronoi cell (`src/features/territories/`). A cell is cut out of a cube, one plane for each neighbor, so its borders are exact. All systems of the catalogue cut, also those that are not shown. The cells of single stars and of whole empires are *regions*, which all maps show alike: the 3D map from outside, as bodies or as a slice, and the sky maps as one sees them from within, the farthest ones on top. Neighbors never have the same color. The nearest systems choose theirs first, so nothing changes its color when more are shown.
- **Empires** are kept in the browser (`src/features/empires/`). Their emblems are lines, no pictures: they are laid onto a net of points on the ground, so they bend with it like the names. `data/emblems.json` has every constellation as a figure of stars and as a drawing. `scripts/buildEmblems.mjs` made it from [d3-celestial](https://github.com/ofrohn/d3-celestial) (BSD) and [Game Icons](https://game-icons.net) (CC BY 3.0), see `data/emblems.LICENSE.txt`.
- **Gas clouds** are drawn where the measurements allow them to be (`src/features/clouds/cloudModel.js`). The data files list stars whose light passed through each cloud (Redfield & Linsky 2008). This gives the direction, the thickness for an assumed density of 0.2 hydrogen atoms per cm³, and the edges, from stars nearby without that shadow. The distance is not known, apart from the nearest star behind a cloud. Each cloud is drawn as close as it can be, right behind those with a nearer star behind them.
- **The printing kit** is built in a background worker. `src/vendor/csg.js` cuts the holes and numbers.
