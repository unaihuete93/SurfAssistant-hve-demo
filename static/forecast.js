(function (root) {
  "use strict";

  function localDay(timestamp, timezone) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date(timestamp * 1000));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function groupDays(times, timezone, maxDays = Infinity) {
    const days = new Map();
    times.forEach((time, index) => {
      const key = localDay(time, timezone);
      if (!days.has(key)) {
        if (days.size >= maxDays) return;
        days.set(key, []);
      }
      days.get(key).push(index);
    });
    return days;
  }

  function formatTime(timestamp, timezone, options) {
    return new Intl.DateTimeFormat("en", { timeZone: timezone, ...options }).format(new Date(timestamp * 1000));
  }

  function direction(value) {
    if (value === null || !Number.isFinite(value)) return "—";
    const names = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
    const normalized = ((value % 360) + 360) % 360;
    return `${Math.round(normalized)}° ${names[Math.round(normalized / 22.5) % 16]}`;
  }

  const api = { localDay, groupDays, formatTime, direction };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ForecastUtils = api;
})(globalThis);
