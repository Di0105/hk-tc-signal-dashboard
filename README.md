# HK TC Signal Dashboard · 香港热带气旋信号景点应对面板

> Academic / educational demo. **Not** an official operating-status feed.
> All policy text is quoted verbatim from each operator's public weather
> page (see CSV `Source` column). Always confirm with the operator before
> travelling.
>
> 学术演示用途，**非**官方运营状态接口。所有政策文字均逐句摘录自各运营商
> 公开的天气/恶劣天气页面（见 CSV `Source` 列）。出行前请以运营商最新公告
> 为准。

---

## English

A single-page, viewport-locked **2 × 2 dashboard** answering one question:
*when the Hong Kong Observatory issues TC signal **T1 / T3 / T8 / T9 / T10**,
which of these 8 attractions are hit, how, and what does each operator say?*

The story is signal-driven. Open / unaffected attractions are **deliberately
hidden** from the map, list, and carousel — they are not the interesting case.

### Four panes

| Pane | Content | Driven by |
|---|---|---|
| **Q1** Signal selector | 5 buttons T1 → T10, coloured deep-green → red | user click |
| **Q2** GIS map | Leaflet + CARTO Positron basemap; only **impacted** attractions are drawn, recoloured by current signal | Q1 |
| **Q3** Arrangement list | Cards for impacted attractions only, sorted by severity (`CLOSED` → `CLOSING` → `OUTDOOR_SUSPENDED`); each card shows the operator's verbatim policy text + source link | Q1 |
| **Q4** Reference pictures | Manual carousel (`‹ ›` buttons or `← →` keys, **no auto-rotate**) of impacted-site photos streamed from Wikipedia; if nothing is impacted, shows a science graphic explaining the selected signal | Q1, Q3 focus |

### Interaction model

- Click a **signal tab** → map view resets to all-Hong-Kong, Q2/Q3/Q4 refresh,
  any previously focused site is cleared.
- Click a **map marker** or a **list card** → focuses that attraction, flies the
  map to it, narrows Q4 to that site's photos.
- URL hash is kept in sync (`#signal=T8&site=disneyland`) — views are shareable.

### Quick start

```powershell
cd hk-tc-signal-dashboard
python -m http.server 8765
# open http://127.0.0.1:8765/
```

### Reproduce the data layer

```powershell
python scripts/build_geojson.py   # signals.csv + coords.csv → data/attractions.geojson
python scripts/validate.py        # PASS / FAIL gate
```

An optional QGIS project (`qgis/`) provides an archival snapshot built via the
QGIS MCP and points to the same GeoJSON.

### How the GIS pane (Q2) works — recipe

The map is a deliberately small Leaflet + GeoJSON pipeline with no tile cache
and no server-side rendering. The full recipe:

1. **Build phase (offline, Python).** `scripts/build_geojson.py` joins
   `data/signals.csv` (one row per attraction × five signal columns) with
   `data/coords.csv` (one row per attraction, OSM-verified `lon, lat`) and
   emits `data/attractions.geojson`. Each `Feature` is a `Point` carrying
   `properties.status` — an object `{T1, T3, T8, T9, T10}` with values in
   `{OPEN, OUTDOOR_SUSPENDED, CLOSING, CLOSED}` produced by the keyword
   classifier `classify()` from the verbatim policy text. The classifier rules
   and the policy quotations themselves are the **only** sources of truth;
   nothing is hand-edited downstream.
2. **Validation gate.** `scripts/validate.py` re-parses the GeoJSON, checks
   that all 8 ids are present, every signal column has a known status code,
   coordinates fall inside the Hong Kong bounding box, and every referenced
   static file exists. CI / pre-commit can call it as a single PASS/FAIL.
3. **Basemap.** Leaflet 1.9.4 is initialised at `[22.31, 114.13]` zoom `11`
   with a single tile layer pointing at CARTO Positron
   (`light_all/{z}/{x}/{y}{r}.png`). Tiles are fetched live from CARTO's CDN;
   the project ships no `.mbtiles` and no offline pyramid. OSM and CARTO
   attribution is set on the layer.
4. **Signal-driven filter.** `renderMapLayer()` reads `state.signal`, filters
   `geo.features` to those whose `properties.status[signal] !== "OPEN"`, and
   rebuilds a fresh `L.geoJSON` layer. Open / unaffected attractions are
   **not drawn** — they are intentionally absent so the map answers exactly
   one question: *which sites does this signal hit?*
5. **Marker styling.** Each impacted feature becomes a `L.circleMarker`
   whose `fillColor` is `SIGNAL_COLORS[signal]` (the same hex used by the
   Q1 tab and the legend dot), `fillOpacity` `0.9`, white stroke, radius `8`.
   When a marker is the focused site (set by clicking a marker, a list card,
   or the URL hash), it grows to radius `12` and gets a blue 3-px stroke.
   Status detail (`Closed` vs `Closing` vs `Outdoor suspended`) is **not**
   encoded in marker colour — it lives in the popup text and the Q3 badge —
   so the map and the legend stay in one-to-one correspondence.
6. **Popup + cross-pane focus.** Each marker binds a popup with the
   attraction name, status badge tinted in the active signal colour, a
   truncated policy excerpt, and a "View arrangement →" link. The link
   sets `state.focusedSite`, which makes Q3 scroll the corresponding card
   into view and Q4 narrow its carousel to that site's photos. Clicking the
   marker itself also focuses the site. Switching the Q1 signal resets the
   map view back to all-Hong-Kong and clears the focus.
7. **State + URL.** A tiny pub/sub `setState({...})` re-runs every
   subscriber (Q1 active tab, Q2 layer rebuild, Q3 list, Q4 carousel) and
   mirrors `signal` / `site` into the URL hash so any view is shareable.

The whole pane is roughly 80 lines of JS plus the GeoJSON file. There is no
WebGL, no clustering, no heatmap, no vector-tile server — by design.

### Tech stack

- Plain HTML / CSS / ES-module JS — no build step
- [Leaflet 1.9.4](https://leafletjs.com/) for the map
- [CARTO Positron](https://carto.com/) tiles + OpenStreetMap data
- Python 3.10+ stdlib only for the build/validate scripts

### License

MIT for code (see `LICENSE`). Policy quotations remain © their respective
operators and are used for educational illustration under fair-use. Photos are
streamed from Wikipedia/Wikimedia under their original licenses (mostly
CC BY-SA / PD); attribution is shown per image.

---

## 中文

一个**单屏不滚动**的四宫格仪表盘，只回答一个问题：
*当香港天文台发出 **T1 / T3 / T8 / T9 / T10** 热带气旋警告信号时，下面这
8 个景点哪些受到冲击、怎么受冲击、运营商怎么说？*

叙事完全由风球信号驱动。**开门的景点不进画面**——它们不是关注对象。

### 四宫格

| 面板 | 内容 | 驱动 |
|---|---|---|
| **Q1** 信号选择 | T1→T10 五个按钮，配色深绿→红 | 用户点击 |
| **Q2** GIS 地图 | Leaflet + CARTO Positron 底图；只画**受影响**景点，颜色随当前信号变化 | Q1 |
| **Q3** 景点应对清单 | 仅列出受影响景点，按严重度倒序（`CLOSED` → `CLOSING` → `OUTDOOR_SUSPENDED`）；每张卡片附运营商政策原文与来源链接 | Q1 |
| **Q4** 参考实景图 | 手动轮播（`‹ ›` 或键盘 `← →`，**无自动播放**），图片来自 Wikipedia；若无受影响景点，则展示当前信号的科普图示 | Q1、Q3 聚焦 |

### 交互逻辑

- 点 **风球按钮** → 地图视野复位回全港、Q2/Q3/Q4 同步刷新、清空已聚焦景点。
- 点 **地图点位** 或 **清单卡片** → 该景点高亮、地图飞近、Q4 仅显示该景点的图。
- URL hash 自动同步（如 `#signal=T8&site=disneyland`），可分享视图。

### 本地启动

```powershell
cd hk-tc-signal-dashboard
python -m http.server 8765
# 浏览器打开 http://127.0.0.1:8765/
```

### 重建数据层

```powershell
python scripts/build_geojson.py   # signals.csv + coords.csv → data/attractions.geojson
python scripts/validate.py        # 通过/失败门槛
```

可选的 QGIS 工程位于 `qgis/`，是用 QGIS MCP 构建的存档快照，指向同一份 GeoJSON。

### 技术栈

- 纯 HTML / CSS / ES module JS，无打包步骤
- [Leaflet 1.9.4](https://leafletjs.com/) 地图
- [CARTO Positron](https://carto.com/) 瓦片 + OpenStreetMap 数据
- Python 3.10+ 标准库（仅用于 build/validate 脚本）

### 许可

代码 MIT（见 `LICENSE`）。政策原文版权归各运营商所有，本项目以教学引用方式
使用。图片实时从 Wikipedia / Wikimedia 拉取，沿用其原始许可（多为
CC BY-SA / PD），每张图均显示来源链接。

---

## Data provenance summary

完整逐项数据溯源请见聊天对话中的 **PROVENANCE** 段；以下为概要：

- `data/signals.csv` — 8 景点 × 5 信号，逐句摘自每个运营商官方天气页（`Source` 列）。
- `data/coords.csv` — 经 OpenStreetMap Nominatim（May 2026）查询验证；每条
  记录附 OSM type / id / URL，可独立核对。`aqua_luna` 以尖沙咀天星码头作为
  航线锚点。
- `data/images.json` — Wikipedia 文章 slug 列表。前端运行时调用 Wikipedia
  REST API，每张图实时附出处链接与许可信息。
- **状态码** (`OPEN` / `OUTDOOR_SUSPENDED` / `CLOSING` / `CLOSED`) — 由
  `scripts/build_geojson.py classify()` 中基于关键词的规则分类器从政策原文派
  生，**并非运营商发布的标签**。
