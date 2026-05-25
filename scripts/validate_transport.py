"""Validate data/transport.csv before publishing.

Checks:
  1. 5 rows, expected 20 columns matching documented schema.
  2. mode_id values are unique and non-empty.
  3. anchor_lat / anchor_lon parse as floats inside the HK bounding box.
  4. primary_source_url and secondary_source_url are non-empty http(s) URLs.
  5. verified_date present (YYYY-MM-DD).
  6. T1/T3/T8/T9/T10 policy cells are non-empty.

Exit code 0 = PASS, 1 = FAIL.
"""
from __future__ import annotations

import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "data" / "transport.csv"
HK_BBOX = (113.83, 22.15, 114.45, 22.57)  # lon_min, lat_min, lon_max, lat_max
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
URL_RE = re.compile(r"^https?://", re.IGNORECASE)

EXPECTED_COLUMNS = [
    "mode_id", "category", "mode_zh", "mode_en",
    "operator_zh", "operator_en",
    "t1_policy", "t3_policy", "t8_policy", "t9_policy", "t10_policy",
    "anchor_lat", "anchor_lon", "anchor_note",
    "primary_source_url", "primary_source_quote",
    "secondary_source_url", "secondary_source_quote",
    "verified_date", "notes",
]
EXPECTED_ROWS = 5
POLICY_COLS = ("t1_policy", "t3_policy", "t8_policy", "t9_policy", "t10_policy")

errors: list[str] = []


def err(msg: str) -> None:
    errors.append(msg)


def main() -> int:
    if not CSV_PATH.exists():
        err(f"missing file: {CSV_PATH.relative_to(ROOT)}")
        return _finish()

    with CSV_PATH.open(encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != EXPECTED_COLUMNS:
            err(
                "transport.csv columns mismatch.\n"
                f"  expected: {EXPECTED_COLUMNS}\n"
                f"  got:      {reader.fieldnames}"
            )
        rows = list(reader)

    if len(rows) != EXPECTED_ROWS:
        err(f"transport.csv: expected {EXPECTED_ROWS} rows, got {len(rows)}")

    seen_ids: set[str] = set()
    for i, row in enumerate(rows, start=2):  # line 2 = first data row
        mid = (row.get("mode_id") or "").strip()
        if not mid:
            err(f"line {i}: empty mode_id")
        elif mid in seen_ids:
            err(f"line {i}: duplicate mode_id {mid!r}")
        seen_ids.add(mid)

        # Coords
        try:
            lat = float(row["anchor_lat"])
            lon = float(row["anchor_lon"])
        except (TypeError, ValueError):
            err(f"line {i} ({mid}): anchor_lat/anchor_lon not numeric")
        else:
            if not (HK_BBOX[1] <= lat <= HK_BBOX[3] and HK_BBOX[0] <= lon <= HK_BBOX[2]):
                err(f"line {i} ({mid}): anchor outside HK bbox lat={lat} lon={lon}")

        # URLs
        for col in ("primary_source_url", "secondary_source_url"):
            v = (row.get(col) or "").strip()
            if not v or not URL_RE.match(v):
                err(f"line {i} ({mid}): {col} missing or not http(s): {v!r}")

        # Verified date
        d = (row.get("verified_date") or "").strip()
        if not DATE_RE.match(d):
            err(f"line {i} ({mid}): verified_date must be YYYY-MM-DD, got {d!r}")

        # Policy cells non-empty
        for col in POLICY_COLS:
            if not (row.get(col) or "").strip():
                err(f"line {i} ({mid}): policy column {col} empty")

    return _finish()


def _finish() -> int:
    if errors:
        print("FAIL transport.csv")
        for e in errors:
            print("  -", e)
        return 1
    print(f"PASS transport.csv \u2014 {EXPECTED_ROWS} rows, schema/bbox/urls/date/policies OK.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
