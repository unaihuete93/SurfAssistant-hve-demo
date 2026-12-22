const test = require("node:test");
const assert = require("node:assert/strict");
const { localDay, groupDays, groupSlots, rateSlot, formatTime, direction } = require("../static/forecast.js");

test("groups forecast hours in the location timezone, not the browser timezone", () => {
  const times = [
    Date.parse("2024-01-01T22:00:00Z") / 1000,
    Date.parse("2024-01-01T23:00:00Z") / 1000
  ];
  assert.equal(localDay(times[0], "Europe/Madrid"), "2024-01-01");
  assert.equal(localDay(times[1], "Europe/Madrid"), "2024-01-02");
  assert.deepEqual([...groupDays(times, "Europe/Madrid").values()], [[0], [1]]);
});

test("formats daylight-saving transition using the correct local offset", () => {
  const before = Date.parse("2024-03-31T00:30:00Z") / 1000;
  const after = Date.parse("2024-03-31T01:30:00Z") / 1000;
  const options = { hour: "2-digit", minute: "2-digit", hour12: false };
  assert.equal(formatTime(before, "Europe/Madrid", options), "01:30");
  assert.equal(formatTime(after, "Europe/Madrid", options), "03:30");
});

test("limits the forecast to seven local days when daylight saving adds a partial eighth", () => {
  const start = Date.parse("2024-03-25T23:00:00Z") / 1000;
  const times = Array.from({ length: 168 }, (_, hour) => start + hour * 3600);
  assert.equal(groupDays(times, "Europe/Madrid").size, 8);
  assert.equal(groupDays(times, "Europe/Madrid", 7).size, 7);
});

test("formats compass directions and unavailable values", () => {
  assert.equal(direction(0), "0° N");
  assert.equal(direction(90), "90° E");
  assert.equal(direction(359), "359° N");
  assert.equal(direction(null), "—");
});

const utc = text => Date.parse(text) / 1000;
const units = { swell_wave_height: "m", swell_wave_period: "s" };
const slotFor = (slots, date, startHour) => slots.find(slot => slot.date === date && slot.startHour === startHour);

test("groups actual samples into local slots and reports missing hours and empty dates", () => {
  const times = [
    utc("2024-01-03T02:00:00Z"),
    utc("2024-01-01T00:00:00Z"),
    utc("2024-01-01T02:00:00Z")
  ];
  const slots = groupSlots(times, "UTC");
  assert.equal(slots.length, 24);
  const slot = slotFor(slots, "2024-01-01", 0);
  assert.deepEqual(slot.samples, [{ index: 1, timestamp: times[1] }, { index: 2, timestamp: times[2] }]);
  assert.deepEqual(slot.expectedTimestamps, [times[1], utc("2024-01-01T01:00:00Z"), times[2]]);
  assert.deepEqual(slot.missingTimestamps, [utc("2024-01-01T01:00:00Z")]);
  assert.deepEqual(slot.coverage, { expected: 3, observed: 2 });
  assert.equal(slot.partial, true);
  assert.equal(slotFor(slots, "2024-01-02", 21).samples.length, 0);
  assert.deepEqual(groupSlots([], "UTC"), []);
});

test("rates slot-average swell at inclusive color boundaries", () => {
  const times = [0, 3600, 7200];
  const slot = groupSlots(times, "UTC")[0];
  const cases = [
    [0.5, 10, "green"], [2, 10, "green"], [1, 9.99, "yellow"],
    [0.3, 7, "yellow"], [2.5, 7, "yellow"],
    [0.299, 12, "red"], [2.501, 12, "red"], [1, 6.99, "red"]
  ];
  for (const [height, period, expected] of cases) {
    const hourly = { swell_wave_height: [height, height, height], swell_wave_period: [period, period, period] };
    const rated = rateSlot(slot, hourly, units);
    assert.equal(rated.rating, expected, `${height} m, ${period} s`);
    assert.equal(rated.partial, false);
    assert.deepEqual(rated.coverage, { expected: 3, observed: 3, valid: 3 });
  }
  const rated = rateSlot(slot, {
    swell_wave_height: [0.2, 0.8, 2], swell_wave_period: [8, 10, 12]
  }, units);
  assert.deepEqual(rated.averages, { swell_wave_height: 1, swell_wave_period: 10 });
  assert.equal(rated.rating, "green");
});

test("rates valid partial slots but makes missing metrics and unsupported units unavailable", () => {
  const slot = groupSlots([0, 7200], "UTC")[0];
  const hourly = { swell_wave_height: [1, 1], swell_wave_period: [10, 10] };
  const rated = rateSlot(slot, hourly, units);
  assert.equal(rated.rating, "green");
  assert.equal(rated.partial, true);
  assert.deepEqual(rated.missingTimestamps, [3600]);
  assert.deepEqual(rated.coverage, { expected: 3, observed: 2, valid: 2 });
  for (const invalid of [null, undefined, NaN, Infinity, -1, "1"]) {
    const result = rateSlot(slot, { ...hourly, swell_wave_height: [1, invalid] }, units);
    assert.equal(result.rating, "unavailable");
    assert.equal(result.averages, null);
    assert.equal(result.coverage.valid, 1);
  }
  assert.equal(rateSlot(slot, { ...hourly, swell_wave_period: [10] }, units).rating, "unavailable");
  for (const unsupported of [{ ...units, swell_wave_height: "ft" }, { ...units, swell_wave_period: "seconds" }]) {
    const result = rateSlot(slot, hourly, unsupported);
    assert.equal(result.rating, "unavailable");
    assert.equal(result.coverage.valid, 0);
    assert.equal(result.coverage.observed, 2);
  }
  assert.equal(rateSlot(groupSlots([0], "UTC")[1], hourly, units).rating, "unavailable");
});

test("accounts for Madrid daylight-saving gaps and repeated hours", () => {
  const spring = [utc("2024-03-30T23:00:00Z"), utc("2024-03-31T00:00:00Z")];
  const springSlot = slotFor(groupSlots(spring, "Europe/Madrid"), "2024-03-31", 0);
  assert.deepEqual(springSlot.expectedTimestamps, spring);
  assert.deepEqual(springSlot.coverage, { expected: 2, observed: 2 });
  assert.equal(springSlot.partial, false);

  const autumn = [
    utc("2024-10-26T22:00:00Z"), utc("2024-10-26T23:00:00Z"),
    utc("2024-10-27T00:00:00Z"), utc("2024-10-27T01:00:00Z")
  ];
  const autumnSlot = slotFor(groupSlots(autumn, "Europe/Madrid"), "2024-10-27", 0);
  assert.deepEqual(autumnSlot.expectedTimestamps, autumn);
  assert.deepEqual(autumnSlot.coverage, { expected: 4, observed: 4 });
  assert.equal(autumnSlot.partial, false);
  const missing = slotFor(groupSlots(autumn.filter((_, i) => i !== 2), "Europe/Madrid"), "2024-10-27", 0);
  assert.deepEqual(missing.missingTimestamps, [autumn[2]]);
  assert.equal(missing.partial, true);
});

test("uses UTC hourly instants for fractional-hour offsets and transitions", () => {
  const kathmandu = [utc("2024-01-01T19:00:00Z"), utc("2024-01-01T20:00:00Z"), utc("2024-01-01T21:00:00Z")];
  const slot = slotFor(groupSlots(kathmandu, "Asia/Kathmandu"), "2024-01-02", 0);
  assert.deepEqual(slot.expectedTimestamps, kathmandu);
  assert.equal(slot.partial, false);
  const localHourAligned = [utc("2024-01-01T18:15:00Z"), utc("2024-01-01T19:15:00Z"), utc("2024-01-01T20:15:00Z")];
  const aligned = slotFor(groupSlots(localHourAligned, "Asia/Kathmandu"), "2024-01-02", 0);
  assert.deepEqual(aligned.expectedTimestamps, localHourAligned);
  assert.equal(aligned.partial, false);
  const lordHowe = [utc("2024-10-05T14:00:00Z"), utc("2024-10-05T15:00:00Z")];
  const transition = slotFor(groupSlots(lordHowe, "Australia/Lord_Howe"), "2024-10-06", 0);
  assert.deepEqual(transition.expectedTimestamps, lordHowe);
  assert.equal(transition.partial, false);
});

test("duplicate timestamps do not inflate coverage or conceal invalid samples", () => {
  const slot = groupSlots([0, 0, 3600, 7200], "UTC")[0];
  assert.deepEqual(slot.coverage, { expected: 3, observed: 3 });
  const rated = rateSlot(slot, {
    swell_wave_height: [1, null, 1, 1], swell_wave_period: [10, 10, 10, 10]
  }, units);
  assert.equal(rated.coverage.valid, 2);
  assert.equal(rated.rating, "unavailable");
  assert.equal(rateSlot(slot, {
    swell_wave_height: [1, 2, 1, 1], swell_wave_period: [10, 10, 10, 10]
  }, units).rating, "unavailable");
});
