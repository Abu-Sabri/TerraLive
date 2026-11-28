/* =====================================================================
   TERRALIVE — live planetary data · app.js
   The shared foundation, loaded FIRST on every page: the CONFIG block
   (every endpoint & tunable in one place), the utility helpers, the
   small astronomy routines, the safe Storage wrapper, the Night
   palette for script-painted artwork, the mobile menu — and, at the
   very end, the page bootstrap that starts the location flow and runs
   the current page's module (registered in TERRALIVE_PAGES by each
   js/pages/*.js file).

   The other shared files, in load order after this one:
     js/location.js        — instant IP fix + the browser's native GPS prompt
     js/cities.js          — city search (live GeoNames API + offline seed)
     js/weather-lookup.js  — weather codes, symbols, AQI & magnitude colours
   Everything shares one global scope as classic <script> tags, so no
   imports are needed and file:// pages keep working. The About page
   is fully static and loads only this file.
===================================================================== */

/* =====================================================================
   1. CONFIG — all endpoints & tunables in one place
===================================================================== */
const CONFIG = {
  // SEISMIC — USGS public feeds (GeoJSON, last 24 hours).
  USGS_FEED_URL:
    "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson",
  USGS_HOME_URL:   // lighter M2.5+ feed so the landing page stays fast
    "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson",
  QUAKE_REFRESH_MS: 5 * 60 * 1000,   // silent re-sync every 5 minutes

  // WEATHER — Open-Meteo (free, no API key). The last-resort city list
  // the picker falls back on when neither the API nor the bundled
  // seed is available (see js/cities.js).
  DEFAULT_CITIES: [
    { name: "Manama, Bahrain",  latitude:  26.2230, longitude:  50.4912 },
    { name: "London, UK",       latitude:  51.5074, longitude:  -0.1278 },
    { name: "New York, USA",    latitude:  40.7128, longitude: -74.0060 },
    { name: "Tokyo, Japan",     latitude:  35.6762, longitude: 139.6503 },
    { name: "Dubai, UAE",       latitude:  25.2048, longitude:  55.2708 },
    { name: "Sydney, Australia",latitude: -33.8688, longitude: 151.2093 },
    { name: "São Paulo, Brazil",latitude: -23.5505, longitude: -46.6333 },
    { name: "Cairo, Egypt",     latitude:  30.0444, longitude:  31.2357 },
    { name: "Mumbai, India",    latitude:  19.0760, longitude:  72.8777 },
    { name: "Berlin, Germany",  latitude:  52.5200, longitude:  13.4050 },
  ],
  DEFAULT_CITY_INDEX: 0,            // Manama — the site's home station

  // CITY SEARCH — Open-Meteo's geocoding endpoint serves the GeoNames
  // database behind a keyless, CORS-open URL, so the picker can search
  // every named place on Earth without shipping a megabyte of data.
  GEOCODE_MIN_CHARS: 2,             // remote search starts at 2 letters
  GEOCODE_DEBOUNCE_MS: 220,         // keystroke settle time
  GEOCODE_FETCH_COUNT: 25,          // candidates pulled before re-ranking
  GEOCODE_SHOW_COUNT: 10,           // how many survive the re-rank
  buildGeocodingUrl: (q, count) =>
    "https://geocoding-api.open-meteo.com/v1/search?name=" +
    encodeURIComponent(q) + "&count=" + count + "&language=en&format=json",

  // Precise GPS coordinates -> a human place name. BigDataCloud's
  // client endpoint is keyless and CORS-open; if it fails we fall
  // back to printing the coordinates themselves.
  buildReverseGeocodeUrl: (lat, lon) =>
    "https://api.bigdatacloud.net/data/reverse-geocode-client" +
    "?latitude=" + lat + "&longitude=" + lon + "&localityLanguage=en",

  // LOCATION — no popup of our own: the browser's NATIVE allow/deny
  // prompt is the only dialog, and an instant IP fix covers denial.
  LOCATION_MAX_AGE_MS: 6 * 60 * 60 * 1000,   // cached-fix lifetime
  LOCATION_GPS_TIMEOUT_MS: 15000,            // slow "Allow" clicks still land
  LOCATION_FIRST_FIX_MS: 900,                // first-paint wait budget

  // Forecast + air-quality URLs for a given {name, latitude, longitude}.
  buildWeatherUrl: (city) =>
    "https://api.open-meteo.com/v1/forecast" +
    "?latitude=" + city.latitude + "&longitude=" + city.longitude +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day," +
    "precipitation,weather_code,cloud_cover,pressure_msl,uv_index," +
    "wind_speed_10m,wind_direction_10m,wind_gusts_10m" +
    "&hourly=temperature_2m,is_day" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset," +
    "precipitation_probability_max,uv_index_max,wind_speed_10m_max," +
    "wind_direction_10m_dominant" +
    "&forecast_days=7&timezone=auto",

  buildAirQualityUrl: (city) =>
    "https://air-quality-api.open-meteo.com/v1/air-quality" +
    "?latitude=" + city.latitude + "&longitude=" + city.longitude +
    "&current=european_aqi,us_aqi,pm10,pm2_5,carbon_monoxide," +
    "nitrogen_dioxide,sulphur_dioxide,ozone&timezone=auto",

  // ORBITAL — "Where the ISS at?" (25544 = the ISS's NORAD catalogue ID).
  ISS_URL: "https://api.wheretheiss.at/v1/satellites/25544",
  ISS_POLL_MS: 5000,   // spec: one new fix every 5 seconds

  // BASEMAP — Google hybrid satellite tiles (imagery + place names).
  TILES_URL: "https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}",
  TILES_ATTRIBUTION: "Imagery © Google",
};

/* =====================================================================
   2. HELPERS
===================================================================== */

/* Fetch a URL and parse it as JSON, throwing on HTTP errors so the
   caller's catch block can show the offline state. */
async function fetchJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("HTTP " + response.status + " from " + url);
  return await response.json();
}

/* Make any API string safe to inject into innerHTML. */
function escapeHTML(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/* Update a status pill: setPill(el, "online" | "syncing" | "error", text) */
function setPill(pillEl, state, text) {
  if (!pillEl) return;
  pillEl.classList.remove("syncing", "online", "error");
  pillEl.classList.add(state);
  const label = pillEl.querySelector(".status-text");
  if (label && text) label.textContent = text;
}

/* Current UTC time as "HH:MM:SS" — clocks and log lines. */
function nowUTC() {
  return new Date().toUTCString().slice(17, 25);
}

/* "3 min ago" style relative time from epoch milliseconds. */
function timeAgo(epochMs) {
  const seconds = Math.floor((Date.now() - epochMs) / 1000);
  if (seconds < 60) return seconds + "s ago";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + " min ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + "h " + (minutes % 60) + "m ago";
  return Math.floor(hours / 24) + "d ago";
}

/* Wind direction in degrees -> 16-point compass label ("NW", "SSE"…). */
function compassDirection(degrees) {
  const points = ["N","NNE","NE","ENE","E","ESE","SE","SSE",
                  "S","SSW","SW","WSW","W","WNW","NW","NNW"];
  return points[Math.round(((degrees % 360) / 22.5)) % 16];
}

/* 41.83 -> "41.83° N"  /  -133.38 -> "133.38° W"
   (The non-breaking space keeps "20.25° E" from wrapping mid-stat.) */
function formatLatLon(value, isLatitude) {
  const hemisphere = isLatitude
    ? (value >= 0 ? "N" : "S")
    : (value >= 0 ? "E" : "W");
  return Math.abs(value).toFixed(2) + "°\u00A0" + hemisphere;
}

/* ---------------------------------------------------------------------
   countUp(el, target, opts) — animate a number from 0 to `target`.
   requestAnimationFrame keeps it smooth (and paused in background
   tabs); easeOutCubic starts fast and lands softly. Runs ONCE per
   element — later refreshes update the text instantly.
--------------------------------------------------------------------- */
function countUp(el, target, opts) {
  if (!el) return;
  opts = opts || {};
  const duration  = opts.duration || 900;
  const decimals  = opts.decimals || 0;
  const prefix    = opts.prefix   || "";
  const suffix    = opts.suffix   || "";
  const useLocale = !!opts.useLocale;

  function fmt(value) {
    return useLocale
      ? value.toLocaleString("en-US", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals })
      : value.toFixed(decimals);
  }

  if (typeof target !== "number" || !isFinite(target)) {
    el.textContent = String(target);
    return;
  }
  if (el.dataset.countUpDone === "1") {          // already animated once
    el.textContent = prefix + fmt(target) + suffix;
    return;
  }
  el.dataset.countUpDone = "1";

  const startedAt = performance.now();
  function frame(now) {
    const t = Math.min(1, (now - startedAt) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = prefix + fmt(target * eased) + suffix;
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/* =====================================================================
   2b. ASTRONOMY & GEOMETRY — moon phase, day length, distances
   ---------------------------------------------------------------------
   Small, self-contained routines shared by the weather page (and the
   orbital page's range readout). No lookup tables, no libraries —
   just enough precision to read at a glance.
===================================================================== */

/* Great-circle distance between two points, in kilometres. */
function greatCircleKm(aLat, aLon, bLat, bLon) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLon = (bLon - aLon) * rad;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(aLat * rad) * Math.cos(bLat * rad) *
            Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/* Moon phase for a date — name, illumination % and position in the
   ~29.53-day synodic cycle. Pure arithmetic, no tables. */
function moonPhase(date) {
  const SYNODIC = 29.530588853;
  const EPOCH = Date.UTC(2000, 0, 6, 18, 14);   // a known new moon
  const age = (((date.getTime() - EPOCH) / 86400000) % SYNODIC + SYNODIC) % SYNODIC;
  const frac = age / SYNODIC;
  const illum = Math.round((1 - Math.cos(2 * Math.PI * frac)) / 2 * 100);
  let name;
  if (age < 1.0 || age > 28.53)       name = "New moon";
  else if (age < 6.38)                name = "Waxing crescent";
  else if (age < 8.38)                name = "First quarter";
  else if (age < 13.77)               name = "Waxing gibbous";
  else if (age < 15.77)               name = "Full moon";
  else if (age < 21.15)               name = "Waning gibbous";
  else if (age < 23.15)               name = "Last quarter";
  else                                name = "Waning crescent";
  return { name, illum, frac };
}

/* "12h 21m" — the length of a day, from sunrise to sunset. */
function dayLengthHM(sunriseIso, sunsetIso) {
  const ms = new Date(sunsetIso) - new Date(sunriseIso);
  if (!isFinite(ms) || ms <= 0) return "—";
  const mins = Math.round(ms / 60000);
  return Math.floor(mins / 60) + "h " + (mins % 60) + "m";
}

/* Local "HH:MM" from an ISO string that is already city-local. */
function hhmm(iso) {
  return iso ? iso.slice(11, 16) : "—";
}

/* ---------------------------------------------------------------------
   Storage — a tiny safe wrapper around localStorage. Some browsers /
   privacy modes block storage access, which would throw and kill the
   whole script; we silently fall back to an in-memory object instead.
--------------------------------------------------------------------- */
const Storage = (() => {
  const mem = {};
  let canUse = false;
  try {
    const probe = "__terralive_probe__";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    canUse = true;
  } catch (err) {
    canUse = false;
  }
  return {
    get(key) {
      if (canUse) {
        try { return localStorage.getItem(key); } catch (err) { /* ignore */ }
      }
      return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null;
    },
    set(key, value) {
      if (canUse) {
        try { localStorage.setItem(key, value); return; } catch (err) {}
      }
      mem[key] = value;
    },
  };
})();

/* =====================================================================
   3. PALETTE — the JavaScript side of the single Night theme
   ---------------------------------------------------------------------
   Colours for artwork painted straight from script (quake circles,
   AQI categories, the ISS trail), mirroring the CSS tokens in
   style.css (inline styles cannot read CSS variables).
===================================================================== */
const NIGHT_PALETTE = {
  iss: "#D9A445",
  mag: [
    { min: 5, color: "#E06550" },
    { min: 4, color: "#DE9434" },
    { min: 3, color: "#C9B04A" },
    { min: 2, color: "#58AE7D" },
    { min: 0, color: "#6FA3C8" },
  ],
  aqi: {
    /* Brightened a step so every category also reads clearly as TEXT
       (the label under the big number) — the same colours paint the
       scale segments and pollutant bars. */
    good: "#66BE8A", moderate: "#C9B04A", sensitive: "#DE9434",
    unhealthy: "#E8826D", very: "#B493E0", hazardous: "#F58A7D",
  },
};

/* Single source of truth for every script-painted colour. */
function activePalette() {
  return NIGHT_PALETTE;
}

/* =====================================================================
   4. COMMON — the mobile hamburger menu (runs on every page)
===================================================================== */
function initCommon() {
  const toggle = document.getElementById("nav-toggle");
  const menu = document.getElementById("nav-menu");

  if (toggle && menu) {
    // classList.toggle returns true when the class was ADDED, so we can
    // sync the button's accessible "expanded" state in one line.
    toggle.addEventListener("click", () => {
      const open = menu.classList.toggle("open");
      toggle.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", String(open));
    });
    // After choosing a page on a phone, collapse the menu again.
    menu.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        menu.classList.remove("open");
        toggle.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  console.log(
    "%c TERRALIVE %c live planetary data online ",
    "background:#D9A445;color:#15181D;font-weight:bold",
    "background:#1C2128;color:#8B877D"
  );
}

/* =====================================================================
   5. BOOTSTRAP — runs once, on every page
   ---------------------------------------------------------------------
   Start the shared machinery (menu + location flow), then run the
   current page's module. <body data-page="…"> decides which module
   that is; each js/pages/*.js file registers its init function in
   TERRALIVE_PAGES. This listener is registered when app.js parses
   (first script on the page) but only fires at DOMContentLoaded —
   by then every later file has parsed and registered, so the page
   module is always found.
===================================================================== */
document.addEventListener("DOMContentLoaded", () => {
  initCommon();        // hamburger menu — every page

  // The location flow lives in js/location.js, which the four data
  // pages load. The static About page loads only app.js, so the call
  // is guarded: if the helper is not on the page, there is nothing
  // to start (and no location prompt can ever appear there).
  if (typeof initLocationFlow === "function") initLocationFlow();

  const page = document.body.dataset.page;
  const init = (window.TERRALIVE_PAGES || {})[page];
  if (typeof init === "function") {
    init();            // data pages: home / seismic / orbital / weather
  } else {
    // Static pages (About) deliberately register no module.
    console.log("[TerraLive] Static page — no module for data-page:", page);
  }
});
