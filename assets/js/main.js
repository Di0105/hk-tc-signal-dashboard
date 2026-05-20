// HK TC Signal Dashboard — main entry
// State, data loading, and four-pane rendering.

const SIGNALS = ["T1", "T3", "T8", "T9", "T10"];
const SIGNAL_COLORS = {
  T1: "#1a7f37",
  T3: "#7cb342",
  T8: "#f4b400",
  T9: "#e8590c",
  T10: "#c62828",
};
const STATUS_LABEL = {
  OPEN: "Open",
  OUTDOOR_SUSPENDED: "Outdoor suspended",
  CLOSING: "Closing (clearance)",
  CLOSED: "Closed",
};

const state = {
  signal: "T1",
  focusedSite: null,
  geo: null,
  images: null,
  imageCache: new Map(), // id → [{url, source, license, title}]
  carouselIdx: 0,
  carouselTimer: null,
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
  const [geo, images] = await Promise.all([
    fetch("data/attractions.geojson").then((r) => r.json()),
    fetch("data/images.json").then((r) => r.json()),
  ]);
  return { geo, images };
}

// ---------- Q1: signal tabs ----------
function initSignalTabs() {
  const btns = document.querySelectorAll(".sig-btn");
  btns.forEach((b) => {
    b.addEventListener("click", () => {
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
let map, layer;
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

  renderMapLayer();
  subscribe(renderMapLayer);
}

function renderMapLayer() {
  if (!state.geo) return;
  if (layer) map.removeLayer(layer);
  const color = SIGNAL_COLORS[state.signal];
  layer = L.geoJSON(state.geo, {
    pointToLayer: (feature, latlng) => {
      const st = feature.properties.status[state.signal];
      const isFocused = feature.properties.id === state.focusedSite;
      const radius = isFocused ? 12 : 8;
      const stroke = isFocused ? "#1e5fb3" : "#ffffff";
      const weight = isFocused ? 3 : 2;
      // Use shape: filled circle (OPEN), ring (OUTDOOR_SUSPENDED),
      // half-fill via lighter fillOpacity (CLOSING), X via marker class (CLOSED).
      const fillOpacity =
        st === "OPEN"
          ? 1
          : st === "OUTDOOR_SUSPENDED"
            ? 0.35
            : st === "CLOSING"
              ? 0.6
              : 0.85;
      return L.circleMarker(latlng, {
        radius,
        color: stroke,
        weight,
        fillColor: color,
        fillOpacity,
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

  // Delegate popup link clicks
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

  document.getElementById("q2-sub").textContent = `— signal: ${state.signal}`;
}

// ---------- Q3: arrangement list ----------
function initArrangement() {
  subscribe(renderArrangement);
}
function renderArrangement() {
  if (!state.geo) return;
  const root = document.getElementById("arrangement-list");
  const sig = state.signal;
  root.innerHTML = state.geo.features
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
          <a href="${p.source}" target="_blank" rel="noopener">Official source ↗</a>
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

  document.getElementById("q3-sub").textContent = `— signal: ${sig}`;

  if (state.focusedSite) {
    document
      .getElementById("att-" + state.focusedSite)
      ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

// ---------- Q4: carousel ----------
function initCarousel() {
  document
    .querySelector(".car-nav.prev")
    .addEventListener("click", () => stepCarousel(-1));
  document
    .querySelector(".car-nav.next")
    .addEventListener("click", () => stepCarousel(1));
  subscribe(renderCarousel);
}

async function fetchWikiImages(slugs) {
  const out = [];
  for (const slug of slugs) {
    try {
      const r = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`,
        { headers: { accept: "application/json" } },
      );
      if (!r.ok) continue;
      const j = await r.json();
      const img =
        j.originalimage?.source || j.thumbnail?.source || null;
      if (img) {
        out.push({
          url: img,
          source: j.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${slug}`,
          title: j.title || slug,
          description: j.description || "",
        });
      }
    } catch (e) {
      // skip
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
  if (state.carouselTimer) clearInterval(state.carouselTimer);

  // Determine target site list: focused site only, else all 8 looped
  const targets = state.focusedSite
    ? [state.focusedSite]
    : state.geo.features.map((f) => f.properties.id);

  const stage = document.getElementById("carousel-stage");
  const meta = document.getElementById("carousel-meta");
  stage.innerHTML = '<div class="car-loading">Loading images…</div>';
  meta.textContent = "";

  // Build flat list of {siteId, img} entries
  const entries = [];
  for (const id of targets) {
    const imgs = await getImagesFor(id);
    const site = state.geo.features.find((f) => f.properties.id === id);
    imgs.forEach((img) => entries.push({ siteId: id, siteName: site?.properties.name, img }));
  }

  if (entries.length === 0) {
    stage.innerHTML =
      '<div class="car-loading">No reference images available.</div>';
    return;
  }

  state.carouselIdx = 0;
  drawCarousel(entries);

  // Auto-advance every 5s if more than one
  if (entries.length > 1) {
    state.carouselTimer = setInterval(() => {
      state.carouselIdx = (state.carouselIdx + 1) % entries.length;
      drawCarousel(entries);
    }, 5000);
  }

  // Wire nav buttons via dataset
  document.querySelector(".car-nav.prev").onclick = () => {
    state.carouselIdx = (state.carouselIdx - 1 + entries.length) % entries.length;
    drawCarousel(entries);
    resetTimer(entries);
  };
  document.querySelector(".car-nav.next").onclick = () => {
    state.carouselIdx = (state.carouselIdx + 1) % entries.length;
    drawCarousel(entries);
    resetTimer(entries);
  };

  document.getElementById("q4-sub").textContent = state.focusedSite
    ? `— ${state.geo.features.find((f) => f.properties.id === state.focusedSite)?.properties.name}`
    : "— all 8 attractions (auto-rotate)";
}

function resetTimer(entries) {
  if (state.carouselTimer) clearInterval(state.carouselTimer);
  if (entries.length > 1) {
    state.carouselTimer = setInterval(() => {
      state.carouselIdx = (state.carouselIdx + 1) % entries.length;
      drawCarousel(entries);
    }, 5000);
  }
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
async function boot() {
  readHash();
  const { geo, images } = await loadData();
  state.geo = geo;
  state.images = images;

  initSignalTabs();
  initMap();
  initArrangement();
  initCarousel();

  // Trigger initial render
  setState({});
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    "beforeend",
    `<pre style="color:#cf222e;padding:16px">Failed to load: ${err.message}</pre>`,
  );
});
