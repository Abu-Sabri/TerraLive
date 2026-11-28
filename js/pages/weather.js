/* =====================================================================
   TERRALIVE — live planetary data · pages/weather
   Weather: current panel, wind dial, sun &
   moon strip, air quality, 24 h chart, seven-day outlook, the
   live city picker. Loaded as a classic <script> in a fixed order —
   everything shares one global scope, so no imports are needed and
   file:// pages keep working.
===================================================================== */

/* =====================================================================
   10. WEATHER MODULE — weather.html
   ---------------------------------------------------------------------
   The classic dashboard layout: a current-weather panel, an air-quality
   panel and the 24-hour temperature chart. Both requests run in
   PARALLEL (Promise.all) — total wait ≈ the slower of the two, not the
   sum. If either fails, the single catch block shows the offline banner.
===================================================================== */
async function initWeatherPage() {
  // NOTE: nothing is awaited before the first paint — CITY_DB boots on
  // the bundled seed at parse time, and the panels load for whichever
  // city is active once the visitor's location resolves (or the brief
  // LOCATION_FIRST_FIX_MS budget expires — see the end of 10a).

  const pill = document.getElementById("wx-status");
  const alertBox = document.getElementById("wx-alert");
  const citySelect = document.getElementById("city-select");
  const pageSub = document.querySelector(".page-sub");

  /* Pollutant rows to draw, each with its own visual scale maximum
     (a display choice — NOT an official EPA breakpoint). */
  const POLLUTANTS = [
    { key: "pm2_5",           label: "PM<sub>2.5</sub>", max: 150 },
    { key: "pm10",            label: "PM<sub>10</sub>",  max: 250 },
    { key: "ozone",           label: "O<sub>3</sub>",    max: 200 },
    { key: "nitrogen_dioxide", label: "NO<sub>2</sub>",  max: 200 },
    { key: "sulphur_dioxide",  label: "SO<sub>2</sub>",  max: 300 },
    { key: "carbon_monoxide",  label: "CO",              max: 10000 },
  ];

  /* ---- 10a. The active "city" + location state ----
     The page opens on the home station (Manama), but if the visitor's
     location resolves within LOCATION_FIRST_FIX_MS — a cached or IP
     fix usually takes only a few hundred milliseconds — the very
     first paint opens straight onto their own city instead. */
  let currentCity = CITY_DB.get(CITY_DB.homeIndex);
  let currentCityIsAuto = false;   // showing the visitor's own location?
  let userTouchedPicker = false;   // chose a city of their own?
  let initialLoadStarted = false;  // guards against a double first load
  let pickerList = [];             // entries the <select> is showing

  const getCurrentCity = () => currentCity;

  function setAutoCity(loc) {
    if (!loc || typeof loc.lat !== "number" ||
        typeof loc.lon !== "number") return;
    currentCity = {
      name: loc.name || "your position",
      latitude: loc.lat, longitude: loc.lon,
    };
    currentCityIsAuto = true;
  }

  function firstLoad() {
    if (initialLoadStarted) return;
    initialLoadStarted = true;
    loadWeather();
  }

  /* ---- 10a+. City picker — live GeoNames search, local fallback ----
     The search box queries Open-Meteo's geocoding API (the GeoNames
     database) as you type — debounced and race-guarded — and merges
     the API's ranked hits with matches from the bundled offline seed.
     The list never renders more than MAX_OPTIONS <option> nodes, so it
     stays instant no matter how many places match. */
  const MAX_OPTIONS = 12;

  const citySearch = document.getElementById("city-search");
  const cityHint = document.getElementById("city-hint");
  if (citySearch) citySearch.placeholder = "Search any city on Earth…";

  function optionLabelFor(entry) {
    return entry.auto ? "Your location — " + entry.name : entry.name;
  }

  /* remote: an array from searchCitiesRemote(), or null when there is
     no answer for this query (not searched yet, or unreachable). */
  function renderCityOptions(query, remote) {
    if (!citySelect) return;
    const q = (query || "").trim().toLowerCase();

    /* The unified list: the ACTIVE entry (located or chosen) leads when
       the box is empty, then live GeoNames hits, then seed matches the
       API did not already return — deduplicated by label AND by spot,
       so "Barbar, Bahrain" from the seed cannot reappear under the
       API's "Bārbār, Northern Governorate, Bahrain" (same place). */
    const seen = new Set();
    pickerList = [];
    const push = (entry) => {
      if (!entry || !entry.name || !isFinite(entry.latitude)) return;
      const key = entry.name.toLowerCase();
      const spot = entry.latitude.toFixed(2) + "," +
                   entry.longitude.toFixed(3);   // ~1 km grid
      if (seen.has(key) || seen.has(spot)) return;
      seen.add(key);
      seen.add(spot);
      pickerList.push(entry);
    };
    if (!q && currentCityIsAuto) {
      push({ auto: true, name: currentCity.name,
             latitude: currentCity.latitude,
             longitude: currentCity.longitude });
    } else if (!q) {
      /* Keep the chosen city on screen even if it sits far down the
         alphabetical seed list (or came from the API and is not in the
         seed at all). */
      push({ name: currentCity.name,
             latitude: currentCity.latitude,
             longitude: currentCity.longitude });
    }
    if (remote) remote.forEach(push);
    CITY_DB.search(q, MAX_OPTIONS).ids.forEach((i) => push(CITY_DB.get(i)));
    pickerList = pickerList.slice(0, MAX_OPTIONS);

    citySelect.innerHTML = "";
    if (!pickerList.length) {
      const none = document.createElement("option");
      none.disabled = true;
      none.textContent = 'No city matches "' + (query || "").trim() + '"';
      citySelect.appendChild(none);
      if (cityHint) cityHint.textContent =
        "No match — try fewer or different letters";
      return;
    }

    const frag = document.createDocumentFragment();
    pickerList.forEach((entry, i) => {
      const option = document.createElement("option");
      option.value = String(i);                    // index into pickerList
      option.textContent = optionLabelFor(entry);  // textContent = XSS-safe
      frag.appendChild(option);
    });
    citySelect.appendChild(frag);

    /* Show the active city as selected when it is on screen. */
    let hit = -1;
    pickerList.forEach((entry, i) => {
      if (entry.auto === currentCityIsAuto && entry.name === currentCity.name)
        hit = i;
    });
    citySelect.value = String(hit !== -1 ? hit : 0);

    if (cityHint) {
      let text;
      if (!q) {
        text = currentCityIsAuto
          ? "Centred on your location — type to search anywhere else"
          : "Type 2+ letters — live search across the GeoNames database";
      } else if (remote && remote.length) {
        text = "Live GeoNames matches — keep typing to narrow it down";
      } else if (remote) {
        text = "No GeoNames match for that — showing bundled seed hits";
      } else {
        text = "Offline — matching the bundled " +
          CITY_DB.count.toLocaleString() + "-city seed";
      }
      cityHint.textContent = text;
    }
  }

  /* Selecting an entry from the list (or pressing Enter on the top
     match). Re-picking "Your location" keeps auto-following on. */
  function pickEntry(entry) {
    if (!entry) return;
    if (entry.auto) {
      currentCityIsAuto = true;
      loadWeather();
      return;
    }
    userTouchedPicker = true;
    currentCityIsAuto = false;
    currentCity = { name: entry.name,
                    latitude: entry.latitude,
                    longitude: entry.longitude };
    if (citySearch && citySearch.value) {
      citySearch.value = "";
      renderCityOptions("");
    }
    loadWeather();
  }

  let searchTimer = null;
  if (citySearch) {
    // Re-filter the dropdown on every keystroke — local seed hits at
    // once, then the live GeoNames answer replaces them when it lands.
    citySearch.addEventListener("input", () => {
      const q = citySearch.value;
      renderCityOptions(q, null);
      const canSearch = q.trim().length >= CONFIG.GEOCODE_MIN_CHARS;
      if (cityHint && canSearch) {
        cityHint.textContent = "Searching GeoNames…";
        cityHint.classList.add("loading");
      } else if (cityHint) {
        cityHint.classList.remove("loading");
      }
      clearTimeout(searchTimer);
      if (!canSearch) return;
      searchTimer = setTimeout(async () => {
        const remote = await searchCitiesRemote(q);
        if ((citySearch.value || "").trim() !== q.trim()) return;  // stale
        if (cityHint) cityHint.classList.remove("loading");
        if (remote) {
          renderCityOptions(q, remote);
        } else {
          /* API unreachable — the bundled seed is already active, so
             just re-render with whatever it finds. */
          renderCityOptions(q, null);
        }
      }, CONFIG.GEOCODE_DEBOUNCE_MS);
    });

    // Enter = take the top match, like every search box on the web.
    citySearch.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      pickEntry(pickerList[0]);
    });
  }

  if (citySelect) {
    citySelect.addEventListener("change", () => {
      pickEntry(pickerList[parseInt(citySelect.value, 10)]);
    });
    renderCityOptions("");   // first paint — instant, on the seed
  }

  /* Location wiring — react to every fix upgrade (instant IP first,
     precise GPS if the native prompt is allowed), unless the visitor
     has picked a city of their own. A fix that matches the city
     already on screen never triggers a second load. */
  onUserLocationResolved = function (loc) {
    if (!loc || userTouchedPicker) return;
    const sameCity = currentCityIsAuto &&
      Math.abs(currentCity.latitude - loc.lat) < 0.001 &&
      Math.abs(currentCity.longitude - loc.lon) < 0.001;
    setAutoCity(loc);
    if (citySearch && !citySearch.value) renderCityOptions("");
    if (!sameCity && initialLoadStarted) loadWeather();
  };

  /* First paint: wait briefly for a located city — never longer than
     LOCATION_FIRST_FIX_MS — then load whatever is active. */
  whenLocationReady(CONFIG.LOCATION_FIRST_FIX_MS).then((loc) => {
    if (loc && !userTouchedPicker && !currentCityIsAuto) setAutoCity(loc);
    renderCityOptions("");
    firstLoad();
  });

  /* ---- 10b. Render the "Current weather" panel ---- */
  function renderCurrent(weather) {
    const cur = weather.current;
    const code = WEATHER_CODES[cur.weather_code] ||
                 { label: "Unknown code " + cur.weather_code, icon: "N/A" };

    /* The weather symbol: a big stroke icon in the accent colour;
       the plain-language label sits under the temperature. */
    const iconBox = document.getElementById("wx-icon");
    if (iconBox) {
      iconBox.innerHTML =
        weatherIconSvg(cur.weather_code, cur.is_day);
      iconBox.setAttribute("aria-label", code.label);
    }

    countUp(document.getElementById("wx-temp"),
            Math.round(cur.temperature_2m));
    document.getElementById("wx-desc").textContent = code.label;
    document.getElementById("wx-feels").textContent =
      "feels like " + Math.round(cur.apparent_temperature) + "°C";
    document.getElementById("obs-time").textContent =
      "obs " + cur.time.slice(11) + " local";

    /* The eight measurement cells. */
    document.getElementById("wx-humidity").textContent =
      cur.relative_humidity_2m + "%";
    document.getElementById("wx-wind").textContent =
      Math.round(cur.wind_speed_10m) + " km/h " +
      compassDirection(cur.wind_direction_10m);
    document.getElementById("wx-gust").textContent =
      Math.round(cur.wind_gusts_10m) + " km/h";
    document.getElementById("wx-pressure").textContent =
      Math.round(cur.pressure_msl) + " hPa";
    document.getElementById("wx-cloud").textContent = cur.cloud_cover + "%";
    document.getElementById("wx-precip").textContent =
      cur.precipitation.toFixed(1) + " mm";
    document.getElementById("wx-uv").textContent =
      cur.uv_index != null ? cur.uv_index.toFixed(1) : "—";
    document.getElementById("wx-day").textContent =
      cur.is_day ? "Day" : "Night";

    /* The dial and the sun/moon strip come from the same response. */
    updateWindDial(cur);
    updateSunTimes(weather);
  }

  /* ---- 10b+. Wind dial, sun & moon strip, seven-day outlook ----
     All three are drawn from the same forecast response. The dial is
     built once and re-aimed per load, its needle easing to the live
     direction; the sun times and moon phase come from the daily block. */
  const DIAL_SVG =
    '<svg class="wd-svg" viewBox="0 0 140 140" aria-hidden="true">' +
      '<circle class="wd-ring" cx="70" cy="70" r="54"/>' +
      [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((a) =>
        '<line class="wd-tick" x1="70" y1="23" x2="70" y2="16" ' +
        'transform="rotate(' + a + ' 70 70)"/>').join("") +
      '<text class="wd-card" x="70" y="9">N</text>' +
      '<text class="wd-card" x="131" y="73">E</text>' +
      '<text class="wd-card" x="70" y="137">S</text>' +
      '<text class="wd-card" x="9" y="73">W</text>' +
      '<g class="wd-needle">' +
        '<path class="wd-head" d="M70 26 L65.5 40 L70 36.5 L74.5 40 Z"/>' +
        '<line class="wd-shaft" x1="70" y1="37" x2="70" y2="97"/>' +
        '<circle class="wd-hub" cx="70" cy="70" r="3.4"/>' +
      "</g>" +
    "</svg>";

  function updateWindDial(cur) {
    const dial = document.getElementById("wx-dial");
    if (!dial) return;
    if (!dial.dataset.built) {
      dial.innerHTML = DIAL_SVG + '<div class="wd-sub"></div>';
      dial.dataset.built = "1";
    }
    const needle = dial.querySelector(".wd-needle");
    const sub = dial.querySelector(".wd-sub");
    const speed = Math.round(cur.wind_speed_10m);
    const dirLabel = compassDirection(cur.wind_direction_10m);
    const gust = Math.round(cur.wind_gusts_10m);
    // Point the needle to where the wind comes FROM — matching the
    // "from NW" wording, which is what readers expect the arrow to say.
    if (needle) {
      needle.style.transform =
        "rotate(" + cur.wind_direction_10m + "deg)";
    }
    if (sub) {
      sub.textContent = "from " + dirLabel + " · " + speed + " km/h · gusts " + gust;
    }
    dial.setAttribute("aria-label",
      "Wind dial — " + speed + " km/h from " + dirLabel + ", gusting " + gust);
  }

  function updateSunTimes(weather) {
    const row = document.getElementById("sun-times");
    if (!row || !weather.daily) return;
    const d = weather.daily;
    if (!d.sunrise || !d.sunrise.length) { row.hidden = true; return; }
    document.getElementById("sun-rise").textContent = hhmm(d.sunrise[0]);
    document.getElementById("sun-set").textContent = hhmm(d.sunset[0]);
    document.getElementById("sun-length").textContent =
      dayLengthHM(d.sunrise[0], d.sunset[0]) + " of daylight";
    const mp = moonPhase(new Date());
    document.getElementById("moon-phase").textContent =
      mp.name + " · " + mp.illum + "% lit";
    row.hidden = false;
  }

  /* Seven day cards: symbol, hi/lo, precipitation odds and the
     dominant wind. "Today" carries the accent border. */
  function renderDaily(weather) {
    const strip = document.getElementById("daily-strip");
    if (!strip || !weather.daily) return;
    const d = weather.daily;
    const n = Math.min(7, (d.time || []).length);
    if (!n) { strip.innerHTML = '<p class="loading-text">No daily data.</p>'; return; }
    const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const at = (arr, i) => (arr || [])[i];
    let html = "";
    for (let i = 0; i < n; i++) {
      const date = new Date(d.time[i] + "T12:00:00");
      const pp = at(d.precipitation_probability_max, i);
      const wind = at(d.wind_speed_10m_max, i);
      const wdir = at(d.wind_direction_10m_dominant, i);
      const tmax = at(d.temperature_2m_max, i);
      const tmin = at(d.temperature_2m_min, i);
      const wdirLabel = wdir != null ? " " + compassDirection(wdir) : "";
      html +=
        '<div class="day-card' + (i === 0 ? " day-card--today" : "") + '">' +
          '<div class="day-name">' + (i === 0 ? "Today" : DAYS[date.getDay()]) + "</div>" +
          '<div class="day-date">' + date.getDate() + " " + MONTHS[date.getMonth()] + "</div>" +
          '<div class="day-icon">' + weatherIconSvg(at(d.weather_code, i), true) + "</div>" +
          '<div class="day-temps"><span class="day-hi">' +
            (tmax != null ? Math.round(tmax) + "°" : "—") + '</span><span class="day-lo">' +
            (tmin != null ? Math.round(tmin) + "°" : "—") + "</span></div>" +
          '<div class="day-meta">' +
            (pp != null ? "rain " + pp + "%" : "rain —") + "</div>" +
          '<div class="day-meta">' +
            (wind != null ? "wind " + Math.round(wind) + " km/h" + wdirLabel : "wind —") + "</div>" +
        "</div>";
    }
    strip.innerHTML = html;
    const stamp = document.getElementById("daily-stamp");
    if (stamp) stamp.textContent = "Open-Meteo · " + nowUTC() + " UTC";
  }

  /* ---- 10c. Render the "Air quality" panel ---- */
  function renderAirQuality(air) {
    const cur = air.current;
    const aqi = cur.us_aqi;
    const cat = usaqiCategory(aqi);

    const valueEl = document.getElementById("aqi-value");
    if (aqi == null) {
      valueEl.textContent = "—";           // API gave us nothing
      valueEl.style.color = "";            // back to the CSS default ink
    } else {
      countUp(valueEl, aqi);
      valueEl.style.color = cat.color;
    }

    /* Category line. Two honest edge cases: a missing reading must not
       leak the word “null”, and Open-Meteo keeps extrapolating its AQI
       formula past 500 — the EPA scale itself ends there, so readings
       above it say so instead of looking like an ordinary number. */
    const categoryEl = document.getElementById("aqi-category");
    categoryEl.textContent = aqi == null
      ? cat.label
      : cat.label + " · US AQI " + aqi +
        (aqi > 500 ? " — beyond the official 0–500 scale" : "");
    categoryEl.style.color = aqi == null ? "" : cat.color;
    document.getElementById("aqi-advice").textContent = cat.advice;
    document.getElementById("aqi-eu").textContent =
      cur.european_aqi != null ? cur.european_aqi : "—";

    /* The EPA scale strip — six segments sized to the official AQI
       bands (0–50–100–150–200–300–500) with a needle marking today's
       reading. Pure DOM, so it re-renders in the active palette. */
    const scaleEl = document.getElementById("aqi-scale");
    if (scaleEl) {
      if (aqi == null) {
        scaleEl.hidden = true;
      } else {
        const p = activePalette().aqi;
        const segments = [
          { w: 10, c: p.good }, { w: 10, c: p.moderate },
          { w: 10, c: p.sensitive }, { w: 10, c: p.unhealthy },
          { w: 20, c: p.very }, { w: 40, c: p.hazardous },
        ];
        const ticks = [
          { at: 0, text: "0" }, { at: 10, text: "50" },
          { at: 20, text: "100" }, { at: 30, text: "150" },
          { at: 40, text: "200" }, { at: 60, text: "300" },
          { at: 100, text: "500" },
        ];
        scaleEl.hidden = false;
        scaleEl.innerHTML =
          '<div class="aqi-scale-track" role="img" aria-label="US AQI ' +
            aqi + ' on the 0 to 500 EPA scale">' +
            segments.map((s) =>
              '<span class="aqi-seg" style="width:' + s.w +
              "%;background:" + s.c + '"></span>').join("") +
            '<span class="aqi-needle" style="left:' +
              (Math.min(aqi, 500) / 5).toFixed(1) + '%"></span>' +
          "</div>" +
          '<div class="aqi-scale-ticks" aria-hidden="true">' +
            ticks.map((t) =>
              '<span style="left:' + t.at + '%">' + t.text + "</span>").join("") +
          "</div>";
      }
    }

    // One horizontal gauge bar per pollutant.
    const wrap = document.getElementById("pollutants");
    wrap.innerHTML = "";
    POLLUTANTS.forEach((p) => {
      const value = cur[p.key];
      const row = document.createElement("div");
      row.className = "pollutant";
      row.innerHTML =
        '<div class="pollutant-head">' +
          '<span class="pollutant-name">' + p.label + "</span>" +
          '<span class="pollutant-value">' +
            (value != null ? value.toFixed(1) : "—") + " µg/m³</span>" +
        "</div>" +
        '<div class="aqi-bar-track"><div class="aqi-bar-fill" style="width:' +
          Math.min(100, ((value ?? 0) / p.max) * 100).toFixed(1) +
          "%; background:" + cat.color + '"></div></div>';
      wrap.appendChild(row);
    });

    /* AQI health alert — appears ONLY when the live US AQI is 101 or
       worse ("Unhealthy for Sensitive Groups" and above on the EPA
       scale), and hides again the moment the air is fine. */
    const alertEl = document.getElementById("aqi-alert");
    if (alertEl) {
      const ALERT_LEVELS = [
        { min: 301, heading: "Hazardous",
          action: "Health emergency — everyone should stay indoors, keep windows closed and filter indoor air if possible." },
        { min: 201, heading: "Very unhealthy",
          action: "Avoid all outdoor activity; sensitive groups should remain indoors." },
        { min: 151, heading: "Unhealthy",
          action: "Everyone should reduce prolonged or heavy outdoor exertion." },
        { min: 101, heading: "Unhealthy for sensitive groups",
          action: "Children, the elderly, and people with asthma or heart conditions should reduce prolonged outdoor exertion." },
      ];
      const level = aqi == null
        ? null
        : (ALERT_LEVELS.find((l) => aqi >= l.min) || null);

      if (level) {
        alertEl.hidden = false;
        alertEl.style.borderColor = cat.color + "99";
        alertEl.style.background = cat.color + "1a";
        const head = alertEl.querySelector(".aqi-alert-heading");
        head.style.color = cat.color;
        head.textContent = "Air quality alert — " + level.heading;
        alertEl.querySelector(".aqi-alert-text").textContent =
          "US AQI " + aqi + " · " + getCurrentCity().name +
          " — " + level.action;
      } else {
        alertEl.hidden = true;   // good or moderate air: no noise
      }
    }
  }

  /* ---- 10d. Render the 24 h temperature chart (pure CSS bars) ---- */
  function renderHourlyChart(weather) {
    const chart = document.getElementById("temp-chart");
    const times = weather.hourly.time;               // "2026-10-13T18:00"
    const temps = weather.hourly.temperature_2m;
    const isDay = weather.hourly.is_day || [];       // 1 = day, 0 = night

    /* Find the array index of the CURRENT hour. We asked for
       timezone=auto, so the API's timestamps are already in the
       SELECTED CITY's local time — deriving the key from the API's own
       current.time string keeps the chart correct for any viewer. */
    const startKey = weather.current.time.slice(0, 13) + ":00";
    let start = times.indexOf(startKey);
    if (start < 0) start = 0;                        // graceful fallback

    const next24 = [];
    for (let i = start; i < Math.min(start + 24, temps.length); i++) {
      next24.push({ time: times[i], temp: temps[i], day: isDay[i] !== 0 });
    }

    const min = Math.min(...next24.map((h) => h.temp));
    const max = Math.max(...next24.map((h) => h.temp));
    /* The warmest and coldest hour each carry a pinned reading, so the
       day's range reads at a glance without hovering. */
    const iMax = next24.findIndex((h) => h.temp === max);
    const iMin = next24.findIndex((h) => h.temp === min);

    chart.innerHTML = "";
    const sum = document.getElementById("chart-summary");
    if (sum && next24.length) {
      const mean = next24.reduce((s, h) => s + h.temp, 0) / next24.length;
      const tAt = (i) => (next24[i] ? next24[i].time.slice(11, 16) : "—");
      sum.innerHTML =
        '<span class="cs-chip">High <b>' + Math.round(max) + '°</b> · ' + tAt(iMax) + "</span>" +
        '<span class="cs-chip">Low <b>' + Math.round(min) + '°</b> · ' + tAt(iMin) + "</span>" +
        '<span class="cs-chip">Mean <b>' + mean.toFixed(1) + '°</b></span>' +
        '<span class="cs-chip cs-chip--note">night hours tinted blue</span>';
    }
    next24.forEach((hour, i) => {
      // Map the temperature into a 15%–100% height range so even the
      // coldest hour stays visible.
      const ratio = max === min ? 0.5 : (hour.temp - min) / (max - min);
      const heightPct = (15 + ratio * 85).toFixed(1);

      const pin =
        i === iMax ? '<span class="chart-val chart-val--pin chart-val--hi">' +
                      Math.round(hour.temp) + "°</span>" :
        i === iMin ? '<span class="chart-val chart-val--pin chart-val--lo">' +
                      Math.round(hour.temp) + "°</span>" : "";

      const col = document.createElement("div");
      col.className = "chart-col";
      col.title = hour.time.replace("T", " ") + " — " +
        hour.temp.toFixed(1) + "°C";                 // native tooltip
      col.innerHTML =
        '<div class="chart-bar-area">' +
          '<div class="chart-bar' + (hour.day ? "" : " chart-bar--night") +
          '" style="height:' + heightPct + '%">' +
            '<span class="chart-val">' + Math.round(hour.temp) + "°</span>" +
            pin +
          "</div>" +
        "</div>" +
        '<span class="chart-mark" aria-hidden="true">' +
          (hour.day ? WX_MINI.day : WX_MINI.night) + "</span>" +
        '<span class="chart-hour">' + hour.time.slice(11, 16) + "</span>";
      chart.appendChild(col);
    });
  }

  /* ---- 10e. The main load cycle ---- */
  async function loadWeather() {
    const city = getCurrentCity();
    const refreshBtn = document.getElementById("wx-refresh");
    setPill(pill, "syncing", "SYNCING");
    alertBox.hidden = true;
    refreshBtn.disabled = true;

    try {
      const [weather, air] = await Promise.all([
        fetchJSON(CONFIG.buildWeatherUrl(city)),
        fetchJSON(CONFIG.buildAirQualityUrl(city)),
      ]);

      renderCurrent(weather);
      renderAirQuality(air);
      renderHourlyChart(weather);
      renderDaily(weather);
      // Update the page subtitle with the selected city.
      if (pageSub) {
        // The coordinate pair is wrapped in a no-break span so it can
        // never split mid-parenthesis across two lines.
        const coords =
          `<span style="white-space:nowrap">(` +
          `${city.latitude.toFixed(4)}° ${city.latitude >= 0 ? "N" : "S"}, ` +
          `${city.longitude.toFixed(4)}° ${city.longitude >= 0 ? "E" : "W"})</span>`;
        pageSub.innerHTML =
          `Current conditions and air quality for ` +
          `<strong>${escapeHTML(city.name)}</strong>` +
          (currentCityIsAuto
            ? ` <span class="mono dim">· your location</span>` : "") +
          ` ${coords} — ` +
          `fetched live from Open-Meteo the moment this page loaded.`;
      }

      setPill(pill, "online", "LIVE");
      document.getElementById("wx-updated").textContent = nowUTC() + " UTC";
    } catch (err) {
      setPill(pill, "error", "OFFLINE");
      alertBox.hidden = false;
      console.error("[TerraLive] Open-Meteo failed:", err);
    } finally {
      refreshBtn.disabled = false;
    }
  }

  document.getElementById("wx-refresh").addEventListener("click", loadWeather);
  // The first load itself is fired by whenLocationReady() at the end
  // of 10a — straight onto the visitor's own city whenever the fast
  // IP fix (or a cached one) lands inside the wait budget.
}

/* Register for the bootstrap in js/app.js, which runs this module
   when <body data-page="weather"> loads. */
(window.TERRALIVE_PAGES = window.TERRALIVE_PAGES || {})["weather"] = initWeatherPage;
