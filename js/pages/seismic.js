/* =====================================================================
   TERRALIVE — live planetary data · pages/seismic
   Earthquakes: Leaflet map, circle markers,
   event log, seismic-pulse charts, filters.
   Loaded as a classic <script> in a fixed order — everything shares one
   global scope, so no imports are needed and file:// pages keep working.
===================================================================== */

/* =====================================================================
   9. SEISMIC MODULE — earthquakes.html
   ---------------------------------------------------------------------
   Flow: init map -> fetch GeoJSON -> draw circle markers -> render the
   event log. Re-runs every 5 minutes and on the Refresh button.
===================================================================== */
function initSeismicPage() {
  if (typeof L === "undefined") {
    setPill(document.getElementById("quake-status"), "error", "NO LEAFLET");
    document.getElementById("quake-list").innerHTML =
      '<p class="loading-text">Leaflet failed to load — check your connection.</p>';
    return;
  }

  /* Map + basemap. worldCopyJump lets the map wrap at the date line. */
  const map = L.map("quake-map", { worldCopyJump: true }).setView([25, 10], 2);
  L.tileLayer(CONFIG.TILES_URL, {
    attribution: CONFIG.TILES_ATTRIBUTION,
    subdomains: "abcd",
    maxZoom: 19,
  }).addTo(map);

  // All markers in one LayerGroup, so a filter change wipes & redraws
  // them in a single call.
  const markerLayer = L.layerGroup().addTo(map);

  /* Magnitude legend (custom Leaflet control, bottom-right). */
  const legend = L.control({ position: "bottomright" });
  legend.onAdd = function () {
    const div = L.DomUtil.create("div", "mag-legend");
    const rows = [["M5+", 5], ["M4–5", 4], ["M3–4", 3], ["M2–3", 2], ["< M2", 0]];
    div.innerHTML = '<div class="legend-title">MAGNITUDE</div>' +
      rows.map(([label, mag]) =>
        '<div class="row"><span class="swatch" style="background:' +
        magnitudeColor(mag) + '"></span>' + label + "</div>").join("");
    return div;
  };
  legend.addTo(map);

  /* Module state. */
  let allQuakes = [];        // full USGS feature array (cached in RAM)
  let currentFilter = 0;     // minimum magnitude currently selected
  let currentSort = "newest";    // event-log order: newest | strongest
  let isFetching = false;    // guard against overlapping requests
  const markersById = {};    // feature id -> Leaflet marker (for fly-to)

  const getFiltered = () =>
    allQuakes.filter((q) => (q.properties.mag ?? 0) >= currentFilter);

  /* One popup's HTML for a quake feature — including the DYFI felt
     count and the tsunami flag when USGS reports them. */
  function quakePopupHTML(feature) {
    const p = feature.properties;
    const [lon, lat, depthKm] = feature.geometry.coordinates;
    const mag = p.mag != null ? p.mag.toFixed(1) : "—";
    let rows =
      '<div class="popup-row"><span>Magnitude</span><span>' + mag + "</span></div>" +
      '<div class="popup-row"><span>Depth</span><span>' +
        (depthKm != null ? depthKm.toFixed(1) + " km" : "—") + "</span></div>" +
      '<div class="popup-row"><span>Time</span><span>' +
        new Date(p.time).toLocaleString() + "</span></div>";
    if (p.felt != null) {
      rows += '<div class="popup-row"><span>Felt reports</span><span>' +
        p.felt.toLocaleString("en-US") + "</span></div>";
    }
    if (p.tsunami === 1) {
      rows += '<div class="popup-row popup-row--warn"><span>Tsunami flag</span>' +
        "<span>YES — check official alerts</span></div>";
    }
    return (
      '<div class="popup-title">M ' + mag + ' Earthquake</div>' +
      '<div class="popup-place">' + escapeHTML(p.place || "Unknown region") + "</div>" +
      rows +
      '<a class="popup-link" href="' + p.url + '" target="_blank" rel="noopener">' +
        "USGS event page ↗</a>"
    );
  }

  /* Circle markers for the currently filtered set. GeoJSON stores
     coordinates as [lon, lat, depth] — Leaflet wants [lat, lon]. */
  function renderMarkers() {
    markerLayer.clearLayers();
    for (const key in markersById) delete markersById[key];

    getFiltered().forEach((feature) => {
      const [lon, lat] = feature.geometry.coordinates;
      const mag = feature.properties.mag ?? 0;
      const color = magnitudeColor(mag);

      const marker = L.circleMarker([lat, lon], {
        radius: 4 + mag * 2.4,      // bigger circle = bigger quake
        color, weight: 1.5, fillColor: color,
        fillOpacity: 0.45, opacity: 0.9,
      })
        .bindPopup(quakePopupHTML(feature))
        .addTo(markerLayer);

      markersById[feature.id] = marker;
    });
  }

  /* The scrollable event log (capped at 40 rows), ordered by the sort
     chips: newest first by default, or strongest first. */
  function renderList() {
    const listEl = document.getElementById("quake-list");
    const quakes = getFiltered().slice();
    quakes.sort((a, b) => currentSort === "strongest"
      ? (b.properties.mag ?? 0) - (a.properties.mag ?? 0)
      : b.properties.time - a.properties.time);

    listEl.innerHTML = "";
    quakes.slice(0, 40).forEach((feature) => {
      const p = feature.properties;
      const [lon, lat, depthKm] = feature.geometry.coordinates;
      const mag = p.mag != null ? p.mag.toFixed(1) : "—";
      const color = magnitudeColor(p.mag ?? 0);

      const item = document.createElement("article");
      item.className = "quake-item";
      item.innerHTML =
        '<div class="quake-left">' +
          '<div class="quake-place">' + escapeHTML(p.place || "Unknown region") + "</div>" +
          '<div class="quake-meta">' + timeAgo(p.time) + " · " +
            (depthKm != null ? depthKm.toFixed(0) : "—") + " km deep</div>" +
        "</div>" +
        '<div class="quake-mag" style="color:' + color +
          ";border-color:" + color + '">' + mag + "</div>";

      // Clicking a row flies the camera to that quake and opens its popup.
      item.addEventListener("click", () => {
        map.flyTo([lat, lon], 5, { duration: 1.2 });
        const marker = markersById[feature.id];
        if (marker) marker.openPopup();
      });

      listEl.appendChild(item);
    });

    document.getElementById("quake-count").textContent =
      "SHOWING " + Math.min(40, quakes.length) + " OF " + quakes.length +
      " FILTERED EVENTS · " + allQuakes.length + " TOTAL IN FEED";
  }

  /* "Seismic pulse" — the 24 h profile in two pure-DOM mini charts:
     the magnitude distribution and the hour-by-hour rate. No SVG, no
     library — the same div-and-CSS approach as the temperature chart. */
  function renderPulse() {
    const magBox = document.getElementById("pulse-mag");
    const hourBox = document.getElementById("pulse-hour");
    if (!magBox || !hourBox) return;

    const buckets = [
      { label: "M5+", min: 5, max: Infinity, count: 0 },
      { label: "M4–5", min: 4, max: 5, count: 0 },
      { label: "M3–4", min: 3, max: 4, count: 0 },
      { label: "M2–3", min: 2, max: 3, count: 0 },
      { label: "M1–2", min: 1, max: 2, count: 0 },
      { label: "< M1", min: -Infinity, max: 1, count: 0 },
    ];
    const perHour = new Array(24).fill(0);   // index 0 = 24 h ago … 23 = now
    const nowMs = Date.now();

    for (const q of allQuakes) {
      const m = q.properties.mag ?? 0;
      for (const b of buckets) {
        if (m >= b.min && m < b.max) { b.count++; break; }
      }
      const ageH = Math.floor((nowMs - q.properties.time) / 3600000);
      if (ageH >= 0 && ageH < 24) perHour[23 - ageH]++;
    }

    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    magBox.innerHTML = buckets.map((b) =>
      '<div class="pulse-row" title="' + b.label + " — " + b.count + ' events">' +
        '<span class="pulse-row-label">' + b.label + "</span>" +
        '<span class="pulse-row-track"><span class="pulse-row-bar" style="width:' +
          (b.count / maxCount * 100).toFixed(1) + "%;background:" +
          magnitudeColor(Math.max(b.min, 0)) + '"></span></span>' +
        '<span class="pulse-row-count">' + b.count + "</span>" +
      "</div>").join("");

    const maxHour = Math.max(1, ...perHour);
    hourBox.innerHTML =
      '<div class="pulse-hour-bars">' +
      perHour.map((count, i) =>
        '<div class="pulse-hour-bar' + (i === 23 ? " pulse-hour-bar--now" : "") +
        '" style="height:' + Math.max(6, count / maxHour * 100).toFixed(1) +
        '%" title="' + (23 - i) + ' h ago — ' + count + ' events">' +
        "<span>" + count + "</span></div>").join("") +
      "</div>" +
      '<div class="pulse-hour-axis"><span>24 h ago</span><span>12 h ago</span><span>now</span></div>';

    const stamp = document.getElementById("pulse-stamp");
    if (stamp) stamp.textContent =
      allQuakes.length.toLocaleString("en-US") + " events · " + nowUTC() + " UTC";
  }

  /* Top-strip statistics. */
  function renderStats() {
    countUp(document.getElementById("stat-total"), allQuakes.length);

    let strongestFeature = null;
    for (const q of allQuakes) {
      const m = q.properties.mag;
      if (m != null &&
          (strongestFeature === null || m > strongestFeature.properties.mag)) {
        strongestFeature = q;
      }
    }
    if (strongestFeature) {
      countUp(document.getElementById("stat-strongest"),
              strongestFeature.properties.mag, { prefix: "M ", decimals: 1 });
      const place = strongestFeature.properties.place || "—";
      document.getElementById("stat-strongest-place").textContent =
        place.length > 34 ? place.slice(0, 33) + "…" : place;
    }

    if (allQuakes.length > 0) {
      const newest = allQuakes.reduce(
        (a, b) => (a.properties.time > b.properties.time ? a : b));
      document.getElementById("stat-last").textContent =
        timeAgo(newest.properties.time);
    }
  }

  /* The main load cycle. The isFetching guard skips any 5-minute tick
     that arrives while a request is still running. */
  async function loadQuakes() {
    if (isFetching) return;
    isFetching = true;

    const pill = document.getElementById("quake-status");
    setPill(pill, "syncing", "SYNCING");

    try {
      const data = await fetchJSON(CONFIG.USGS_FEED_URL);
      allQuakes = (data.features || []).filter(
        (f) => f.geometry && Array.isArray(f.geometry.coordinates));

      renderStats();
      renderMarkers();
      renderList();
      renderPulse();

      setPill(pill, "online", "LIVE · " + allQuakes.length);
      document.getElementById("quake-updated").textContent = nowUTC() + " UTC";
    } catch (err) {
      setPill(pill, "error", "OFFLINE");
      document.getElementById("quake-list").innerHTML =
        '<p class="loading-text">OFFLINE — press Refresh to retry</p>';
      console.error("[TerraLive] USGS feed failed:", err);
    } finally {
      isFetching = false;   // finally ALWAYS runs — success or failure
    }
  }

  /* Wire up the UI. */
  document.querySelectorAll("#mag-filters .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#mag-filters .chip")
        .forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      currentFilter = parseFloat(chip.dataset.minMag);
      renderMarkers();
      renderList();
    });
  });

  document.querySelectorAll("#sort-filters .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#sort-filters .chip")
        .forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      currentSort = chip.dataset.sort || "newest";
      renderList();
    });
  });

  document.getElementById("quake-refresh").addEventListener("click", loadQuakes);
  setInterval(loadQuakes, CONFIG.QUAKE_REFRESH_MS);
  loadQuakes();

  // Fly the map to the visitor's location when it resolves — once
  // per visit, so the precise GPS upgrade never yanks the camera a
  // second time. IP fixes zoom out one level: they are city-grade.
  let flewToUser = false;
  onUserLocationResolved = function (loc) {
    if (loc && map && !flewToUser) {
      flewToUser = true;
      map.flyTo([loc.lat, loc.lon],
                loc.source === "GPS" ? 10 : 8, { duration: 1.5 });
    }
  };
}

/* Register for the bootstrap in js/app.js, which runs this module
   when <body data-page="seismic"> loads. */
(window.TERRALIVE_PAGES = window.TERRALIVE_PAGES || {})["seismic"] = initSeismicPage;
