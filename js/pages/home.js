/* =====================================================================
   TERRALIVE — live planetary data · pages/home
   Landing dashboard: dual clock, three live
   feed summaries, strongest-quake callout, coded session log.
   Loaded as a classic <script> in a fixed order — everything shares one
   global scope, so no imports are needed and file:// pages keep working.
===================================================================== */

/* =====================================================================
   8. HOME MODULE — landing dashboard
   ---------------------------------------------------------------------
   Runs the 1-second UTC clock, fetches a small summary from each of
   the three nodes, writes the node cards and appends timestamped
   lines to the session log.
===================================================================== */
function initHomePage() {

  /* Mission clock — UTC + local time + date, once per second. */
  const clock = document.getElementById("mission-clock");
  const localClock = document.getElementById("local-clock");
  const clockDate = document.getElementById("clock-date");
  function tick() {
    const now = new Date();
    if (clock) clock.textContent = nowUTC();
    if (localClock) {
      localClock.textContent =
        now.toLocaleTimeString("en-GB", { hour12: false });
    }
    if (clockDate) {
      clockDate.textContent = now.toLocaleDateString("en-GB", {
        weekday: "long", day: "numeric", month: "long", year: "numeric" });
    }
  }
  tick();
  setInterval(tick, 1000);

  /* Session log — newest line on top, at most 9 lines. Each line is
     colour-coded by kind: sys (accent), ok (green), err (red). */
  const logList = document.getElementById("terminal-log");
  function logLine(message, kind) {
    if (!logList) return;
    const line = document.createElement("li");
    line.className = "t-" + (kind || "sys");
    line.innerHTML =
      '<span class="t">[' + nowUTC() + ' UTC]</span> ' + escapeHTML(message);
    logList.prepend(line);
    while (logList.children.length > 9) {
      logList.removeChild(logList.lastChild);
    }
  }

  /* Strongest-event callout — the one quake from the last 24 h that
     deserves a banner. The left rail is painted from the magnitude
     ramp in js/app.js. */
  let calloutFeature = null;
  function renderCallout(quakes) {
    const box = document.getElementById("home-quake-callout");
    if (!box) return;
    if (quakes) {
      let best = null;
      for (const q of quakes) {
        const m = q.properties.mag;
        if (m != null && (best === null || m > best.properties.mag)) best = q;
      }
      calloutFeature = best;
    }
    if (!calloutFeature) { box.hidden = true; return; }
    const p = calloutFeature.properties;
    const coords = calloutFeature.geometry &&
                   calloutFeature.geometry.coordinates;
    const depth = coords && coords[2] != null ? coords[2] : null;
    box.style.borderLeftColor = magnitudeColor(p.mag ?? 0);
    document.getElementById("qc-mag").textContent =
      "M " + (p.mag != null ? p.mag.toFixed(1) : "—");
    document.getElementById("qc-place").textContent = p.place || "Unknown region";
    document.getElementById("qc-meta").textContent =
      timeAgo(p.time) + " · " +
      (depth != null ? depth.toFixed(0) + " km deep · " : "") + "strongest in 24 h";
    box.hidden = false;
  }
  /* SEISMIC summary — the lighter M2.5+ feed keeps the landing page fast. */
  async function syncSeismic() {
    const pill = document.getElementById("status-quake");
    try {
      const data = await fetchJSON(CONFIG.USGS_HOME_URL);
      const quakes = data.features || [];

      let strongest = null;
      for (const q of quakes) {
        const m = q.properties.mag;
        if (m != null && (strongest === null || m > strongest)) strongest = m;
      }

      countUp(document.getElementById("stat-quake"), quakes.length,
              { suffix: " events" });
      document.getElementById("stat-quake-sub").textContent =
        "M2.5+ in last 24 h · strongest M" +
        (strongest != null ? strongest.toFixed(1) : "—");

      renderCallout(quakes);
      setPill(pill, "online", "LIVE");
      logLine("Seismic feed live — " + quakes.length +
              " quakes (M2.5+) in the last 24 h", "ok");
    } catch (err) {
      setPill(pill, "error", "OFFLINE");
      document.getElementById("stat-quake").textContent = "OFFLINE";
      document.getElementById("stat-quake-sub").textContent = "offline — press Refresh";
      const cb = document.getElementById("home-quake-callout");
      if (cb) cb.hidden = true;
      logLine("Seismic feed offline — press Refresh to retry", "err");
      console.error("[TerraLive] USGS home sync failed:", err);
    }
  }

  /* WEATHER summary — one request; re-runs with the user's own
     location once it resolves. */
  async function syncWeather(loc) {
    const pill = document.getElementById("status-wx");
    const city = (loc && typeof loc.lat === "number")
      ? {
          name: loc.name || "your position",
          latitude: loc.lat,
          longitude: loc.lon,
        }
      : CONFIG.DEFAULT_CITIES[CONFIG.DEFAULT_CITY_INDEX];

    try {
      const data = await fetchJSON(CONFIG.buildWeatherUrl(city));
      const cur = data.current;
      const code = WEATHER_CODES[cur.weather_code] ||
                   { label: "Code " + cur.weather_code, icon: "N/A" };

      countUp(document.getElementById("stat-wx"),
              Math.round(cur.temperature_2m), { suffix: "°C" });
      document.getElementById("stat-wx-sub").textContent =
        code.label + " · " + city.name;

      /* The live symbol for this station's current weather. */
      const iconBox = document.getElementById("wx-home-icon");
      if (iconBox) {
        iconBox.innerHTML = weatherIconSvg(cur.weather_code, cur.is_day);
        iconBox.setAttribute("aria-label", code.label);
      }

      setPill(pill, "online", "LIVE");
      logLine("Weather feed live — " +
              Math.round(cur.temperature_2m) + "°C, " + code.label +
              " (" + city.name + ")", "ok");
    } catch (err) {
      setPill(pill, "error", "OFFLINE");
      document.getElementById("stat-wx").textContent = "OFFLINE";
      document.getElementById("stat-wx-sub").textContent = "offline — press Refresh";
      const deadIcon = document.getElementById("wx-home-icon");
      if (deadIcon) deadIcon.innerHTML = "";
      logLine("Weather feed offline — press Refresh to retry", "err");
      console.error("[TerraLive] Open-Meteo home sync failed:", err);
    }
  }

  /* ORBITAL summary — a single position fix. */
  async function syncOrbital() {
    const pill = document.getElementById("status-iss");
    try {
      const iss = await fetchJSON(CONFIG.ISS_URL);

      document.getElementById("stat-iss").textContent =
        formatLatLon(iss.latitude, true) + " · " +
        formatLatLon(iss.longitude, false);
      document.getElementById("stat-iss-sub").textContent =
        "alt " + iss.altitude.toFixed(0) + " km · " +
        Math.round(iss.velocity).toLocaleString("en-US") + " km/h";

      setPill(pill, "online", "LIVE");
      logLine("ISS fix acquired — station over " +
              formatLatLon(iss.latitude, true) + " " +
              formatLatLon(iss.longitude, false), "ok");
    } catch (err) {
      setPill(pill, "error", "OFFLINE");
      document.getElementById("stat-iss").textContent = "OFFLINE";
      document.getElementById("stat-iss-sub").textContent = "offline — press Refresh";
      logLine("ISS feed offline — press Refresh to retry", "err");
      console.error("[TerraLive] ISS home sync failed:", err);
    }
  }

  /* Launch all three syncs. allSettled NEVER rejects: even if one call
     fails, the other two still run and handle their own failures. The
     weather card starts on the cached location when there is one —
     otherwise on the home station until the first fix lands. */
  function syncAll() {
    logList.innerHTML = "";
    logLine("TerraLive session started — fetching live data…");
    Promise.allSettled([
      syncSeismic(),
      syncWeatherFor(USER_LOCATION || undefined),
      syncOrbital(),
    ]);
  }

  /* Every location fix re-centres the weather card on the visitor's
     own city — the instant IP fix first, then the precise GPS
     upgrade if the native prompt is allowed. syncWeatherFor() skips
     fixes that are the same source at the same spot, so the cached
     first paint is never fetched twice. */
  let lastLocSource = null;
  let lastSyncedLoc = null;
  function syncWeatherFor(loc) {
    if (loc && lastSyncedLoc && lastSyncedLoc.source === loc.source &&
        Math.abs(lastSyncedLoc.lat - loc.lat) < 0.01 &&
        Math.abs(lastSyncedLoc.lon - loc.lon) < 0.01) return;
    lastSyncedLoc = loc;
    if (loc && loc.source !== lastLocSource) {
      lastLocSource = loc.source;
      logLine("Located via " +
              (loc.source === "GPS" ? "device GPS" : "IP address") +
              " — local weather for " + (loc.name || "your position"));
    }
    syncWeather(loc);
  }
  onUserLocationResolved = function (loc) {
    if (loc && typeof loc.lat === "number") syncWeatherFor(loc);
  };

  document.getElementById("home-resync").addEventListener("click", syncAll);
  syncAll();
}

/* Register for the bootstrap in js/app.js, which runs this module
   when <body data-page="home"> loads. */
(window.TERRALIVE_PAGES = window.TERRALIVE_PAGES || {})["home"] = initHomePage;
