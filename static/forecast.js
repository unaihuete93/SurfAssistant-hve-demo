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

  // Hourly timestamps are Unix seconds on a UTC-hour grid anchored to the first
  // timestamp (which need not fall on a whole UTC hour). Return eight
  // slots per local date from the first through last observation, including
  // empty slots/dates. Samples retain their input index and timestamp.
  // Coverage counts distinct expected instants; missingTimestamps identifies
  // absent instants, while partial means at least one expected instant is absent.
  function groupSlots(times, timezone) {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", hourCycle: "h23"
    });
    function localParts(timestamp) {
      const parts = formatter.formatToParts(new Date(timestamp * 1000));
      const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
      return { date: `${values.year}-${values.month}-${values.day}`, hour: Number(values.hour) };
    }

    const observations = times.map((timestamp, index) => {
      if (typeof timestamp !== "number" || !Number.isFinite(timestamp) ||
          Number.isNaN(new Date(timestamp * 1000).getTime())) {
        throw new RangeError("Invalid hourly timestamp");
      }
      return { timestamp, index, ...localParts(timestamp) };
    });
    if (!observations.length) return [];

    const phase = ((observations[0].timestamp % 3600) + 3600) % 3600;
    const dates = observations.map(sample => sample.date).sort();
    const first = Date.parse(`${dates[0]}T00:00:00Z`);
    const last = Date.parse(`${dates[dates.length - 1]}T00:00:00Z`);
    const slots = [];
    const byKey = new Map();
    for (let day = first; day <= last; day += 86400000) {
      const date = new Date(day).toISOString().slice(0, 10);
      for (let startHour = 0; startHour < 24; startHour += 3) {
        const slot = {
          date, startHour, endHour: startHour + 3, samples: [],
          expectedTimestamps: [], missingTimestamps: []
        };
        slots.push(slot);
        byKey.set(`${date}/${startHour}`, slot);
      }
      // UTC offsets fit within this window, including transitions. Enumerating
      // UTC instants also handles fractional offsets and repeated local hours.
      for (let instant = day - 86400000; instant < day + 2 * 86400000; instant += 3600000) {
        const timestamp = instant / 1000 + phase;
        const local = localParts(timestamp);
        if (local.date === date) {
          byKey.get(`${date}/${Math.floor(local.hour / 3) * 3}`).expectedTimestamps.push(timestamp);
        }
      }
    }
    for (const { date, hour, index, timestamp } of observations) {
      byKey.get(`${date}/${Math.floor(hour / 3) * 3}`).samples.push({ index, timestamp });
    }
    for (const slot of slots) {
      const observed = new Set(slot.samples.map(sample => sample.timestamp));
      slot.missingTimestamps = slot.expectedTimestamps.filter(timestamp => !observed.has(timestamp));
      slot.coverage = {
        expected: slot.expectedTimestamps.length,
        observed: slot.expectedTimestamps.length - slot.missingTimestamps.length
      };
      slot.partial = slot.missingTimestamps.length > 0;
    }
    return slots;
  }

  // Returns the slot plus coverage.valid (distinct expected instants whose
  // included samples all have valid metrics), averages, and rating. Ratings
  // are illustrative estimates, not safety limits; partial remains explicit.
  function rateSlot(slot, hourly, units) {
    const samples = slot.samples;
    const heights = hourly?.swell_wave_height;
    const periods = hourly?.swell_wave_period;
    const supportedUnits = units?.swell_wave_height === "m" && units?.swell_wave_period === "s";
    const validMetric = value => typeof value === "number" && Number.isFinite(value) && value >= 0;
    const validSample = sample => validMetric(heights?.[sample.index]) && validMetric(periods?.[sample.index]);
    const expected = new Set(slot.expectedTimestamps);
    const validInstants = new Set();
    const invalidInstants = new Set();
    for (const sample of samples) {
      if (!expected.has(sample.timestamp)) continue;
      (validSample(sample) ? validInstants : invalidInstants).add(sample.timestamp);
    }
    for (const timestamp of invalidInstants) validInstants.delete(timestamp);
    const result = {
      ...slot, coverage: { ...slot.coverage, valid: supportedUnits ? validInstants.size : 0 },
      averages: null, rating: "unavailable"
    };
    if (!supportedUnits ||
        new Set(samples.map(sample => sample.timestamp)).size !== samples.length ||
        !samples.length || !samples.every(validSample)) return result;

    const height = samples.reduce((sum, sample) => sum + heights[sample.index] / samples.length, 0);
    const period = samples.reduce((sum, sample) => sum + periods[sample.index] / samples.length, 0);
    if (!Number.isFinite(height) || !Number.isFinite(period)) return result;
    result.averages = { swell_wave_height: height, swell_wave_period: period };
    if (height >= 0.5 && height <= 2 && period >= 10) result.rating = "green";
    else if (height >= 0.3 && height <= 2.5 && period >= 7) result.rating = "yellow";
    else result.rating = "red";
    return result;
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

  const api = { localDay, groupDays, groupSlots, rateSlot, formatTime, direction };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ForecastUtils = api;
})(globalThis);
