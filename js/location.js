/* =====================================================================
   TERRALIVE — live planetary data · location
   Instant keyless IP fix + the browser's own
   native GPS prompt. No popup of ours anywhere. Loaded as a classic
   <script> after js/app.js — everything shares one global scope, so
   no imports are needed and file:// pages keep working.
===================================================================== */

/* =====================================================================
   5. LOCATION — instant IP fix + the browser's own native GPS prompt
   ---------------------------------------------------------------------
   There is no "Where are you?" popup of ours anywhere. The browser's
   NATIVE allow/deny prompt is the only dialog a visitor ever sees —
   and it can appear AT MOST ONCE, ever:

     1. A cached fix younger than LOCATION_MAX_AGE_MS is applied at
        once, then quietly re-verified in the background.
     2. Otherwise an IP lookup runs immediately — city-level, keyless,
        permission-free. This is what lets the weather page land on
        the visitor's own city moments after it opens.
     3. In parallel the PERMISSIONS API is asked first. "granted" ->
        a silent GPS fix (no prompt); "denied" -> GPS is skipped
        entirely; "prompt" (never answered) -> the native dialog is
        shown exactly ONCE, then a stored flag means we never show it
        again. Browsers forget geolocation answers on local file://
        previews, which used to re-pop the dialog on every page load
        when running the site locally — the flag ends that: after one
        ask, the IP fix quietly covers every later visit.
===================================================================== */
const LOCATION_KEY = "terralive.location.v2";   // v2 adds savedAt
const LOCATION_ASKED_KEY = "terralive.location.asked";  // "1" from the
//   moment the native prompt has been shown once — browsers forget
//   geolocation answers on file:// pages, so without this flag the
//   popup would return on every page load when running locally.

let USER_LOCATION = null;

/* Each page module overrides this to react its own way (seismic: fly
   the map, home + weather: local weather, orbital: you-pin). */
function onUserLocationResolved(loc) {
  console.log("[TerraLive] User location:", loc);
}

/* The "first fix" promise — settles as soon as the initial (cached or
   IP) location is known, or with null when nothing worked. Page
   modules race it against a short timeout so a slow lookup never
   blocks the first paint. */
let resolveFirstFix = null;
const LOCATION_FIRST_FIX = new Promise((res) => { resolveFirstFix = res; });

function whenLocationReady(timeoutMs) {
  return Promise.race([
    LOCATION_FIRST_FIX,
    new Promise((res) => setTimeout(() => res(null), timeoutMs)),
  ]);
}

function saveLocation(loc) {
  loc.savedAt = Date.now();
  Storage.set(LOCATION_KEY, JSON.stringify(loc));
}

function loadCachedLocation() {
  try {
    const raw = Storage.get(LOCATION_KEY);
    if (!raw) return null;
    const loc = JSON.parse(raw);
    if (loc && typeof loc.lat === "number" && typeof loc.lon === "number" &&
        Number.isFinite(loc.savedAt) &&
        Date.now() - loc.savedAt < CONFIG.LOCATION_MAX_AGE_MS) {
      return loc;
    }
  } catch (err) { /* corrupted entry — treat as "no saved location" */ }
  return null;
}

/* "Hong Kong, Hong Kong" helps nobody — collapse the repeats. */
function describePlace(city, country) {
  city = (city || "").trim();
  country = (country || "").trim();
  if (city && country && city.toLowerCase() !== country.toLowerCase())
    return city + ", " + country;
  return city || country || "your position";
}

/* Apply a fix unless it is the same source at virtually the same
   spot, or an IP fix trying to overwrite a precise GPS one. */
function applyLocation(loc) {
  if (!loc || typeof loc.lat !== "number" || !isFinite(loc.lat) ||
      typeof loc.lon !== "number" || !isFinite(loc.lon)) return;
  if (USER_LOCATION && USER_LOCATION.source === "GPS" && loc.source !== "GPS")
    return;                                    // never downgrade precision
  if (USER_LOCATION && USER_LOCATION.source === loc.source &&
      Math.abs(USER_LOCATION.lat - loc.lat) < 0.05 &&
      Math.abs(USER_LOCATION.lon - loc.lon) < 0.05) return;
  USER_LOCATION = loc;
  saveLocation(loc);
  onUserLocationResolved(loc);
}

/* IP-based geolocation. THREE services are tried in turn so an outage
   or rate limit at one still gets us an answer. They spell their
   fields differently (geojs sends coordinates as strings, ipapi calls
   the country field country_name), so each entry knows its own.
   The ISO country code ("BH", "JP"…) rides along whenever a provider
   offers it — the city search uses it to float nearby results. */
async function getIpLocation() {
  const services = [
    { url: "https://ipwho.is/",
      country: (d) => d.country,
      cc: (d) => d.country_code },
    { url: "https://get.geojs.io/v1/ip/geo.json",
      country: (d) => d.country,
      cc: (d) => d.country_code },
    { url: "https://ipapi.co/json/",
      country: (d) => d.country_name,
      cc: (d) => d.country_code },
  ];
  for (const svc of services) {
    try {
      const d = await fetchJSON(svc.url);
      if (!d || d.success === false) throw new Error("provider error");
      const lat = parseFloat(d.latitude), lon = parseFloat(d.longitude);
      if (isFinite(lat) && isFinite(lon)) {
        return {
          lat: lat, lon: lon, source: "IP",
          city: d.city || "", country: svc.country(d) || "",
          countryCode: (svc.cc(d) || "").toUpperCase(),
          name: describePlace(d.city, svc.country(d)),
        };
      }
    } catch (err) {
      console.warn("[TerraLive] IP locate failed (" + svc.url + "):", err);
    }
  }
  return null;   // every provider failed
}

/* Where does geolocation stand RIGHT NOW? The Permissions API answers
   without showing any prompt of its own — "granted", "denied" or
   "prompt" (never asked). Some browsers (and file:// pages) do not
   support the query; "unknown" then just means "ask the polite way". */
async function geolocationPermission() {
  try {
    if (navigator.permissions && navigator.permissions.query) {
      const status = await navigator.permissions.query({ name: "geolocation" });
      return status.state;            // "granted" | "denied" | "prompt"
    }
  } catch (err) { /* not supported here — treat as never-asked */ }
  return "unknown";
}

/* Browser geolocation wrapped in a Promise. This call is what CAN
   bring up the NATIVE allow/deny prompt — which is why it is only
   ever reached through the permission gate in resolveLocation(),
   keeping the dialog to at most one appearance per browser. */
function getBrowserLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation not supported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lat: pos.coords.latitude, lon: pos.coords.longitude,
      }),
      (err) => reject(err),
      { timeout: CONFIG.LOCATION_GPS_TIMEOUT_MS,
        maximumAge: 5 * 60 * 1000, enableHighAccuracy: false }
    );
  });
}

/* Precise coordinates -> a place name. Never throws; the coordinates
   themselves are a perfectly honest fallback label. */
async function reverseGeocode(lat, lon) {
  try {
    const d = await fetchJSON(CONFIG.buildReverseGeocodeUrl(lat, lon));
    const city = d && (d.city || d.locality || d.principalSubdivision);
    if (city) {
      return {
        label: describePlace(city, d.countryName || ""),
        countryCode: (d.countryCode || "").toUpperCase(),
      };
    }
  } catch (err) { /* offline or throttled — coordinates are fine */ }
  return { label: "your position (" + formatLatLon(lat, true) + " " +
                  formatLatLon(lon, false) + ")", countryCode: "" };
}

/* The one resolver: IP for speed, GPS for precision, in parallel. */
async function resolveLocation() {
  const ipPromise = getIpLocation();          // starts at once, no prompt

  /* The permission gate — what stops the native prompt from popping
     up again and again on locally-run pages. A GRANTED permission
     refreshes silently; a DENIED one is never re-asked; a "prompt"
     state shows the real dialog exactly once, and from then on the
     stored flag skips GPS entirely (the IP fix already covers us). */
  const perm = await geolocationPermission();
  let gpsPromise;
  if (perm === "denied") {
    gpsPromise = Promise.reject(new Error("geolocation denied"));
  } else if (perm === "granted") {
    gpsPromise = getBrowserLocation();        // answers with NO prompt
  } else if (Storage.get(LOCATION_ASKED_KEY) !== "1") {
    Storage.set(LOCATION_ASKED_KEY, "1");     // the one and only ask
    gpsPromise = getBrowserLocation();
  } else {
    /* Asked before, and the browser never kept the answer (typical of
       file:// previews) — never nag again. */
    gpsPromise = Promise.reject(new Error("already asked once"));
  }

  /* Mark any rejection as handled the moment it exists: the real
     handler is the await further down, but a fast denial (or one of
     the gated-off branches) rejecting while the IP lookup is still in
     flight would otherwise log an unhandled-rejection warning in the
     console before that await attaches. */
  gpsPromise.catch(() => {});

  let ipFix = null;
  try { ipFix = await ipPromise; } catch (err) { ipFix = null; }
  if (ipFix) {
    applyLocation(ipFix);
    resolveFirstFix(ipFix);
  }

  /* The precise upgrade — resolves only when permission was already
     granted (silent) or on the single first-visit ask. */
  try {
    const gps = await gpsPromise;
    const place = await reverseGeocode(gps.lat, gps.lon);
    applyLocation({
      lat: gps.lat, lon: gps.lon, source: "GPS",
      city: "", country: "", countryCode: place.countryCode,
      name: place.label,
    });
    resolveFirstFix(USER_LOCATION);   // no-op if the IP fix already won
  } catch (err) {
    /* Denied, unavailable, timed out or gated off — the IP fix (or
       the default city) stays. This is a designed path, not an error. */
  }
  if (!USER_LOCATION) resolveFirstFix(null);
}

function initLocationFlow() {
  const page = document.body.dataset.page;
  if (!["home", "seismic", "orbital", "weather"].includes(page)) return;

  /* Path 1: a fresh cached fix applies synchronously (so any module
     reading USER_LOCATION during init already has it), the page's
     onUserLocationResolved handler gets it a tick later, and both
     lookups re-verify quietly in the background. A granted GPS
     permission answers with no prompt at all; anything else never
     triggers one — the gate inside resolveLocation() sees to that. */
  const cached = loadCachedLocation();
  if (cached) {
    USER_LOCATION = cached;
    resolveFirstFix(cached);
    setTimeout(() => onUserLocationResolved(cached), 250);
    resolveLocation();          // silent re-verify
    return;
  }

  /* Path 2: first visit — IP immediately, native GPS prompt alongside
     (at most once per browser, per the gate above). */
  resolveLocation();
}
