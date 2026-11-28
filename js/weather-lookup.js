/* =====================================================================
   TERRALIVE — live planetary data · weather-lookup
   WMO weather codes, the hand-drawn SVG
   weather symbols, US AQI categories and the magnitude colour ramp.
   Loaded as a classic <script> after js/app.js — everything shares one
   global scope, so no imports are needed and file:// pages keep working.
===================================================================== */

/* =====================================================================
   3. WEATHER LOOKUP — WMO codes, stroke icons, data colours
===================================================================== */

/* Open-Meteo sends a numeric WMO weather code, not text — we translate
   it ourselves. (`icon` also keeps the METAR shorthand for
   aviation-literate readers.) */
const WEATHER_CODES = {
  0:  { label: "Clear sky",                 icon: "SKC"  },
  1:  { label: "Mainly clear",              icon: "FEW"  },
  2:  { label: "Partly cloudy",             icon: "SCT"  },
  3:  { label: "Overcast",                  icon: "BKN"  },
  45: { label: "Fog",                       icon: "FG"   },
  48: { label: "Depositing rime fog",       icon: "FG"   },
  51: { label: "Light drizzle",             icon: "DZ"   },
  53: { label: "Moderate drizzle",          icon: "DZ"   },
  55: { label: "Dense drizzle",             icon: "DZ"   },
  56: { label: "Light freezing drizzle",    icon: "FZDZ" },
  57: { label: "Dense freezing drizzle",    icon: "FZDZ" },
  61: { label: "Slight rain",               icon: "RA"   },
  63: { label: "Moderate rain",             icon: "RA"   },
  65: { label: "Heavy rain",                icon: "RA"   },
  66: { label: "Light freezing rain",       icon: "FZRA" },
  67: { label: "Heavy freezing rain",       icon: "FZRA" },
  71: { label: "Slight snowfall",           icon: "SN"   },
  73: { label: "Moderate snowfall",         icon: "SN"   },
  75: { label: "Heavy snowfall",            icon: "SN"   },
  77: { label: "Snow grains",               icon: "SN"   },
  80: { label: "Slight rain showers",       icon: "SHRA" },
  81: { label: "Moderate rain showers",     icon: "SHRA" },
  82: { label: "Violent rain showers",      icon: "SHRA" },
  85: { label: "Slight snow showers",       icon: "SHSN" },
  86: { label: "Heavy snow showers",        icon: "SHSN" },
  95: { label: "Thunderstorm",              icon: "TS"   },
  96: { label: "Thunderstorm with hail",    icon: "TS"   },
  99: { label: "Thunderstorm, heavy hail",  icon: "TS"   },
};

/* Weather symbols — hand-drawn on a 64×64 grid. Every shape carries a
   wx-* class; the colours come from CSS custom properties in style.css,
   and the same stylesheet provides the quiet motion: rays that rotate,
   clouds that drift, rain that falls. Reduced-motion users simply get
   the still frame. Day and night variants share one cloud, one sun,
   one moon. */
const WX_CLOUD_PATH =
  "M22 44 C16.3 44 11.7 39.4 11.7 33.7 C11.7 28 16.3 23.4 22 23.4 " +
  "C22.6 16.6 28.2 11.2 35 11.2 C41.8 11.2 47.4 16.6 48 23.4 " +
  "C52.9 23.9 56.8 28 56.8 32.9 C56.8 39 52.4 44 46.3 44 Z";
const WX_CLOUD =
  '<path class="wx-cloud" d="' + WX_CLOUD_PATH + '"/>';
const WX_CLOUD_BACK =
  '<path class="wx-cloud wx-cloud--back" transform="translate(5,-3) scale(0.78)" d="' +
  WX_CLOUD_PATH + '"/>';
/* The same cloud lifted 6 px, leaving room for precipitation below. */
const WX_CLOUD_HIGH =
  '<g transform="translate(0,-6)"><g class="wx-drift">' + WX_CLOUD + "</g></g>";

/* Small builders so every glyph stays readable at a glance. */
function wxStar(x, y, r, delay) {
  return '<path class="wx-star" style="animation-delay:' + delay + 's" ' +
    'd="M' + x + " " + (y - r) + " V" + (y + r) +
    " M" + (x - r) + " " + y + " H" + (x + r) + '"/>';
}
function wxDrop(x, y, len, delay) {
  return '<line class="wx-drop" style="animation-delay:' + delay + 's" ' +
    'x1="' + x + '" y1="' + y + '" x2="' + (x - 1.5) + '" y2="' + (y + len) + '"/>';
}
function wxFlake(cx, cy, delay) {
  return '<g class="wx-flake" style="animation-delay:' + delay + 's">' +
    '<line x1="' + (cx - 4) + '" y1="' + cy + '" x2="' + (cx + 4) + '" y2="' + cy + '"/>' +
    '<line x1="' + (cx - 2) + '" y1="' + (cy + 3.46) + '" x2="' + (cx + 2) + '" y2="' + (cy - 3.46) + '"/>' +
    '<line x1="' + (cx + 2) + '" y1="' + (cy + 3.46) + '" x2="' + (cx - 2) + '" y2="' + (cy - 3.46) + '"/></g>';
}

const WX_ART = {
  sun:
    '<circle class="wx-halo" cx="32" cy="32" r="16"/>' +
    '<g class="wx-rays">' +
      '<line x1="32" y1="13" x2="32" y2="8"/>' +
      '<line x1="32" y1="51" x2="32" y2="56"/>' +
      '<line x1="13" y1="32" x2="8" y2="32"/>' +
      '<line x1="51" y1="32" x2="56" y2="32"/>' +
      '<line x1="18.6" y1="18.6" x2="15" y2="15"/>' +
      '<line x1="45.4" y1="45.4" x2="49" y2="49"/>' +
      '<line x1="18.6" y1="45.4" x2="15" y2="49"/>' +
      '<line x1="45.4" y1="18.6" x2="49" y2="15"/>' +
    "</g>" +
    '<circle class="wx-sun-core" cx="32" cy="32" r="10.5"/>',
  moon:
    '<g transform="translate(7,10) scale(1.7)">' +
      '<path class="wx-moon" d="M12 3a6.4 6.4 0 0 0 9 9 9 9 0 1 1-9-9Z"/>' +
    "</g>" +
    wxStar(52, 14, 3, 0) + wxStar(55, 33, 2, -1.2) + wxStar(47, 51, 2.6, -2.1),
  sunCloud:
    '<circle class="wx-halo" cx="43" cy="20" r="11"/>' +
    '<g class="wx-rays-static">' +
      '<line x1="43" y1="8.5" x2="43" y2="5"/>' +
      '<line x1="54.5" y1="20" x2="57.5" y2="20"/>' +
      '<line x1="51.1" y1="11.9" x2="53.2" y2="9.8"/>' +
      '<line x1="34.9" y1="11.9" x2="32.8" y2="9.8"/>' +
    "</g>" +
    '<circle class="wx-sun-core" cx="43" cy="20" r="7.5"/>' +
    '<g transform="translate(0,6)"><g class="wx-drift">' + WX_CLOUD + "</g></g>",
  moonCloud:
    '<g transform="translate(28,3) scale(1.25)">' +
      '<path class="wx-moon" d="M12 3a6.4 6.4 0 0 0 9 9 9 9 0 1 1-9-9Z"/>' +
    "</g>" +
    wxStar(13, 14, 2.6, 0) +
    '<g transform="translate(0,6)"><g class="wx-drift">' + WX_CLOUD + "</g></g>",
  cloud:
    '<g class="wx-drift wx-drift--slow">' + WX_CLOUD_BACK + "</g>" +
    '<g class="wx-drift">' + WX_CLOUD + "</g>",
  fog:
    '<g transform="translate(0,-3)"><g class="wx-drift">' + WX_CLOUD + "</g></g>" +
    '<line class="wx-fogline" x1="16" y1="48" x2="48" y2="48"/>' +
    '<line class="wx-fogline" style="animation-delay:-1.3s" x1="20" y1="54" x2="44" y2="54"/>' +
    '<line class="wx-fogline" style="animation-delay:-2.6s" x1="24" y1="60" x2="40" y2="60"/>',
  drizzle:
    WX_CLOUD_HIGH +
    wxDrop(16, 46, 4.5, 0) + wxDrop(25, 48, 4.5, -0.36) + wxDrop(34, 46, 4.5, -0.72) +
    wxDrop(43, 48, 4.5, -1.08) + wxDrop(52, 46, 4.5, -1.44),
  rain:
    WX_CLOUD_HIGH +
    wxDrop(19, 43, 8, 0) + wxDrop(29, 45, 8, -0.45) +
    wxDrop(39, 43, 8, -0.9) + wxDrop(49, 45, 8, -1.35),
  sleet:
    WX_CLOUD_HIGH + wxDrop(19, 43, 8, 0) + wxFlake(34, 52, -0.8) + wxDrop(49, 45, 8, -1.6),
  snow:
    WX_CLOUD_HIGH + wxFlake(20, 45, 0) + wxFlake(34, 51, -0.9) + wxFlake(48, 45, -1.8),
  storm:
    WX_CLOUD_HIGH + wxDrop(16, 42, 7, -0.3) + wxDrop(51, 42, 7, -1.1) +
    '<path class="wx-bolt" d="M31.5 36 L23.5 51 H30 L27 61.5 L40 45.5 H32.5 L37 36 Z"/>',
};

/* WMO code -> <svg> markup, with day/night variants for codes 0–2. */
function weatherIconSvg(code, isDay) {
  let key = "cloud";
  if (code === 0 || code === 1) key = isDay ? "sun" : "moon";
  else if (code === 2)          key = isDay ? "sunCloud" : "moonCloud";
  else if (code === 45 || code === 48)                    key = "fog";
  else if (code === 51 || code === 53 || code === 55)     key = "drizzle";
  else if (code === 56 || code === 57)                    key = "sleet";
  else if ((code >= 61 && code <= 65) ||
           (code >= 80 && code <= 82))                    key = "rain";
  else if (code === 66 || code === 67)                    key = "sleet";
  else if ((code >= 71 && code <= 77) || code === 85 || code === 86) key = "snow";
  else if (code >= 95)                                     key = "storm";
  return '<svg class="wx-icon" viewBox="0 0 64 64" aria-hidden="true">' +
         (WX_ART[key] || WX_ART.cloud) + "</svg>";
}

/* Tiny day/night marks for the hourly chart's hour row. */
const WX_MINI = {
  day:
    '<svg class="wx-mini" viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle class="m-core" cx="12" cy="12" r="4.4"/>' +
    '<g class="m-rays">' +
      '<line x1="12" y1="2.4" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="21.6"/>' +
      '<line x1="2.4" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="21.6" y2="12"/>' +
      '<line x1="5.2" y1="5.2" x2="7" y2="7"/><line x1="17" y1="17" x2="18.8" y2="18.8"/>' +
      '<line x1="5.2" y1="18.8" x2="7" y2="17"/><line x1="17" y1="7" x2="18.8" y2="5.2"/>' +
    "</g></svg>",
  night:
    '<svg class="wx-mini" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path class="m-moon" d="M20.6 13.6A8.4 8.4 0 0 1 10.4 3.4a8.4 8.4 0 1 0 10.2 10.2Z"/>' +
    "</svg>",
};

/* US AQI value -> { label, color, advice } on the official EPA scale.
   Colours come from the site palette (js/app.js). */
function usaqiCategory(aqi) {
  const c = activePalette().aqi;
  if (aqi == null) return { label: "No data", color: c.moderate,
    advice: "The air-quality feed returned no reading for this station." };
  if (aqi <= 50) return { label: "Good", color: c.good,
    advice: "Air quality is satisfactory and air pollution poses little or no risk." };
  if (aqi <= 100) return { label: "Moderate", color: c.moderate,
    advice: "Acceptable air quality, though unusually sensitive people should watch prolonged outdoor exertion." };
  if (aqi <= 150) return { label: "Sensitive Groups", color: c.sensitive,
    advice: "Members of sensitive groups (children, elderly, asthmatics) may experience health effects." };
  if (aqi <= 200) return { label: "Unhealthy", color: c.unhealthy,
    advice: "Everyone may begin to experience health effects on prolonged exposure." };
  if (aqi <= 300) return { label: "Very Unhealthy", color: c.very,
    advice: "Health alert — everyone may experience serious health effects." };
  return { label: "Hazardous", color: c.hazardous,
    advice: "Health emergency — everyone is likely to be affected." };
}

/* Earthquake magnitude -> colour, from the site palette ramp. */
function magnitudeColor(mag) {
  const ramp = activePalette().mag;
  for (const step of ramp) {
    if (mag >= step.min) return step.color;
  }
  return ramp[ramp.length - 1].color;
}
