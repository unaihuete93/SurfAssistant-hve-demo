# SurfLagun

A Python surf forecast dashboard using Open-Meteo's Marine, Weather and Geocoding APIs. It opens with Donostia / San Sebastian and supports location search, maps, three-hour estimates, wind, hourly charts and a data table.

## Run locally

Requires Python 3.11 or newer and an internet connection.

```powershell
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
```

Open `http://127.0.0.1:5000`. On macOS or Linux, use `python3 -m venv .venv` and `source .venv/bin/activate`.

## Test

```powershell
python -m unittest discover -s tests
node --test tests\*.test.js
```

The Python tests mock upstream API requests. The JavaScript tests require Node.js and cover location-local date handling, direction formatting, day selection, and search state.

## Data and limitations

Forecast data is provided by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); location data is based on [GeoNames](https://www.geonames.org/). Marine wave models include [Copernicus Marine Service](https://marine.copernicus.eu/) / [Météo-France](https://meteofrance.com/), [ECMWF](https://www.ecmwf.int/), [NOAA NCEP](https://www.weather.gov/ncep/), and [DWD](https://www.dwd.de/). Data is transformed into charts and location-local times. Search results are places, not necessarily surf breaks; inland and coastal locations may have no marine data.

The three-hour colors are illustrative estimates based on average modeled swell height and period: green is 0.5–2.0 m and at least 10 s; otherwise yellow is 0.3–2.5 m and at least 7 s; otherwise red. Missing data is unavailable and partial slots are labeled. Wind is shown separately; tides, break orientation and local hazards are not assessed. These thresholds are not universal surf-quality or safety limits. Forecasts are model estimates, not observations, navigation information, or safety advice. Check local conditions and advice.

The embedded map uses [OpenStreetMap](https://www.openstreetmap.org/copyright). Loading it sends the selected coordinates and visitor IP address to OpenStreetMap.

Open-Meteo's free API is for non-commercial use and is subject to rate limits; see its [terms](https://open-meteo.com/en/terms) and [licence](https://open-meteo.com/en/licence) for current details.
