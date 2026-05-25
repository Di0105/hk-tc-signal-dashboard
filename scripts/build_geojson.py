"""Generate data/attractions.geojson from data/signals.csv + data/coords.csv.

Classifies each (attraction, signal) cell into a status code by keyword rules
applied to the CSV text. Status codes:
  OPEN, OUTDOOR_SUSPENDED, CLOSING, CLOSED

Run:  python scripts/build_geojson.py
"""
from __future__ import annotations

import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SIGNALS_CSV = ROOT / "data" / "signals.csv"
COORDS_CSV = ROOT / "data" / "coords.csv"
OUT_GEOJSON = ROOT / "data" / "attractions.geojson"

SIGNALS = ("T1", "T3", "T8", "T9", "T10")


def classify(text: str, prev: str | None = None) -> str:
    """Map a free-text policy cell to a status code.

    Priority (highest first):
      1. "Same as Tx" → inherit previous
      2. "No specific/separate" rule → OPEN (or CLOSED for cascade-cancel cases)
      3. Explicit "remains open / proceed as scheduled / kiosk remain open"
         → if combined with outdoor-suspend/cancel → OUTDOOR_SUSPENDED, else OPEN
      4. CLOSING signal ("guests required to leave" / "ticket sales stop")
      5. CLOSED ("will close", "closes", "cancelled", "remains closed")
    """
    t = text.lower()
    if "same as t" in t and prev:
        return prev

    if "no specific" in t or "no separate" in t:
        if "already reached" in t or "cancellation trigger" in t:
            return "CLOSED"
        return "OPEN"

    base_open = any(
        kw in t
        for kw in (
            "park remains open",
            "park normally remains open",
            "museum remains open",
            "water world remains open",
            "remains open",
            "proceed as scheduled",
            "kiosk remain open",
            "admission and combo kiosk remain open",
        )
    )
    outdoor_affected = (
        ("outdoor" in t and ("suspend" in t or "cancel" in t))
        or "outdoor mechanical rides" in t
        or "some attractions may be suspended" in t
    )
    if base_open:
        return "OUTDOOR_SUSPENDED" if outdoor_affected else "OPEN"

    if "guests are required to leave" in t or "stop two hours before" in t:
        return "CLOSING"

    # Drop "closing" from close-verb detection because it often refers to
    # closing time as a noun ("before closing") rather than the act of closing.
    if re.search(r"\b(close|closed|closes|will close)\b", t) or re.search(
        r"cancell?ed", t
    ):
        # If only "outdoor ... cancelled" matched, prefer OUTDOOR_SUSPENDED.
        if outdoor_affected and not re.search(
            r"\b(close|closed|closes|will close)\b", t
        ):
            return "OUTDOOR_SUSPENDED"
        return "CLOSED"

    if outdoor_affected:
        return "OUTDOOR_SUSPENDED"
    return "OPEN"


def load_coords() -> dict[str, dict]:
    out: dict[str, dict] = {}
    with COORDS_CSV.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            out[row["name"]] = row
    return out


def main() -> None:
    coords = load_coords()
    features = []
    with SIGNALS_CSV.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            name = row["Attraction"]
            if name not in coords:
                raise SystemExit(f"Missing coordinate for: {name}")
            c = coords[name]
            statuses: dict[str, str] = {}
            prev: str | None = None
            for sig in SIGNALS:
                status = classify(row[sig], prev)
                statuses[sig] = status
                prev = status
            props = {
                "id": c["id"],
                "name": name,
                "name_zh": c["name_zh"],
                "anchor_note": c.get("anchor_note", ""),
                "source": row["Source"],
                "notes": row["Notes"],
                "osm_type": c.get("osm_type", ""),
                "osm_id": c.get("osm_id", ""),
                "osm_url": c.get("osm_url", ""),
                "osm_display_name": c.get("display_name", ""),
                "status": statuses,
                "policy": {sig: row[sig] for sig in SIGNALS},
            }
            features.append({
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [float(c["lon"]), float(c["lat"])],
                },
                "properties": props,
            })

    fc = {"type": "FeatureCollection", "features": features}
    OUT_GEOJSON.write_text(json.dumps(fc, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {OUT_GEOJSON.relative_to(ROOT)} with {len(features)} features.")


if __name__ == "__main__":
    main()
