/* =====================================================================
   TERRALIVE — live planetary data · cities
   ---------------------------------------------------------------------
   City search, in two tiers:

     ONLINE   searchCitiesRemote(q) — Open-Meteo's geocoding endpoint,
              the GeoNames gazetteer behind a keyless, CORS-open URL.
              Queried as you type (debounced, race-guarded) and
              re-ranked client-side, so every named place on Earth is
              one keystroke away — and not a single byte of it ships
              with the site.
     OFFLINE  CITY_DB over the bundled cities-data.js seed (a plain
              <script> tag, so it works even on double-clicked
              file:// pages), with the hard-coded DEFAULT_CITIES
              behind it as a last resort.

   Loaded after js/app.js and js/location.js (it reads USER_LOCATION
   for the visitor's country when re-ranking).
===================================================================== */

/* The adapter the picker reads. It starts on the hard-coded defaults
   (so every page paints immediately) and is upgraded to the bundled
   seed at parse time — the seed's <script> tag loads just before this
   file, so it is already parsed: no fetch, no delay, file://-safe. */
const CITY_DB = {
  list: [],
  count: 0,
  homeIndex: 0,
  source: "built-in defaults",

  get(i) {
    const c = this.list[i] || { name: "—", latitude: 0, longitude: 0 };
    return { name: c.name, latitude: c.latitude, longitude: c.longitude };
  },

  /* Query the seed list. Returns { ids, total }:
       ids   — at most `max` indices, best-first (begins-with ranks
               above contains, accents folded so typing "salmabad"
               still finds a seed entry spelled "Salmābād")         */
  search(q, max) {
    q = foldPlace(q || "");
    const startsWith = [], contains = [];
    const list = this.list;
    if (!q) {
      for (let i = 0; i < list.length && i < max; i++) startsWith.push(i);
      return { ids: startsWith, total: list.length };
    }
    for (let i = 0; i < list.length; i++) {
      if (startsWith.length >= max) break;            // enough top hits
      const name = foldPlace(list[i].name);
      if (name.startsWith(q)) startsWith.push(i);
      else if (name.includes(q) && contains.length < max) contains.push(i);
    }
    return {
      ids: startsWith.concat(contains).slice(0, max),
      total: startsWith.length + contains.length,
    };
  },
};

/* Point CITY_DB at a plain object list. */
function citiesFromObjects(list, source) {
  CITY_DB.list = list;
  CITY_DB.count = list.length;
  CITY_DB.source = source;
  let home = list.findIndex(
    (c) => c.name === CONFIG.DEFAULT_CITIES[CONFIG.DEFAULT_CITY_INDEX].name);
  if (home === -1) {
    // Tolerant fallback: the list may spell the home station differently.
    home = list.findIndex((c) => c.name.toLowerCase().startsWith("manama"));
  }
  CITY_DB.homeIndex = home === -1 ? 0 : home;
}

/* Boot on the hard-coded defaults, then upgrade to the bundled seed
   (cities-data.js sets window.TERRALIVE_CITIES as it parses, just
   before this file). Rows that make no sense are dropped quietly. */
citiesFromObjects(CONFIG.DEFAULT_CITIES.map((c) => ({
  name: c.name, latitude: c.latitude, longitude: c.longitude,
})), "built-in defaults");

(function bootSeedCities() {
  if (Array.isArray(window.TERRALIVE_CITIES)) {
    const list = [];
    for (const c of window.TERRALIVE_CITIES) {
      if (!c || typeof c.name !== "string" || !c.name.trim()) continue;
      if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) continue;
      list.push({ name: c.name.trim(), latitude: c.latitude,
                  longitude: c.longitude });
    }
    if (list.length) {
      citiesFromObjects(list, "cities-data.js · bundled seed");
      window.TERRALIVE_CITY_INFO =
        { source: CITY_DB.source, count: CITY_DB.count };
    }
  }
})();

/* Fold a string for comparison: lowercase, accents stripped, spaces
   and punctuation squeezed — "Salmābād" and "salmabad" become twins. */
function foldPlace(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[''.-]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/* ---- Remote search — GeoNames via Open-Meteo ----------------------
   Debounced by the caller and race-guarded here: every call bumps the
   sequence number, and a late answer for an older query is discarded.
   Returns an array of {name, latitude, longitude} (possibly empty),
   or null when the API could not be reached — the caller's cue to
   fall back to the bundled seed.

   RANKING — the API's own order favours big populated places, so
   small towns can drown (typing "Barbar" put Barbara, Italy above
   Bārbār, Bahrain). We therefore pull GEOCODE_FETCH_COUNT candidates
   and re-rank them ourselves:
     · an exact name match (accents folded: "Salmābād" = "salmabad")
       beats a prefix match, which beats a mere contains;
     · places in the visitor's OWN country float to the top — the IP
       or GPS fix knows where you are, so local villages win;
     · population still matters, but only as a tiebreaker within the
       match tiers (log-scaled so a metropolis cannot bury a village
       that matches the query better).
   The best GEOCODE_SHOW_COUNT entries survive. */
let geocodeSeq = 0;

async function searchCitiesRemote(query) {
  const q = (query || "").trim();
  if (q.length < CONFIG.GEOCODE_MIN_CHARS) return null;
  const seq = ++geocodeSeq;
  try {
    const data = await fetchJSON(
      CONFIG.buildGeocodingUrl(q, CONFIG.GEOCODE_FETCH_COUNT));
    if (seq !== geocodeSeq) return null;        // a newer keystroke won

    const qFold = foldPlace(q);
    const userCC = (USER_LOCATION && USER_LOCATION.countryCode) || "";

    const scored = [];
    for (const r of (data.results || [])) {
      if (!r || !isFinite(r.latitude) || !isFinite(r.longitude)) continue;
      const name = (r.name || "").trim();
      if (!name) continue;
      /* "Manaus, Amazonas, Brazil" — collapse repeated parts (the API
         loves returning admin1 === name for city-states). */
      const parts = [name];
      if (r.admin1 && r.admin1 !== name &&
          (!r.country || r.admin1 !== r.country)) parts.push(r.admin1);
      if (r.country && r.country !== name) parts.push(r.country);

      /* --- the score, best-first --- */
      const nameFold = foldPlace(name);
      let score = 0;
      if (nameFold === qFold)                 score += 1000;  // exact
      else if (nameFold.startsWith(qFold))    score += 500;   // prefix
      else if (nameFold.includes(qFold))      score += 100;   // contains
      else if (foldPlace(parts.join(" ")).includes(qFold))
        score += 60;                                             // region hit
      // Population as a gentle tiebreaker (log scale, capped).
      const pop = Number(r.population) || 0;
      score += Math.min(150, Math.log10(pop + 1) * 40);
      // The visitor's own country floats to the top of every tier.
      const rCC = (r.country_code || "").toUpperCase();
      if (userCC && rCC && rCC === userCC) score += 800;

      scored.push({
        score: score,
        entry: {
          name: parts.join(", "),
          latitude: r.latitude, longitude: r.longitude,
        },
      });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, CONFIG.GEOCODE_SHOW_COUNT)
                  .map((s) => s.entry);
  } catch (err) {
    if (seq === geocodeSeq) {
      console.warn("[TerraLive] Geocoding search failed:", err);
    }
    return null;
  }
}
