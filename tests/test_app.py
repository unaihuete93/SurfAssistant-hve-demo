import io
import json
import unittest
from unittest.mock import patch
from urllib.error import URLError

from app import HOURLY_FIELDS, app, fetch_json, ForecastError


def marine_response():
    return {
        "timezone": "Europe/Madrid",
        "hourly_units": {field: ("°" if "direction" in field else "s" if "period" in field else "m") for field in HOURLY_FIELDS},
        "hourly": {
            "time": [1711843200, 1711846800],
            **{field: [None, 1.5] for field in HOURLY_FIELDS},
        },
    }


class ForecastRoutesTest(unittest.TestCase):
    def setUp(self):
        app.testing = True
        self.client = app.test_client()

    def test_home_renders_dashboard_and_attribution(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Where are we headed?", response.data)
        self.assertIn(b"Weather data by Open-Meteo.com", response.data)

    def test_search_validates_and_handles_no_matches(self):
        self.assertEqual(self.client.get("/api/search?q=a").status_code, 400)
        with patch("app.fetch_json", return_value={}) as fetch:
            response = self.client.get("/api/search?q=Lisbon")
        self.assertEqual(response.json, {"results": []})
        self.assertEqual(fetch.call_args.args[1]["name"], "Lisbon")

    def test_search_disambiguates_and_discards_invalid_results(self):
        locations = {"results": [
            {"name": "Lisbon", "admin1": "Lisbon", "country": "Portugal", "latitude": 38.72, "longitude": -9.14},
            {"name": "Invalid", "latitude": 91, "longitude": 0},
        ]}
        with patch("app.fetch_json", return_value=locations):
            response = self.client.get("/api/search?q=Lisbon")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json["results"]), 1)
        self.assertEqual(response.json["results"][0]["country"], "Portugal")

    def test_invalid_coordinates_do_not_call_upstream(self):
        with patch("app.fetch_json") as fetch:
            for query in ("latitude=91&longitude=0", "latitude=nan&longitude=0", "latitude=0&longitude=inf", "latitude=x&longitude=0"):
                with self.subTest(query=query):
                    self.assertEqual(self.client.get(f"/api/forecast?{query}").status_code, 400)
            fetch.assert_not_called()

    def test_forecast_preserves_nulls_units_and_timezone(self):
        with patch("app.fetch_json", return_value=marine_response()) as fetch:
            response = self.client.get("/api/forecast?latitude=43.32&longitude=-1.98")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["hourly"]["wave_height"], [None, 1.5])
        self.assertEqual(response.json["hourly_units"]["wave_height"], "m")
        self.assertEqual(response.json["timezone"], "Europe/Madrid")
        params = fetch.call_args.args[1]
        self.assertEqual(params["timezone"], "auto")
        self.assertEqual(params["timeformat"], "unixtime")
        self.assertEqual(params["forecast_days"], 7)

    def test_forecast_rejects_malformed_upstream_data(self):
        data = marine_response()
        data["hourly"]["wave_height"] = [1]
        with patch("app.fetch_json", return_value=data):
            self.assertEqual(self.client.get("/api/forecast?latitude=1&longitude=2").status_code, 502)

    def test_upstream_errors_are_visible(self):
        with patch("app.fetch_json", side_effect=ForecastError("Service unavailable.")):
            for url in ("/api/search?q=Lisbon", "/api/forecast?latitude=1&longitude=2"):
                with self.subTest(url=url):
                    response = self.client.get(url)
                    self.assertEqual(response.status_code, 502)
                    self.assertEqual(response.json["error"], "Service unavailable.")

    def test_fetch_json_bounds_timeout_and_reports_network_failure(self):
        with patch("app.urlopen", side_effect=URLError("offline")) as upstream:
            with self.assertRaises(ForecastError):
                fetch_json("https://example.test", {})
            self.assertEqual(upstream.call_args.kwargs["timeout"], 10)

    def test_fetch_json_rejects_unreadable_json(self):
        with patch("app.urlopen", return_value=io.BytesIO(b"{")):
            with self.assertRaises(ForecastError):
                fetch_json("https://example.test", {})

    def test_fetch_json_decodes_json(self):
        with patch("app.urlopen", return_value=io.BytesIO(json.dumps({"results": []}).encode())):
            self.assertEqual(fetch_json("https://example.test", {}), {"results": []})


if __name__ == "__main__":
    unittest.main()
