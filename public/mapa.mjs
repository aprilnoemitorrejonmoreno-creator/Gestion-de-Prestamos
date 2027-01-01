// Selector de ubicación interactivo basado en teselas Web Mercator de Esri (Calles y Satélite).
// Sin dependencias externas ni API keys. Compatible con mouse, táctil y búsqueda en Bolivia.

const DEFAULT_LAT = -17.783327;
const DEFAULT_LNG = -63.18214;
const DEFAULT_ZOOM = 13;
const MIN_ZOOM = 4;
const MAX_ZOOM = 18;
const TILE_SIZE = 256;
const LAYER_KEY = "moralba.mapLayer";

const LAYERS = {
  calles: {
    label: "Calles",
    tiles: [(z, y, x) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`],
    attrib: "© Esri · Mapa moderno",
  },
  satelite: {
    label: "Satélite",
    tiles: [
      (z, y, x) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
      (z, y, x) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`,
      (z, y, x) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`,
    ],
    attrib: "© Esri · Vista satelital",
  },
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function latLngToWorld(lat, lng, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const clampedLat = clamp(lat, -85.05112878, 85.05112878);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldToLatLng(x, y, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: clamp(lat, -85.05112878, 85.05112878),
    lng: ((lng + 540) % 360) - 180,
  };
}

function parseCoords(text) {
  const m = /^\s*(-?\d{1,2}(?:\.\d{1,10})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,10})?)\s*$/.exec(text || "");
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export function abrirSelectorMapa({ inicial = "", titulo = "Seleccionar ubicación", alConfirmar }) {
  const parsed = parseCoords(inicial);
  let lat = parsed ? parsed.lat : DEFAULT_LAT;
  let lng = parsed ? parsed.lng : DEFAULT_LNG;
  let zoom = parsed ? 16 : DEFAULT_ZOOM;
  let layerKey = "calles";
  try {
    const savedLayer = localStorage.getItem(LAYER_KEY);
    if (savedLayer && Object.hasOwn(LAYERS, savedLayer)) layerKey = savedLayer;
  } catch {}

  const pickerDlg = document.createElement("dialog");
  pickerDlg.className = "map-picker-dialog";
  pickerDlg.setAttribute("aria-label", titulo);
  pickerDlg.innerHTML = `
    <div class="map-picker-head">
      <div>
        <h2>${titulo}</h2>
        <p>Arrastra el mapa o busca una calle/barrio para ubicar el pin exacto.</p>
      </div>
      <button type="button" class="map-close" aria-label="Cerrar selector de mapa">Cerrar ×</button>
    </div>
    <div class="map-search-bar">
      <input type="search" placeholder="Buscar dirección, avenida o barrio en Bolivia…" aria-label="Buscar lugar">
      <button type="button" class="map-search-btn">Buscar</button>
    </div>
    <div class="map-search-results" hidden role="listbox" aria-label="Resultados de búsqueda"></div>
    <div class="map-viewport" tabindex="0" role="application" aria-label="Mapa interactivo">
      <div class="map-tiles"></div>
      <div class="map-pin" aria-hidden="true">
        <svg width="38" height="46" viewBox="0 0 38 46" fill="none">
          <path d="M19 45C19 45 35 29.8 35 17.5C35 8.66 27.84 1.5 19 1.5C10.16 1.5 3 8.66 3 17.5C3 29.8 19 45 19 45Z" fill="#ea6a08" stroke="#062859" stroke-width="2.5"/>
          <circle cx="19" cy="17.5" r="6.5" fill="#ffffff"/>
        </svg>
        <span class="map-pin-shadow"></span>
      </div>
      <div class="map-layer-switch" role="group" aria-label="Estilo del mapa">
        <button type="button" data-layer="calles" class="${layerKey === "calles" ? "is-on" : ""}">Calles</button>
        <button type="button" data-layer="satelite" class="${layerKey === "satelite" ? "is-on" : ""}">Satélite</button>
      </div>
      <div class="map-zoom-controls">
        <button type="button" data-zoom="in" aria-label="Acercar">+</button>
        <button type="button" data-zoom="out" aria-label="Alejar">−</button>
      </div>
      <span class="map-attrib">${LAYERS[layerKey].attrib}</span>
    </div>
    <div class="map-picker-foot">
      <div class="map-coords-readout">
        <span>Coordenadas seleccionadas</span>
        <strong class="map-coords-val"></strong>
      </div>
      <div class="map-picker-actions">
        <button type="button" class="map-cancel">Cancelar</button>
        <button type="button" class="primary map-confirm">Confirmar ubicación</button>
      </div>
    </div>`;

  const viewport = pickerDlg.querySelector(".map-viewport");
  const tilesLayer = pickerDlg.querySelector(".map-tiles");
  const coordsEl = pickerDlg.querySelector(".map-coords-val");
  const searchInput = pickerDlg.querySelector(".map-search-bar input");
  const searchBtn = pickerDlg.querySelector(".map-search-btn");
  const resultsBox = pickerDlg.querySelector(".map-search-results");
  const attribEl = pickerDlg.querySelector(".map-attrib");
  const tileCache = new Map();

  const fmtCoords = () => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

  function renderTiles() {
    const w = viewport.clientWidth || 560;
    const h = viewport.clientHeight || 340;
    const center = latLngToWorld(lat, lng, zoom);
    const maxTile = Math.pow(2, zoom);
    const leftPx = center.x - w / 2;
    const topPx = center.y - h / 2;
    const minTx = Math.floor(leftPx / TILE_SIZE);
    const maxTx = Math.floor((leftPx + w) / TILE_SIZE);
    const minTy = Math.max(0, Math.floor(topPx / TILE_SIZE));
    const maxTy = Math.min(maxTile - 1, Math.floor((topPx + h) / TILE_SIZE));
    const layer = LAYERS[layerKey];

    const keep = new Set();
    for (let li = 0; li < layer.tiles.length; li++) {
      const builder = layer.tiles[li];
      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          const wrappedTx = ((tx % maxTile) + maxTile) % maxTile;
          const key = `${layerKey}/${li}/${zoom}/${tx}/${ty}`;
          keep.add(key);
          let img = tileCache.get(key);
          if (!img) {
            img = document.createElement("img");
            img.alt = "";
            img.draggable = false;
            img.referrerPolicy = "strict-origin-when-cross-origin";
            img.src = builder(zoom, ty, wrappedTx);
            img.style.zIndex = String(li + 1);
            tileCache.set(key, img);
            tilesLayer.append(img);
          }
          img.style.left = `${Math.round(tx * TILE_SIZE - leftPx)}px`;
          img.style.top = `${Math.round(ty * TILE_SIZE - topPx)}px`;
        }
      }
    }
    for (const [k, img] of tileCache.entries()) {
      if (!keep.has(k)) {
        img.remove();
        tileCache.delete(k);
      }
    }
    if (attribEl) attribEl.textContent = layer.attrib;
    coordsEl.textContent = fmtCoords();
  }

  function changeZoom(delta) {
    const next = clamp(zoom + delta, MIN_ZOOM, MAX_ZOOM);
    if (next === zoom) return;
    zoom = next;
    renderTiles();
  }

  let dragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let startCenter = null;

  viewport.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".map-zoom-controls, .map-layer-switch")) return;
    dragging = true;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    startCenter = latLngToWorld(lat, lng, zoom);
    viewport.setPointerCapture(e.pointerId);
    viewport.classList.add("is-dragging");
  });
  viewport.addEventListener("pointermove", (e) => {
    if (!dragging || !startCenter) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
    const next = worldToLatLng(startCenter.x - dx, startCenter.y - dy, zoom);
    lat = next.lat;
    lng = next.lng;
    renderTiles();
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    viewport.classList.remove("is-dragging");
    if (!moved && e.type === "pointerup") {
      // Clic o toque simple: centra el pin en ese punto del mapa.
      const rect = viewport.getBoundingClientRect();
      const dx = e.clientX - (rect.left + rect.width / 2);
      const dy = e.clientY - (rect.top + rect.height / 2);
      const cur = latLngToWorld(lat, lng, zoom);
      const next = worldToLatLng(cur.x + dx, cur.y + dy, zoom);
      lat = next.lat;
      lng = next.lng;
      renderTiles();
    }
  };
  viewport.addEventListener("pointerup", endDrag);
  viewport.addEventListener("pointercancel", endDrag);
  viewport.addEventListener("wheel", (e) => {
    e.preventDefault();
    changeZoom(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  pickerDlg.querySelector('[data-zoom="in"]').onclick = () => changeZoom(1);
  pickerDlg.querySelector('[data-zoom="out"]').onclick = () => changeZoom(-1);
  pickerDlg.querySelectorAll("[data-layer]").forEach((btn) => {
    btn.onclick = () => {
      const nextLayer = btn.dataset.layer;
      if (!Object.hasOwn(LAYERS, nextLayer) || nextLayer === layerKey) return;
      layerKey = nextLayer;
      try { localStorage.setItem(LAYER_KEY, layerKey); } catch {}
      pickerDlg.querySelectorAll("[data-layer]").forEach((b) =>
        b.classList.toggle("is-on", b.dataset.layer === layerKey)
      );
      renderTiles();
    };
  });

  async function doSearch() {
    const qText = searchInput.value.trim();
    if (!qText) return;
    const direct = parseCoords(qText);
    if (direct) {
      lat = direct.lat;
      lng = direct.lng;
      zoom = 16;
      resultsBox.hidden = true;
      renderTiles();
      return;
    }
    searchBtn.disabled = true;
    searchBtn.textContent = "Buscando…";
    resultsBox.hidden = false;
    resultsBox.innerHTML = '<div class="map-result-empty">Buscando ubicación…</div>';
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=bo&accept-language=es&q=${encodeURIComponent(qText)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("search_error");
      const items = await res.json();
      if (!Array.isArray(items) || !items.length) {
        resultsBox.innerHTML = '<div class="map-result-empty">No se encontraron resultados. Prueba con otra calle o arrastra el mapa manualmente.</div>';
        return;
      }
      resultsBox.innerHTML = items.map((it, i) =>
        `<button type="button" class="map-result-item" data-idx="${i}">${String(it.display_name || "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</button>`
      ).join("");
      resultsBox.onclick = (ev) => {
        const btn = ev.target.closest("[data-idx]");
        if (!btn) return;
        const picked = items[Number(btn.dataset.idx)];
        if (!picked) return;
        lat = Number(picked.lat);
        lng = Number(picked.lon);
        zoom = 17;
        resultsBox.hidden = true;
        renderTiles();
      };
    } catch {
      resultsBox.innerHTML = '<div class="map-result-empty">No se pudo buscar en este momento. Puedes arrastrar el mapa manualmente.</div>';
    } finally {
      searchBtn.disabled = false;
      searchBtn.textContent = "Buscar";
    }
  }
  searchBtn.onclick = doSearch;
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      doSearch();
    }
  });

  const close = () => {
    pickerDlg.close();
    pickerDlg.remove();
  };
  pickerDlg.querySelector(".map-close").onclick = close;
  pickerDlg.querySelector(".map-cancel").onclick = close;
  pickerDlg.querySelector(".map-confirm").onclick = () => {
    alConfirmar?.(fmtCoords());
    close();
  };
  pickerDlg.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });

  document.body.append(pickerDlg);
  pickerDlg.showModal();
  requestAnimationFrame(renderTiles);
  window.addEventListener("resize", renderTiles);
  pickerDlg.addEventListener("close", () => window.removeEventListener("resize", renderTiles), { once: true });
}
