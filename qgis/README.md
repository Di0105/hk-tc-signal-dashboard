# QGIS project archive

This folder is reserved for an optional QGIS archive of the same map
displayed in the web dashboard.

## Why optional

The web frontend renders `../data/attractions.geojson` directly with Leaflet.
QGIS is **not** required to view or rebuild the dashboard. The archive
exists only to let geospatial reviewers open the same data inside QGIS Desktop
with identical styling.

## Regenerate via QGIS MCP

With QGIS Desktop running and the QGIS MCP plugin enabled, ask the agent to:

1. `create_new_project` → `qgis/hk_tc.qgz`
2. `add_vector_layer` → `data/attractions.geojson` (name: `Attractions`)
3. (Manual / scripted) apply a categorized symbology on
   `status.T8` → fill colour `#1a7f37 / #7cb342 / #f4b400 / #e8590c / #c62828`
   for `OPEN / OUTDOOR_SUSPENDED / CLOSING / CLOSED` (with an extra
   slot for spare).
4. `zoom_to_layer` → `Attractions`
5. `save_project`.

The MCP server in this workspace does not yet expose symbology-level RPCs;
steps 1, 2, 4, 5 are scriptable, step 3 currently needs a one-click manual
style application or a `.qml` style file dropped in beside the GeoJSON.
