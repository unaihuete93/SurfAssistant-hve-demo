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
