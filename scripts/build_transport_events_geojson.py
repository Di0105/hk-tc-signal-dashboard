"""Generate data/transport.geojson and data/events.geojson.

- transport.geojson: one Point feature per row in data/transport.csv,
  anchored at (anchor_lon, anchor_lat). Properties include all CSV fields
  plus a `layer` tag of "transport".

- events.geojson: one Point feature per row in data/per_event.csv,
  anchored at (lon, lat). Properties include all CSV fields plus a
  `layer` tag of "event".

Run:  python scripts/build_transport_events_geojson.py
"""
from __future__ import annotations

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TRANSPORT_CSV = ROOT / "data" / "transport.csv"
EVENTS_CSV = ROOT / "data" / "per_event.csv"
OUT_TRANSPORT = ROOT / "data" / "transport.geojson"
OUT_EVENTS = ROOT / "data" / "events.geojson"


def build_transport() -> int:
    features = []
    with TRANSPORT_CSV.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            props = dict(row)
            props["layer"] = "transport"
            features.append({
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [float(row["anchor_lon"]), float(row["anchor_lat"])],
                },
                "properties": props,
            })
    fc = {"type": "FeatureCollection", "features": features}
    OUT_TRANSPORT.write_text(json.dumps(fc, ensure_ascii=False, indent=2), encoding="utf-8")
    return len(features)


def build_events() -> int:
    features = []
    with EVENTS_CSV.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            props = dict(row)
            props["layer"] = "event"
            features.append({
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [float(row["lon"]), float(row["lat"])],
                },
                "properties": props,
            })
    fc = {"type": "FeatureCollection", "features": features}
    OUT_EVENTS.write_text(json.dumps(fc, ensure_ascii=False, indent=2), encoding="utf-8")
    return len(features)


def main() -> None:
    t = build_transport()
    e = build_events()
    print(f"Wrote {OUT_TRANSPORT.relative_to(ROOT)} with {t} features.")
    print(f"Wrote {OUT_EVENTS.relative_to(ROOT)} with {e} features.")


if __name__ == "__main__":
    main()
