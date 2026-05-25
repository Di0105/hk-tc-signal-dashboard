"""Resolve attraction coordinates via OpenStreetMap Nominatim with provenance.

Outputs data/coords.csv with columns:
  id, name, name_zh, lon, lat, anchor_note, osm_type, osm_id, osm_url, display_name

Run sparingly (Nominatim usage policy: max 1 req/sec, custom User-Agent).
"""
from __future__ import annotations

import csv
import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "coords.csv"

QUERIES = [
    ("disneyland",        "Hong Kong Disneyland",              "香港迪士尼乐园",                 "", "Hong Kong Disneyland, Lantau Island, Hong Kong"),
    ("ocean_park",        "Ocean Park Hong Kong",              "香港海洋公园",                   "", "Ocean Park, Wong Chuk Hang, Hong Kong"),
    ("water_world",       "Water World Ocean Park",            "海洋公园水上乐园",               "", "Water World, Ocean Park, Hong Kong"),
    ("peak_tram",         "The Peak Tram / Sky Terrace 428",   "山顶缆车 / 凌霄阁观景台 428",    "Upper terminus at The Peak Tower (Sky Terrace 428)", "Peak Tower, The Peak, Hong Kong"),
    ("palace_museum",     "Hong Kong Palace Museum",           "香港故宫文化博物馆",             "", "Hong Kong Palace Museum, West Kowloon Cultural District, Hong Kong"),
    ("museum_of_art",     "Hong Kong Museum of Art",           "香港艺术馆",                     "", "Hong Kong Museum of Art, Tsim Sha Tsui, Hong Kong"),
    ("madame_tussauds",   "Madame Tussauds Hong Kong",         "香港杜莎夫人蜡像馆",             "Inside The Peak Tower",  "Madame Tussauds, The Peak Tower, Hong Kong"),
    ("aqua_luna",         "Aqua Luna",                          "张保仔号",                       "Anchor point: Tsim Sha Tsui Public Pier No.1 (route start)", "Star Ferry Pier, Tsim Sha Tsui, Hong Kong"),
]

UA = "hk-tc-signal-dashboard/0.1 (academic demo)"


def query(q: str) -> dict | None:
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": q, "format": "jsonv2", "limit": 1, "addressdetails": 0}
    )
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = json.load(r)
    return data[0] if data else None


def main() -> None:
    rows = []
    for id_, name, name_zh, anchor, q in QUERIES:
        print(f"→ {id_}: {q}")
        try:
            hit = query(q)
        except Exception as e:
            print(f"  ERROR {e}; will need manual fill")
            hit = None
        if hit is None:
            print("  no result")
            rows.append({
                "id": id_, "name": name, "name_zh": name_zh,
                "lon": "", "lat": "", "anchor_note": anchor,
                "osm_type": "", "osm_id": "", "osm_url": "",
                "display_name": "NOT FOUND",
            })
        else:
            lon = round(float(hit["lon"]), 5)
            lat = round(float(hit["lat"]), 5)
            osm_type = hit.get("osm_type", "")
            osm_id = hit.get("osm_id", "")
            osm_url = f"https://www.openstreetmap.org/{osm_type}/{osm_id}" if osm_type and osm_id else ""
            rows.append({
                "id": id_, "name": name, "name_zh": name_zh,
                "lon": lon, "lat": lat, "anchor_note": anchor,
                "osm_type": osm_type, "osm_id": osm_id, "osm_url": osm_url,
                "display_name": hit.get("display_name", ""),
            })
            print(f"  {lon},{lat}  {osm_type}/{osm_id}")
        time.sleep(1.1)  # Nominatim usage policy

    fields = ["id", "name", "name_zh", "lon", "lat", "anchor_note",
              "osm_type", "osm_id", "osm_url", "display_name"]
    with OUT.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    print(f"Wrote {OUT.relative_to(ROOT)} with {len(rows)} rows.")


if __name__ == "__main__":
    main()
