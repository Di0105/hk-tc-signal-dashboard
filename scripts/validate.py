"""Validate data + page integrity before publishing.

Checks:
  1. signals.csv has exactly 12 attractions and the expected columns.
  2. coords.csv covers every attraction and all coordinates fall within
     the Hong Kong bounding box.
  3. attractions.geojson exists, has 12 features, every feature has
     status[T1|T3|T8|T9|T10] in the allowed code set.
  4. images.json maps every attraction id to at least one Wikipedia slug.
  5. Required static files (index.html, CSS, JS) exist and are non-empty.

Exit code 0 = PASS, 1 = FAIL.
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ALLOWED_STATUS = {"OPEN", "OUTDOOR_SUSPENDED", "CLOSING", "CLOSED"}
SIGNALS = ("T1", "T3", "T8", "T9", "T10")
HK_BBOX = (113.83, 22.15, 114.45, 22.57)  # lon_min, lat_min, lon_max, lat_max

errors: list[str] = []


def err(msg: str) -> None:
    errors.append(msg)


def check_csv() -> set[str]:
    p = ROOT / "data" / "signals.csv"
    with p.open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    if len(rows) != 12:
        err(f"signals.csv: expected 12 rows, got {len(rows)}")
    required = {"Attraction", *SIGNALS, "Notes", "Source"}
    missing = required - set(rows[0].keys()) if rows else required
    if missing:
        err(f"signals.csv: missing columns {missing}")
    return {r["Attraction"] for r in rows}


def check_coords(names: set[str]) -> dict[str, dict]:
    p = ROOT / "data" / "coords.csv"
    with p.open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    coords = {r["name"]: r for r in rows}
    for n in names:
        if n not in coords:
            err(f"coords.csv missing entry for: {n}")
    for r in rows:
        lon, lat = float(r["lon"]), float(r["lat"])
        if not (
            HK_BBOX[0] <= lon <= HK_BBOX[2] and HK_BBOX[1] <= lat <= HK_BBOX[3]
        ):
            err(f"{r['name']} coord out of HK bbox: {lon},{lat}")
    return coords


def check_geojson(names: set[str]) -> None:
    p = ROOT / "data" / "attractions.geojson"
    if not p.exists():
        err("attractions.geojson missing — run scripts/build_geojson.py")
        return
    d = json.loads(p.read_text(encoding="utf-8"))
    feats = d.get("features", [])
    if len(feats) != 12:
        err(f"attractions.geojson: expected 12 features, got {len(feats)}")
    for f in feats:
        p = f.get("properties", {})
        st = p.get("status", {})
        for sig in SIGNALS:
            if st.get(sig) not in ALLOWED_STATUS:
                err(f"{p.get('id')} {sig}: bad status {st.get(sig)!r}")


def check_images(names_geo: set[str]) -> None:
    p = ROOT / "data" / "images.json"
    d = json.loads(p.read_text(encoding="utf-8"))
    keys = {k for k in d if not k.startswith("_")}
    expected_ids = {
        "disneyland",
        "ocean_park",
        "water_world",
        "peak_tram",
        "palace_museum",
        "museum_of_art",
        "madame_tussauds",
        "aqua_luna",
        "science_museum",
        "history_museum",
        "heritage_museum",
        "star_ferry_attraction",
    }
    if keys != expected_ids:
        err(f"images.json id set mismatch: {keys ^ expected_ids}")
    for k, v in d.items():
        if k.startswith("_"):
            continue
        if not isinstance(v, list) or len(v) == 0:
            err(f"images.json[{k}] must be non-empty list")


def check_static() -> None:
    must = [
        "index.html",
        "assets/css/main.css",
        "assets/js/main.js",
        "LICENSE",
        ".gitignore",
    ]
    for rel in must:
        p = ROOT / rel
        if not p.exists() or p.stat().st_size == 0:
            err(f"missing or empty: {rel}")


def main() -> int:
    names = check_csv()
    check_coords(names)
    check_geojson(names)
    check_images(names)
    check_static()
    if errors:
        print("FAIL")
        for e in errors:
            print("  -", e)
        return 1
    print("PASS — all 12 attractions, status codes, coordinates, and static files OK.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
