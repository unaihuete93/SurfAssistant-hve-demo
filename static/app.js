"use strict";

const $ = id => document.getElementById(id);
const { groupDays, formatTime, direction } = ForecastUtils;
const state = {
  forecast: null,
  days: new Map(),
  day: null,
  hour: 0,
  selectedLocation: null,
  request: null,
  searchRequest: null,
  searchCache: new Map()
};

async function getJSON(url, signal) {
  const response = await fetch(url, { signal });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an unreadable response. Please try again.");
  }
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

function message(element, title, description) {
  element.replaceChildren();
  const icon = document.createElement("span");
  icon.className = "empty-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "≈";
  const heading = document.createElement("h3");
  heading.textContent = title;
  const body = document.createElement("p");
  body.textContent = description;
  element.append(icon, heading, body);
  element.hidden = false;
}

function clearSearch() {
  if (state.searchRequest) {
    state.searchRequest.abort();
    state.searchRequest = null;
  }
  $("search-results").replaceChildren();
  $("search-status").textContent = "";
}

$("location-query").addEventListener("input", clearSearch);

$("search-form").addEventListener("submit", async event => {
  event.preventDefault();
  const query = $("location-query").value.trim();
  clearSearch();
  if (query.length < 2) {
    $("search-status").textContent = "Enter at least two characters.";
    return;
  }
  const controller = new AbortController();
  state.searchRequest = controller;
  $("search-status").textContent = "Searching locations…";
  try {
    let data = state.searchCache.get(query.toLowerCase());
    if (!data) {
      data = await getJSON(`/api/search?${new URLSearchParams({ q: query })}`, controller.signal);
      if (controller.signal.aborted) return;
      state.searchCache.set(query.toLowerCase(), data);
    }
    if (controller.signal.aborted) return;
    if (!data.results.length) {
      $("search-status").textContent = "No matching places found. Try another location.";
      return;
    }
    $("search-status").textContent = `${data.results.length} matching ${data.results.length === 1 ? "place" : "places"}. Select one to view its forecast.`;
    for (const location of data.results) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      const title = document.createElement("strong");
      title.textContent = location.name;
      const subtitle = document.createElement("span");
      subtitle.className = "result-meta";
      subtitle.textContent = [location.region, location.country].filter(Boolean).join(", ") || "Region unavailable";
      button.append(title, subtitle);
      button.addEventListener("click", () => selectLocation(location));
      li.append(button);
      $("search-results").append(li);
    }
  } catch (error) {
    if (!controller.signal.aborted && error.name !== "AbortError") $("search-status").textContent = error.message;
  } finally {
    if (state.searchRequest === controller) state.searchRequest = null;
  }
});

async function selectLocation(location) {
  const label = [location.name, location.region, location.country].filter(Boolean).join(", ");
  $("location-query").value = label;
  $("search-results").replaceChildren();
  $("search-status").textContent = `Selected ${label}.`;
  if (state.selectedLocation &&
      state.selectedLocation.latitude === location.latitude &&
      state.selectedLocation.longitude === location.longitude &&
      state.forecast) {
    $("forecast-section").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (state.request) state.request.abort();
  const controller = new AbortController();
  state.request = controller;
  state.selectedLocation = location;
  state.forecast = null;
  $("dashboard").hidden = true;
  message($("forecast-status"), "Reading the ocean…", `Loading the marine forecast for ${label}.`);
  try {
    const params = new URLSearchParams({ latitude: location.latitude, longitude: location.longitude });
    const forecast = await getJSON(`/api/forecast?${params}`, controller.signal);
    if (controller.signal.aborted) return;
    const days = groupDays(forecast.hourly.time, forecast.timezone, 7);
    if (!days.size) {
      message($("forecast-status"), "No forecast available", "No marine forecast is available for this location. Try another nearby coastal place.");
      return;
    }
    state.forecast = forecast;
    state.days = days;
    const times = forecast.hourly.time;
    const visibleIndices = [...days.values()].flat();
    let initialIndex = visibleIndices.find(index => times[index] >= Date.now() / 1000);
    if (initialIndex === undefined) initialIndex = visibleIndices[visibleIndices.length - 1];
    state.day = [...days].find(([, indices]) => indices.includes(initialIndex))[0];
    state.hour = days.get(state.day).indexOf(initialIndex);
    $("location-name").textContent = label;
    $("location-coordinates").textContent = `${location.latitude.toFixed(2)}°, ${location.longitude.toFixed(2)}°`;
    $("forecast-status").hidden = true;
    $("dashboard").hidden = false;
    render();
  } catch (error) {
    if (error.name !== "AbortError") {
      message($("forecast-status"), "Forecast unavailable", `${error.message} Try another coastal location.`);
    }
  } finally {
    if (state.request === controller) state.request = null;
  }
}

function formatValue(value, unit, decimals = 1) {
  return value === null || !Number.isFinite(value) ? "—" : `${value.toFixed(decimals)} ${unit}`;
}

function render() {
  renderDays();
  renderSelectedHour();
  renderTable();
  renderCharts();
}

function renderDays() {
  const container = $("day-selector");
  container.replaceChildren();
  const { hourly, timezone } = state.forecast;
  for (const [key, indices] of state.days) {
    const time = hourly.time[indices[0]];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "day-button";
    button.setAttribute("aria-pressed", String(key === state.day));
    button.setAttribute("aria-label", formatTime(time, timezone, { weekday: "long", month: "long", day: "numeric" }));
    for (const [className, options] of [
      ["weekday", { weekday: "short" }],
      ["day-number", { day: "numeric" }],
      ["day-month", { month: "short" }]
    ]) {
      const part = document.createElement("span");
      part.className = className;
      part.textContent = formatTime(time, timezone, options);
      button.append(part);
    }
    button.addEventListener("click", () => {
      state.day = key;
      state.hour = 0;
      container.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      renderSelectedHour();
      renderTable();
      renderCharts();
    });
    container.append(button);
  }
}

function renderSelectedHour() {
  const { hourly, hourly_units: units, timezone } = state.forecast;
  const indices = state.days.get(state.day);
  state.hour = Math.min(state.hour, indices.length - 1);
  const index = indices[state.hour];
  const time = hourly.time[index];
  $("selected-time").textContent = formatTime(time, timezone, { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  $("wave-value").textContent = hourly.wave_height[index] === null ? "—" : hourly.wave_height[index].toFixed(1);
  $("wave-value-unit").textContent = units.wave_height;
  $("period-value").textContent = formatValue(hourly.wave_period[index], units.wave_period);
  $("swell-value").textContent = formatValue(hourly.swell_wave_height[index], units.swell_wave_height);
  $("swell-period-value").textContent = formatValue(hourly.swell_wave_period[index], units.swell_wave_period);
  const waveDirection = hourly.wave_direction[index];
  $("direction-value").textContent = direction(waveDirection);
  $("swell-direction").textContent = direction(hourly.swell_wave_direction[index]);
  $("compass-arrow").hidden = waveDirection === null;
  if (waveDirection !== null) $("compass-arrow").style.transform = `rotate(${waveDirection}deg)`;
  $("hour-slider").max = String(indices.length - 1);
  $("hour-slider").value = String(state.hour);
  const hourLabel = formatTime(time, timezone, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  $("hour-slider").setAttribute("aria-valuetext", hourLabel);
  $("slider-time").textContent = hourLabel;
  $("height-unit").textContent = units.wave_height;
  $("period-unit").textContent = units.wave_period;
}

$("hour-slider").addEventListener("input", event => {
  state.hour = Number(event.target.value);
  renderSelectedHour();
  renderCharts();
});

function renderTable() {
  const tbody = $("forecast-table");
  tbody.replaceChildren();
  const { hourly, hourly_units: units, timezone } = state.forecast;
  for (const index of state.days.get(state.day)) {
    const row = document.createElement("tr");
    const values = [
      formatTime(hourly.time[index], timezone, { hour: "numeric", minute: "2-digit", timeZoneName: "short" }),
      formatValue(hourly.wave_height[index], units.wave_height),
      formatValue(hourly.wave_period[index], units.wave_period),
      direction(hourly.wave_direction[index]),
      formatValue(hourly.swell_wave_height[index], units.swell_wave_height),
      formatValue(hourly.swell_wave_period[index], units.swell_wave_period),
      direction(hourly.swell_wave_direction[index])
    ];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    tbody.append(row);
  }
}

function svgElement(name, attributes = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function drawChart(container, primary, secondary) {
  container.replaceChildren();
  const { hourly, timezone } = state.forecast;
  const indices = state.days.get(state.day);
  const values = indices.flatMap(index => [hourly[primary][index], hourly[secondary][index]])
    .filter(value => value !== null && Number.isFinite(value));
  if (!values.length) {
    const empty = document.createElement("p");
    empty.className = "chart-empty";
    empty.textContent = "No data available for this day.";
    container.append(empty);
    return;
  }
  const width = 680, height = 190, left = 40, right = 12, top = 12, bottom = 28;
  const graphWidth = width - left - right, graphHeight = height - top - bottom;
  const max = Math.max(...values, 0.1) * 1.15;
  const x = position => left + (indices.length > 1 ? position / (indices.length - 1) : 0.5) * graphWidth;
  const y = value => top + (1 - Math.max(value, 0) / max) * graphHeight;
  const svg = svgElement("svg", { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none" });
  for (let i = 0; i <= 3; i++) {
    const value = max * (3 - i) / 3;
    const yy = top + graphHeight * i / 3;
    svg.append(svgElement("line", { x1: left, y1: yy, x2: width - right, y2: yy, class: "grid-line" }));
    const label = svgElement("text", { x: left - 7, y: yy + 3, "text-anchor": "end" });
    label.textContent = value.toFixed(1);
    svg.append(label);
  }
  const ticks = [...new Set([0, Math.round((indices.length - 1) / 3), Math.round((indices.length - 1) * 2 / 3), indices.length - 1])];
  for (const pos of ticks) {
    const label = svgElement("text", { x: x(pos), y: height - 5, "text-anchor": "middle" });
    label.textContent = formatTime(hourly.time[indices[pos]], timezone, { hour: "numeric", minute: "2-digit" });
    svg.append(label);
  }
  for (const [field, css] of [[secondary, "chart-secondary"], [primary, "chart-primary"]]) {
    let segment = [];
    const flush = () => {
      if (segment.length === 1) svg.append(svgElement("circle", { cx: segment[0][0], cy: segment[0][1], r: 3, class: "chart-dot" }));
      if (segment.length > 1) svg.append(svgElement("polyline", { points: segment.map(point => point.join(",")).join(" "), class: css }));
      segment = [];
    };
    indices.forEach((index, pos) => {
      const value = hourly[field][index];
      if (value === null || !Number.isFinite(value)) flush();
      else segment.push([x(pos), y(value)]);
    });
    flush();
  }
  svg.append(svgElement("line", { x1: x(state.hour), y1: top, x2: x(state.hour), y2: height - bottom, class: "selection-line" }));
  const selected = hourly[primary][indices[state.hour]];
  if (selected !== null) svg.append(svgElement("circle", { cx: x(state.hour), cy: y(selected), r: 4, class: "chart-dot" }));
  svg.addEventListener("click", event => {
    const rect = svg.getBoundingClientRect();
    const viewX = (event.clientX - rect.left) / rect.width * width;
    state.hour = Math.max(0, Math.min(indices.length - 1, Math.round((viewX - left) / graphWidth * (indices.length - 1))));
    renderSelectedHour();
    renderCharts();
  });
  container.append(svg);
}

function renderCharts() {
  drawChart($("height-chart"), "wave_height", "swell_wave_height");
  drawChart($("period-chart"), "wave_period", "swell_wave_period");
}
