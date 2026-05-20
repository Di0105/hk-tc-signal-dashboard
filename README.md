# HK TC Signal Dashboard · 香港热带气旋信号面板

An academic demo dashboard showing how **8 Hong Kong tourist attractions**
respond to the Hong Kong Observatory's **Tropical Cyclone Warning Signals
T1 / T3 / T8 / T9 / T10**.

> ⚠️ Academic / educational demo only. All operator policies are quoted from
> official pages (see CSV `Source` column). Always verify with the operator
> before travelling.

## Layout

A four-pane single page (Leaflet + vanilla JS, no build step):

| Pane | Content |
|---|---|
| **Q1** Signal selector | 5 tabs (T1 → T10) coloured deep-green → red |
| **Q2** GIS map | Leaflet + CartoDB Positron basemap, 8 POIs recoloured by selected signal; click marker → focus |
| **Q3** Arrangement | 8 cards rendering the CSV policy text for the chosen signal, with status badge and official source link |
| **Q4** Pictures | Carousel of reference photos fetched live from the Wikipedia REST API (attribution shown per image) |

Selecting a signal in Q1 instantly updates Q2/Q3/Q4. Clicking a marker on Q2
or a card on Q3 focuses that attraction in Q4. State is mirrored to the URL
hash (e.g. `#signal=T8&site=disneyland`) so views are shareable.

## Quick start (local)

```powershell
cd hk-tc-signal-dashboard
python -m http.server 8000
# open http://localhost:8000/
```

## Reproduce the data layer

```powershell
python scripts/build_geojson.py   # CSV + coords → data/attractions.geojson
python scripts/validate.py        # PASS / FAIL gate
```

The optional QGIS project (`qgis/hk_tc.qgz`) is an archival snapshot built
via the QGIS MCP and points to the same GeoJSON.

## 数据来源 / Data provenance

* `data/signals.csv` — 8 attractions × 5 signals, quoted from each operator's
  official weather/inclement-weather page (column `Source`).
* `data/coords.csv` — point coordinates from OpenStreetMap / official venue
  pages. `Aqua Luna` uses Tsim Sha Tsui Public Pier No.1 as the anchor.
* `data/images.json` — Wikipedia article slugs. The frontend calls the
  Wikipedia REST API at runtime; image licenses (mostly CC BY-SA or PD) are
  surfaced as per-image attribution links.

## Tech stack

* Plain HTML / CSS / ES module JS
* [Leaflet 1.9.4](https://leafletjs.com/) for the map
* [CartoDB Positron](https://carto.com/) tiles + OpenStreetMap data
* Python 3.10+ for the build/validate scripts (stdlib only)

## License

MIT for code (`LICENSE`). Data quotations remain © their respective operators
and are used for educational illustration. Images are streamed from
Wikipedia/Wikimedia under their original licenses.
