// HK TC Signal Dashboard — main entry
// State, data loading, and four-pane rendering.
// All four panes are driven by the selected TC signal; OPEN attractions are
// hidden from the map, list and carousel — the story is "who got hit".

const SIGNALS = ["T1", "T3", "T8", "T9", "T10"];
// High-saturation, monotonically deepening green → red ramp.
// Kept in sync with --c-t1..--c-t10 in main.css.
const SIGNAL_COLORS = {
  T1: "#22c55e",
  T3: "#eab308",
  T8: "#f97316",
  T9: "#dc2626",
  T10: "#7f1d1d",
};
const STATUS_LABEL = {
  OPEN: "Open",
  OUTDOOR_SUSPENDED: "Outdoor suspended",
  CLOSING: "Closing (clearance)",
  CLOSED: "Closed",
};
const SEVERITY_RANK = { CLOSED: 0, CLOSING: 1, OUTDOOR_SUSPENDED: 2, OPEN: 3 };
// Signal severity rank (low → high). Used by the events layer to keep an
// event visible at every signal up to its recorded peak: a T10 storm was
// also under T9, T8, T3, T1 at earlier hours.
const SIGNAL_RANK = { T1: 1, T3: 2, T8: 3, T9: 4, T10: 5 };

// Wikipedia slugs for transport modes and event entities. Used to fetch a
// real-scene thumbnail at boot so popups always include one image.
const ENTITY_SLUGS = {
  mtr_heavy_rail: "MTR",
  star_ferry: "Star_Ferry",
  citybus: "Citybus",
  kmb: "Kowloon_Motor_Bus",
  hkia: "Hong_Kong_International_Airport",
  franchised_buses: "Bus_services_in_Hong_Kong",
  fullerton_ocean_park_hotel: "Ocean_Park_Hong_Kong",
  civil_infrastructure: "Tropical_cyclones_in_Hong_Kong",
};

const SIGNAL_META = {
  T1: {
    name: "Standby Signal",
    def: "A tropical cyclone may affect Hong Kong within 24 hours. Attractions operate as usual.",
  },
  T3: {
    name: "Strong Wind Signal",
    def: "Sustained winds of 41–62 km/h near sea level. Some outdoor rides, cable cars and harbour cruises may suspend.",
  },
  T8: {
    name: "Gale or Storm Signal",
    def: "Sustained winds of 63–117 km/h. Most attractions, museums and parks close or evacuate visitors around the signal’s onset.",
  },
  T9: {
    name: "Increasing Gale or Storm Signal",
    def: "Gale or storm-force winds are expected to strengthen significantly. Almost everything is closed; visitors already inside are advised to stay put.",
  },
  T10: {
    name: "Hurricane Signal",
    def: "Hurricane-force winds (≥118 km/h) are expected. All attractions, museums, rides and cruises are shut; only emergency services remain.",
  },
};

// HKO official symbol set, kept identical to Q1 tab markup.
const SIGNAL_SVG = {
  T1: '<svg viewBox="0 0 40 40"><rect x="6" y="8" width="28" height="6" fill="currentColor"/><rect x="17" y="8" width="6" height="24" fill="currentColor"/></svg>',
  T3: '<svg viewBox="0 0 40 40"><rect x="6" y="26" width="28" height="6" fill="currentColor"/><rect x="17" y="8" width="6" height="24" fill="currentColor"/></svg>',
  T8: '<svg viewBox="0 0 40 40"><polygon points="6,8 34,8 20,34" fill="currentColor"/></svg>',
  T9: '<svg viewBox="0 0 40 40"><line x1="8" y1="8" x2="32" y2="32" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><line x1="32" y1="8" x2="8" y2="32" stroke="currentColor" stroke-width="6" stroke-linecap="round"/></svg>',
  T10: '<svg viewBox="0 0 40 40"><rect x="6" y="17" width="28" height="6" fill="currentColor"/><rect x="17" y="6" width="6" height="28" fill="currentColor"/></svg>',
};

const HK_CENTER = [22.31, 114.13];
const HK_ZOOM = 11;

const state = {
  signal: "T1",
  focusedSite: null,
  geo: null,
  images: null,
  transport: null,
  events: null,
  transportLines: null,
  entityThumbs: new Map(), // entity_id → {url, page} | null
  layerOn: { attractions: true, transport: true, events: true },
  imageCache: new Map(), // id → [{url, source, title, description}]
  carouselIdx: 0,
  carouselEntries: [], // current visible entries
};

const subscribers = new Set();
function setState(patch) {
  Object.assign(state, patch);
  subscribers.forEach((fn) => fn(state));
  syncHash();
}
function subscribe(fn) {
  subscribers.add(fn);
}

// ---------- Hash sync ----------
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const sig = h.get("signal");
  const site = h.get("site");
  if (sig && SIGNALS.includes(sig)) state.signal = sig;
  if (site) state.focusedSite = site;
}
function syncHash() {
  const h = new URLSearchParams();
  h.set("signal", state.signal);
  if (state.focusedSite) h.set("site", state.focusedSite);
  history.replaceState(null, "", "#" + h.toString());
}

// ---------- Data loading ----------
async function loadData() {
  const [geo, images, transport, events, transportLines] = await Promise.all([
    fetch("data/attractions.geojson").then((r) => r.json()),
    fetch("data/images.json").then((r) => r.json()),
    fetch("data/transport.geojson").then((r) => r.json()),
    fetch("data/events.geojson").then((r) => r.json()),
    fetch("data/transport_lines.geojson").then((r) => r.json()),
  ]);
  return { geo, images, transport, events, transportLines };
}

// ---------- Q1: signal tabs ----------
function initSignalTabs() {
  const btns = document.querySelectorAll(".sig-btn");
  btns.forEach((b) => {
    b.addEventListener("click", () => {
      // Switching signal: always reset map view + clear focus, the story is
      // "who got hit by THIS signal" not the previously focused site.
      if (map) map.setView(HK_CENTER, HK_ZOOM, { animate: true });
      setState({ signal: b.dataset.signal, focusedSite: null });
    });
  });
  subscribe(() => {
    btns.forEach((b) =>
      b.classList.toggle("active", b.dataset.signal === state.signal),
    );
  });
}

// ---------- Q2: Leaflet map ----------
let map, layer, transportLayer, eventsLayer;
function initMap() {
  map = L.map("map", { zoomControl: true, scrollWheelZoom: true }).setView(
    [22.31, 114.13],
    11,
  );
  L.tileLayer(
    "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
    {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
      subdomains: "abcd",
      maxZoom: 19,
    },
  ).addTo(map);

  initLayerControl();
  renderAllLayers();
  subscribe(renderAllLayers);
}

// ----- Layer control: always-visible Leaflet overlay (top-right of map).
// Replaces the static HTML toggle bar which kept getting clipped by the
// flex card-body. A Leaflet Control lives in the map pane and is pinned
// in absolute coordinates, so it can never "disappear" with layout. -----
function initLayerControl() {
  const Ctl = L.Control.extend({
    onAdd() {
      const div = L.DomUtil.create("div", "leaflet-control layer-control");
      div.innerHTML =
        '<div class="lc-title">Layers · signal-driven</div>' +
        '<label><input type="checkbox" id="lc-attractions" checked /> <span>Attractions</span><span class="lc-count" id="lc-attractions-n">0</span></label>' +
        '<label><input type="checkbox" id="lc-transport" checked /> <span>Transport</span><span class="lc-count" id="lc-transport-n">0</span></label>' +
        '<label><input type="checkbox" id="lc-events" checked /> <span>Past events</span><span class="lc-count" id="lc-events-n">0</span></label>';
      L.DomEvent.disableClickPropagation(div);
      L.DomEvent.disableScrollPropagation(div);
      return div;
    },
  });
  new Ctl({ position: "topright" }).addTo(map);
  document.getElementById("lc-attractions").addEventListener("change", (e) => {
    state.layerOn.attractions = e.target.checked;
    renderAllLayers();
  });
  document.getElementById("lc-transport").addEventListener("change", (e) => {
    state.layerOn.transport = e.target.checked;
    renderAllLayers();
  });
  document.getElementById("lc-events").addEventListener("change", (e) => {
    state.layerOn.events = e.target.checked;
    renderAllLayers();
  });
}

function renderAllLayers() {
  renderMapLayer();
  renderTransportLayer();
  renderEventsLayer();
}

// ----- Transport policy keyword classifier (per signal). Mirrors the
// spirit of build_geojson.py:classify() but tuned for operator policy
// statements: a cell either keeps service normal, limits it, or suspends
// it outright. "Same as Tn" inherits the previous signal's status. -----
function classifyTransportCell(text, prev) {
  const t = String(text || "").toLowerCase().trim();
  if (!t) return "OPEN";
  if (/^same as t\d/.test(t) && prev) return prev;
  if (
    /(suspended|suspension|paraly[sz]ed|inundated|flooded|halt(?:ed)?)\b/.test(
      t,
    ) ||
    /\b(closed|cancell?ed|will close|closes|stop(?:ped)?)\b/.test(t)
  )
    return "CLOSED";
  if (/limited service|limited frequency|reduced frequency|delayed/.test(t))
    return "CLOSING";
  if (
    /no specific|remain(?:s)? (normal|operational|open)|operates normally|airport remains operational/.test(
      t,
    )
  )
    return "OPEN";
  return "OPEN";
}

function transportStatusFor(feature, signal) {
  const sigs = ["T1", "T3", "T8", "T9", "T10"];
  const p = feature.properties;
  let prev = null;
  for (const s of sigs) {
    const st = classifyTransportCell(p[`${s.toLowerCase()}_policy`], prev);
    if (s === signal) return st;
    prev = st;
  }
  return "OPEN";
}

function renderMapLayer() {
  if (!state.geo) return;
  if (layer) {
    map.removeLayer(layer);
    layer = null;
  }
  const sub = document.getElementById("q2-sub");
  const color = SIGNAL_COLORS[state.signal];
  const impacted = {
    type: "FeatureCollection",
    features: state.geo.features.filter(
      (f) => f.properties.status[state.signal] !== "OPEN",
    ),
  };
  const nEl = document.getElementById("lc-attractions-n");
  if (nEl) nEl.textContent = impacted.features.length;

  if (!state.layerOn.attractions) {
    if (sub) sub.textContent = `— ${state.signal} · attractions layer hidden`;
    return;
  }

  layer = L.geoJSON(impacted, {
    pointToLayer: (feature, latlng) => {
      const isFocused = feature.properties.id === state.focusedSite;
      const radius = isFocused ? 12 : 8;
      const stroke = isFocused ? "#1e5fb3" : "#ffffff";
      const weight = isFocused ? 3 : 2;
      return L.circleMarker(latlng, {
        radius,
        color: stroke,
        weight,
        fillColor: color,
        fillOpacity: 0.9,
      });
    },
    onEachFeature: (feature, lyr) => {
      const p = feature.properties;
      const st = p.status[state.signal];
      lyr.bindPopup(
        `<h4>${escapeHtml(p.name)}</h4>` +
          `<span class="pop-status" style="background:${color}">${STATUS_LABEL[st]}</span>` +
          `<div>${truncate(escapeHtml(p.policy[state.signal]), 140)}</div>` +
          `<a class="pop-jump" href="#" data-jump="${p.id}">View arrangement →</a>`,
      );
      lyr.on("click", () => {
        setState({ focusedSite: p.id });
      });
    },
  }).addTo(map);

  map.off("popupopen");
  map.on("popupopen", (e) => {
    const el = e.popup.getElement().querySelector("[data-jump]");
    if (el) {
      el.addEventListener("click", (ev) => {
        ev.preventDefault();
        const id = el.dataset.jump;
        setState({ focusedSite: id });
        document
          .getElementById("att-" + id)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  });

  if (sub)
    sub.textContent = `— ${state.signal} · ${impacted.features.length}/${state.geo.features.length} impacted`;
}

// ----- Per-segment status derived from data/transport.csv claims:
//   * mtr_heavy_rail T9/T10 row: "Railway open sections: Service immediately
//     suspended. Railway underground sections: limited service is maintained."
//   * mtr_heavy_rail T8 row: trains and Light Rail "maintain a limited service
//     with reduced frequency".
//   * star_ferry T8 row: services suspended at T8; T9/T10 inherit.
// Returns OPEN | CLOSING | CLOSED. -----
function segmentStatus(segmentType, signal) {
  const rank = SIGNAL_RANK[signal] || 1;
  if (segmentType === "underground") {
    return rank >= SIGNAL_RANK.T8 ? "CLOSING" : "OPEN";
  }
  if (segmentType === "outdoor_rail" || segmentType === "outdoor_lrt") {
    if (rank >= SIGNAL_RANK.T9) return "CLOSED";
    if (rank >= SIGNAL_RANK.T8) return "CLOSING";
    return "OPEN";
  }
  if (segmentType === "ferry") {
    return rank >= SIGNAL_RANK.T8 ? "CLOSED" : "OPEN";
  }
  return "OPEN";
}

// ----- Transport layer: signal-driven, identical colour ramp to
// attractions. Shows both point-anchor markers (impacted modes) AND a
// schematic route network (MTR lines + Star Ferry) so the user can see
// WHICH segments close under each signal. -----
function renderTransportLayer() {
  if (transportLayer) {
    map.removeLayer(transportLayer);
    transportLayer = null;
  }
  if (!state.transport) return;
  const sig = state.signal;
  const color = SIGNAL_COLORS[sig];
  const impacted = state.transport.features.filter(
    (f) => transportStatusFor(f, sig) !== "OPEN",
  );
  // Build line layers regardless of impacted-markers presence: the user
  // wants to see the route network at every signal, with OPEN segments
  // shown as faint reference geometry.
  const lineLayers = [];
  if (state.transportLines) {
    for (const f of state.transportLines.features) {
      const p = f.properties;
      const st = segmentStatus(p.segment_type, sig);
      const latlngs = f.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
      const styleByStatus = {
        OPEN: { color: "#9aa4ad", weight: 2, opacity: 0.55, dashArray: "4,4" },
        CLOSING: { color, weight: 4, opacity: 0.85, dashArray: "6,4" },
        CLOSED: { color, weight: 5, opacity: 0.95 },
      };
      const poly = L.polyline(latlngs, styleByStatus[st]);
      poly.bindPopup(
        `<div class="layer-popup">` +
          `<h4>${escapeHtml(p.line_name_en)}</h4>` +
          `<span class="pop-status" style="background:${color}">${sig} · ${STATUS_LABEL[st] || st}</span>` +
          `<div class="meta">${escapeHtml(p.line_name_zh)} · ${escapeHtml(p.segment_type)}</div>` +
          (p.note ? `<div class="policies">${escapeHtml(p.note)}</div>` : "") +
          `<div class="meta" style="margin-top:6px">Derived from <code>${escapeHtml(p.operator_id)}</code> policy in data/transport.csv.</div>` +
          `</div>`,
        { maxWidth: 320 },
      );
      lineLayers.push(poly);
    }
  }

  const nEl = document.getElementById("lc-transport-n");
  if (nEl)
    nEl.textContent = `${impacted.length}m · ${lineLayers.length}↖`;
  if (!state.layerOn.transport) return;

  const markers = impacted.map((f) => {
    const [lon, lat] = f.geometry.coordinates;
    const p = f.properties;
    const st = transportStatusFor(f, sig);
    const icon = L.divIcon({
      className: "",
      html: `<div class="transport-marker" style="background:${color};width:14px;height:14px;"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7],
    });
    const m = L.marker([lat, lon], { icon });
    const thumb = state.entityThumbs.get(p.mode_id);
    const policyKey = `${sig.toLowerCase()}_policy`;
    m.bindPopup(
      `<div class="layer-popup">` +
        (thumb && thumb.url
          ? `<a href="${escapeAttr(thumb.page)}" target="_blank" rel="noopener"><img class="pop-thumb" src="${escapeAttr(thumb.url)}" alt="${escapeAttr(p.mode_en)}" loading="lazy" /></a>`
          : "") +
        `<h4>${escapeHtml(p.mode_en)} · ${escapeHtml(p.mode_zh)}</h4>` +
        `<span class="pop-status" style="background:${color}">${sig} · ${STATUS_LABEL[st] || st}</span>` +
        `<div class="meta">${escapeHtml(p.category)} · ${escapeHtml(p.operator_en)}</div>` +
        `<div class="policies">${escapeHtml(truncate(p[policyKey] || "", 220))}</div>` +
        `<div class="meta" style="margin-top:6px">` +
        `<a href="${escapeAttr(p.primary_source_url)}" target="_blank" rel="noopener">Primary source ↗</a>` +
        ` · <a href="${escapeAttr(p.secondary_source_url)}" target="_blank" rel="noopener">Secondary ↗</a>` +
        `</div></div>`,
      { maxWidth: 340 },
    );
    return m;
  });
  // Lines below markers so markers stay clickable.
  transportLayer = L.layerGroup([...lineLayers, ...markers]).addTo(map);
}

// ----- Spiderfy: when multiple events share the same entity anchor (the
// 5 HKIA events stack on one point in the raw data), arrange them in a
// small ring around the anchor so all N markers remain visible and
// distinguishable from any attraction marker that may sit at the same
// coordinate (e.g. star_ferry attraction vs. star_ferry event). -----
function spiderfyEventOffsets(features) {
  const groups = new Map();
  for (const f of features) {
    const k = f.properties.entity_id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(f);
  }
  const offsets = new Map();
  const R = 0.007; // ~770m at HK latitude
  for (const arr of groups.values()) {
    if (arr.length === 1) {
      // Singletons get a fixed NE nudge so they never sit exactly on an
      // attraction marker at the same lat/lon.
      offsets.set(arr[0], [0.003, 0.003]);
      continue;
    }
    for (let i = 0; i < arr.length; i++) {
      const a = (2 * Math.PI * i) / arr.length - Math.PI / 2;
      offsets.set(arr[i], [R * Math.sin(a), R * Math.cos(a)]);
    }
  }
  return offsets;
}

// ----- Events layer: SIGNAL_RANK[peak_signal] >= current rank.
// A T10 storm passed through T1→T3→T8→T9 on its way up, so a T10-peak
// event stays visible at every lower signal too. Overlapping events
// (same entity_id) are spiderfied so all 11 stay individually visible. ---
function renderEventsLayer() {
  if (eventsLayer) {
    map.removeLayer(eventsLayer);
    eventsLayer = null;
  }
  if (!state.events) return;
  const sig = state.signal;
  const color = SIGNAL_COLORS[sig];
  const curRank = SIGNAL_RANK[sig];
  const impacted = state.events.features.filter(
    (f) => (SIGNAL_RANK[f.properties.peak_signal] || 0) >= curRank,
  );
  const nEl = document.getElementById("lc-events-n");
  if (nEl) nEl.textContent = impacted.length;
  if (!state.layerOn.events || impacted.length === 0) return;

  const offsets = spiderfyEventOffsets(impacted);
  const markers = impacted.map((f) => {
    const [lon, lat] = f.geometry.coordinates;
    const [dLat, dLon] = offsets.get(f) || [0, 0];
    const p = f.properties;
    const icon = L.divIcon({
      className: "",
      html: `<div class="event-marker" style="background:${color};width:12px;height:12px;"></div>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6],
    });
    const m = L.marker([lat + dLat, lon + dLon], { icon });
    // Hairline connector back to the true entity anchor so the
    // spider-leg origin is visible at a glance.
    const tether = L.polyline(
      [
        [lat, lon],
        [lat + dLat, lon + dLon],
      ],
      { color, weight: 1, opacity: 0.4, dashArray: "2,3" },
    );
    const thumb = state.entityThumbs.get(p.entity_id);
    m.bindPopup(
      `<div class="layer-popup">` +
        (thumb && thumb.url
          ? `<a href="${escapeAttr(thumb.page)}" target="_blank" rel="noopener"><img class="pop-thumb" src="${escapeAttr(thumb.url)}" alt="${escapeAttr(p.entity_name_en)}" loading="lazy" /></a>`
          : "") +
        `<h4>${escapeHtml(p.tc_name_en)} (${escapeHtml(p.year)}) · peak ${escapeHtml(p.peak_signal)}</h4>` +
        `<span class="pop-status" style="background:${color}">${escapeHtml(p.entity_name_en)}</span>` +
        `<div class="meta" style="margin-top:4px">${escapeHtml(p.closure_type)}</div>` +
        `<div class="policies">${escapeHtml(p.closure_desc)}</div>` +
        `<div class="meta" style="margin-top:6px">` +
        `<a href="${escapeAttr(p.primary_source_url)}" target="_blank" rel="noopener">Primary ↗</a>` +
        ` · <a href="${escapeAttr(p.secondary_source_url)}" target="_blank" rel="noopener">Secondary ↗</a>` +
        `</div></div>`,
      { maxWidth: 340 },
    );
    return [tether, m];
  });
  eventsLayer = L.layerGroup(markers.flat()).addTo(map);
}

// ---------- Q3: arrangement list ----------
function initArrangement() {
  subscribe(renderArrangement);
}
function renderArrangement() {
  if (!state.geo) return;
  const root = document.getElementById("arrangement-list");
  const sig = state.signal;
  const impacted = state.geo.features
    .filter((f) => f.properties.status[sig] !== "OPEN")
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.properties.status[sig]] -
        SEVERITY_RANK[b.properties.status[sig]],
    );

  if (impacted.length === 0) {
    root.innerHTML = `<div class="empty-state">No attractions impacted under ${sig}.</div>`;
    document.getElementById("q3-sub").textContent = `— ${sig} · 0 impacted`;
    return;
  }

  root.innerHTML = impacted
    .map((f) => {
      const p = f.properties;
      const st = p.status[sig];
      return `<div class="att-card${p.id === state.focusedSite ? " focused" : ""}" id="att-${p.id}" data-id="${p.id}">
        <div class="att-head">
          <div class="att-name">${escapeHtml(p.name)}<small>${escapeHtml(p.name_zh)}</small></div>
          <span class="status-badge status-${st}">${STATUS_LABEL[st]}</span>
        </div>
        <div class="att-policy">${escapeHtml(p.policy[sig])}</div>
        ${p.notes ? `<div class="att-notes">${escapeHtml(p.notes)}</div>` : ""}
        <div class="att-meta">
          ${p.anchor_note ? `<span class="att-notes">${escapeHtml(p.anchor_note)} · </span>` : ""}
          <a href="${p.source}" target="_blank" rel="noopener">Operator source ↗</a>
        </div>
      </div>`;
    })
    .join("");

  root.querySelectorAll(".att-card").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.dataset.id;
      setState({ focusedSite: id });
      const f = state.geo.features.find((x) => x.properties.id === id);
      if (f && map) {
        const [lon, lat] = f.geometry.coordinates;
        map.flyTo([lat, lon], Math.max(map.getZoom(), 13), { duration: 0.6 });
      }
    });
  });

  document.getElementById("q3-sub").textContent =
    `— ${sig} · ${impacted.length} impacted · sorted by severity`;

  if (state.focusedSite) {
    document
      .getElementById("att-" + state.focusedSite)
      ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

// ---------- Q4: carousel (manual only) ----------
function initCarousel() {
  document
    .querySelector(".car-nav.prev")
    .addEventListener("click", () => stepCarousel(-1));
  document
    .querySelector(".car-nav.next")
    .addEventListener("click", () => stepCarousel(1));
  // Keyboard arrows for Q4 navigation (ignored when typing in inputs)
  window.addEventListener("keydown", (e) => {
    const tag = (e.target?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea") return;
    if (e.key === "ArrowLeft") stepCarousel(-1);
    else if (e.key === "ArrowRight") stepCarousel(1);
  });
  subscribe(renderCarousel);
}

function stepCarousel(delta) {
  const n = state.carouselEntries.length;
  if (n <= 1) return;
  state.carouselIdx = (state.carouselIdx + delta + n) % n;
  drawCarousel(state.carouselEntries);
}

// Per-slug image fetcher.
// 1. Try /page/summary — fastest, gives title + description + lead thumbnail.
// 2. If the lead image is absent or looks like a logo/SVG/wordmark/icon/flag,
//    fall back to /page/media-list and pick the first real photo. This is the
//    case e.g. for Hong Kong Palace Museum, whose summary lead is the SVG logo
//    but whose article body contains real building photos.
const IMG_REJECT_RE = /\.svg(\?|$)|logo|wordmark|icon|coat[-_ ]of[-_ ]arms|flag/i;

async function fetchSummary(slug) {
  try {
    const r = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`,
      { headers: { accept: "application/json" } },
    );
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

async function fetchMediaList(slug) {
  try {
    const r = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(slug)}`,
      { headers: { accept: "application/json" } },
    );
    if (!r.ok) return [];
    const j = await r.json();
    return (j.items || []).filter(
      (it) =>
        it.type === "image" &&
        Array.isArray(it.srcset) &&
        it.srcset.length > 0 &&
        !IMG_REJECT_RE.test(it.title || ""),
    );
  } catch {
    return [];
  }
}

function pickBestSrc(srcset) {
  // srcset entries are { src, scale }; pick the largest scale available.
  const sorted = [...srcset].sort(
    (a, b) => parseFloat(b.scale || "1") - parseFloat(a.scale || "1"),
  );
  const src = sorted[0].src;
  return src.startsWith("//") ? "https:" + src : src;
}

async function fetchWikiImages(slugs) {
  const out = [];
  for (const slug of slugs) {
    const sum = await fetchSummary(slug);
    const pageUrl =
      sum?.content_urls?.desktop?.page ||
      `https://en.wikipedia.org/wiki/${slug}`;
    const title = sum?.title || slug.replace(/_/g, " ");
    const description = sum?.description || "";

    // 1) Try the summary lead image.
    const leadImg = sum?.originalimage?.source || sum?.thumbnail?.source || null;
    if (leadImg && !IMG_REJECT_RE.test(leadImg)) {
      out.push({ url: leadImg, source: pageUrl, title, description });
      continue;
    }

    // 2) Fallback: scan the media-list for the first real photo.
    const media = await fetchMediaList(slug);
    if (media.length > 0) {
      const url = pickBestSrc(media[0].srcset);
      const mt = (media[0].title || "").replace(/^File:/, "").replace(/_/g, " ");
      out.push({
        url,
        source: pageUrl,
        title,
        description: description || mt,
      });
    }
  }
  return out;
}

async function getImagesFor(id) {
  if (state.imageCache.has(id)) return state.imageCache.get(id);
  const slugs = state.images[id] || [];
  const imgs = await fetchWikiImages(slugs);
  state.imageCache.set(id, imgs);
  return imgs;
}

async function renderCarousel() {
  if (!state.geo || !state.images) return;

  const sig = state.signal;
  const stage = document.getElementById("carousel-stage");
  const meta = document.getElementById("carousel-meta");
  const sub = document.getElementById("q4-sub");

  // Determine impacted attractions for this signal
  const impactedIds = state.geo.features
    .filter((f) => f.properties.status[sig] !== "OPEN")
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.properties.status[sig]] -
        SEVERITY_RANK[b.properties.status[sig]],
    )
    .map((f) => f.properties.id);

  // Empty case: render the signal's own "kepu" (science graphic) instead.
  if (impactedIds.length === 0) {
    state.carouselEntries = [];
    state.carouselIdx = 0;
    drawKepu(sig);
    sub.textContent = `— ${sig} · no impacted attractions`;
    return;
  }

  // Choose target list: focused site if it's in the impacted set, else all impacted
  const targets =
    state.focusedSite && impactedIds.includes(state.focusedSite)
      ? [state.focusedSite]
      : impactedIds;

  stage.innerHTML = '<div class="car-loading">Loading images…</div>';
  meta.textContent = "";

  const entries = [];
  for (const id of targets) {
    const imgs = await getImagesFor(id);
    const site = state.geo.features.find((f) => f.properties.id === id);
    imgs.forEach((img) =>
      entries.push({ siteId: id, siteName: site?.properties.name, img }),
    );
  }

  if (entries.length === 0) {
    stage.innerHTML =
      '<div class="car-loading">No reference images available.</div>';
    meta.textContent = "";
    state.carouselEntries = [];
    return;
  }

  state.carouselEntries = entries;
  state.carouselIdx = 0;
  drawCarousel(entries);

  sub.textContent =
    state.focusedSite && impactedIds.includes(state.focusedSite)
      ? `— ${state.geo.features.find((f) => f.properties.id === state.focusedSite)?.properties.name}`
      : `— ${sig} · ${targets.length} impacted sites`;
}

function drawKepu(sig) {
  const stage = document.getElementById("carousel-stage");
  const meta = document.getElementById("carousel-meta");
  const m = SIGNAL_META[sig];
  const color = SIGNAL_COLORS[sig];
  // Cumulative stack: T3 = T1+T3, T8 = T1+T3+T8, etc. Each prior signal is
  // visible (in its own colour) at a smaller scale, joined by "+" separators,
  // and the current signal is shown large inside a tinted pill. This makes
  // "the storm escalates" readable at a glance.
  const upto = SIGNALS.slice(0, SIGNALS.indexOf(sig) + 1);
  const stack = upto
    .map((s, i) => {
      const isCur = s === sig;
      const plus = i > 0 ? '<div class="kepu-plus">+</div>' : "";
      return (
        plus +
        `<div class="kepu-step${isCur ? " current" : ""}" style="--step-color:${SIGNAL_COLORS[s]}">
          <div class="kepu-step-icon" style="color:${SIGNAL_COLORS[s]}">${SIGNAL_SVG[s]}</div>
          <div class="kepu-step-label">${s}</div>
        </div>`
      );
    })
    .join("");
  stage.innerHTML = `<div class="kepu">
    <div class="kepu-stack">${stack}</div>
    <div class="kepu-label" style="color:${color}">${sig} · ${escapeHtml(m.name)}</div>
    <div class="kepu-def">${escapeHtml(m.def)}</div>
  </div>`;
  meta.innerHTML = `Signal definition reference · <a href="https://www.hko.gov.hk/en/wservice/warning/warninge.htm" target="_blank" rel="noopener">HKO Tropical Cyclone Warning Signals ↗</a>`;
}

function drawCarousel(entries) {
  const e = entries[state.carouselIdx];
  if (!e) return;
  const stage = document.getElementById("carousel-stage");
  const meta = document.getElementById("carousel-meta");
  stage.innerHTML = `<img src="${e.img.url}" alt="${escapeAttr(e.img.title)}" loading="lazy" />`;
  meta.innerHTML =
    `<strong>${escapeHtml(e.siteName)}</strong> · ` +
    `${escapeHtml(e.img.title)} ` +
    `<a href="${e.img.source}" target="_blank" rel="noopener">source ↗</a> ` +
    `<span style="margin-left:6px;opacity:0.7">${state.carouselIdx + 1}/${entries.length} · via Wikipedia (CC BY-SA / PD)</span>`;
}

// ---------- helpers ----------
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[c],
  );
}
function escapeAttr(s) {
  return escapeHtml(s);
}
function truncate(s, n) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

// ---------- boot ----------
// Pre-fetch entity thumbnails for all transport modes and event entities so
// every popup can include a real-scene Wikipedia image without an extra
// fetch on click. Uses the same summary endpoint as the Q4 carousel.
async function preloadEntityThumbs() {
  const entries = await Promise.all(
    Object.entries(ENTITY_SLUGS).map(async ([id, slug]) => {
      if (!slug) return [id, null];
      const sum = await fetchSummary(slug);
      const url =
        sum?.originalimage?.source || sum?.thumbnail?.source || null;
      const page =
        sum?.content_urls?.desktop?.page ||
        `https://en.wikipedia.org/wiki/${slug}`;
      const info = url && !IMG_REJECT_RE.test(url) ? { url, page } : null;
      return [id, info];
    }),
  );
  for (const [id, info] of entries) state.entityThumbs.set(id, info);
}

async function boot() {
  readHash();
  const { geo, images, transport, events, transportLines } = await loadData();
  state.geo = geo;
  state.images = images;
  state.transport = transport;
  state.events = events;
  state.transportLines = transportLines;

  initSignalTabs();
  initMap();
  initArrangement();
  initCarousel();

  // Trigger initial render (layers will pick up empty entityThumbs cache).
  setState({});

  // Async: populate entity thumbnails, then re-render layers so popups
  // contain images. Map stays interactive throughout.
  preloadEntityThumbs().then(() => renderAllLayers());
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    "beforeend",
    `<pre style="color:#cf222e;padding:16px">Failed to load: ${err.message}</pre>`,
  );
});
