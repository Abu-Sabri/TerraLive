[README.md](https://github.com/user-attachments/files/35552855/README.md)
# TerraLive

**A live planetary data dashboard — every earthquake on Earth, weather and air quality for any city, and the International Space Station, streaming in real time.**

No frameworks · No build step · No API keys · ~6,700 lines of hand-written code

**Live site:**
- **GitHub Pages:** https://abu-sabri.github.io/TerraLive/
- **InfinityFree mirror:** https://terralive.site.je/

TerraLive is a five-page static website built entirely with plain HTML5, CSS3 and vanilla JavaScript. It streams three free public data feeds straight into the browser: the [USGS](https://earthquake.usgs.gov/) earthquake feed, the [Open-Meteo](https://open-meteo.com/) weather / air-quality / geocoding APIs, and the [WhereTheISS.at](https://wheretheiss.at/) tracker — no sign-up, no keys, no cost. The only runtime dependency is [Leaflet 1.9.4](https://leafletjs.com/) (loaded from CDN with Subresource Integrity) for the two interactive maps.

## The five pages

| Page | What it shows |
| :--- | :--- |
| **Home** (`index.html`) | Landing dashboard: dual UTC/local clock, three live-feed cards with animated counters, strongest-earthquake callout, terminal-style session log |
| **Earthquakes** (`earthquakes.html`) | Live USGS map with magnitude-scaled circles (radius = 4 + M × 2.4), clickable event readouts, filterable log (ALL / M2.5+ / M4.5+ / M5+), 24-hour seismic profile |
| **Weather** (`weather.html`) | Live city search, current conditions, wind dial, sun & moon times, US + European AQI with health advice, 24-hour chart, 7-day outlook |
| **ISS** (`iss.html`) | Live telemetry (position, altitude, velocity, solar status), tracking map with ground trail and ~2,250 km visibility footprint, camera-follow toggle |
| **About** (`about.html`) | Architecture, data flow, API directory and engineering notes — fully static, loads no data |

## Highlights

- **Truly live data** — earthquakes silently re-sync every 5 minutes, the ISS is polled every 5 seconds, weather refreshes on demand; status pills on every feed read `LIVE`
- **Real form handling** — the city search queries the Open-Meteo geocoding API as you type (220 ms debounce, race-guarded), re-ranks results locally, and falls back to an offline seed of 308 places — every major Bahraini town included
- **Zero dependencies to install** — no npm, no bundler; the pages are plain files served as-is
- **Graceful degradation** — every fetch failure flips a status pill, keeps the last reading on screen and retries on the next tick
- **Responsive** — three breakpoints (1020 / 880 / 640 px), verified down to a 390 px phone
- **Accessible** — skip links, ARIA labelling, `aria-current` navigation, live regions, `noscript` banner, and an ink palette tuned to clear WCAG AAA (7:1) contrast on every surface

## Live data sources

| API | Provides | Refresh | Key needed |
| :--- | :--- | :--- | :--- |
| [USGS Earthquake Hazards](https://earthquake.usgs.gov/) | All earthquakes of the past 24 h (GeoJSON) | every 5 min, silently | no |
| [Open-Meteo](https://open-meteo.com/) | Current weather, hourly, 7-day, air quality, geocoding | on demand | no |
| [WhereTheISS.at](https://wheretheiss.at/) | ISS position, altitude, velocity, visibility (satellite 25544) | every 5 s | no |

## Tech stack

- **HTML5** — semantic landmarks, ARIA labelling, skip links, `noscript` fallbacks
- **CSS3** — one shared stylesheet (`style.css`, 2,399 lines): the Night theme as CSS custom properties, all layouts and animations
- **JavaScript (ES2020)** — nine small script files; native `fetch()`, timers, geolocation, DOM rendering
- **Leaflet 1.9.4** over Google hybrid satellite tiles (the only external library)
- **Fonts:** Fraunces (display), Archivo (text), IBM Plex Mono (data) via Google Fonts

## Project structure

```text
TerraLive/
├── index.html            # Home — landing dashboard (268 lines)
├── earthquakes.html      # Live seismic map (215)
├── weather.html          # Weather & air quality (274)
├── iss.html              # ISS tracker (164)
├── about.html            # About — architecture notes (563)
├── style.css             # The single shared stylesheet (2,399)
├── cities-data.js        # Offline city seed: 308 places (345)
└── js/
    ├── app.js            # CONFIG endpoints, helpers, menu, bootstrap (379)
    ├── location.js       # IP location + permission-gated GPS (269)
    ├── cities.js         # Live city search + offline seed merge (189)
    ├── weather-lookup.js # Weather symbols, AQI categories, M-colours (204)
    └── pages/            # One module per data page
        ├── home.js       # Feed cards, clocks, session log (230)
        ├── seismic.js    # Map, filters, event log (306)
        ├── weather.js    # Report rendering, search form (648)
        └── orbital.js    # 5-second poll loop, trail & footprint (260)
```

All endpoints and tunables live in the `CONFIG` block at the top of `js/app.js`.

## Run it locally

Any static server works, e.g.:

```bash
git clone https://github.com/Abu-Sabri/TerraLive.git
cd TerraLive
python -m http.server 8000   # use python3 on some macOS/Linux setups
```

Then open http://localhost:8000.

Opening `index.html` directly from disk also works — the public APIs allow cross-origin requests — but serving over HTTP matches how the site is deployed.

## Deploy your own copy

Because the site is pure static files, you can deploy a fork on any free static host in about a minute:

- **GitHub Pages** — fork this repository, then go to **Settings → Pages → Deploy from a branch** and pick `main` / `(root)`. Your site will go live at `https://<your-username>.github.io/TerraLive/`.
- **InfinityFree** — upload the repository contents into your domain's `htdocs/` folder via the File Manager or an FTP client.
- **Netlify** — open [app.netlify.com/drop](https://app.netlify.com/drop) and drag the repository folder in.

## Data & attribution

- Earthquake data courtesy of the [U.S. Geological Survey](https://earthquake.usgs.gov/) (public domain)
- Weather, air-quality and geocoding data by [Open-Meteo](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))
- ISS telemetry by [WhereTheISS.at](https://wheretheiss.at/)
- Maps rendered with [Leaflet](https://leafletjs.com/); fonts served by [Google Fonts](https://fonts.google.com/)
