const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ForecastUtils = require("../static/forecast.js");

function createApp(fetch) {
  const elements = new Map();
  const document = {
    activeElement: null,
    createElement: () => new Element(),
    createElementNS: () => new Element(),
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    }
  };
  class Element {
    constructor() {
      this.children = [];
      this.attributes = {};
      this.listeners = {};
      this.style = {};
      this.dataset = {};
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) {
      if (this.children.includes(document.activeElement)) document.activeElement = null;
      this.children = children;
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    querySelector(selector) {
      return selector === '[aria-pressed="true"]'
        ? this.children.find(child => child.attributes["aria-pressed"] === "true") || null
        : null;
    }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    scrollIntoView() {}
    focus() { document.activeElement = this; }
    dispatch(name) { return this.listeners[name]({ preventDefault() {}, target: this }); }
  }
  const context = vm.createContext({ document, ForecastUtils, fetch, AbortController, URLSearchParams });
  vm.runInContext(fs.readFileSync(require.resolve("../static/app.js"), "utf8"), context);
  return { document, context, element: id => document.getElementById(id) };
}

function response(results) {
  return { ok: true, json: async () => ({ results }) };
}

test("selecting a day retains focus and updates the selected day", () => {
  const app = createApp(() => { throw new Error("Unexpected request"); });
  const hourly = {
    time: [Date.parse("2024-01-01T12:00:00Z") / 1000, Date.parse("2024-01-02T12:00:00Z") / 1000],
    wave_height: [1, 2], wave_period: [8, 9], wave_direction: [90, 180],
    swell_wave_height: [0.8, 1.8], swell_wave_period: [7, 8], swell_wave_direction: [90, 180]
  };
  app.context.fixture = {
    hourly, timezone: "UTC",
    hourly_units: { wave_height: "m", wave_period: "s", swell_wave_height: "m", swell_wave_period: "s" }
  };
  vm.runInContext(`
    state.forecast = fixture;
    state.days = groupDays(fixture.hourly.time, fixture.timezone);
    state.day = [...state.days.keys()][0];
    render();
  `, app.context);
  const [first, second] = app.element("day-selector").children;
  second.focus();
  second.dispatch("click");
  assert.equal(app.document.activeElement, second);
  assert.equal(first.attributes["aria-pressed"], "false");
  assert.equal(second.attributes["aria-pressed"], "true");
  assert.equal(app.element("wave-value").textContent, "2.0");
});

test("invalid trimmed search clears previous selectable results", async () => {
  const app = createApp(async () => response([{ name: "Coast", latitude: 1, longitude: 2 }]));
  const query = app.element("location-query");
  query.value = "Coast";
  await app.element("search-form").dispatch("submit");
  assert.equal(app.element("search-results").children.length, 1);
  query.value = " a";
  await app.element("search-form").dispatch("submit");
  assert.equal(app.element("search-results").children.length, 0);
  assert.equal(app.element("search-status").textContent, "Enter at least two characters.");
});

test("invalid search aborts pending requests and ignores their late results or errors", async () => {
  for (const outcome of ["result", "error"]) {
    let settle;
    let signal;
    let requests = 0;
    const app = createApp((_url, options) => {
      requests++;
      if (requests > 1) return Promise.resolve(response([]));
      signal = options.signal;
      return new Promise((resolve, reject) => {
        settle = outcome === "result"
          ? () => resolve(response([{ name: "Stale", latitude: 1, longitude: 2 }]))
          : () => reject(new Error("Late failure"));
      });
    });
    app.element("location-query").value = "Coast";
    const pending = app.element("search-form").dispatch("submit");
    app.element("location-query").value = " a";
    await app.element("search-form").dispatch("submit");
    assert.equal(signal.aborted, true);
    settle();
    await pending;
    assert.equal(app.element("search-results").children.length, 0);
    assert.equal(app.element("search-status").textContent, "Enter at least two characters.");
    app.element("location-query").value = "Coast";
    await app.element("search-form").dispatch("submit");
    assert.equal(requests, 2);
  }
});

test("editing a search clears old results before native validation can block submission", async () => {
  for (const value of ["", "a", "Different coast"]) {
    const app = createApp(async () => response([{ name: "Coast", latitude: 1, longitude: 2 }]));
    const query = app.element("location-query");
    query.value = "Coast";
    await app.element("search-form").dispatch("submit");
    assert.equal(app.element("search-results").children.length, 1);
    query.value = value;
    query.dispatch("input");
    assert.equal(app.element("search-results").children.length, 0);
    assert.equal(app.element("search-status").textContent, "");
  }
});

test("editing a search aborts a pending request and ignores its late response", async () => {
  let resolveFetch;
  let signal;
  const app = createApp((_url, options) => {
    signal = options.signal;
    return new Promise(resolve => { resolveFetch = resolve; });
  });
  const query = app.element("location-query");
  query.value = "Coast";
  const pending = app.element("search-form").dispatch("submit");
  query.value = "a";
  query.dispatch("input");
  assert.equal(signal.aborted, true);
  resolveFetch(response([{ name: "Stale", latitude: 1, longitude: 2 }]));
  await pending;
  assert.equal(app.element("search-results").children.length, 0);
  assert.equal(app.element("search-status").textContent, "");
});

function forecastFixture() {
  const start = Date.parse("2024-01-01T00:00:00Z") / 1000;
  return {
    timezone: "UTC",
    hourly: {
      time: [start, start + 3600, start + 7200],
      wave_height: [1, 1, 1], wave_period: [9, 9, 9], wave_direction: [90, 90, 90],
      swell_wave_height: [1, 1, 1], swell_wave_period: [10, 10, 10], swell_wave_direction: [90, 90, 90]
    },
    hourly_units: { wave_height: "m", wave_period: "s", swell_wave_height: "m", swell_wave_period: "s" }
  };
}

function jsonResponse(data) {
  return { ok: true, json: async () => data };
}

test("default location loads its forecast, map, slots, and timestamp-matched wind", async () => {
  const forecast = forecastFixture();
  const requests = [];
  const wind = {
    hourly: {
      time: [...forecast.hourly.time].reverse(),
      wind_speed_10m: [8, 6, 4], wind_direction_10m: [180, 90, 0]
    },
    hourly_units: { wind_speed_10m: "km/h", wind_direction_10m: "°" }
  };
  const app = createApp(async url => {
    requests.push(url);
    return jsonResponse(url.startsWith("/api/wind?") ? wind : forecast);
  });
  await vm.runInContext("initializeDefault()", app.context);
  await new Promise(setImmediate);
  assert.ok(requests.some(url => url.includes("latitude=43.31283") && url.includes("longitude=-1.97499")));
  assert.equal(app.element("location-name").textContent, "Donostia / San Sebastian, Basque Country, Spain");
  assert.equal(app.element("map-card").hidden, false);
  assert.match(app.element("location-map").src, /openstreetmap\.org\/export\/embed\.html/);
  assert.equal(app.element("slot-selector").children.length, 8);
  assert.equal(app.element("slot-selector").children[0].children[1].textContent, "Green estimate");
  assert.equal(app.element("wind-value").textContent, "8.0 km/h · 180° S");
});

test("manual location wins when an earlier default forecast completes late", async () => {
  const forecast = forecastFixture();
  let resolveDefault;
  const app = createApp(url => {
    if (url.startsWith("/api/forecast?") && url.includes("43.31283")) {
      return new Promise(resolve => { resolveDefault = resolve; });
    }
    if (url.startsWith("/api/wind?")) {
      return Promise.resolve({ ok: false, json: async () => ({ error: "Wind service unavailable." }) });
    }
    return Promise.resolve(jsonResponse(forecast));
  });
  const initial = vm.runInContext("initializeDefault()", app.context);
  app.element("location-query").value = "New search";
  app.element("location-query").dispatch("input");
  app.context.location = { name: "Zarautz", region: "Basque Country", country: "Spain", latitude: 43.28, longitude: -2.17 };
  await vm.runInContext("selectLocation(location)", app.context);
  resolveDefault(jsonResponse(forecast));
  await initial;
  await new Promise(setImmediate);
  assert.equal(app.element("location-name").textContent, "Zarautz, Basque Country, Spain");
  assert.equal(app.element("location-query").value, "Zarautz, Basque Country, Spain");
  assert.match(app.element("location-map").src, /marker=43.28%2C-2.17/);
  assert.equal(app.element("dashboard").hidden, false);
  assert.equal(app.element("wind-value").textContent, "Unavailable");
  assert.match(app.element("wind-status").textContent, /Wind service unavailable/);
});

test("default forecast completion preserves text edited during loading", async () => {
  let resolveForecast;
  const app = createApp(url => url.startsWith("/api/forecast?")
    ? new Promise(resolve => { resolveForecast = resolve; })
    : Promise.resolve({ ok: false, json: async () => ({ error: "Unavailable" }) }));
  const initial = vm.runInContext("initializeDefault()", app.context);
  app.element("location-query").value = "Zarautz";
  app.element("location-query").dispatch("input");
  resolveForecast(jsonResponse(forecastFixture()));
  await initial;
  assert.equal(app.element("location-query").value, "Zarautz");
});

test("slot and slider selections stay synchronized without losing slot focus", async () => {
  const forecast = forecastFixture();
  for (const [key, values] of Object.entries(forecast.hourly)) {
    forecast.hourly[key] = key === "time"
      ? [...values, ...values.map(value => value + 3 * 3600)]
      : [...values, ...values];
  }
  const app = createApp(url => Promise.resolve(url.startsWith("/api/wind?")
    ? { ok: false, json: async () => ({ error: "Unavailable" }) }
    : jsonResponse(forecast)));
  await vm.runInContext("initializeDefault()", app.context);
  const [first, second] = app.element("slot-selector").children;
  first.focus();
  first.dispatch("click");
  assert.equal(app.document.activeElement, first);
  assert.equal(first.attributes["aria-pressed"], "true");
  assert.equal(second.attributes["aria-pressed"], "false");
  assert.equal(Number(app.element("hour-slider").value), 0);
  app.element("hour-slider").value = "4";
  app.element("hour-slider").dispatch("input");
  assert.equal(app.element("slot-selector").children[1].attributes["aria-pressed"], "true");
  const selected = app.element("slot-selector").children[1];
  selected.focus();
  selected.dispatch("click");
  assert.equal(Number(app.element("hour-slider").value), 3);
  assert.equal(app.document.activeElement, selected);
});

test("missing wind components are explicit while available components remain visible", async () => {
  for (const [speed, bearing, expectedValue, missing] of [
    [null, 90, "Unavailable · 90° E", "speed"],
    [5, null, "5.0 km/h · Unavailable", "direction"],
    [null, null, "Unavailable · Unavailable", "speed and direction"]
  ]) {
    const forecast = forecastFixture();
    const wind = {
      hourly: { time: forecast.hourly.time, wind_speed_10m: [speed, speed, speed], wind_direction_10m: [bearing, bearing, bearing] },
      hourly_units: { wind_speed_10m: "km/h", wind_direction_10m: "°" }
    };
    const app = createApp(url => Promise.resolve(jsonResponse(url.startsWith("/api/wind?") ? wind : forecast)));
    await vm.runInContext("initializeDefault()", app.context);
    await new Promise(setImmediate);
    assert.equal(app.element("wind-value").textContent, expectedValue);
    assert.match(app.element("wind-status").textContent, new RegExp(`Wind ${missing} unavailable`));
    assert.equal(app.element("dashboard").hidden, false);
  }
});

test("unsupported swell units do not count as valid hours", async () => {
  const forecast = forecastFixture();
  forecast.hourly_units.swell_wave_height = "ft";
  const app = createApp(url => Promise.resolve(url.startsWith("/api/wind?")
    ? { ok: false, json: async () => ({ error: "Unavailable" }) }
    : jsonResponse(forecast)));
  await vm.runInContext("initializeDefault()", app.context);
  const slot = app.element("slot-selector").children[0];
  assert.equal(slot.children[1].textContent, "Unavailable");
  assert.equal(slot.children[2].textContent, "0/3 valid hours");
});
