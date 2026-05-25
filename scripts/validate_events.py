"""Validate data/per_event.csv before publishing.

Checks:
  1. 21 columns matching documented schema; 11 rows.
  2. event_id values unique and non-empty.
  3. peak_signal in {T1, T3, T8, T9, T10}.
  4. lat / lon numeric and inside HK bbox.
  5. primary_source_url and secondary_source_url are non-empty http(s) URLs.
  6. verified_date present (YYYY-MM-DD).
  7. closure_type and closure_desc are non-empty.

Exit code 0 = PASS, 1 = FAIL.
"""
from __future__ import annotations

import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "data" / "per_event.csv"
HK_BBOX = (113.83, 22.15, 114.45, 22.57)
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
URL_RE = re.compile(r"^https?://", re.IGNORECASE)
ALLOWED_SIGNALS = {"T1", "T3", "T8", "T9", "T10"}

EXPECTED_COLUMNS = [
    "event_id", "tc_name_en", "tc_name_zh", "year", "peak_signal",
    "date_start_hkt", "date_end_hkt",
    "entity_id", "entity_type", "entity_name_en", "entity_name_zh",
    "lat", "lon",
    "closure_type", "closure_desc",
    "primary_source_url", "primary_source_quote",
    "secondary_source_url", "secondary_source_quote",
    "verified_date", "notes",
]
EXPECTED_ROWS = 11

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
                "per_event.csv columns mismatch.\n"
                f"  expected: {EXPECTED_COLUMNS}\n"
                f"  got:      {reader.fieldnames}"
            )
        rows = list(reader)

    if len(rows) != EXPECTED_ROWS:
        err(f"per_event.csv: expected {EXPECTED_ROWS} rows, got {len(rows)}")

    seen_ids: set[str] = set()
    for i, row in enumerate(rows, start=2):
        eid = (row.get("event_id") or "").strip()
        if not eid:
            err(f"line {i}: empty event_id")
        elif eid in seen_ids:
            err(f"line {i}: duplicate event_id {eid!r}")
        seen_ids.add(eid)

        sig = (row.get("peak_signal") or "").strip()
        if sig not in ALLOWED_SIGNALS:
            err(f"line {i} ({eid}): peak_signal {sig!r} not in {sorted(ALLOWED_SIGNALS)}")

        try:
            lat = float(row["lat"])
            lon = float(row["lon"])
        except (TypeError, ValueError):
            err(f"line {i} ({eid}): lat/lon not numeric")
        else:
            if not (HK_BBOX[1] <= lat <= HK_BBOX[3] and HK_BBOX[0] <= lon <= HK_BBOX[2]):
                err(f"line {i} ({eid}): coord outside HK bbox lat={lat} lon={lon}")

        for col in ("primary_source_url", "secondary_source_url"):
            v = (row.get(col) or "").strip()
            if not v or not URL_RE.match(v):
                err(f"line {i} ({eid}): {col} missing or not http(s): {v!r}")

        d = (row.get("verified_date") or "").strip()
        if not DATE_RE.match(d):
            err(f"line {i} ({eid}): verified_date must be YYYY-MM-DD, got {d!r}")

        for col in ("closure_type", "closure_desc"):
            if not (row.get(col) or "").strip():
                err(f"line {i} ({eid}): {col} empty")

    return _finish()


def _finish() -> int:
    if errors:
        print("FAIL per_event.csv")
        for e in errors:
            print("  -", e)
        return 1
    print(f"PASS per_event.csv \u2014 {EXPECTED_ROWS} rows, schema/bbox/urls/dates/signals OK.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
