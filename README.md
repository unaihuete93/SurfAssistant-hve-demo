# Sideline

A Python surf forecast dashboard using Open-Meteo's Marine and Geocoding APIs. Search for a location to explore seven days of wave and swell forecasts, including hourly charts, direction and a data table.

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

Forecast data is provided by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); location data is based on [GeoNames](https://www.geonames.org/). Marine wave models include [Copernicus Marine Service](https://marine.copernicus.eu/) / [Météo-France](https://meteofrance.com/), [ECMWF](https://www.ecmwf.int/), [NOAA NCEP](https://www.weather.gov/ncep/), and [DWD](https://www.dwd.de/). Data is transformed into charts and local times. Search results are places, not necessarily surf breaks; inland and coastal locations may have no marine data. Forecasts are model estimates, not observations, navigation information, or safety advice. Check local conditions and advice.

Open-Meteo's free API is for non-commercial use and is subject to rate limits; see its [terms](https://open-meteo.com/en/terms) and [licence](https://open-meteo.com/en/licence) for current details.
