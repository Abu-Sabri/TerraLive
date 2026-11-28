/* =====================================================================
   TERRALIVE — live planetary data · pages/orbital
   ISS tracker: 5-second polling fixes,
   backfilled fading ground trail, footprint circle, you-pin & range.
   Loaded as a classic <script> in a fixed order — everything shares one
   global scope, so no imports are needed and file:// pages keep working.
===================================================================== */

/* =====================================================================
   11. ORBITAL MODULE — iss.html
   ---------------------------------------------------------------------
   Poll the ISS position every 5 seconds and move the marker; draw a
   fading ground trail and the visibility footprint circle.
===================================================================== */
function initOrbitalPage() {
  if (typeof L === "undefined") {
    setPill(document.getElementById("iss-status"), "error", "NO LEAFLET");
    return;
  }

  /* Map + custom ISS marker (a divIcon = our own HTML as the marker). */
  const map = L.map("iss-map", { worldCopyJump: true }).setView([20, 0], 2);
  L.tileLayer(CONFIG.TILES_URL, {
    attribution: CONFIG.TILES_ATTRIBUTION,
    subdomains: "abcd",
    maxZoom: 19,
  }).addTo(map);

  /* A stylised station: cross truss, core module and four solar
     arrays, drawn as inline SVG so the whole marker follows the
     site palette. A soft radar ping pulses behind it. */
  const issIcon = L.divIcon({
    className: "iss-marker",
    html:
      '<svg class="iss-art" viewBox="0 0 72 40" aria-hidden="true">' +
        '<line class="iss-truss" x1="6" y1="20" x2="66" y2="20"/>' +
        '<rect class="iss-panel" x="4"  y="7"  width="17" height="9" rx="1.5"/>' +
        '<rect class="iss-panel" x="4"  y="25" width="17" height="9" rx="1.5"/>' +
        '<rect class="iss-panel" x="51" y="7"  width="17" height="9" rx="1.5"/>' +
        '<rect class="iss-panel" x="51" y="25" width="17" height="9" rx="1.5"/>' +
        '<rect class="iss-mod" x="31" y="10" width="10" height="20" rx="3"/>' +
        '<circle class="iss-hubdot" cx="36" cy="20" r="2.6"/>' +
      "</svg>" +
      '<div class="iss-label">ISS · ZARYA</div>',
    iconSize: [40, 24],
    iconAnchor: [20, 12],             // centre the station on the coordinate
  });

  const issMarker = L.marker([0, 0], {
    icon: issIcon,
    title: "International Space Station",
  }).addTo(map);

  // Dashed circle = the area from which the ISS is visible (~2,250 km).
  const footprint = L.circle([0, 0], {
    radius: 2250000,                  // metres — updated live from the API
    color: activePalette().iss,
    weight: 1,
    dashArray: "4 8",
    fillOpacity: 0.04,
  }).addTo(map);

  // Ground trail: every fix adds a short polyline segment to this group.
  const trailLayer = L.layerGroup().addTo(map);

  /* State. */
  let lastFix = null;      // [lat, lon] of the previous fix
  let fixCount = 0;        // how many successful fixes received
  let inFlight = false;    // overlap guard (same idea as seismic)
  let firstFix = true;     // pan the camera only ONCE, on the first fix

  /* Ground trail state — the full fix list with longitudes kept
     continuous across the date line, plus a best-effort backfill of
     the last 90 minutes from the positions endpoint so the track is
     meaningful from the first paint. */
  const trailFixes = [];
  const MAX_TRAIL = 110;   // ~9 minutes of fixes at 5 s each

  function drawTrail() {
    trailLayer.clearLayers();
    const n = trailFixes.length;
    for (let i = 1; i < n; i++) {
      const fade = i / n;                  // 0 (oldest) -> 1 (newest)
      trailLayer.addLayer(L.polyline(
        [trailFixes[i - 1], trailFixes[i]], {
          color: activePalette().iss,
          weight: 1.5 + fade * 1.5,
          opacity: 0.08 + fade * 0.8,
        }));
    }
  }

  const backfillPromise = (async function backfillTrail() {
    try {
      // The positions endpoint takes explicit timestamps: one fix every
      // 2 minutes across the last 90 minutes (about one full orbit).
      const end = Math.floor(Date.now() / 1000);
      const stamps = [];
      for (let m = 90; m >= 2; m -= 2) stamps.push(end - m * 60);
      const hist = await fetchJSON(
        CONFIG.ISS_URL + "/positions?timestamps=" + stamps.join(","));
      if (Array.isArray(hist)) {
        hist.sort((a, b) => a.timestamp - b.timestamp);   // oldest first
        for (const p of hist) {
          let lon = p.longitude;
          const prev = trailFixes[trailFixes.length - 1];
          if (prev) {
            while (lon - prev[1] > 180) lon -= 360;
            while (lon - prev[1] < -180) lon += 360;
          }
          trailFixes.push([p.latitude, lon]);
        }
        if (trailFixes.length > MAX_TRAIL) {
          trailFixes.splice(0, trailFixes.length - MAX_TRAIL);
        }
        if (trailFixes.length) {
          drawTrail();
          lastFix = trailFixes[trailFixes.length - 1];
        }
      }
    } catch (err) {
      /* Fine — the live trail simply starts empty. */
    }
  })();

  /* Range from the visitor + a "you" pin, once a location is known. */
  let youMarker = null;
  let lastIssData = null;

  function updateRange(d) {
    const rangeEl = document.getElementById("iss-range");
    if (!rangeEl) return;
    const loc = USER_LOCATION;
    if (!loc || typeof loc.lat !== "number") { rangeEl.hidden = true; return; }
    const km = greatCircleKm(loc.lat, loc.lon, d.latitude, d.longitude);
    rangeEl.textContent =
      "≈ " + Math.round(km).toLocaleString("en-US") + " km from you ·";
    rangeEl.hidden = false;
  }

  const followToggle = document.getElementById("follow-toggle");
  let followISS = followToggle ? followToggle.checked : true;
  followToggle.addEventListener("change", () => {
    followISS = followToggle.checked;
  });

  /* One polling cycle. */
  async function pollISS() {
    if (inFlight) return;             // skip this tick if one is running
    inFlight = true;

    const pill = document.getElementById("iss-status");

    try {
      const d = await fetchJSON(CONFIG.ISS_URL);   // one position fix
      await backfillPromise;                       // once: trail starts in order
      lastIssData = d;

      // Keep longitudes continuous across the date line so trail,
      // marker and footprint all live on the same world copy.
      let lon = d.longitude;
      if (lastFix) {
        while (lon - lastFix[1] > 180) lon -= 360;
        while (lon - lastFix[1] < -180) lon += 360;
      }
      const latlng = [d.latitude, lon];

      issMarker.setLatLng(latlng);
      footprint.setLatLng(latlng);
      footprint.setRadius((d.footprint * 1000) / 2);   // km diameter -> m radius

      /* Trail: append the fix (unwrapped) and redraw the fade ramp. */
      trailFixes.push(latlng.slice());
      if (trailFixes.length > MAX_TRAIL) trailFixes.shift();
      drawTrail();
      lastFix = latlng.slice();
      fixCount++;

      /* Live popup content (updates even while the popup is open). */
      issMarker.setPopupContent(
        '<div class="popup-title">ISS · ZARYA</div>' +
        '<div class="popup-place">International Space Station</div>' +
        '<div class="popup-row"><span>Position</span><span>' +
          formatLatLon(d.latitude, true) + " " + formatLatLon(d.longitude, false) +
        "</span></div>" +
        '<div class="popup-row"><span>Altitude</span><span>' +
          d.altitude.toFixed(1) + " km</span></div>" +
        '<div class="popup-row"><span>Velocity</span><span>' +
          Math.round(d.velocity).toLocaleString("en-US") + " km/h</span></div>"
      );

      /* Telemetry readouts above the map. */
      document.getElementById("tms-lat").textContent =
        formatLatLon(d.latitude, true);
      document.getElementById("tms-lon").textContent =
        formatLatLon(d.longitude, false);
      countUp(document.getElementById("tms-alt"), d.altitude,
              { decimals: 1, suffix: " km" });
      countUp(document.getElementById("tms-vel"), Math.round(d.velocity),
              { useLocale: true, suffix: " km/h" });
      const visEl = document.getElementById("tms-vis");
      visEl.textContent = d.visibility === "daylight" ? "Daylight" : "Earth shadow";
      visEl.classList.toggle("iss-sun", d.visibility === "daylight");
      visEl.classList.toggle("iss-shadow", d.visibility !== "daylight");
      updateRange(d);
      countUp(document.getElementById("tms-fixes"), fixCount);
      document.getElementById("iss-updated").textContent = nowUTC() + " UTC";

      /* Camera: first fix zooms in; afterwards pan only when the
         "keep camera locked" switch is on. */
      if (firstFix) {
        map.setView(latlng, 3);
        firstFix = false;
      } else if (followISS) {
        map.panTo(latlng, { animate: true });
      }

      setPill(pill, "online", "TRACKING · FIX #" + fixCount);
    } catch (err) {
      /* A missed fix is NOT fatal: setInterval keeps firing, so the
         next tick retries automatically. */
      setPill(pill, "error", "SIGNAL LOST");
      console.error("[TerraLive] ISS poll failed:", err);
    } finally {
      inFlight = false;
    }
  }

  issMarker.bindPopup("");   // bind an (initially empty) popup target
  document.getElementById("iss-refresh").addEventListener("click", pollISS);

  /* THE spec requirement: one new fix every 5 seconds. setInterval
     queues a callback on the event loop — it never blocks the page. */
  pollISS();                                // first fix right away
  setInterval(pollISS, CONFIG.ISS_POLL_MS); // then every 5 seconds

  // When the visitor's location resolves: drop a "you" pin on the
  // map and start showing the live range readout.
  onUserLocationResolved = function (loc) {
    if (!loc || typeof loc.lat !== "number") return;
    if (!youMarker) {
      youMarker = L.marker([loc.lat, loc.lon], {
        icon: L.divIcon({
          className: "you-marker",
          html: '<span class="you-dot"></span><span class="you-label">You</span>',
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        }),
        title: "Your location",
      }).addTo(map);
    } else {
      youMarker.setLatLng([loc.lat, loc.lon]);
    }
    if (lastIssData) updateRange(lastIssData);
  };
}

/* Register for the bootstrap in js/app.js, which runs this module
   when <body data-page="orbital"> loads. */
(window.TERRALIVE_PAGES = window.TERRALIVE_PAGES || {})["orbital"] = initOrbitalPage;
