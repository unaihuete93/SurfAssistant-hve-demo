import json
import math
import socket
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from flask import Flask, jsonify, render_template, request


app = Flask(__name__)

GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
MARINE_URL = "https://marine-api.open-meteo.com/v1/marine"
WEATHER_URL = "https://api.open-meteo.com/v1/forecast"
WIND_FIELDS = ("wind_speed_10m", "wind_direction_10m")
HOURLY_FIELDS = (
    "wave_height",
    "wave_period",
    "wave_direction",
    "swell_wave_height",
    "swell_wave_period",
    "swell_wave_direction",
)


class ForecastError(Exception):
    pass


def fetch_json(url, params):
    req = Request(f"{url}?{urlencode(params)}", headers={"User-Agent": "SurfForecast/1.0"})
    try:
        with urlopen(req, timeout=10) as response:
            data = json.load(response)
    except (HTTPError, URLError, TimeoutError, socket.timeout, json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise ForecastError("The forecast service is unavailable. Please try again.") from exc
    if not isinstance(data, dict) or data.get("error"):
        raise ForecastError("The forecast service could not provide data for this location.")
    return data


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/search")
def search():
    query = request.args.get("q", "").strip()
    if len(query) < 2 or len(query) > 100:
        return jsonify(error="Enter a location with 2 to 100 characters."), 400
    try:
        data = fetch_json(GEOCODING_URL, {"name": query, "count": 10, "language": "en"})
    except ForecastError as exc:
        return jsonify(error=str(exc)), 502

    results = data.get("results", [])
    if not isinstance(results, list):
        return jsonify(error="The location service returned an invalid response."), 502
    locations = []
    for location in results:
        if not isinstance(location, dict):
            continue
        lat, lon = location.get("latitude"), location.get("longitude")
        if (
            not isinstance(location.get("name"), str)
            or isinstance(lat, bool)
            or isinstance(lon, bool)
            or not isinstance(lat, (int, float))
            or not isinstance(lon, (int, float))
            or not math.isfinite(lat)
            or not math.isfinite(lon)
            or not -90 <= lat <= 90
            or not -180 <= lon <= 180
        ):
            continue
        locations.append({
            "name": location["name"],
            "region": location.get("admin1") or "",
            "country": location.get("country") or "",
            "latitude": lat,
            "longitude": lon,
        })
    return jsonify(results=locations)


@app.get("/api/forecast")
def forecast():
    try:
        latitude = float(request.args.get("latitude", ""))
        longitude = float(request.args.get("longitude", ""))
    except ValueError:
        return jsonify(error="Enter valid latitude and longitude coordinates."), 400
    if not (math.isfinite(latitude) and math.isfinite(longitude) and -90 <= latitude <= 90 and -180 <= longitude <= 180):
        return jsonify(error="Latitude or longitude is out of range."), 400

    try:
        data = fetch_json(MARINE_URL, {
            "latitude": latitude,
            "longitude": longitude,
            "hourly": ",".join(HOURLY_FIELDS),
            "forecast_days": 7,
            "timezone": "auto",
            "timeformat": "unixtime",
        })
    except ForecastError as exc:
        return jsonify(error=str(exc)), 502

    hourly = data.get("hourly")
    units = data.get("hourly_units")
    if (
        not isinstance(data.get("timezone"), str)
        or not isinstance(hourly, dict)
        or not isinstance(units, dict)
        or not isinstance(hourly.get("time"), list)
        or not all(isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) for value in hourly["time"])
        or any(not isinstance(hourly.get(field), list) or len(hourly[field]) != len(hourly["time"]) for field in HOURLY_FIELDS)
    ):
        return jsonify(error="The forecast service returned an invalid response."), 502
    for field in HOURLY_FIELDS:
        if not isinstance(units.get(field), str) or any(
            value is not None
            and (isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value))
            for value in hourly[field]
        ):
            return jsonify(error="The forecast service returned an invalid response."), 502
    return jsonify(timezone=data["timezone"], hourly=hourly, hourly_units=units)


@app.get("/api/wind")
def wind():
    try:
        latitude = float(request.args.get("latitude", ""))
        longitude = float(request.args.get("longitude", ""))
    except ValueError:
        return jsonify(error="Enter valid latitude and longitude coordinates."), 400
    if not (math.isfinite(latitude) and math.isfinite(longitude) and -90 <= latitude <= 90 and -180 <= longitude <= 180):
        return jsonify(error="Latitude or longitude is out of range."), 400

    try:
        data = fetch_json(WEATHER_URL, {
            "latitude": latitude,
            "longitude": longitude,
            "hourly": ",".join(WIND_FIELDS),
            "forecast_days": 7,
            "timezone": "auto",
            "timeformat": "unixtime",
        })
    except ForecastError as exc:
        return jsonify(error=str(exc)), 502

    def finite_number(value):
        return not isinstance(value, bool) and (
            isinstance(value, int) or isinstance(value, float) and math.isfinite(value)
        )

    hourly = data.get("hourly")
    units = data.get("hourly_units")
    if (
        not isinstance(data.get("timezone"), str)
        or not isinstance(hourly, dict)
        or not isinstance(units, dict)
        or not isinstance(hourly.get("time"), list)
        or not all(finite_number(value) for value in hourly["time"])
        or any(
            not isinstance(hourly.get(field), list)
            or len(hourly[field]) != len(hourly["time"])
            or not isinstance(units.get(field), str)
            or any(value is not None and not finite_number(value) for value in hourly[field])
            for field in WIND_FIELDS
        )
    ):
        return jsonify(error="The wind service returned an invalid response."), 502
    return jsonify(timezone=data["timezone"], hourly=hourly, hourly_units=units)


if __name__ == "__main__":
    app.run(debug=False)
