const test = require("node:test");
const assert = require("node:assert/strict");
const { localDay, groupDays, formatTime, direction } = require("../static/forecast.js");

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
