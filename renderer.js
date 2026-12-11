// GEO-SENTINEL v2.6.2 Renderer
(() => {
  const api = window.sentinelAPI;

  function normalizeBasesList(list) {
    if (!Array.isArray(list) || list.length < 1 || list.length > 3) return null;
    return list.map((s, i) => ({
      id: (s && s.id) ? s.id : (i + 1),
      data: (s && s.data && typeof s.data.lat === 'number' && typeof s.data.lng === 'number')
        ? {
            lat: Number(s.data.lat),
            lng: Number(s.data.lng),
            address: String(s.data.address || `拠点${i + 1}`)
          }
        : null
    }));
  }

  function loadInitialBases() {
    try {
      for (const key of ['geo_sentinel_bases_v25', 'geo_sentinel_bases_v24', 'geo_sentinel_bases_v15']) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const normalized = normalizeBasesList(JSON.parse(raw));
        if (normalized) return normalized;
      }
    } catch (_) {}
    return [{ id: 1, data: null }];
  }

  function loadInitialActiveBaseIdx(bases) {
    try {
      for (const key of ['geo_sentinel_active_base_v25', 'geo_sentinel_active_base_v24']) {
        const raw = localStorage.getItem(key);
        if (raw === null) continue;
        const idx = Number(raw);
        if (!Number.isNaN(idx) && idx >= 0 && idx < bases.length) return idx;
      }
    } catch (_) {}
    return 0;
  }

  const initialBases = loadInitialBases();
  const initialActiveBaseIdx = loadInitialActiveBaseIdx(initialBases);

  const state = {
    hasTarget: false,
    lat: 35.68,
    lng: 136.8,
    address: '未設定',
    elevation: null,
    groundInfo: null,
    evacuations: [],
    facilities: {},
    noise: null,
    incidents: [],
    risk: { ground: 0, env: 0, evac: 0, avg: 0, rank: '-', grade: '解析待機中', liqText: '未解析' },
    muted: false,
    volume: Number(localStorage.getItem('geo_sentinel_vol_v15') ?? 70),
    // Map click mode: null | 'point' | 'quake'
    mapClickMode: null,
    verdictTimer: null,
    bases: initialBases,
    activeBaseIdx: initialActiveBaseIdx,
    flightAnim: null,
    accent: localStorage.getItem('geo_sentinel_accent_v15') || '#ff002b',
    bgAlpha: Number(localStorage.getItem('geo_sentinel_bg_alpha_v15') || 88),
    fontSize: Number(localStorage.getItem('geo_sentinel_font_size_v16') || 16),
    mapStyle: localStorage.getItem('geo_sentinel_mapstyle_v15') || 'minimal',
    showOrigMap: localStorage.getItem('geo_sentinel_origmap_v19') === 'true',
    origMapOpacity: Number(localStorage.getItem('geo_sentinel_origmap_op_v19') ?? 45),
    neonBoost: Number(localStorage.getItem('geo_sentinel_neonboost_v15') || 135),
    hazardColorMode: localStorage.getItem('geo_sentinel_hmode_v15') || 'category',
    hazardOpacity: 0.72,
    seaLevelEnabled: false,
    seaLevelMeters: 5.0,
    seaPlayTimer: null,
    tsunamiPeakRadiusKm: 1.5,
    tsunamiPeak: null,
    simTsunamiHeight: 10,
    simTsunamiGrade: '大津波警報級',
    activeTsunami: null,
    tsunamiLinkedDem: false,
    // Serious Seismic Arrival Simulator (Shindo 3~7)
    simShindo: '6強',
    simMag: 7.3,
    simDepth: 20,
    ws: null,
    wsConnected: false,
    activeQuake: null,
    rainLayers: [],
    rainFramesMeta: [],
    rainFrameIdx: 0,
    rainTimer: null,
    rainParticlesEnabled: false,
    lastRainNotifiedAt: 0,
    weather: null,
    isDraggingPoint: false,
    dragLat: null,
    dragLng: null,
    dragStartTime: 0
  };

  const $ = (id) => document.getElementById(id);

  // =========================================================
  // Tab Navigation (Left: 4 Disaster Tabs + Settings Gear / Right: 3 Tabs)
  // =========================================================
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = btn.dataset.panel;
      const targetId = btn.dataset.tab;
      document.querySelectorAll(`.tab-btn[data-panel="${panel}"]`).forEach((b) => b.classList.toggle('active', b === btn));
      const container = panel === 'left' ? document.querySelector('.panel-left') : document.querySelector('.panel-right');
      container.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === targetId));
    });
  });

  // =========================================================
  // Instant GPU SVG ColorMatrix Updating
  // =========================================================
  function hexToRgbNorm(hex) {
    const clean = hex.replace('#', '');
    const bigint = parseInt(clean, 16);
    return [((bigint >> 16) & 255) / 255, ((bigint >> 8) & 255) / 255, (bigint & 255) / 255];
  }

  function updateGpuColorMatrices() {
    const [tr, tg, tb] = hexToRgbNorm(state.accent);
    const k = (state.neonBoost / 100) * 1.45;
    const baseOffset = 0.935 * k;

    const mapMat = [
      (-0.299 * k * tr).toFixed(3), (-0.587 * k * tr).toFixed(3), (-0.114 * k * tr).toFixed(3), 0, (baseOffset * tr).toFixed(3),
      (-0.299 * k * tg).toFixed(3), (-0.587 * k * tg).toFixed(3), (-0.114 * k * tg).toFixed(3), 0, (baseOffset * tg).toFixed(3),
      (-0.299 * k * tb).toFixed(3), (-0.587 * k * tb).toFixed(3), (-0.114 * k * tb).toFixed(3), 0, (baseOffset * tb).toFixed(3),
      0, 0, 0, 1, 0
    ].join(' ');
    const elMapMat = $('matrix-map-neon');
    if (elMapMat) elMapMat.setAttribute('values', mapMat);

    const hzMat = [
      (-0.16 * tr).toFixed(3), (-0.30 * tr).toFixed(3), (-0.06 * tr).toFixed(3), 0, (1.16 * tr).toFixed(3),
      (-0.16 * tg).toFixed(3), (-0.30 * tg).toFixed(3), (-0.06 * tg).toFixed(3), 0, (1.16 * tg).toFixed(3),
      (-0.16 * tb).toFixed(3), (-0.30 * tb).toFixed(3), (-0.06 * tb).toFixed(3), 0, (1.16 * tb).toFixed(3),
      0, 0, 0, 1, 0
    ].join(' ');
    const elHzMat = $('matrix-hazard-key');
    if (elHzMat) elHzMat.setAttribute('values', hzMat);
  }

  function applyTheme(hex) {
    state.accent = hex;
    const [rn, gn, bn] = hexToRgbNorm(hex);
    document.documentElement.style.setProperty('--accent', hex);
    document.documentElement.style.setProperty('--accent-rgb', `${Math.round(rn * 255)}, ${Math.round(gn * 255)}, ${Math.round(bn * 255)}`);
    localStorage.setItem('geo_sentinel_accent_v15', hex);
    $('color-picker').value = hex;
    document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('active', s.dataset.color.toLowerCase() === hex.toLowerCase()));
    updateGpuColorMatrices();
  }

  function applyBgAlpha(percent) {
    state.bgAlpha = percent;
    document.documentElement.style.setProperty('--bg-alpha', (percent / 100).toFixed(2));
    $('bg-alpha-val').textContent = `${percent}%`;
    localStorage.setItem('geo_sentinel_bg_alpha_v15', String(percent));
  }

  function applyFontSize(px) {
    const clamped = Math.min(22, Math.max(12, Number(px) || 16));
    state.fontSize = clamped;
    document.documentElement.style.setProperty('--base-font', `${clamped}px`);
    $('font-size-val').textContent = `${clamped}px`;
    $('font-size-slider').value = clamped;
    localStorage.setItem('geo_sentinel_font_size_v16', String(clamped));
  }

  function applyVolume(percent) {
    const clamped = Math.min(100, Math.max(0, Number(percent)));
    state.volume = clamped;
    $('volume-val').textContent = `${clamped}%`;
    $('volume-slider').value = clamped;
    localStorage.setItem('geo_sentinel_vol_v15', String(clamped));
    if (clamped === 0) {
      state.muted = true;
      $('btn-mute').textContent = '🔇';
    } else if (state.muted) {
      state.muted = false;
      $('btn-mute').textContent = '🔊';
    }
  }

  function playAlertTone(type = 'quake') {
    if (state.muted || state.volume <= 0) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const now = ctx.currentTime;
      const peakGain = (state.volume / 100) * 0.22;
      const count = type === 'quake' ? 4 : (type === 'verdict' ? 1 : 2);
      for (let i = 0; i < count; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type === 'quake' ? 'sawtooth' : 'sine';
        const f0 = type === 'quake' ? 920 : (type === 'verdict' ? 540 : 660);
        const f1 = type === 'quake' ? 460 : (type === 'verdict' ? 880 : 520);
        osc.frequency.setValueAtTime(f0, now + i * 0.22);
        osc.frequency.exponentialRampToValueAtTime(f1, now + i * 0.22 + 0.14);
        gain.gain.setValueAtTime(peakGain * (type === 'verdict' ? 0.45 : 1), now + i * 0.22);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.22 + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.22);
        osc.stop(now + i * 0.22 + 0.17);
      }
    } catch (_) {}
  }

  // =========================================================
  // Geo / Tile Math Utilities
  // =========================================================
  function calcDistanceKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function calcBearing(lat1, lon1, lat2, lon2) {
    const y = Math.sin((lon2 - lon1) * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180);
    const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) -
      Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos((lon2 - lon1) * Math.PI / 180);
    const brng = ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
    const dirs = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
    return { deg: Math.round(brng), dir: dirs[Math.round(brng / 45) % 8] };
  }

  function lngLatToTile(lng, lat, z) {
    const n = Math.pow(2, z);
    const xf = ((lng + 180) / 360) * n;
    const latRad = (lat * Math.PI) / 180;
    const yf = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    return { x: Math.floor(xf), y: Math.floor(yf), fx: xf - Math.floor(xf), fy: yf - Math.floor(yf) };
  }

  function tilePixelToLatLng(tx, ty, px, py, z) {
    const n = Math.pow(2, z);
    const lng = ((tx + (px + 0.5) / 256) / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + (py + 0.5) / 256) / n)));
    return { lat: (latRad * 180) / Math.PI, lng };
  }

  // =========================================================
  // Ultra-Fast GPU Leaflet Base & Hazard Layers
  // =========================================================
  const map = L.map('map', { center: [36.2, 137.5], zoom: 6, zoomControl: false });
  L.control.zoom({ position: 'bottomright' }).addTo(map);

  // Original Standard Japan Map (GSI std: full municipalities, roads, terrain) underneath Neon/Dark
  const origJapanLayer = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', {
    attribution: '国土地理院', maxNativeZoom: 18, maxZoom: 18, opacity: state.origMapOpacity / 100, zIndex: 0
  });

  const baseLayers = {
    minimal: L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/blank/{z}/{x}/{y}.png', {
      attribution: '国土地理院', minNativeZoom: 5, maxNativeZoom: 14, maxZoom: 18, className: 'tile-gpu-neon', zIndex: 2
    }),
    neon: L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', {
      attribution: '国土地理院', maxNativeZoom: 18, maxZoom: 18, className: 'tile-gpu-neon', zIndex: 2
    }),
    dark: L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', {
      attribution: '国土地理院', maxNativeZoom: 18, maxZoom: 18, className: 'tile-gpu-dark', zIndex: 2
    })
  };

  function syncBaseLayerBlending() {
    Object.entries(baseLayers).forEach(([k, layer]) => {
      const container = layer.getContainer();
      if (!container) return;
      if (state.showOrigMap) {
        if (k === 'minimal' || k === 'neon') {
          container.classList.add('blend-screen-underlay');
          layer.setOpacity(1);
        } else {
          container.classList.remove('blend-screen-underlay');
          layer.setOpacity(0.68);
        }
      } else {
        container.classList.remove('blend-screen-underlay');
        layer.setOpacity(1);
      }
    });
  }

  function applyMapStyle(style) {
    state.mapStyle = style;
    localStorage.setItem('geo_sentinel_mapstyle_v15', style);
    $('btn-map-minimal').classList.toggle('active', style === 'minimal');
    $('btn-map-neon').classList.toggle('active', style === 'neon');
    $('btn-map-dark').classList.toggle('active', style === 'dark');
    Object.entries(baseLayers).forEach(([k, layer]) => {
      if (k === style) {
        if (!map.hasLayer(layer)) layer.addTo(map);
      } else if (map.hasLayer(layer)) {
        map.removeLayer(layer);
      }
    });
    syncBaseLayerBlending();
  }

  function applyOrigMapSettings(visible, opacityPercent = state.origMapOpacity) {
    state.showOrigMap = Boolean(visible);
    state.origMapOpacity = Math.min(100, Math.max(10, Number(opacityPercent) || 45));
    localStorage.setItem('geo_sentinel_origmap_v19', String(state.showOrigMap));
    localStorage.setItem('geo_sentinel_origmap_op_v19', String(state.origMapOpacity));

    const cb = $('toggle-orig-map');
    if (cb) cb.checked = state.showOrigMap;
    $('orig-map-opacity-slider').value = state.origMapOpacity;
    $('orig-map-opacity-val').textContent = `${state.origMapOpacity}%`;

    origJapanLayer.setOpacity(state.origMapOpacity / 100);
    if (state.showOrigMap) {
      if (!map.hasLayer(origJapanLayer)) origJapanLayer.addTo(map);
    } else if (map.hasLayer(origJapanLayer)) {
      map.removeLayer(origJapanLayer);
    }
    syncBaseLayerBlending();
  }

  const hazardDefs = {
    flood: { url: 'https://disaportaldata.gsi.go.jp/raster/01_flood_l2_shinsuishin_data/{z}/{x}/{y}.png', catClass: 'hz-flood', maxNative: 17 },
    debris: { url: 'https://disaportaldata.gsi.go.jp/raster/05_dosekiryukeikaikuiki/{z}/{x}/{y}.png', catClass: 'hz-debris', maxNative: 17 },
    steep: { url: 'https://disaportaldata.gsi.go.jp/raster/05_kyukeishakeikaikuiki/{z}/{x}/{y}.png', catClass: 'hz-steep', maxNative: 17 },
    tsunami: { url: 'https://disaportaldata.gsi.go.jp/raster/04_tsunami_newlegend_data/{z}/{x}/{y}.png', catClass: 'hz-tsunami', maxNative: 17 },
    hightide: { url: 'https://disaportaldata.gsi.go.jp/raster/03_hightide_l2_shinsuishin_data/{z}/{x}/{y}.png', catClass: 'hz-hightide', maxNative: 17 },
    landform: { url: 'https://cyberjapandata.gsi.go.jp/xyz/lcm25k_2012/{z}/{x}/{y}.png', catClass: '', maxNative: 16 },
    relief: { url: 'https://cyberjapandata.gsi.go.jp/xyz/hillshademap/{z}/{x}/{y}.png', catClass: '', maxNative: 16 }
  };

  const hazardLayers = {};
  Object.entries(hazardDefs).forEach(([k, def]) => {
    hazardLayers[k] = L.tileLayer(def.url, {
      opacity: state.hazardOpacity, maxNativeZoom: def.maxNative, maxZoom: 18, className: def.catClass, zIndex: 220
    });
  });
  // Default: all hazard layers OFF on startup

  function setHazardMode(mode) {
    state.hazardColorMode = mode;
    localStorage.setItem('geo_sentinel_hmode_v15', mode);
    $('btn-hmode-cat').classList.toggle('active', mode === 'category');
    $('btn-hmode-key').classList.toggle('active', mode === 'keycolor');
    ['flood', 'debris', 'steep', 'tsunami', 'hightide'].forEach((k) => {
      const layer = hazardLayers[k];
      const nextClass = mode === 'keycolor' ? 'hz-keycolor' : hazardDefs[k].catClass;
      layer.options.className = nextClass;
      const container = layer.getContainer();
      if (container) {
        container.querySelectorAll('img.leaflet-tile').forEach((img) => {
          img.classList.remove('hz-flood', 'hz-debris', 'hz-steep', 'hz-tsunami', 'hz-hightide', 'hz-keycolor');
          if (nextClass) img.classList.add(nextClass);
        });
      }
    });
  }

  // =========================================================
  // DEM PNG Loader (Sea-Level Rise & Tsunami Highest-Point Finder)
  // =========================================================
  const demElevationCache = new Map();
  const activeSeaCanvases = new Map();

  function decodeDemTile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    if (demElevationCache.has(key)) return Promise.resolve(demElevationCache.get(key));
    return new Promise((resolve) => {
      const loadUrl = (url, fallbackUrl) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          try {
            const tmp = document.createElement('canvas');
            tmp.width = 256; tmp.height = 256;
            const tctx = tmp.getContext('2d', { willReadFrequently: true });
            tctx.drawImage(img, 0, 0, 256, 256);
            const px = tctx.getImageData(0, 0, 256, 256).data;
            const elevArr = new Float32Array(65536);
            for (let i = 0; i < 65536; i++) {
              const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2], a = px[i * 4 + 3];
              const v = r * 65536 + g * 256 + b;
              if (a === 0 || v === 8388608) elevArr[i] = NaN;
              else if (v < 8388608) elevArr[i] = v * 0.01;
              else elevArr[i] = (v - 16777216) * 0.01;
            }
            if (demElevationCache.size > 320) {
              const firstKey = demElevationCache.keys().next().value;
              demElevationCache.delete(firstKey);
            }
            demElevationCache.set(key, elevArr);
            resolve(elevArr);
          } catch (_) { resolve(null); }
        };
        img.onerror = () => {
          if (fallbackUrl) loadUrl(fallbackUrl, null);
          else resolve(null);
        };
        img.src = url;
      };
      const primary = `https://cyberjapandata.gsi.go.jp/xyz/dem_png/${z}/${x}/${y}.png`;
      const fallback = z <= 8 ? `https://cyberjapandata.gsi.go.jp/xyz/demgm_png/${z}/${x}/${y}.png` : null;
      loadUrl(primary, fallback);
    });
  }

  function paintSeaLevelCanvas(canvas, elevArr, waterLevel) {
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(256, 256);
    const out = imgData.data;
    for (let i = 0; i < elevArr.length; i++) {
      const h = elevArr[i];
      if (Number.isNaN(h)) continue;
      if (h <= waterLevel) {
        const depth = Math.max(0, waterLevel - h);
        const t = Math.min(1, depth / Math.max(5, waterLevel * 0.7));
        const idx = i * 4;
        out[idx] = Math.round((1 - t) * 40);
        out[idx + 1] = Math.round(135 + (1 - t) * 115);
        out[idx + 2] = 255;
        out[idx + 3] = Math.round(150 + t * 75);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  const SeaLevelLayer = L.GridLayer.extend({
    initialize: function () {
      L.GridLayer.prototype.initialize.call(this, {
        tileSize: 256, minNativeZoom: 4, maxNativeZoom: 14, maxZoom: 18, opacity: 0.85, zIndex: 350
      });
    },
    createTile: function (coords, done) {
      const canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 256;
      const key = `${coords.z}/${coords.x}/${coords.y}`;
      activeSeaCanvases.set(key, canvas);
      decodeDemTile(coords.z, coords.x, coords.y).then((arr) => {
        if (arr) paintSeaLevelCanvas(canvas, arr, state.seaLevelMeters);
        done(null, canvas);
      });
      return canvas;
    }
  });

  const seaLevelLayer = new SeaLevelLayer();
  seaLevelLayer.on('tileunload', (e) => activeSeaCanvases.delete(`${e.coords.z}/${e.coords.x}/${e.coords.y}`));

  function updateSeaLevelVisuals(meters) {
    state.seaLevelMeters = meters;
    $('sealevel-val').textContent = `+${meters.toFixed(1)} m`;
    $('sealevel-slider').value = meters;
    document.querySelectorAll('.sea-preset').forEach((b) => b.classList.toggle('active', Number(b.dataset.m) === meters));
    document.querySelectorAll('.tsunami-wave-btn').forEach((b) => b.classList.toggle('active', state.seaLevelEnabled && Number(b.dataset.m) === meters));
    if (state.seaLevelEnabled) {
      activeSeaCanvases.forEach((canvas, key) => {
        const arr = demElevationCache.get(key);
        if (arr) paintSeaLevelCanvas(canvas, arr, meters);
      });
    }
    updateSeaLevelHomeComparison();
  }

  function setSeaLevelActive(active, meters = null) {
    state.seaLevelEnabled = active;
    $('layer-sealevel').checked = active;
    if (active) {
      if (!map.hasLayer(seaLevelLayer)) seaLevelLayer.addTo(map);
      updateSeaLevelVisuals(meters !== null ? meters : state.seaLevelMeters);
    } else {
      if (state.seaPlayTimer) {
        clearInterval(state.seaPlayTimer);
        state.seaPlayTimer = null;
        $('btn-sea-play').classList.remove('active');
        $('btn-sea-play').textContent = '上昇再生';
      }
      if (map.hasLayer(seaLevelLayer)) map.removeLayer(seaLevelLayer);
      document.querySelectorAll('.tsunami-wave-btn').forEach((b) => b.classList.remove('active'));
    }
  }

  function updateSeaLevelHomeComparison() {
    if (!state.hasTarget || state.elevation === null) {
      $('sealevel-home-status').textContent = '拠点標高比較: 地点解析後に自動判定';
      $('tsunami-elev-compare').textContent = '拠点標高: 地点解析後に自動判定';
      return;
    }
    const diff = state.elevation - state.seaLevelMeters;
    const html = diff <= 0
      ? `<span style="color:#ff5c77;font-weight:800;">⚠ 水没判定 (+${state.seaLevelMeters}m時): 水深 約${Math.abs(diff).toFixed(1)}m (標高${state.elevation}m)</span>`
      : `<span style="color:#00ff66;">✓ 陸地維持 (+${state.seaLevelMeters}m時): 水面まで余裕 +${diff.toFixed(1)}m (標高${state.elevation}m)</span>`;
    $('sealevel-home-status').innerHTML = html;
    $('tsunami-elev-compare').innerHTML = html;
  }

  // =========================================================
  // Tsunami Highest-Point Direct Line Finder
  // =========================================================
  const tsunamiGroup = L.layerGroup().addTo(map);

  async function findAndAnimateHighestPoint() {
    if (!state.hasTarget) {
      $('tsunami-peak-info').textContent = '先に住所検索または「⌖ 地点解析」で監視地点を設定してください。';
      return;
    }
    const radiusKm = state.tsunamiPeakRadiusKm;
    $('tsunami-peak-info').textContent = `半径${radiusKm}km圏内の最高標高地点をDEMスキャン中...`;
    $('btn-tsunami-peak').textContent = '解析中...';

    const z = 14;
    const centerTile = lngLatToTile(state.lng, state.lat, z);
    const tileTasks = [];
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        const tx = centerTile.x + dx;
        const ty = centerTile.y + dy;
        tileTasks.push(decodeDemTile(z, tx, ty).then((arr) => ({ tx, ty, arr })));
      }
    }
    const results = await Promise.all(tileTasks);

    let best = null;
    for (const { tx, ty, arr } of results) {
      if (!arr) continue;
      for (let py = 0; py < 256; py += 4) {
        for (let px = 0; px < 256; px += 4) {
          const h = arr[py * 256 + px];
          if (Number.isNaN(h)) continue;
          if (best && h <= best.elev) continue;
          const pos = tilePixelToLatLng(tx, ty, px, py, z);
          const distKm = calcDistanceKm(state.lat, state.lng, pos.lat, pos.lng);
          if (distKm <= radiusKm && distKm >= 0.04) {
            best = { lat: pos.lat, lng: pos.lng, elev: Number(h.toFixed(1)), distKm };
          }
        }
      }
    }

    $('btn-tsunami-peak').textContent = '最高地点ライン起動';
    if (!best) {
      $('tsunami-peak-info').textContent = 'この地点周辺のDEM標高データを取得できませんでした。';
      return;
    }

    const distM = Math.round(best.distKm * 1000);
    const bearing = calcBearing(state.lat, state.lng, best.lat, best.lng);
    const deltaAlt = state.elevation !== null ? Number((best.elev - state.elevation).toFixed(1)) : null;
    const runMin = Math.max(1, Math.round(distM / 110));

    state.tsunamiPeak = { ...best, distM, bearing, deltaAlt, runMin, startTime: performance.now() };
    tsunamiGroup.clearLayers();
    const deltaLabel = deltaAlt !== null ? `${deltaAlt >= 0 ? '+' : ''}${deltaAlt}m` : '---';
    const peakIcon = L.divIcon({
      className: 'tsunami-peak-marker',
      html: `<div style="padding:3px 7px;background:rgba(4,18,26,0.95);border:2px solid #00f0ff;color:#00f0ff;font-size:11px;font-weight:800;font-family:monospace;white-space:nowrap;box-shadow:0 0 14px #00f0ff;">▲ 最高地点 ${best.elev}m</div>`,
      iconSize: [120, 24], iconAnchor: [60, 12]
    });
    L.marker([best.lat, best.lng], { icon: peakIcon })
      .bindPopup(`<b>▲ 津波緊急退避 最高地点</b><br>標高: <b>${best.elev}m</b> (現在地比 ${deltaLabel})<br>方角: ${bearing.dir} (${bearing.deg}°) / 直線 ${distM}m (急歩約${runMin}分)`)
      .addTo(tsunamiGroup);

    const summaryText = `標高 ${best.elev}m (Δ${deltaLabel}) ／ ${bearing.dir}(${bearing.deg}°) 直線 ${distM}m (急歩約${runMin}分)`;
    $('tsunami-peak-info').innerHTML = `<span style="color:#00f0ff;font-weight:800;">▲ ${summaryText}</span>`;
    $('tsunami-banner').classList.remove('hidden');
    $('tsunami-banner-detail').textContent = `半径${radiusKm}km最高点: ${summaryText}`;
    $('btn-tsunami-peak').classList.add('active');

    const bounds = L.latLngBounds([[state.lat, state.lng], [best.lat, best.lng]]);
    map.fitBounds(bounds.pad(0.35), { maxZoom: 16, animate: true });
    playAlertTone('rain');
  }

  function clearTsunamiPeak() {
    state.tsunamiPeak = null;
    tsunamiGroup.clearLayers();
    $('tsunami-banner').classList.add('hidden');
    $('btn-tsunami-peak').classList.remove('active');
    $('tsunami-peak-info').textContent = '待機中 // 起動で最高地点を自動探索';
  }

  // Vector Groups
  const homeGroup = L.layerGroup().addTo(map);
  const evacGroup = L.layerGroup().addTo(map);
  const incidentGroup = L.layerGroup().addTo(map);
  const csvGroup = L.layerGroup().addTo(map);
  const quakeGroup = L.layerGroup().addTo(map);
  const tsunamiSimGroup = L.layerGroup().addTo(map);
  const rainGroup = L.layerGroup().addTo(map);

  let activePointMarker = null;

  function updateLiveLinesDuringDrag(curLat, curLng) {
    evacGroup.clearLayers();
    if (!state.evacuations.length) return;
    const floodOn = $('layer-flood').checked;
    const landOn = $('layer-debris').checked || $('layer-steep').checked;
    const tsunamiOn = $('layer-tsunami').checked;

    state.evacuations.forEach((s, idx) => {
      const fl = s.flags || {};
      let statusClass = 'evac-status';
      if ((floodOn && !fl.flood) || (landOn && !fl.landslide) || (tsunamiOn && !fl.tsunami)) {
        statusClass = 'evac-status ng';
      } else if (floodOn && s.deltaAlt !== null && s.deltaAlt < 0) {
        statusClass = 'evac-status warn';
      }
      const markerColor = statusClass.includes('ng') ? '#ff002b' : (statusClass.includes('warn') ? '#ffe600' : '#00ff66');
      const liveDistM = Math.round(calcDistanceKm(curLat, curLng, s.lat, s.lng) * 1000);
      const liveBearing = calcBearing(curLat, curLng, s.lat, s.lng);
      const walkMin = Math.max(1, Math.round(liveDistM / 75));

      const markerIcon = L.divIcon({
        className: 'evac-marker',
        html: `<div style="padding:2px 6px;background:rgba(6,7,10,0.95);border:2px solid ${markerColor};color:${markerColor};font-size:11px;font-weight:800;font-family:monospace;white-space:nowrap;box-shadow:0 0 8px ${markerColor};">退避${idx + 1} ${liveDistM}m</div>`,
        iconSize: [86, 22], iconAnchor: [43, 11]
      });
      L.marker([s.lat, s.lng], { icon: markerIcon }).addTo(evacGroup);
      L.polyline([[curLat, curLng], [s.lat, s.lng]], {
        color: markerColor, weight: 2.2, dashArray: '6, 6', opacity: 0.9
      }).addTo(evacGroup);

      // Update right list item live during drag
      const listEl = $('evac-list');
      const card = listEl && listEl.children[idx];
      if (card) {
        const metaSpan = card.querySelector('.evac-meta span:first-child');
        if (metaSpan) {
          metaSpan.textContent = `${liveBearing.dir}(${String(liveBearing.deg).padStart(3, '0')}°) / ${liveDistM}m (約${walkMin}分)`;
        }
      }
    });
  }

  function renderHomeMarker() {
    homeGroup.clearLayers();
    activePointMarker = null;
    if (!state.hasTarget) return;

    const icon = L.divIcon({
      className: 'home-marker',
      html: `<div id="point-drag-beacon" class="drag-beacon-wrap"><div class="drag-beacon-ring"></div><div class="drag-beacon-core"></div></div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 17]
    });

    const marker = L.marker([state.lat, state.lng], { icon, draggable: true })
      .bindPopup(`<b>解析地点（ドラッグで移動・再解析）</b><br>${state.address}`)
      .addTo(homeGroup);

    activePointMarker = marker;

    marker.on('dragstart', () => {
      state.isDraggingPoint = true;
      state.dragLat = state.lat;
      state.dragLng = state.lng;
      state.dragStartTime = performance.now();
      map.dragging.disable();
      const el = $('point-drag-beacon');
      if (el) el.classList.add('is-dragging');
      $('tele-address').textContent = '⌖ ポイント移動中... 退避ラインをリアルタイム追従中';
    });

    marker.on('drag', (e) => {
      const { lat, lng } = e.target.getLatLng();
      state.dragLat = lat;
      state.dragLng = lng;
      $('tele-coords').textContent = `緯度 ${lat.toFixed(4)} / 経度 ${lng.toFixed(4)} [移動中]`;
      updateLiveLinesDuringDrag(lat, lng);
    });

    marker.on('dragend', async (e) => {
      state.isDraggingPoint = false;
      state.dragLat = null;
      state.dragLng = null;
      map.dragging.enable();
      const el = $('point-drag-beacon');
      if (el) el.classList.remove('is-dragging');

      const { lat, lng } = e.target.getLatLng();
      $('tele-address').textContent = '移動先地点の住所を特定中...';
      const label = await reverseGeocodeFull(lat, lng);
      $('address-input').value = label;
      scanLocation(lat, lng, label, true);
    });
  }

  // =========================================================
  // Dynamic Bases Manager (Dual Persistent Storage + Flight Animation)
  // =========================================================
  function persistBases() {
    const payloadStr = JSON.stringify(state.bases);
    localStorage.setItem('geo_sentinel_bases_v25', payloadStr);
    localStorage.setItem('geo_sentinel_bases_v15', payloadStr);
    localStorage.setItem('geo_sentinel_active_base_v25', String(state.activeBaseIdx));
    if (api && typeof api.saveBases === 'function') {
      api.saveBases({ bases: state.bases, activeBaseIdx: state.activeBaseIdx }).catch(() => {});
    }
  }

  function startBaseFlightFx(fromLat, fromLng, toLat, toLng, label, pillBtn) {
    const distKm = calcDistanceKm(fromLat, fromLng, toLat, toLng);
    const duration = distKm > 30 ? 1.5 : (distKm > 3 ? 1.15 : 0.9);
    state.flightAnim = {
      fromLat, fromLng, toLat, toLng, label,
      startTime: performance.now(),
      duration
    };
    if (pillBtn) {
      pillBtn.classList.add('is-flying');
      setTimeout(() => pillBtn.classList.remove('is-flying'), Math.round(duration * 1000));
    }
    return duration;
  }

  function renderBaseSlots() {
    const container = $('base-slots-container');
    container.innerHTML = '';
    state.bases.forEach((slot, idx) => {
      const btn = document.createElement('button');
      btn.className = `base-pill ${idx === state.activeBaseIdx ? 'active' : ''} ${slot.data ? 'saved' : ''}`;
      btn.title = slot.data
        ? `拠点${idx + 1}: ${slot.data.address}（クリックでアニメーション飛行）`
        : `拠点${idx + 1} (未登録)`;
      btn.innerHTML = `<span>拠点${idx + 1}</span>` + (state.bases.length > 1 ? `<span class="base-remove-x" data-remove="${idx}" title="この拠点枠を削除">×</span>` : '');

      btn.addEventListener('click', (e) => {
        if (e.target && e.target.dataset && e.target.dataset.remove !== undefined) {
          e.stopPropagation();
          removeBaseSlot(Number(e.target.dataset.remove));
          return;
        }
        state.activeBaseIdx = idx;
        persistBases();
        renderBaseSlots();
        const saved = state.bases[idx].data;
        if (saved) {
          const prevLat = state.hasTarget ? state.lat : map.getCenter().lat;
          const prevLng = state.hasTarget ? state.lng : map.getCenter().lng;
          const dur = startBaseFlightFx(prevLat, prevLng, saved.lat, saved.lng, saved.address, container.children[idx]);
          $('address-input').value = saved.address;
          scanLocation(saved.lat, saved.lng, saved.address, false, { flyDuration: dur });
        }
      });
      container.appendChild(btn);
    });
    $('btn-add-base').classList.toggle('hidden', state.bases.length >= 3);
  }

  function addBaseSlot() {
    if (state.bases.length >= 3) return;
    state.bases.push({ id: Date.now(), data: null });
    state.activeBaseIdx = state.bases.length - 1;
    persistBases();
    renderBaseSlots();
  }

  function removeBaseSlot(idx) {
    if (state.bases.length <= 1) return;
    state.bases.splice(idx, 1);
    if (state.activeBaseIdx >= state.bases.length) state.activeBaseIdx = state.bases.length - 1;
    persistBases();
    renderBaseSlots();
  }

  function saveCurrentToActiveBase() {
    if (!state.hasTarget) {
      api.notify({ title: 'GEO-SENTINEL', body: '先に検索解析または「⌖ 地点解析」で場所を指定してください', silent: true });
      return;
    }
    state.bases[state.activeBaseIdx].data = { lat: state.lat, lng: state.lng, address: state.address };
    persistBases();
    renderBaseSlots();
    api.notify({ title: 'GEO-SENTINEL', body: `拠点${state.activeBaseIdx + 1} に「${state.address}」を登録しました`, silent: true });
  }

  function clearActiveBase() {
    const hadData = Boolean(state.bases[state.activeBaseIdx].data);
    state.bases[state.activeBaseIdx].data = null;
    persistBases();
    renderBaseSlots();
    if (hadData) api.notify({ title: 'GEO-SENTINEL', body: `拠点${state.activeBaseIdx + 1} の登録を解除しました`, silent: true });
  }

  $('btn-add-base').addEventListener('click', addBaseSlot);
  $('btn-save-base').addEventListener('click', saveCurrentToActiveBase);
  $('btn-clear-base').addEventListener('click', clearActiveBase);
  renderBaseSlots();

  // =========================================================
  // Unified Map Click Mode ('point' = 地点解析 / 'quake' = 震源指定)
  // =========================================================
  async function reverseGeocodeFull(lat, lng) {
    const nom = await api.fetchJson({
      url: `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=ja`,
      timeout: 8000
    });
    if (nom.ok && nom.data && nom.data.address) {
      const a = nom.data.address;
      const pref = a.province || a.state || '';
      const city = a.city || a.town || a.village || a.county || '';
      const ward = a.suburb || a.city_district || a.neighbourhood || a.quarter || '';
      const built = `${pref}${city}${ward}`.trim();
      if (built) return built;
    }
    const gsi = await api.fetchJson({
      url: `https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lng}`,
      timeout: 6000
    });
    if (gsi.ok && gsi.data && gsi.data.results && gsi.data.results.lv01Nm) return gsi.data.results.lv01Nm;
    return `指定地点 (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  }

  function setMapClickMode(mode) {
    state.mapClickMode = mode;
    $('btn-pick-map').classList.toggle('active', mode === 'point');
    $('btn-click-quake').classList.toggle('btn-accent', mode === 'quake');
    if ($('btn-click-tsunami')) $('btn-click-tsunami').classList.toggle('btn-aqua', mode === 'tsunami');
    if (mode === 'point') {
      $('pick-banner-text').textContent = '⌖ 地図上の調べたい場所をクリックしてください（任意の地点の危険度を即時解析）';
      $('pick-banner').classList.remove('hidden');
      $('map').style.cursor = 'crosshair';
    } else if (mode === 'quake') {
      $('pick-banner-text').textContent = `✕ 地図上の任意の場所をクリックして震源を指定してください（想定震度${state.simShindo}）`;
      $('pick-banner').classList.remove('hidden');
      $('map').style.cursor = 'crosshair';
    } else if (mode === 'tsunami') {
      $('pick-banner-text').textContent = `◎ 地図上の海域・任意の場所をクリックして津波波源（震源）を指定してください（想定津波高 ${state.simTsunamiHeight}m）`;
      $('pick-banner').classList.remove('hidden');
      $('map').style.cursor = 'crosshair';
    } else {
      $('pick-banner').classList.add('hidden');
      $('map').style.cursor = '';
    }
  }

  $('btn-pick-map').addEventListener('click', () => setMapClickMode(state.mapClickMode === 'point' ? null : 'point'));
  $('btn-click-quake').addEventListener('click', () => setMapClickMode(state.mapClickMode === 'quake' ? null : 'quake'));
  if ($('btn-click-tsunami')) {
    $('btn-click-tsunami').addEventListener('click', () => setMapClickMode(state.mapClickMode === 'tsunami' ? null : 'tsunami'));
  }
  $('btn-pick-cancel').addEventListener('click', () => setMapClickMode(null));

  map.on('click', async (e) => {
    if (!state.mapClickMode) return;
    const mode = state.mapClickMode;
    setMapClickMode(null);
    const { lat, lng } = e.latlng;
    if (mode === 'point') {
      $('tele-address').textContent = '指定ポイントの住所を特定中...';
      const label = await reverseGeocodeFull(lat, lng);
      $('address-input').value = label;
      scanLocation(lat, lng, label, true);
    } else if (mode === 'quake') {
      triggerEarthquakeWave({
        lat, lng,
        mag: state.simMag, depth: state.simDepth, shindo: state.simShindo,
        place: `指定震源 (${lat.toFixed(2)}, ${lng.toFixed(2)})`,
        isSimulation: true
      });
    } else if (mode === 'tsunami') {
      triggerTsunamiWave({
        lat, lng,
        heightM: state.simTsunamiHeight,
        grade: state.simTsunamiGrade,
        place: `指定波源 (${lat.toFixed(2)}, ${lng.toFixed(2)})`
      });
    }
  });

  function tryBrowserGeolocation(timeoutMs = 3500) {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({
          ok: true,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          source: 'browser-os'
        }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
      );
    });
  }

  async function locateCurrentPosition() {
    const btn = $('btn-locate');
    btn.textContent = '測位中...';
    $('tele-address').textContent = '現在地を取得中...（OS測位 → 自動IPフォールバック対応）';

    let loc = await tryBrowserGeolocation(3500);
    if (!loc && api && typeof api.getLocation === 'function') {
      loc = await api.getLocation();
    }

    btn.textContent = '◎ 現在地';
    if (!loc || !loc.ok || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') {
      $('tele-address').textContent = '現在地を取得できませんでした（ネットワーク確認、または郵便番号入力／「⌖ 地点解析」をご利用ください）';
      return;
    }

    const label = await reverseGeocodeFull(loc.lat, loc.lng);
    const displayLabel = label || loc.cityLabel || `現在地 (${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)})`;
    $('address-input').value = displayLabel;

    const prevLat = state.hasTarget ? state.lat : map.getCenter().lat;
    const prevLng = state.hasTarget ? state.lng : map.getCenter().lng;
    const dur = startBaseFlightFx(prevLat, prevLng, loc.lat, loc.lng, displayLabel, null);
    await scanLocation(loc.lat, loc.lng, displayLabel, true, { flyDuration: dur });

    if (loc.source === 'ip') {
      $('tele-address').textContent = `解析地点: ${displayLabel} [IP測位 / ピンをドラッグで自宅へ微調整可]`;
    } else if (loc.source === 'windows-os') {
      $('tele-address').textContent = `解析地点: ${displayLabel} [Windows OS高精度測位]`;
    } else {
      $('tele-address').textContent = `解析地点: ${displayLabel} [OS高精度測位]`;
    }
  }
  $('btn-locate').addEventListener('click', locateCurrentPosition);

  // =========================================================
  // Official Data APIs
  // =========================================================
  async function geocodeAddress(query) {
    let q = query.trim();
    if (!q) return null;
    const zipMatch = q.replace(/-/g, '').match(/^\d{7}$/);
    if (zipMatch) {
      const zipRes = await api.fetchJson({ url: `https://zipcloud.ibsnet.co.jp/api/search?zipcode=${zipMatch[0]}` });
      if (zipRes.ok && zipRes.data && zipRes.data.results && zipRes.data.results[0]) {
        const r = zipRes.data.results[0];
        q = `${r.address1}${r.address2}${r.address3}`;
      }
    }
    const gsiRes = await api.fetchJson({ url: `https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(q)}` });
    if (gsiRes.ok && Array.isArray(gsiRes.data) && gsiRes.data.length > 0) {
      const top = gsiRes.data[0];
      const [lng, lat] = top.geometry.coordinates;
      return { lat, lng, title: top.properties.title || q };
    }
    return null;
  }

  async function fetchElevation(lat, lng) {
    const res = await api.fetchJson({
      url: `https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon=${lng}&lat=${lat}&outtype=JSON`,
      timeout: 8000
    });
    if (res.ok && res.data && typeof res.data.elevation === 'number') return Number(res.data.elevation.toFixed(1));
    return null;
  }

  async function fetchGroundInfo(lat, lng) {
    const res = await api.fetchJson({
      url: `https://www.j-shis.bosai.go.jp/map/api/sstrct/V4/meshinfo.geojson?position=${lng},${lat}&epsg=4326`,
      timeout: 10000
    });
    if (res.ok && res.data && res.data.features && res.data.features[0]) {
      const p = res.data.features[0].properties || {};
      return { jname: p.JNAME || '微地形区分取得済', arv: p.ARV ? Number(p.ARV) : null, avs: p.AVS ? Number(p.AVS) : null };
    }
    return null;
  }

  async function fetchGsiOfficialShelters(lat, lng) {
    const t = lngLatToTile(lng, lat, 10);
    const tileCoords = [[t.x, t.y]];
    if (t.fx < 0.15) tileCoords.push([t.x - 1, t.y]);
    if (t.fx > 0.85) tileCoords.push([t.x + 1, t.y]);
    if (t.fy < 0.15) tileCoords.push([t.x, t.y - 1]);
    if (t.fy > 0.85) tileCoords.push([t.x, t.y + 1]);

    const types = [
      { code: 'skhb01', flag: 'flood' },
      { code: 'skhb02', flag: 'landslide' },
      { code: 'skhb04', flag: 'quake' },
      { code: 'skhb05', flag: 'tsunami' }
    ];

    const shelterMap = new Map();
    const tasks = [];
    for (const [tx, ty] of tileCoords) {
      for (const tp of types) {
        tasks.push((async () => {
          const res = await api.fetchJson({
            url: `https://cyberjapandata.gsi.go.jp/xyz/${tp.code}/10/${tx}/${ty}.geojson`,
            timeout: 8000
          });
          if (!res.ok || !res.data || !Array.isArray(res.data.features)) return;
          for (const f of res.data.features) {
            if (!f.geometry || !Array.isArray(f.geometry.coordinates)) continue;
            const [sLng, sLat] = f.geometry.coordinates;
            const distKm = calcDistanceKm(lat, lng, sLat, sLng);
            if (distKm > 3.5) continue;
            const props = f.properties || {};
            const name = props['名称'] || props['施設・場所名'] || props.name || '指定緊急避難場所';
            const key = `${name}_${sLat.toFixed(4)}_${sLng.toFixed(4)}`;
            if (!shelterMap.has(key)) {
              const distM = Math.round(distKm * 1000);
              shelterMap.set(key, {
                name, type: '指定緊急避難場所', address: props['住所'] || '',
                lat: sLat, lng: sLng, distM,
                bearing: calcBearing(lat, lng, sLat, sLng),
                walkMin: Math.max(1, Math.round(distM / 75)),
                elev: null, deltaAlt: null,
                flags: { flood: false, landslide: false, quake: false, tsunami: false }
              });
            }
            shelterMap.get(key).flags[tp.flag] = true;
          }
        })());
      }
    }
    await Promise.all(tasks);
    return Array.from(shelterMap.values()).sort((a, b) => a.distM - b.distM);
  }

  async function fetchOsmContext(lat, lng) {
    const query = `
      [out:json][timeout:12];
      (
        node(around:1500,${lat},${lng})["amenity"~"hospital|clinic|police|fire_station|school|community_centre|shelter"];
        way(around:1500,${lat},${lng})["amenity"~"hospital|clinic|police|fire_station|school|community_centre"];
        node(around:1200,${lat},${lng})["shop"~"supermarket|convenience"];
        node(around:1500,${lat},${lng})["railway"="station"];
        way(around:450,${lat},${lng})["highway"~"motorway|trunk|primary"];
        way(around:450,${lat},${lng})["railway"~"rail|subway|tram"];
        way(around:600,${lat},${lng})["landuse"="industrial"];
        node(around:1100,${lat},${lng})["railway"="level_crossing"];
        node(around:900,${lat},${lng})["highway"="traffic_signals"];
      );
      out center 140;
    `;
    const mirrors = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
    for (const url of mirrors) {
      const res = await api.fetchJson({
        url, method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query), timeout: 12000
      });
      if (res.ok && res.data && Array.isArray(res.data.elements)) return res.data.elements;
    }
    return [];
  }

  function extractCityKeyword(addr) {
    const m = addr.match(/([^\s　都道府県]+[市区町村])/);
    if (m) return m[1];
    return addr.replace(/（.*?）/g, '').trim().slice(0, 8);
  }

  async function fetchLocalIncidents(lat, lng, address, osmElements = []) {
    const city = extractCityKeyword(address);
    const items = [];
    if (city && !city.startsWith('指定地点')) {
      const rssQuery = `${city} (事故 OR 事件 OR 火災 OR 逮捕 OR 不審者)`;
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(rssQuery)}&hl=ja&gl=JP&ceid=JP:ja`;
      const rssRes = await api.fetchJson({ url: rssUrl, timeout: 10000 });
      if (rssRes.ok && typeof rssRes.data === 'string') {
        try {
          const doc = new DOMParser().parseFromString(rssRes.data, 'text/xml');
          const nodes = Array.from(doc.querySelectorAll('item')).slice(0, 6);
          await Promise.all(nodes.map(async (node) => {
            const rawTitle = node.querySelector('title')?.textContent || '';
            const title = rawTitle.replace(/\s-\s[^-]+$/, '').trim();
            const link = node.querySelector('link')?.textContent || '';
            const pubRaw = node.querySelector('pubDate')?.textContent || '';
            const pubDate = pubRaw ? new Date(pubRaw).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' }) : '最新';
            const subMatch = title.match(new RegExp(`${city}([一-龥ぁ-んァ-ヶ0-9丁目]+)`));
            let pLat = null, pLng = null, precision = '地域報道';
            if (subMatch && subMatch[0].length >= city.length + 1) {
              const geo = await geocodeAddress(subMatch[0]);
              if (geo && calcDistanceKm(lat, lng, geo.lat, geo.lng) < 18) {
                pLat = geo.lat; pLng = geo.lng; precision = '地点特定済';
              }
            }
            items.push({ kind: '報道インテル', badge: `${precision} / ${pubDate}`, title, link, lat: pLat, lng: pLng });
          }));
        } catch (_) {}
      }
    }

    if (Array.isArray(osmElements)) {
      const crossings = osmElements
        .filter((el) => el.tags && (el.tags.railway === 'level_crossing' || el.tags.highway === 'traffic_signals'))
        .map((el) => {
          const elLat = el.lat ?? el.center?.lat;
          const elLng = el.lon ?? el.center?.lon;
          return { el, elLat, elLng, distM: Math.round(calcDistanceKm(lat, lng, elLat, elLng) * 1000) };
        })
        .sort((a, b) => a.distM - b.distM)
        .slice(0, 4);

      for (const c of crossings) {
        const isRail = c.el.tags.railway === 'level_crossing';
        items.push({
          kind: isRail ? '踏切注意地点' : '主要信号交差点',
          badge: `実測座標 / ${c.distM}m`,
          title: c.el.tags.name || (isRail ? `鉄道踏切 (解析地点から${c.distM}m)` : `主要信号交差点 (${c.distM}m)`),
          link: '', lat: c.elLat, lng: c.elLng
        });
      }
    }
    state.incidents = items;
    renderIncidents();
  }

  function renderIncidents() {
    incidentGroup.clearLayers();
    const listEl = $('incident-list');
    $('incident-count-tag').textContent = `${state.incidents.length}件`;
    $('incident-tab-count').textContent = `${state.incidents.length}`;

    if (!state.incidents.length) {
      listEl.innerHTML = '<div class="empty-msg">該当する周辺インシデントは検出されませんでした。</div>';
      return;
    }

    listEl.innerHTML = '';
    state.incidents.forEach((inc) => {
      let marker = null;
      if (inc.lat !== null && inc.lng !== null) {
        const icon = L.divIcon({
          className: 'incident-beacon-icon',
          html: `<div class="incident-beacon-wrap"><div class="incident-beacon-ring"></div><div class="incident-beacon-core"></div></div>`,
          iconSize: [24, 24], iconAnchor: [12, 12]
        });
        const popupHtml = `<b>⚠ ${inc.kind}</b> (${inc.badge})<br>${inc.title}` +
          (inc.link ? `<br><a href="#" class="ext-news-link" data-url="${inc.link}" style="color:#ff5c77;">記事詳細をブラウザで開く</a>` : '');
        marker = L.marker([inc.lat, inc.lng], { icon }).bindPopup(popupHtml).addTo(incidentGroup);
        marker.on('popupopen', () => {
          const a = document.querySelector('.ext-news-link');
          if (a) a.onclick = (e) => { e.preventDefault(); api.openExternal(a.dataset.url); };
        });
      }

      const div = document.createElement('div');
      div.className = 'incident-item';
      div.innerHTML = `
        <div class="incident-head"><span>${marker ? '● ' : '○ '}${inc.kind}</span><span>${inc.badge}</span></div>
        <div class="incident-title">${inc.title}</div>
      `;
      div.addEventListener('click', () => {
        if (marker) { map.flyTo([inc.lat, inc.lng], 16, { duration: 0.7 }); marker.openPopup(); }
        else if (inc.link) api.openExternal(inc.link);
      });
      listEl.appendChild(div);
    });
  }

  // =========================================================
  // Giant Verdict Overlay Animation
  // =========================================================
  function showVerdictCutIn() {
    const { rank, grade, avg } = state.risk;
    const overlay = $('verdict-overlay');
    overlay.classList.remove('hidden', 'rank-a', 'rank-b', 'rank-c');
    overlay.classList.add(`rank-${rank.toLowerCase()}`);
    $('verdict-place').textContent = state.address;
    $('verdict-rank').textContent = rank;
    $('verdict-title').textContent = grade;
    $('verdict-score-line').textContent = `総合安全スコア ${avg} / 100点（高いほど安全）`;
    const elevStr = state.elevation !== null ? `標高 ${state.elevation}m` : '標高 N/A';
    const topEvac = state.evacuations[0] ? `最寄退避 ${state.evacuations[0].name} (${state.evacuations[0].distM}m)` : '最寄退避 圏外';
    $('verdict-meta-line').textContent = `${elevStr} ／ ${topEvac}`;

    playAlertTone('verdict');
    clearTimeout(state.verdictTimer);
    state.verdictTimer = setTimeout(() => overlay.classList.add('hidden'), 3600);
  }
  $('verdict-overlay').addEventListener('click', () => {
    clearTimeout(state.verdictTimer);
    $('verdict-overlay').classList.add('hidden');
  });

  // =========================================================
  // Full Point Risk Scan Pipeline
  // =========================================================
  async function scanLocation(lat, lng, label, showCutIn = true, opts = {}) {
    state.hasTarget = true;
    state.lat = lat;
    state.lng = lng;
    state.address = label;
    clearTsunamiPeak();

    $('tele-address').textContent = `解析地点: ${label}`;
    $('tele-coords').textContent = `緯度 ${lat.toFixed(4)} / 経度 ${lng.toFixed(4)}`;
    $('tele-elev').textContent = '標高: 解析中...';
    $('overall-grade-badge').textContent = '解析中...';
    $('hero-rank-letter').textContent = '...';
    $('ground-detail').textContent = '解析中... (国土地理院標高 / J-SHIS地盤 / 指定避難場所 / OSM / 周辺インテル)';
    $('evac-list').innerHTML = '<div class="empty-msg">国土地理院 指定緊急避難場所を取得中...</div>';
    $('incident-list').innerHTML = '<div class="empty-msg">周辺事件・事故・交通危険箇所を取得中...</div>';
    $('compact-loc').textContent = `監視地点: ${label}`;

    const flyDur = typeof opts.flyDuration === 'number' ? opts.flyDuration : 0.75;
    map.flyTo([lat, lng], 14, { duration: flyDur, easeLinearity: 0.25 });
    fetchAndRenderPointWeather(lat, lng, label);
    renderHomeMarker();

    const [elev, ground, gsiShelters, osmElements] = await Promise.all([
      fetchElevation(lat, lng),
      fetchGroundInfo(lat, lng),
      fetchGsiOfficialShelters(lat, lng),
      fetchOsmContext(lat, lng)
    ]);

    state.elevation = elev;
    state.groundInfo = ground;
    $('tele-elev').textContent = elev !== null ? `標高: ${elev}m` : '標高: N/A';
    updateSeaLevelHomeComparison();

    const osmShelters = [];
    const facilities = { hospital: null, police: null, fire: null, station: null, shop: null };
    const noiseDist = { majorRoad: 9999, railway: 9999, industrial: 9999, emergency: 9999 };

    if (Array.isArray(osmElements)) {
      for (const el of osmElements) {
        const elLat = el.lat ?? el.center?.lat;
        const elLng = el.lon ?? el.center?.lon;
        if (elLat == null || elLng == null) continue;
        const distM = Math.round(calcDistanceKm(lat, lng, elLat, elLng) * 1000);
        const tags = el.tags || {};
        const name = tags.name || tags['name:ja'] || '';

        if (['shelter', 'school', 'community_centre'].includes(tags.amenity) && name) {
          osmShelters.push({
            name,
            type: tags.amenity === 'shelter' ? '避難所' : (tags.amenity === 'school' ? '学校拠点' : '公民館'),
            lat: elLat, lng: elLng, distM,
            bearing: calcBearing(lat, lng, elLat, elLng),
            walkMin: Math.max(1, Math.round(distM / 75)),
            elev: null, deltaAlt: null,
            flags: { flood: true, landslide: true, quake: true, tsunami: false }
          });
        }
        if (['hospital', 'clinic'].includes(tags.amenity)) {
          if (!facilities.hospital || distM < facilities.hospital.distM) facilities.hospital = { name: name || '医療機関', distM };
          if (tags.amenity === 'hospital' && distM < noiseDist.emergency) noiseDist.emergency = distM;
        }
        if (tags.amenity === 'police') {
          if (!facilities.police || distM < facilities.police.distM) facilities.police = { name: name || '警察・交番', distM };
        }
        if (tags.amenity === 'fire_station') {
          if (!facilities.fire || distM < facilities.fire.distM) facilities.fire = { name: name || '消防署', distM };
          if (distM < noiseDist.emergency) noiseDist.emergency = distM;
        }
        if (tags.railway === 'station') {
          if (!facilities.station || distM < facilities.station.distM) facilities.station = { name: name || '駅', distM };
        }
        if (['supermarket', 'convenience'].includes(tags.shop)) {
          if (!facilities.shop || distM < facilities.shop.distM) facilities.shop = { name: name || '買物施設', distM };
        }
        if (['motorway', 'trunk', 'primary'].includes(tags.highway) && distM < noiseDist.majorRoad) noiseDist.majorRoad = distM;
        if (['rail', 'subway', 'tram'].includes(tags.railway) && distM < noiseDist.railway) noiseDist.railway = distM;
        if (tags.landuse === 'industrial' && distM < noiseDist.industrial) noiseDist.industrial = distM;
      }
    }

    const sourceShelters = gsiShelters.length ? gsiShelters : osmShelters;
    const seen = new Set();
    const topShelters = sourceShelters
      .sort((a, b) => a.distM - b.distM)
      .filter((s) => {
        if (seen.has(s.name)) return false;
        seen.add(s.name);
        return true;
      })
      .slice(0, 3);

    await Promise.all(topShelters.map(async (s) => {
      s.elev = await fetchElevation(s.lat, s.lng);
      s.deltaAlt = (s.elev !== null && elev !== null) ? Number((s.elev - elev).toFixed(1)) : null;
    }));

    state.evacuations = topShelters;
    state.facilities = facilities;

    const noiseWarnings = [];
    let noiseScore = 92;
    if (noiseDist.majorRoad <= 120) { noiseWarnings.push(`幹線道路 ${noiseDist.majorRoad}m (走行音注意)`); noiseScore -= 25; }
    else if (noiseDist.majorRoad <= 300) { noiseWarnings.push(`幹線道路 ${noiseDist.majorRoad}m (軽微)`); noiseScore -= 8; }
    if (noiseDist.railway <= 150) { noiseWarnings.push(`線路 ${noiseDist.railway}m (通過音注意)`); noiseScore -= 22; }
    if (noiseDist.emergency <= 250) { noiseWarnings.push(`救急/消防 ${noiseDist.emergency}m (サイレン経路)`); noiseScore -= 12; }
    if (noiseDist.industrial <= 350) { noiseWarnings.push(`工業地域 ${noiseDist.industrial}m (稼働音懸念)`); noiseScore -= 15; }
    noiseScore = Math.max(25, noiseScore);
    state.noise = { score: noiseScore, warnings: noiseWarnings, dist: noiseDist };

    let scoreGround = 82;
    let liqText = '標準';
    let groundReason = '';
    if (ground && ground.arv) {
      if (ground.arv >= 2.0) { scoreGround -= 28; liqText = '高（揺れ増幅・液状化要注意）'; groundReason = `増幅率${ground.arv.toFixed(2)}で揺れやすい`; }
      else if (ground.arv >= 1.5) { scoreGround -= 14; liqText = '中（やや揺れやすい地盤）'; groundReason = `増幅率${ground.arv.toFixed(2)} (やや注意)`; }
      else { scoreGround += 8; liqText = '低（比較的良好な地盤）'; groundReason = `増幅率${ground.arv.toFixed(2)}で地盤良好`; }
    } else {
      groundReason = '国土地理院標高ベースで判定';
    }
    if (elev !== null && elev < 5) {
      scoreGround -= 15;
      groundReason = `低地(標高${elev}m)につき浸水注意`;
    } else if (elev !== null) {
      groundReason = `標高${elev}m ／ ${groundReason}`;
    }
    scoreGround = Math.min(98, Math.max(30, scoreGround));

    const scoreEnv = noiseScore;
    const envReason = noiseWarnings.length ? noiseWarnings[0] : '450m圏内に主要騒音源なし（静穏）';

    let scoreEvac = 56;
    if (topShelters[0] && topShelters[0].distM <= 500) scoreEvac += 24;
    else if (topShelters[0] && topShelters[0].distM <= 1200) scoreEvac += 14;
    if (facilities.hospital && facilities.hospital.distM <= 1200) scoreEvac += 10;
    if (facilities.shop && facilities.shop.distM <= 800) scoreEvac += 8;
    scoreEvac = Math.min(98, scoreEvac);
    const evacReason = topShelters[0]
      ? `最寄避難所まで ${topShelters[0].distM}m (徒歩約${topShelters[0].walkMin}分)`
      : '周辺3.5km圏内に指定避難所データなし';

    const avg = Math.round((scoreGround + scoreEnv + scoreEvac) / 3);
    const rank = avg >= 78 ? 'A' : (avg >= 60 ? 'B' : 'C');
    const grade = rank === 'A' ? '安全水準 良好' : (rank === 'B' ? '一部 要注意' : '災害リスク 警戒');

    state.risk = { ground: scoreGround, env: scoreEnv, evac: scoreEvac, groundReason, envReason, evacReason, avg, rank, grade, liqText };

    updateRiskUI();
    renderEvacuationList();
    updateNoiseAndFacilityUI();
    if (showCutIn) showVerdictCutIn();
    fetchLocalIncidents(lat, lng, label, osmElements);
  }


  // =========================================================
  // Animated Point Weather Telemetry HUD (Open-Meteo Real Data)
  // =========================================================
  const whCanvas = $('wh-fx-canvas');
  const whCtx = whCanvas ? whCanvas.getContext('2d') : null;
  const whParticles = Array.from({ length: 22 }, () => ({
    x: Math.random() * 92,
    y: Math.random() * 76,
    r: 1.2 + Math.random() * 1.8,
    vy: 0.6 + Math.random() * 1.2,
    vx: -0.4 + Math.random() * 0.8
  }));

  function decodeWmoWeather(code) {
    if (code === 0) return { label: '快晴 // CLEAR', mode: 'sun' };
    if (code === 1 || code === 2) return { label: '晴れ・薄雲 // FAIR', mode: 'partly' };
    if (code === 3) return { label: '曇天 // OVERCAST', mode: 'cloud' };
    if (code === 45 || code === 48) return { label: '霧・濃霧 // FOG', mode: 'fog' };
    if ([51, 53, 55, 56, 57].includes(code)) return { label: '霧雨・弱い雨 // DRIZZLE', mode: 'rain' };
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { label: '降雨 // RAIN', mode: 'rain' };
    if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: '降雪 // SNOW', mode: 'snow' };
    if ([95, 96, 99].includes(code)) return { label: '雷雨・突風 // THUNDER', mode: 'thunder' };
    return { label: `気象コード ${code}`, mode: 'cloud' };
  }

  function degToCompassJa(deg) {
    if (typeof deg !== 'number' || Number.isNaN(deg)) return '---';
    const dirs = ['北', '北北東', '北東', '東北東', '東', '東南東', '南東', '南南東',
                  '南', '南南西', '南西', '西南西', '西', '西北西', '北西', '北北西'];
    return `${dirs[Math.round(deg / 22.5) % 16]} (${Math.round(deg)}°)`;
  }

  async function fetchAndRenderPointWeather(lat, lng, label) {
    $('weather-hud').classList.remove('hidden');
    syncWeatherButtonState();
    $('wh-loc-name').textContent = label;
    $('wh-condition').textContent = '気象テレメトリ取得中...';

    const wx = await api.fetchJson({
      url: `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&timezone=Asia%2FTokyo`,
      timeout: 8000
    });

    if (!wx.ok || !wx.data || !wx.data.current) {
      $('wh-condition').textContent = '気象データ取得失敗';
      return;
    }

    const c = wx.data.current;
    const wmo = decodeWmoWeather(Number(c.weather_code ?? 0));
    const temp = typeof c.temperature_2m === 'number' ? c.temperature_2m.toFixed(1) : '--.-';
    const feels = typeof c.apparent_temperature === 'number' ? c.apparent_temperature.toFixed(1) : '--.-';
    const hum = typeof c.relative_humidity_2m === 'number' ? Math.round(c.relative_humidity_2m) : null;
    const precip = typeof c.precipitation === 'number' ? c.precipitation : 0;
    const wind = typeof c.wind_speed_10m === 'number' ? c.wind_speed_10m.toFixed(1) : '--.-';
    const pres = typeof c.surface_pressure === 'number' ? Math.round(c.surface_pressure) : '----';

    state.weather = {
      temp, feels, hum, precip, wind, pres,
      windDir: degToCompassJa(c.wind_direction_10m),
      label: wmo.label,
      mode: wmo.mode
    };

    $('wh-temp').textContent = temp;
    $('wh-condition').textContent = wmo.label;
    $('wh-humidity').textContent = hum !== null ? `${hum}%` : '--%';
    $('wh-bar-hum').style.width = `${hum !== null ? Math.min(100, Math.max(0, hum)) : 0}%`;
    $('wh-precip').innerHTML = `${precip.toFixed(1)}<small>mm/h</small>`;
    $('wh-bar-rain').style.width = `${Math.min(100, (precip / 15) * 100)}%`;
    $('wh-wind').innerHTML = `${wind}<small>m/s</small>`;
    $('wh-wind-dir').textContent = `風向 ${state.weather.windDir}`;
    $('wh-pressure').innerHTML = `${pres}<small>hPa</small>`;
    $('wh-apparent').textContent = `体感 ${feels}℃`;
  }

  function animateWeatherMiniFx() {
    if (!whCtx || !state.weather || $('weather-hud').classList.contains('hidden')) {
      requestAnimationFrame(animateWeatherMiniFx);
      return;
    }
    const cw = Math.max(36, Math.round(whCanvas.clientWidth || 84));
    const ch = Math.max(32, Math.round(whCanvas.clientHeight || 68));
    if (whCanvas.width !== cw || whCanvas.height !== ch) {
      whCanvas.width = cw;
      whCanvas.height = ch;
    }

    const t = performance.now() / 1000;
    const scale = Math.min(cw / 92, ch / 76);
    whCtx.clearRect(0, 0, cw, ch);

    whCtx.save();
    whCtx.translate((cw - 92 * scale) * 0.5, (ch - 76 * scale) * 0.5);
    whCtx.scale(scale, scale);

    const w = 92, h = 76;
    const cx = 46, cy = 38;
    const mode = state.weather.mode;

    if (mode === 'sun' || mode === 'partly') {
      const pulse = 13 + Math.sin(t * 3.2) * 2;
      whCtx.save();
      whCtx.strokeStyle = '#ffaa00';
      whCtx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const ang = t * 0.9 + (i * Math.PI) / 4;
        whCtx.beginPath();
        whCtx.moveTo(cx + Math.cos(ang) * (pulse + 3), cy + Math.sin(ang) * (pulse + 3));
        whCtx.lineTo(cx + Math.cos(ang) * (pulse + 9), cy + Math.sin(ang) * (pulse + 9));
        whCtx.stroke();
      }
      whCtx.beginPath();
      whCtx.arc(cx, cy, pulse, 0, Math.PI * 2);
      whCtx.fillStyle = 'rgba(255, 170, 0, 0.25)';
      whCtx.fill();
      whCtx.strokeStyle = '#ffaa00';
      whCtx.lineWidth = 2.2;
      whCtx.stroke();
      whCtx.restore();
    }

    if (mode === 'partly' || mode === 'cloud' || mode === 'fog' || mode === 'rain' || mode === 'snow' || mode === 'thunder') {
      const drift = Math.sin(t * 1.4) * 3.5;
      const cloudY = mode === 'rain' || mode === 'thunder' ? 28 : 38;
      whCtx.save();
      whCtx.fillStyle = mode === 'thunder' ? 'rgba(255, 0, 43, 0.25)' : 'rgba(226, 232, 240, 0.22)';
      whCtx.strokeStyle = mode === 'thunder' ? '#ff002b' : '#e2e8f0';
      whCtx.lineWidth = 1.8;
      whCtx.beginPath();
      whCtx.arc(cx - 10 + drift, cloudY + 4, 10, Math.PI * 0.5, Math.PI * 1.5);
      whCtx.arc(cx + drift, cloudY - 3, 13, Math.PI * 1.1, Math.PI * 1.9);
      whCtx.arc(cx + 12 + drift, cloudY + 4, 9, Math.PI * 1.5, Math.PI * 0.5);
      whCtx.closePath();
      whCtx.fill();
      whCtx.stroke();
      whCtx.restore();
    }

    if (mode === 'rain' || mode === 'thunder') {
      whCtx.save();
      whCtx.strokeStyle = '#00f0ff';
      whCtx.lineWidth = 1.4;
      whCtx.beginPath();
      for (const p of whParticles) {
        whCtx.moveTo(p.x, p.y);
        whCtx.lineTo(p.x - 2, p.y + 7);
        p.y += p.vy * 1.7;
        p.x -= 0.45;
        if (p.y > h) { p.y = 42; p.x = 18 + Math.random() * 58; }
      }
      whCtx.stroke();
      if (mode === 'thunder' && Math.sin(t * 9) > 0.65) {
        whCtx.strokeStyle = '#ffe600';
        whCtx.lineWidth = 2;
        whCtx.beginPath();
        whCtx.moveTo(cx, 44);
        whCtx.lineTo(cx - 5, 55);
        whCtx.lineTo(cx + 2, 55);
        whCtx.lineTo(cx - 4, 68);
        whCtx.stroke();
      }
      whCtx.restore();
    }

    if (mode === 'snow') {
      whCtx.save();
      whCtx.fillStyle = '#ffffff';
      for (const p of whParticles) {
        whCtx.beginPath();
        whCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        whCtx.fill();
        p.y += p.vy * 0.55;
        p.x += Math.sin(t * 2 + p.y) * 0.45;
        if (p.y > h) { p.y = 42; p.x = 18 + Math.random() * 58; }
      }
      whCtx.restore();
    }

    if (mode === 'fog') {
      whCtx.save();
      whCtx.strokeStyle = 'rgba(148, 163, 184, 0.7)';
      whCtx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        const fy = 26 + i * 11;
        const fx = 22 + Math.sin(t * 1.5 + i) * 6;
        whCtx.beginPath();
        whCtx.moveTo(fx, fy);
        whCtx.lineTo(fx + 44, fy);
        whCtx.stroke();
      }
      whCtx.restore();
    }

    whCtx.restore();
    requestAnimationFrame(animateWeatherMiniFx);
  }
  animateWeatherMiniFx();

  function syncWeatherButtonState() {
    const btn = $('btn-weather-toggle');
    const hud = $('weather-hud');
    if (!btn || !hud) return;
    const isOpen = !hud.classList.contains('hidden');
    btn.classList.toggle('is-open', isOpen);
  }

  if ($('btn-wh-close')) {
    $('btn-wh-close').addEventListener('click', () => {
      $('weather-hud').classList.add('hidden');
      syncWeatherButtonState();
    });
  }

  if ($('btn-weather-toggle')) {
    $('btn-weather-toggle').addEventListener('click', () => {
      const hud = $('weather-hud');
      if (!hud) return;
      const willOpen = hud.classList.contains('hidden');
      if (willOpen) {
        hud.classList.remove('hidden');
        if (state.hasTarget && !state.weather) {
          fetchAndRenderPointWeather(state.lat, state.lng, state.address);
        }
      } else {
        hud.classList.add('hidden');
      }
      syncWeatherButtonState();
    });
  }

    function scoreBarColor(val) {
    if (val >= 78) return '#00ff66';
    if (val >= 60) return '#ffe600';
    return '#ff002b';
  }

  function updateRiskUI() {
    const { ground, env, evac, groundReason, envReason, evacReason, avg, rank, grade, liqText } = state.risk;
    const heroBox = $('hero-verdict-box');
    heroBox.classList.remove('rank-idle', 'rank-a', 'rank-b', 'rank-c');
    heroBox.classList.add(`rank-${rank.toLowerCase()}`);

    $('hero-rank-letter').textContent = rank;
    $('overall-grade-badge').textContent = grade;
    $('hero-total-score').textContent = `総合安全スコア: ${avg} / 100点（高いほど安全）`;

    $('score-ground').textContent = ground;
    $('bar-ground').style.width = `${ground}%`;
    $('bar-ground').style.background = scoreBarColor(ground);
    $('note-ground').textContent = groundReason;

    $('score-env').textContent = env;
    $('bar-env').style.width = `${env}%`;
    $('bar-env').style.background = scoreBarColor(env);
    $('note-env').textContent = envReason;

    $('score-evac').textContent = evac;
    $('bar-evac').style.width = `${evac}%`;
    $('bar-evac').style.background = scoreBarColor(evac);
    $('note-evac').textContent = evacReason;

    const g = state.groundInfo;
    const altStr = state.elevation !== null ? `${state.elevation}m` : '取得不可';
    const arvStr = g && g.arv ? `${g.arv.toFixed(2)}` : '圏外/待機';
    const jnameStr = g && g.jname ? g.jname : '国土地理院タイル参照';
    $('ground-detail').innerHTML =
      `<b>標高:</b> ${altStr} ／ <b>表層地盤増幅率:</b> ${arvStr}<br>` +
      `<b>地形区分:</b> ${jnameStr}<br>` +
      `<b>液状化・揺れ傾向:</b> ${liqText}`;
  }

  function renderEvacuationList() {
    evacGroup.clearLayers();
    const listEl = $('evac-list');
    if (!state.hasTarget) return;
    if (!state.evacuations.length) {
      listEl.innerHTML = '<div class="empty-msg">周辺3.5km圏内に避難場所が見つかりませんでした。</div>';
      $('compact-evac').textContent = '最寄退避: データなし';
      return;
    }

    const floodOn = $('layer-flood').checked;
    const landOn = $('layer-debris').checked || $('layer-steep').checked;
    const tsunamiOn = $('layer-tsunami').checked;
    listEl.innerHTML = '';

    state.evacuations.forEach((s, idx) => {
      const fl = s.flags || {};
      let statusText = '適格';
      let statusClass = 'evac-status';
      if ((floodOn && !fl.flood) || (landOn && !fl.landslide) || (tsunamiOn && !fl.tsunami)) {
        statusText = '災害非対応'; statusClass = 'evac-status ng';
      } else if (floodOn && s.deltaAlt !== null && s.deltaAlt < 0) {
        statusText = '低地注意'; statusClass = 'evac-status warn';
      }

      const deltaStr = s.deltaAlt !== null ? `${s.deltaAlt >= 0 ? '+' : ''}${s.deltaAlt}m` : 'N/A';
      const markerColor = statusClass.includes('ng') ? '#ff002b' : (statusClass.includes('warn') ? '#ffe600' : '#00ff66');

      const markerIcon = L.divIcon({
        className: 'evac-marker',
        html: `<div style="padding:2px 6px;background:rgba(6,7,10,0.95);border:2px solid ${markerColor};color:${markerColor};font-size:11px;font-weight:800;font-family:monospace;white-space:nowrap;box-shadow:0 0 8px ${markerColor};">退避${idx + 1}</div>`,
        iconSize: [46, 22], iconAnchor: [23, 11]
      });
      L.marker([s.lat, s.lng], { icon: markerIcon })
        .bindPopup(`<b>退避ポイント0${idx + 1}: ${s.name}</b><br>${s.type} / ${s.distM}m (徒歩約${s.walkMin}分)<br>標高差 ΔALT: ${deltaStr}`)
        .addTo(evacGroup);

      L.polyline([[state.lat, state.lng], [s.lat, s.lng]], {
        color: markerColor, weight: 2, dashArray: '6, 6', opacity: 0.85
      }).addTo(evacGroup);

      const item = document.createElement('div');
      item.className = 'evac-item';
      item.style.borderLeftColor = markerColor;
      item.innerHTML = `
        <div class="evac-top">
          <span class="evac-name">0${idx + 1}. ${s.name}</span>
          <span class="${statusClass}">${statusText}</span>
        </div>
        <div class="evac-meta">
          <span>${s.bearing.dir}(${String(s.bearing.deg).padStart(3, '0')}°) / ${s.distM}m (約${s.walkMin}分)</span>
          <span>ΔALT ${deltaStr}</span>
        </div>
        <div class="evac-flags">
          <span class="evac-flag ${fl.quake ? 'on' : ''}">地震</span>
          <span class="evac-flag ${fl.flood ? 'on' : ''}">洪水</span>
          <span class="evac-flag ${fl.landslide ? 'on' : ''}">土砂</span>
          <span class="evac-flag ${fl.tsunami ? 'on' : ''}">津波</span>
        </div>
      `;
      item.addEventListener('click', () => map.flyTo([s.lat, s.lng], 16, { duration: 0.7 }));
      listEl.appendChild(item);
    });

    const top = state.evacuations[0];
    $('compact-evac').textContent = `最寄退避: ${top.name} (${top.distM}m)`;
  }

  function updateNoiseAndFacilityUI() {
    const n = state.noise;
    if (n) {
      $('noise-summary').innerHTML = n.warnings.length
        ? `<b>騒音懸念 (静穏スコア ${n.score}/100):</b><br>• ${n.warnings.join('<br>• ')}`
        : `<b>騒音懸念 (静穏スコア ${n.score}/100):</b> 周辺に大きな騒音源（幹線・線路・工場等）は見当たりません。`;
    }
    const f = state.facilities;
    const chips = [
      ['医療', f.hospital ? `${f.hospital.distM}m` : '1.5km圏外'],
      ['警察', f.police ? `${f.police.distM}m` : '1.5km圏外'],
      ['消防', f.fire ? `${f.fire.distM}m` : '1.5km圏外'],
      ['最寄駅', f.station ? `${f.station.distM}m` : '1.5km圏外'],
      ['買物', f.shop ? `${f.shop.distM}m` : '1.2km圏外']
    ];
    $('facility-summary').innerHTML = chips.map(([k, v]) => `<div class="fac-chip"><b>${k}:</b> ${v}</div>`).join('');
  }

  // =========================================================
  // Canvas FX Engine (Tsunami Direct Vector + P/S Waves + Rain)
  // =========================================================
  const fxCanvas = $('fx-canvas');
  const fxCtx = fxCanvas.getContext('2d');
  const rainDrops = Array.from({ length: 95 }, () => ({
    x: Math.random(), y: Math.random(), len: 12 + Math.random() * 16, speed: 7 + Math.random() * 9
  }));

  function resizeFxCanvas() {
    const rect = fxCanvas.parentElement.getBoundingClientRect();
    fxCanvas.width = rect.width;
    fxCanvas.height = rect.height;
  }
  window.addEventListener('resize', resizeFxCanvas);
  resizeFxCanvas();

  function formatElapsed(sec) {
    const mins = Math.floor(sec / 60);
    const remSec = Math.floor(sec % 60);
    const centi = Math.floor((sec - Math.floor(sec)) * 100);
    return { main: `${String(mins).padStart(2, '0')}:${String(remSec).padStart(2, '0')}`, ms: `.${String(centi).padStart(2, '0')}` };
  }

  function formatCountdown(sec) {
    if (sec <= 0) return `到達<span class="cd-unit">!</span>`;
    const whole = Math.floor(sec);
    const centi = Math.floor((sec - whole) * 100);
    return `${String(whole).padStart(3, '0')}<span class="cd-dec">.${String(centi).padStart(2, '0')}</span><span class="cd-unit">秒</span>`;
  }

  function scaleNumToLabel(s) {
    const mapS = { 10: '1', 20: '2', 30: '3', 40: '4', 45: '5弱', 50: '5強', 55: '6弱', 60: '6強', 70: '7' };
    return mapS[s] || '不明';
  }

  function triggerEarthquakeWave({ lat, lng, mag, depth, place, shindo, isSimulation = false }) {
    const refLat = state.hasTarget ? state.lat : 35.6812;
    const refLng = state.hasTarget ? state.lng : 139.7671;
    const distKm = calcDistanceKm(refLat, refLng, lat, lng);
    const pSpeed = 6.0, sSpeed = 3.5;
    const hypoDist = Math.sqrt(distKm * distKm + depth * depth);
    const sArrivalSec = hypoDist / sSpeed;
    const intenseMap = { '3': 0.55, '4': 0.72, '5弱': 0.88, '5強': 1.0, '6弱': 1.2, '6強': 1.4, '7': 1.65 };
    const intensityScale = intenseMap[shindo] || 1.0;

    state.activeQuake = {
      lat, lng, mag, depth, place, distKm, shindo, intensityScale, isSimulation,
      startTime: performance.now(), pSpeed, sSpeed, sArrivalSec, shook: false
    };

    quakeGroup.clearLayers();
    const epiIcon = L.divIcon({
      className: 'epi-marker',
      html: `<div style="color:#ff002b;font-size:30px;font-weight:900;text-shadow:0 0 16px #ff002b, 0 0 4px #fff;line-height:1;">✕</div>`,
      iconSize: [30, 30], iconAnchor: [15, 15]
    });
    L.marker([lat, lng], { icon: epiIcon }).addTo(quakeGroup);

    if (state.activeTsunami) clearTsunamiSim();
    $('app-shell').classList.add('emergency-active');
    $('quake-banner').classList.remove('hidden');
    syncFloatingStopControl();
    $('btn-stop-quake').classList.add('stop-highlight');
    $('quake-stamp-title').textContent = isSimulation ? '地震波到達シミュレーション' : '緊急地震速報';
    $('quake-mode-stamp').textContent = isSimulation ? `到達検証 (想定震度${shindo})` : 'すぐにげて！・身を守れ';
    $('quake-shindo-caption').textContent = isSimulation ? '想定震度' : '最大震度';
    $('quake-shindo-display').textContent = shindo;
    $('quake-epi-text').textContent = `震源: ${place} ／ M${mag} ／ 深さ ${depth}km`;
    $('quake-dist-text').textContent = `監視拠点まで直線 ${Math.round(distKm)}km // P波(青) 6.0km/s ・ S波(赤) 3.5km/s 伝播解析中`;

    $('ws-dot').className = 'live-dot alert';
    $('ws-status-pill').textContent = isSimulation ? `検証中:震度${shindo}` : `警報:震度${shindo}`;
    $('compact-status').textContent = `${isSimulation ? '検証' : '地震'}: ${place} 震度${shindo}`;

    const bounds = state.hasTarget
      ? L.latLngBounds([[lat, lng], [state.lat, state.lng]])
      : L.latLngBounds([[lat - 1.5, lng - 1.5], [lat + 1.5, lng + 1.5]]);
    map.fitBounds(bounds.pad(0.5), { maxZoom: 8, animate: true });

    playAlertTone('quake');
    if (!isSimulation) {
      api.quakeAlertPopup();
      api.notify({
        title: `緊急地震検知: ${place} (最大震度${shindo} / M${mag})`,
        body: `深さ${depth}km / 監視地点まで約${Math.round(distKm)}km (S波到達予測 約${Math.round(sArrivalSec)}秒)`,
        silent: state.muted
      });
    }
  }

  function syncFloatingStopControl() {
    const wrap = $('quake-stop-floating');
    const btn = $('btn-quake-stop-floating');
    const lbl = $('quake-stop-label');
    if (!wrap || !btn || !lbl) return;
    if (state.activeQuake) {
      wrap.classList.remove('hidden');
      btn.classList.remove('tsunami-mode');
      lbl.textContent = state.activeQuake.isSimulation ? 'シミュレーション停止' : '警報・波紋表示を停止';
    } else if (state.activeTsunami) {
      wrap.classList.remove('hidden');
      btn.classList.add('tsunami-mode');
      lbl.textContent = '津波シミュレーション停止';
    } else {
      wrap.classList.add('hidden');
      btn.classList.remove('tsunami-mode');
    }
  }

  function clearQuakeDisplay() {
    state.activeQuake = null;
    quakeGroup.clearLayers();
    $('app-shell').classList.remove('emergency-active', 'shake-intense');
    $('quake-banner').classList.add('hidden');
    $('btn-stop-quake').classList.remove('stop-highlight');
    $('ws-dot').className = state.wsConnected ? 'live-dot online' : 'live-dot connecting';
    $('ws-status-pill').textContent = 'P2P 震度5弱+実監視';
    $('compact-status').textContent = '地震: 異常なし';
    syncFloatingStopControl();
  }

  function formatMinSec(totalSec) {
    if (totalSec <= 0) return `到達<span class="cd-unit">!</span>`;
    const mins = Math.floor(totalSec / 60);
    const secs = Math.floor(totalSec % 60);
    return `${String(mins).padStart(2, '0')}<span class="cd-unit">分</span>${String(secs).padStart(2, '0')}<span class="cd-unit">秒</span>`;
  }

  function triggerTsunamiWave({ lat, lng, heightM = 10, grade = '大津波警報級', place = '想定津波波源' }) {
    // Keep map stage clean if quake banner is showing
    if (state.activeQuake) clearQuakeDisplay();

    const refLat = state.hasTarget ? state.lat : 33.52;
    const refLng = state.hasTarget ? state.lng : 130.53;
    const distKm = calcDistanceKm(refLat, refLng, lat, lng);
    // Average tsunami propagation speed across shelf/deep ocean (~420 km/h = 7.0 km/min = 0.1167 km/s)
    const speedKmPerRealSec = 7.0 / 60;
    const timeScale = 60; // 1 real second = 60 simulated seconds (1 min) so waves sweep visually
    const arrivalRealSec = distKm / speedKmPerRealSec;

    state.activeTsunami = {
      lat, lng, heightM, grade, place, distKm,
      speedKmPerRealSec, timeScale, arrivalRealSec,
      startTime: performance.now(),
      arrivedNotified: false
    };

    tsunamiSimGroup.clearLayers();
    const srcIcon = L.divIcon({
      className: 'tsunami-src-marker',
      html: `<div style="color:#00f0ff;font-size:28px;font-weight:900;text-shadow:0 0 18px #00f0ff, 0 0 5px #fff;line-height:1;">◎</div>`,
      iconSize: [28, 28], iconAnchor: [14, 14]
    });
    L.marker([lat, lng], { icon: srcIcon })
      .bindPopup(`<b>◎ 津波波源: ${place}</b><br>想定津波高: <b>${heightM}m</b> (${grade})<br>監視地点まで直線 約${Math.round(distKm)}km`)
      .addTo(tsunamiSimGroup);

    $('tsunami-sim-banner').classList.remove('hidden');
    $('tsunami-sim-grade-pill').textContent = `${grade} // 直ちに高台へ避難`;
    $('tsunami-sim-height-display').textContent = `${heightM}m`;
    $('tsunami-sim-epi-text').textContent = `波源: ${place} ／ 想定津波高 ${heightM}m`;
    $('tsunami-sim-dist-text').textContent = `監視拠点まで直線 約${Math.round(distKm)}km // 平均伝播420km/h (60倍速シミュレーション再生中)`;

    if (state.hasTarget && state.elevation !== null) {
      const diff = state.elevation - heightM;
      $('tsunami-sim-elev-verdict').innerHTML = diff <= 0
        ? `<span style="color:#ff5c77;font-weight:800;">⚠ 拠点標高 ${state.elevation}m ＜ 津波高${heightM}m（浸水警戒）</span>`
        : `<span style="color:#00ff66;font-weight:800;">✓ 拠点標高 ${state.elevation}m（津波高比 +${diff.toFixed(1)}m 余裕）</span>`;
    } else {
      $('tsunami-sim-elev-verdict').textContent = '拠点標高: 地点解析で浸水判定';
    }

    if ($('btn-stop-tsunami')) $('btn-stop-tsunami').classList.add('stop-highlight-aqua');
    $('compact-status').textContent = `津波検証: ${place} (${heightM}m)`;

    // Link DEM sea-level inundation overlay if checkbox is checked
    const linkDemEl = $('sim-tsunami-link-dem');
    if (linkDemEl && linkDemEl.checked) {
      state.tsunamiLinkedDem = !state.seaLevelEnabled;
      setSeaLevelActive(true, heightM);
    } else {
      state.tsunamiLinkedDem = false;
    }

    const bounds = state.hasTarget
      ? L.latLngBounds([[lat, lng], [state.lat, state.lng]])
      : L.latLngBounds([[lat - 1.5, lng - 1.5], [lat + 1.5, lng + 1.5]]);
    map.fitBounds(bounds.pad(0.45), { maxZoom: 9, animate: true });

    syncFloatingStopControl();
    playAlertTone('rain');
  }

  function clearTsunamiSim() {
    state.activeTsunami = null;
    tsunamiSimGroup.clearLayers();
    $('tsunami-sim-banner').classList.add('hidden');
    if ($('btn-stop-tsunami')) $('btn-stop-tsunami').classList.remove('stop-highlight-aqua');
    if (state.tsunamiLinkedDem) {
      state.tsunamiLinkedDem = false;
      setSeaLevelActive(false);
    }
    $('compact-status').textContent = '地震: 異常なし';
    syncFloatingStopControl();
  }

  function kmToPixelsAtLat(km, lat) {
    const centerPt = map.latLngToContainerPoint([lat, state.lng]);
    const offsetPt = map.latLngToContainerPoint([lat + (km / 111.32), state.lng]);
    return Math.abs(centerPt.y - offsetPt.y);
  }

  function animateFx() {
    const now = performance.now();
    fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);

    if (state.rainParticlesEnabled) {
      fxCtx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
      fxCtx.lineWidth = 1.2;
      fxCtx.beginPath();
      for (const d of rainDrops) {
        const px = d.x * fxCanvas.width;
        const py = d.y * fxCanvas.height;
        fxCtx.moveTo(px, py);
        fxCtx.lineTo(px - 3, py + d.len);
        d.y += d.speed / fxCanvas.height;
        d.x -= 0.0012;
        if (d.y > 1) { d.y = 0; d.x = Math.random(); }
        if (d.x < 0) d.x = 1;
      }
      fxCtx.stroke();
    }

    if (state.tsunamiPeak && state.hasTarget) {
      const pk = state.tsunamiPeak;
      const p0 = map.latLngToContainerPoint([state.lat, state.lng]);
      const p1 = map.latLngToContainerPoint([pk.lat, pk.lng]);
      const dx = p1.x - p0.x, dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy);

      if (len > 4) {
        const elapsed = (now - pk.startTime) / 1000;
        const progress = Math.min(1, elapsed / 0.85);
        const curX = p0.x + dx * progress;
        const curY = p0.y + dy * progress;

        fxCtx.save();
        fxCtx.lineCap = 'round';
        fxCtx.strokeStyle = 'rgba(0, 240, 255, 0.28)';
        fxCtx.lineWidth = 10;
        fxCtx.beginPath();
        fxCtx.moveTo(p0.x, p0.y); fxCtx.lineTo(curX, curY);
        fxCtx.stroke();

        fxCtx.strokeStyle = '#00f0ff';
        fxCtx.lineWidth = 3;
        fxCtx.beginPath();
        fxCtx.moveTo(p0.x, p0.y); fxCtx.lineTo(curX, curY);
        fxCtx.stroke();

        const angle = Math.atan2(dy, dx);
        const step = 34;
        const speedPx = (now * 0.09) % step;
        const activeLen = len * progress;
        fxCtx.strokeStyle = '#ffffff';
        fxCtx.lineWidth = 2.2;
        for (let d = speedPx; d < activeLen - 12; d += step) {
          const cx = p0.x + Math.cos(angle) * d;
          const cy = p0.y + Math.sin(angle) * d;
          fxCtx.save();
          fxCtx.translate(cx, cy);
          fxCtx.rotate(angle);
          fxCtx.beginPath();
          fxCtx.moveTo(-6, -6); fxCtx.lineTo(4, 0); fxCtx.lineTo(-6, 6);
          fxCtx.stroke();
          fxCtx.restore();
        }

        const pulseT = (elapsed * 0.65) % 1;
        if (pulseT <= progress) {
          fxCtx.beginPath();
          fxCtx.arc(p0.x + dx * pulseT, p0.y + dy * pulseT, 6, 0, Math.PI * 2);
          fxCtx.fillStyle = '#ffffff';
          fxCtx.shadowColor = '#00f0ff';
          fxCtx.shadowBlur = 16;
          fxCtx.fill();
        }

        if (progress >= 0.98) {
          const ringR = 14 + ((elapsed * 26) % 28);
          const ringAlpha = Math.max(0, 1 - (ringR - 14) / 28);
          fxCtx.beginPath();
          fxCtx.arc(p1.x, p1.y, ringR, 0, Math.PI * 2);
          fxCtx.strokeStyle = `rgba(0, 240, 255, ${ringAlpha})`;
          fxCtx.lineWidth = 2.5;
          fxCtx.stroke();
        }
        fxCtx.restore();
      }
    }

    if (state.activeQuake) {
      const q = state.activeQuake;
      const elapsedSec = (now - q.startTime) / 1000;
      const pt = map.latLngToContainerPoint([q.lat, q.lng]);
      const pKm = elapsedSec * q.pSpeed, sKm = elapsedSec * q.sSpeed;
      const pPx = kmToPixelsAtLat(pKm, q.lat), sPx = kmToPixelsAtLat(sKm, q.lat);

      fxCtx.save();
      fxCtx.strokeStyle = 'rgba(255, 0, 43, 0.35)';
      fxCtx.lineWidth = 1;
      fxCtx.setLineDash([4, 6]);
      fxCtx.beginPath();
      fxCtx.moveTo(0, pt.y); fxCtx.lineTo(fxCanvas.width, pt.y);
      fxCtx.moveTo(pt.x, 0); fxCtx.lineTo(pt.x, fxCanvas.height);
      fxCtx.stroke();
      fxCtx.restore();

      if (pPx > 0 && pPx < 3600) {
        fxCtx.beginPath();
        fxCtx.arc(pt.x, pt.y, pPx, 0, Math.PI * 2);
        fxCtx.strokeStyle = 'rgba(0, 240, 255, 0.92)';
        fxCtx.lineWidth = 2.2 * Math.min(1.5, q.intensityScale);
        fxCtx.setLineDash([8, 5]);
        fxCtx.stroke();
        fxCtx.setLineDash([]);
        fxCtx.fillStyle = '#00f0ff';
        fxCtx.font = 'bold 12px monospace';
        fxCtx.fillText(`P-WAVE ${Math.round(pKm)}km`, pt.x + pPx * 0.72, pt.y - pPx * 0.72);
      }

      if (sPx > 0 && sPx < 3600) {
        const alpha = Math.min(0.48, 0.24 * q.intensityScale);
        const grad = fxCtx.createRadialGradient(pt.x, pt.y, Math.max(1, sPx * 0.55), pt.x, pt.y, sPx);
        grad.addColorStop(0, 'rgba(255, 0, 43, 0)');
        grad.addColorStop(1, `rgba(255, 0, 43, ${alpha})`);
        fxCtx.beginPath();
        fxCtx.arc(pt.x, pt.y, sPx, 0, Math.PI * 2);
        fxCtx.fillStyle = grad;
        fxCtx.fill();
        fxCtx.strokeStyle = '#ff002b';
        fxCtx.lineWidth = 2.8 * q.intensityScale;
        fxCtx.stroke();
        fxCtx.fillStyle = '#ff6b7d';
        fxCtx.font = 'bold 12px monospace';
        fxCtx.fillText(`S-WAVE ${Math.round(sKm)}km [震度${q.shindo}]`, pt.x + sPx * 0.72, pt.y + sPx * 0.72);
      }

      const elFmt = formatElapsed(elapsedSec);
      $('quake-elapsed').innerHTML = `${elFmt.main}<span class="elapsed-ms">${elFmt.ms}</span>`;
      const remain = Math.max(0, q.sArrivalSec - elapsedSec);
      $('quake-countdown').innerHTML = formatCountdown(remain);

      if (remain <= 0 && !q.shook && q.intensityScale >= 1.0) {
        q.shook = true;
        $('app-shell').classList.add('shake-intense');
        setTimeout(() => $('app-shell').classList.remove('shake-intense'), 2000);
      }
      if (elapsedSec > 240) clearQuakeDisplay();
    }

    // Stylish drag effect when dragging the target point marker
    if (state.isDraggingPoint && state.dragLat !== null && state.dragLng !== null) {
      const curPt = map.latLngToContainerPoint([state.dragLat, state.dragLng]);
      const originPt = map.latLngToContainerPoint([state.lat, state.lng]);
      const pulse = 24 + Math.sin(now * 0.012) * 8;

      fxCtx.save();
      // Origin anchor ghost & tether line
      fxCtx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
      fxCtx.lineWidth = 1.5;
      fxCtx.setLineDash([4, 5]);
      fxCtx.beginPath();
      fxCtx.moveTo(originPt.x, originPt.y);
      fxCtx.lineTo(curPt.x, curPt.y);
      fxCtx.stroke();
      fxCtx.setLineDash([]);

      // Expanding radar shock rings around dragged point
      fxCtx.strokeStyle = 'rgba(255, 0, 43, 0.72)';
      fxCtx.lineWidth = 2;
      fxCtx.beginPath();
      fxCtx.arc(curPt.x, curPt.y, pulse, 0, Math.PI * 2);
      fxCtx.stroke();

      fxCtx.strokeStyle = 'rgba(0, 240, 255, 0.55)';
      fxCtx.lineWidth = 1.5;
      fxCtx.beginPath();
      fxCtx.arc(curPt.x, curPt.y, pulse * 1.45, 0, Math.PI * 2);
      fxCtx.stroke();

      // Crosshair ticks
      fxCtx.strokeStyle = '#ffffff';
      fxCtx.lineWidth = 1.5;
      fxCtx.beginPath();
      fxCtx.moveTo(curPt.x - 18, curPt.y); fxCtx.lineTo(curPt.x - 8, curPt.y);
      fxCtx.moveTo(curPt.x + 8, curPt.y); fxCtx.lineTo(curPt.x + 18, curPt.y);
      fxCtx.moveTo(curPt.x, curPt.y - 18); fxCtx.lineTo(curPt.x, curPt.y - 8);
      fxCtx.moveTo(curPt.x, curPt.y + 8); fxCtx.lineTo(curPt.x, curPt.y + 18);
      fxCtx.stroke();
      fxCtx.restore();
    }

    // Tsunami Simulation Multi-Wave Propagation FX (Wave 1, Wave 2, Wave 3)
    if (state.activeTsunami) {
      const ts = state.activeTsunami;
      const realElapsedSec = (now - ts.startTime) / 1000;
      const simElapsedSec = realElapsedSec * ts.timeScale;
      const pt = map.latLngToContainerPoint([ts.lat, ts.lng]);

      // Crosshair lines through tsunami source
      fxCtx.save();
      fxCtx.strokeStyle = 'rgba(0, 240, 255, 0.28)';
      fxCtx.lineWidth = 1;
      fxCtx.setLineDash([4, 6]);
      fxCtx.beginPath();
      fxCtx.moveTo(0, pt.y); fxCtx.lineTo(fxCanvas.width, pt.y);
      fxCtx.moveTo(pt.x, 0); fxCtx.lineTo(pt.x, fxCanvas.height);
      fxCtx.stroke();
      fxCtx.restore();

      const waves = [
        { delaySimSec: 0, color: '#00f0ff', fill: 'rgba(0, 240, 255, 0.24)', width: 3.4, label: `TSUNAMI WAVE-1 [${ts.heightM}m]` },
        { delaySimSec: 210, color: '#0099ff', fill: 'rgba(0, 153, 255, 0.16)', width: 2.4, label: 'WAVE-2' },
        { delaySimSec: 420, color: '#0055ff', fill: 'rgba(0, 85, 255, 0.12)', width: 2.0, label: 'WAVE-3' }
      ];

      for (const wv of waves) {
        const wSimSec = simElapsedSec - wv.delaySimSec;
        if (wSimSec <= 0) continue;
        const wKm = wSimSec * ts.speedKmPerRealSec;
        const wPx = kmToPixelsAtLat(wKm, ts.lat);
        if (wPx > 0 && wPx < 3600) {
          const grad = fxCtx.createRadialGradient(pt.x, pt.y, Math.max(1, wPx * 0.72), pt.x, pt.y, wPx);
          grad.addColorStop(0, 'rgba(0, 240, 255, 0)');
          grad.addColorStop(1, wv.fill);
          fxCtx.beginPath();
          fxCtx.arc(pt.x, pt.y, wPx, 0, Math.PI * 2);
          fxCtx.fillStyle = grad;
          fxCtx.fill();
          fxCtx.strokeStyle = wv.color;
          fxCtx.lineWidth = wv.width;
          fxCtx.stroke();

          fxCtx.fillStyle = wv.color;
          fxCtx.font = 'bold 12px monospace';
          fxCtx.fillText(`${wv.label} ${Math.round(wKm)}km`, pt.x + wPx * 0.7, pt.y - wPx * 0.7);
        }
      }

      const simMins = Math.floor(simElapsedSec / 60);
      const simRemSec = Math.floor(simElapsedSec % 60);
      const simTenth = Math.floor((simElapsedSec - Math.floor(simElapsedSec)) * 10);
      $('tsunami-sim-elapsed').innerHTML = `${String(simMins).padStart(2, '0')}:${String(simRemSec).padStart(2, '0')}<span class="elapsed-ms">.${simTenth}</span>`;

      const remainSimSec = Math.max(0, ts.arrivalRealSec - simElapsedSec);
      $('tsunami-sim-countdown').innerHTML = formatMinSec(remainSimSec);

      if (remainSimSec <= 0 && !ts.arrivedNotified) {
        ts.arrivedNotified = true;
        playAlertTone('quake');
      }
      if (realElapsedSec > 180) clearTsunamiSim();
    }

    // Registered Base Flight Trajectory FX
    if (state.flightAnim) {
      const fl = state.flightAnim;
      const elapsedSec = (now - fl.startTime) / 1000;
      const t = Math.min(1, elapsedSec / fl.duration);
      const ease = 1 - Math.pow(1 - t, 3);

      const p0 = map.latLngToContainerPoint([fl.fromLat, fl.fromLng]);
      const p1 = map.latLngToContainerPoint([fl.toLat, fl.toLng]);
      const ctrlX = (p0.x + p1.x) * 0.5;
      const ctrlY = Math.min(p0.y, p1.y) - Math.min(140, Math.hypot(p1.x - p0.x, p1.y - p0.y) * 0.28);

      const curX = (1 - ease) * (1 - ease) * p0.x + 2 * (1 - ease) * ease * ctrlX + ease * ease * p1.x;
      const curY = (1 - ease) * (1 - ease) * p0.y + 2 * (1 - ease) * ease * ctrlY + ease * ease * p1.y;

      fxCtx.save();
      fxCtx.strokeStyle = 'rgba(0, 240, 255, 0.42)';
      fxCtx.lineWidth = 2;
      fxCtx.setLineDash([6, 6]);
      fxCtx.beginPath();
      fxCtx.moveTo(p0.x, p0.y);
      fxCtx.quadraticCurveTo(ctrlX, ctrlY, p1.x, p1.y);
      fxCtx.stroke();
      fxCtx.setLineDash([]);

      fxCtx.beginPath();
      fxCtx.arc(curX, curY, 7, 0, Math.PI * 2);
      fxCtx.fillStyle = '#ffffff';
      fxCtx.shadowColor = '#00f0ff';
      fxCtx.shadowBlur = 20;
      fxCtx.fill();

      const ringR = 10 + (t * 28);
      fxCtx.beginPath();
      fxCtx.arc(p1.x, p1.y, ringR, 0, Math.PI * 2);
      fxCtx.strokeStyle = `rgba(255, 0, 43, ${Math.max(0, 1 - t)})`;
      fxCtx.lineWidth = 2.5;
      fxCtx.stroke();
      fxCtx.restore();

      if (t >= 1) {
        state.flightAnim = null;
      }
    }

    requestAnimationFrame(animateFx);
  }
  animateFx();

  // =========================================================
  // Real P2PQuake API v2 (WebSocket Shindo 5弱+ Only + Official History)
  // =========================================================
  async function loadOfficialQuakeHistory() {
    const res = await api.fetchJson({ url: 'https://api.p2pquake.net/v2/history?codes=551&limit=10', timeout: 10000 });
    const listEl = $('quake-history-list');
    if (!res.ok || !Array.isArray(res.data) || !res.data.length) {
      listEl.innerHTML = '<div class="empty-msg">公式地震履歴を取得できませんでした。</div>';
      return;
    }

    listEl.innerHTML = '';
    res.data.forEach((item) => {
      const eq = item.earthquake || {};
      const h = eq.hypocenter || {};
      const maxScale = eq.maxScale || 0;
      const shindo = scaleNumToLabel(maxScale);
      const isMajor = maxScale >= 45;
      const place = h.name || '震源情報確認中';
      const mag = (h.magnitude && h.magnitude > -1) ? `M${h.magnitude.toFixed(1)}` : 'M不明';
      const depth = (h.depth && h.depth > -1) ? `深さ${h.depth}km` : '深さ不明';
      const timeStr = (eq.time || item.time || '').slice(5, 16);

      const div = document.createElement('div');
      div.className = `quake-hist-item ${isMajor ? 'major' : ''}`;
      div.innerHTML = `
        <div class="qh-top">
          <span class="qh-place">${place}</span>
          <span class="qh-scale">震度${shindo}</span>
        </div>
        <div class="qh-meta">${timeStr} ／ ${mag} ／ ${depth}</div>
      `;
      div.addEventListener('click', () => {
        if (h.latitude && h.longitude && h.latitude !== -200) {
          quakeGroup.clearLayers();
          const icon = L.divIcon({
            className: 'epi-marker',
            html: `<div style="color:#ff002b;font-size:26px;font-weight:900;text-shadow:0 0 12px #ff002b, 0 0 4px #fff;">✕</div>`,
            iconSize: [26, 26], iconAnchor: [13, 13]
          });
          L.marker([h.latitude, h.longitude], { icon })
            .bindPopup(`<b>公式地震記録: ${place}</b><br>${timeStr}<br>最大震度${shindo} / ${mag} / ${depth}`)
            .addTo(quakeGroup)
            .openPopup();
          map.flyTo([h.latitude, h.longitude], 8, { duration: 0.8 });
        }
      });
      listEl.appendChild(div);
    });
  }

  function connectP2PQuake() {
    if (state.ws) { try { state.ws.close(); } catch (_) {} }
    state.wsConnected = false;
    $('ws-dot').className = 'live-dot connecting';
    $('ws-status-pill').textContent = 'P2P接続中';

    const ws = new WebSocket('wss://api.p2pquake.net/v2/ws');
    state.ws = ws;

    ws.onopen = () => {
      state.wsConnected = true;
      $('ws-dot').className = 'live-dot online';
      $('ws-status-pill').textContent = 'P2P 震度5弱+実監視';
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.code === 551) loadOfficialQuakeHistory();
        if (data.code === 556 && !data.cancelled && data.earthquake && data.earthquake.hypocenter) {
          const h = data.earthquake.hypocenter;
          const areas = Array.isArray(data.areas) ? data.areas : [];
          const maxAreaScale = areas.reduce((mx, a) => Math.max(mx, a.scaleFrom || 0), 0);
          if (maxAreaScale > 0 && maxAreaScale < 45) return;
          if (h.latitude && h.longitude && h.latitude !== -200) {
            triggerEarthquakeWave({
              lat: h.latitude, lng: h.longitude,
              mag: h.magnitude || 6.0, depth: Math.max(10, h.depth || 10),
              place: h.name || '震源地不明', shindo: maxAreaScale >= 45 ? scaleNumToLabel(maxAreaScale) : '5弱',
              isSimulation: false
            });
          }
        } else if (data.code === 551 && data.earthquake && data.earthquake.hypocenter) {
          const h = data.earthquake.hypocenter;
          const maxScale = data.earthquake.maxScale || 0;
          if (maxScale < 45) return;
          if (h.latitude && h.longitude && h.latitude !== -200) {
            triggerEarthquakeWave({
              lat: h.latitude, lng: h.longitude,
              mag: h.magnitude || 6.0, depth: Math.max(10, h.depth || 10),
              place: h.name || '震源地不明', shindo: scaleNumToLabel(maxScale),
              isSimulation: false
            });
          }
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      state.wsConnected = false;
      $('ws-dot').className = 'live-dot connecting';
      $('ws-status-pill').textContent = 'P2P再接続中';
      setTimeout(() => { if (state.ws === ws) connectP2PQuake(); }, 3000);
    };
  }

  setInterval(() => {
    const tStr = new Date().toTimeString().slice(0, 8);
    $('live-clock').textContent = tStr;
    const hb = $('p2p-heartbeat');
    if (hb) hb.textContent = `同期サイクル: 1.0秒 LIVE監視 [${tStr}] (${state.wsConnected ? 'WS即時受信待機中' : '再接続中'})`;
  }, 1000);

  // =========================================================
  // JMA Official High-Resolution Precipitation Nowcast
  // =========================================================
  function formatJmaUtcToJst(ts14) {
    const dt = new Date(Date.UTC(
      Number(ts14.slice(0, 4)), Number(ts14.slice(4, 6)) - 1, Number(ts14.slice(6, 8)),
      Number(ts14.slice(8, 10)), Number(ts14.slice(10, 12)), 0
    ));
    return dt.toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' });
  }

  async function checkLocalRainfallNow() {
    if (!state.hasTarget) {
      $('rain-local-mm').textContent = '先に検索解析または「⌖ 地点解析」で監視地点を設定してください。';
      return;
    }
    $('rain-local-mm').textContent = '監視地点の降水量を計測中...';
    const wx = await api.fetchJson({
      url: `https://api.open-meteo.com/v1/forecast?latitude=${state.lat}&longitude=${state.lng}&current=precipitation,rain&timezone=Asia%2FTokyo`
    });
    if (wx.ok && wx.data && wx.data.current) {
      const rainMm = wx.data.current.precipitation || 0;
      const tStr = new Date().toTimeString().slice(0, 5);
      if (rainMm > 0.2) {
        $('rain-status-pill').textContent = `降雨:${rainMm}mm/h`;
        $('rain-local-mm').innerHTML = `<span style="color:#00f0ff;font-weight:800;">☔ 降雨検知 (${tStr}): ${rainMm} mm/h</span>`;
        if (Date.now() - state.lastRainNotifiedAt > 1800000) {
          state.lastRainNotifiedAt = Date.now();
          playAlertTone('rain');
          api.notify({ title: 'GEO-SENTINEL // 降雨検知', body: `監視拠点付近で降水を検知しました (${rainMm} mm/h)`, silent: state.muted });
        }
      } else {
        $('rain-status-pill').textContent = '気象:降水なし';
        $('rain-local-mm').textContent = `計測時刻 ${tStr}: 降水なし (0.0 mm/h)`;
      }
    } else {
      $('rain-local-mm').textContent = '降水量データの取得に失敗しました。';
    }
  }

  async function startRainRadar() {
    stopRainRadar();
    $('rain-status-pill').textContent = '気象:読込';
    $('rain-frame-time').textContent = '気象庁 高解像度降水ナウキャスト取得中...';

    const [n1, n2] = await Promise.all([
      api.fetchJson({ url: 'https://www.jma.go.jp/bosai/jmatile/data/nowc/targetTimes_N1.json', timeout: 8000 }),
      api.fetchJson({ url: 'https://www.jma.go.jp/bosai/jmatile/data/nowc/targetTimes_N2.json', timeout: 8000 })
    ]);

    let frames = [];
    if (n1.ok && Array.isArray(n1.data) && n1.data.length) {
      const past = [...n1.data].sort((a, b) => a.validtime.localeCompare(b.validtime)).slice(-6);
      const fut = (n2.ok && Array.isArray(n2.data))
        ? [...n2.data].sort((a, b) => a.validtime.localeCompare(b.validtime)).slice(0, 6)
        : [];
      const seenT = new Set();
      [...past, ...fut].forEach((f) => {
        if (seenT.has(f.validtime)) return;
        seenT.add(f.validtime);
        const isForecast = f.validtime > f.basetime;
        frames.push({
          label: `${formatJmaUtcToJst(f.validtime)} ${isForecast ? '(予測)' : '(実況)'}`,
          url: `https://www.jma.go.jp/bosai/jmatile/data/nowc/${f.basetime}/none/${f.validtime}/surf/hrpns/{z}/{x}/{y}.png`,
          minNativeZoom: 4, maxNativeZoom: 10
        });
      });
    }

    if (!frames.length) {
      $('rain-status-pill').textContent = '気象:失敗';
      $('rain-frame-time').textContent = '状態: レーダー取得失敗';
      return;
    }

    state.rainFramesMeta = frames;
    state.rainLayers = frames.map((f) =>
      L.tileLayer(f.url, {
        opacity: 0, minNativeZoom: f.minNativeZoom, maxNativeZoom: f.maxNativeZoom, maxZoom: 18, zIndex: 360
      }).addTo(rainGroup)
    );

    state.rainFrameIdx = 0;
    const stepFrame = () => {
      if (!state.rainLayers.length) return;
      state.rainLayers.forEach((l, i) => l.setOpacity(i === state.rainFrameIdx ? 0.72 : 0));
      const meta = state.rainFramesMeta[state.rainFrameIdx];
      $('rain-frame-time').textContent = `表示フレーム: ${meta.label} [${state.rainFrameIdx + 1}/${state.rainLayers.length}]`;
      state.rainFrameIdx = (state.rainFrameIdx + 1) % state.rainLayers.length;
    };

    stepFrame();
    state.rainTimer = setInterval(stepFrame, 850);
    $('rain-status-pill').textContent = '気象:稼働';
    checkLocalRainfallNow();
  }

  function stopRainRadar() {
    clearInterval(state.rainTimer);
    state.rainTimer = null;
    rainGroup.clearLayers();
    state.rainLayers = [];
    state.rainFramesMeta = [];
    $('rain-frame-time').textContent = '状態: 待機中';
    $('rain-status-pill').textContent = '気象:待機';
  }

  // =========================================================
  // Offline Emergency Kit Checklist & Memo
  // =========================================================
  const kitItems = [
    '飲料水（1人1日3L × 3日分）',
    '非常食・カセットコンロ＆ボンベ',
    'ポータブル電源 / モバイルバッテリー＆ケーブル',
    '懐中電灯・ヘッドライト・乾電池',
    '簡易トイレ（凝固剤・防臭袋）',
    '常備薬・救急セット・衛生用品',
    '現金（小銭含む）・身分証のコピー',
    '防寒具・アルミブランケット・軍手',
    'ペット用フード・水・キャリー（該当者）'
  ];

  function initEmergencyKit() {
    const savedChecks = JSON.parse(localStorage.getItem('geo_sentinel_kit_checks') || '{}');
    const container = $('kit-checklist');
    container.innerHTML = '';
    kitItems.forEach((label, idx) => {
      const el = document.createElement('label');
      el.className = 'toggle-item';
      const checked = Boolean(savedChecks[idx]);
      el.innerHTML = `<input type="checkbox" data-kidx="${idx}" ${checked ? 'checked' : ''} /><span>${label}</span>`;
      el.querySelector('input').addEventListener('change', (e) => {
        savedChecks[idx] = e.target.checked;
        localStorage.setItem('geo_sentinel_kit_checks', JSON.stringify(savedChecks));
      });
      container.appendChild(el);
    });
    const memoEl = $('kit-memo');
    memoEl.value = localStorage.getItem('geo_sentinel_kit_memo') || '';
    memoEl.addEventListener('input', () => localStorage.setItem('geo_sentinel_kit_memo', memoEl.value));
  }
  initEmergencyKit();

  $('btn-kit-open').addEventListener('click', () => $('kit-modal').classList.remove('hidden'));
  $('btn-kit-close').addEventListener('click', () => $('kit-modal').classList.add('hidden'));

  // =========================================================
  // A4 1-Page Checksheet PDF Generator
  // =========================================================
  function buildChecksheetHtml(mode = 'dark') {
    const isDark = mode === 'dark';
    const bg = isDark ? '#08090c' : '#ffffff';
    const cardBg = isDark ? '#11131a' : '#f8fafc';
    const text = isDark ? '#f5f7fa' : '#0f172a';
    const dim = isDark ? '#94a3b8' : '#475569';
    const accent = isDark ? state.accent : '#b91c1c';
    const border = isDark ? 'rgba(255,0,43,0.5)' : '#cbd5e1';

    const evacRows = state.evacuations.length
      ? state.evacuations.map((s, i) => `
          <tr>
            <td>退避0${i + 1}</td>
            <td><b>${s.name}</b> (${s.type})</td>
            <td>${s.bearing.dir}(${s.bearing.deg}°) / ${s.distM}m (徒歩約${s.walkMin}分)</td>
            <td>${s.deltaAlt !== null ? (s.deltaAlt >= 0 ? '+' : '') + s.deltaAlt + 'm' : 'N/A'}</td>
          </tr>`).join('')
      : '<tr><td colspan="4">該当データなし</td></tr>';

    const f = state.facilities;
    const noiseList = (state.noise && state.noise.warnings.length)
      ? state.noise.warnings.map((w) => `<li>${w}</li>`).join('')
      : '<li>周辺450m以内に主要な幹線道路・線路・工業地域等の強い騒音源は検出されませんでした。</li>';

    const incList = state.incidents.length
      ? state.incidents.slice(0, 4).map((x) => `<li>[${x.kind}] ${x.title} (${x.badge})</li>`).join('')
      : '<li>直近の報道・危険箇所アラートなし</li>';

    const g = state.groundInfo;
    const nowStr = new Date().toLocaleString('ja-JP');

    return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4; margin: 9mm; }
  body { font-family: "Hiragino Mincho ProN", "Yu Mincho", serif; background:${bg}; color:${text}; margin:0; padding:12px; font-size:11.5px; line-height:1.4; }
  .stripe { height:6px; background:repeating-linear-gradient(-45deg, ${accent} 0 10px, ${bg} 10px 20px); margin-bottom:8px; }
  .header { display:flex; justify-content:space-between; align-items:flex-end; border-bottom:2.5px solid ${accent}; padding-bottom:6px; margin-bottom:10px; }
  .title { font-size:18px; font-weight:900; color:${accent}; }
  .sub { font-size:10px; color:${dim}; font-family:sans-serif; }
  .grid-3 { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:10px; }
  .box { background:${cardBg}; border:1.5px solid ${border}; padding:8px; margin-bottom:8px; }
  .box h2 { font-size:12.5px; font-weight:900; color:${accent}; margin:0 0 5px 0; border-bottom:1.5px solid ${border}; padding-bottom:2px; }
  .score { font-size:22px; font-weight:900; font-family:monospace; }
  table { width:100%; border-collapse:collapse; font-size:10.5px; }
  th, td { border:1px solid ${border}; padding:4px 6px; text-align:left; }
  th { background:rgba(128,128,128,0.12); color:${accent}; font-weight:800; }
  ul { margin:3px 0 0 18px; padding:0; }
  .footer { margin-top:8px; font-size:9px; color:${dim}; display:flex; justify-content:space-between; border-top:1.5px solid ${border}; padding-top:4px; font-family:sans-serif; }
</style>
</head>
<body>
  <div class="stripe"></div>
  <div class="header">
    <div>
      <div class="title">GEO-SENTINEL // 統合リスクチェックシート</div>
      <div class="sub">対象地点: ${state.address} (緯度 ${state.lat.toFixed(5)} / 経度 ${state.lng.toFixed(5)})</div>
    </div>
    <div style="text-align:right;">
      <div style="font-weight:900; color:${accent}; font-size:16px;">判定 ${state.risk.rank} : ${state.risk.grade} (${state.risk.avg}/100点)</div>
      <div class="sub">生成日時: ${nowStr}</div>
    </div>
  </div>

  <div class="grid-3">
    <div class="box" style="margin:0; text-align:center;">
      <div class="sub">地盤・自然災害 (安全度)</div>
      <div class="score">${state.risk.ground} / 100</div>
    </div>
    <div class="box" style="margin:0; text-align:center;">
      <div class="sub">周辺環境・静穏性</div>
      <div class="score">${state.risk.env} / 100</div>
    </div>
    <div class="box" style="margin:0; text-align:center;">
      <div class="sub">避難・生存基盤</div>
      <div class="score">${state.risk.evac} / 100</div>
    </div>
  </div>

  <div class="box">
    <h2>1. 地盤・自然災害リスクサマリー</h2>
    <table>
      <tr><th>標高 (国土地理院)</th><td>${state.elevation !== null ? state.elevation + ' m' : 'N/A'}</td><th>表層地盤増幅率 (J-SHIS)</th><td>${g && g.arv ? g.arv.toFixed(2) : 'N/A'}</td></tr>
      <tr><th>地形区分</th><td>${g && g.jname ? g.jname : '国土地理院タイル確認'}</td><th>液状化・揺れ傾向</th><td>${state.risk.liqText || '標準'}</td></tr>
    </table>
  </div>

  <div class="box">
    <h2>2. 指定緊急避難場所 (最寄上位3箇所)</h2>
    <table>
      <thead><tr><th>番号</th><th>施設名・種別</th><th>方位・直線距離・徒歩目安</th><th>自宅比 標高差 (ΔALT)</th></tr></thead>
      <tbody>${evacRows}</tbody>
    </table>
  </div>

  <div class="box">
    <h2>3. 周辺生活・防災インフラ距離 (OpenStreetMap)</h2>
    <table>
      <tr>
        <th>医療機関</th><td>${f.hospital ? `${f.hospital.name} (${f.hospital.distM}m)` : '1.5km圏外'}</td>
        <th>警察・交番</th><td>${f.police ? `${f.police.name} (${f.police.distM}m)` : '1.5km圏外'}</td>
      </tr>
      <tr>
        <th>消防署</th><td>${f.fire ? `${f.fire.name} (${f.fire.distM}m)` : '1.5km圏外'}</td>
        <th>最寄り駅</th><td>${f.station ? `${f.station.name} (${f.station.distM}m)` : '1.5km圏外'}</td>
      </tr>
      <tr>
        <th>スーパー・コンビニ</th><td colspan="3">${f.shop ? `${f.shop.name} (${f.shop.distM}m)` : '1.2km圏外'}</td>
      </tr>
    </table>
  </div>

  <div class="box">
    <h2>4. 騒音懸念・周辺事件事故インテル</h2>
    <ul>${noiseList}${incList}</ul>
  </div>

  <div class="footer">
    <span>出典: 国土地理院 / 国土交通省重ねるハザードマップ / 防災科研 J-SHIS / 気象庁 / OpenStreetMap</span>
    <span>GEO-SENTINEL v2.6.2</span>
  </div>
</body>
</html>`;
  }

  // =========================================================
  // Event Bindings & Boot
  // =========================================================
  applyTheme(state.accent);
  applyBgAlpha(state.bgAlpha);
  applyFontSize(state.fontSize);
  applyVolume(state.volume);
  applyMapStyle(state.mapStyle);
  applyOrigMapSettings(state.showOrigMap, state.origMapOpacity);
  setHazardMode(state.hazardColorMode);
  $('bg-alpha-slider').value = state.bgAlpha;
  $('neon-boost-slider').value = state.neonBoost;
  $('neon-boost-val').textContent = `${state.neonBoost}%`;

  $('btn-map-minimal').addEventListener('click', () => applyMapStyle('minimal'));
  $('btn-map-neon').addEventListener('click', () => applyMapStyle('neon'));
  $('btn-map-dark').addEventListener('click', () => applyMapStyle('dark'));
  $('toggle-orig-map').addEventListener('change', (e) => applyOrigMapSettings(e.target.checked));
  $('orig-map-opacity-slider').addEventListener('input', (e) => {
    applyOrigMapSettings(true, Number(e.target.value));
  });

  $('neon-boost-slider').addEventListener('input', (e) => {
    state.neonBoost = Number(e.target.value);
    $('neon-boost-val').textContent = `${state.neonBoost}%`;
    localStorage.setItem('geo_sentinel_neonboost_v15', String(state.neonBoost));
    updateGpuColorMatrices();
  });

  const layerMap = [
    ['layer-flood', 'flood'],
    ['layer-debris', 'debris'],
    ['layer-steep', 'steep'],
    ['layer-tsunami', 'tsunami'],
    ['layer-hightide', 'hightide'],
    ['layer-landform', 'landform'],
    ['layer-relief', 'relief']
  ];
  layerMap.forEach(([elId, key]) => {
    $(elId).addEventListener('change', (e) => {
      if (e.target.checked) hazardLayers[key].addTo(map);
      else map.removeLayer(hazardLayers[key]);
      if (key === 'tsunami') $('layer-tsunami-mirror').checked = e.target.checked;
      renderEvacuationList();
    });
  });

  // Tsunami Tab Mirror Checkbox & Wave Height Presets
  $('layer-tsunami-mirror').addEventListener('change', (e) => {
    $('layer-tsunami').checked = e.target.checked;
    if (e.target.checked) hazardLayers.tsunami.addTo(map);
    else map.removeLayer(hazardLayers.tsunami);
    renderEvacuationList();
  });

  document.querySelectorAll('.tsunami-wave-btn').forEach((btn) => {
    btn.addEventListener('click', () => setSeaLevelActive(true, Number(btn.dataset.m)));
  });
  $('btn-tsunami-sea-off').addEventListener('click', () => setSeaLevelActive(false));

  $('hazard-opacity-slider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    state.hazardOpacity = v / 100;
    $('hazard-opacity-val').textContent = `${v}%`;
    Object.values(hazardLayers).forEach((l) => l.setOpacity(state.hazardOpacity));
  });

  $('btn-hmode-cat').addEventListener('click', () => setHazardMode('category'));
  $('btn-hmode-key').addEventListener('click', () => setHazardMode('keycolor'));

  $('font-size-slider').addEventListener('input', (e) => applyFontSize(Number(e.target.value)));
  $('btn-font-down').addEventListener('click', () => applyFontSize(state.fontSize - 1));
  $('btn-font-up').addEventListener('click', () => applyFontSize(state.fontSize + 1));

  $('volume-slider').addEventListener('input', (e) => applyVolume(Number(e.target.value)));
  $('btn-test-sound').addEventListener('click', () => playAlertTone('rain'));

  function toggleMute() {
    state.muted = !state.muted;
    $('btn-mute').textContent = state.muted ? '🔇' : '🔊';
    $('btn-mute').classList.toggle('active', state.muted);
    $('btn-mute-panel').textContent = state.muted ? 'ミュート解除' : 'ミュート切替';
  }
  $('btn-mute').addEventListener('click', toggleMute);
  $('btn-mute-panel').addEventListener('click', toggleMute);

  document.querySelectorAll('.swatch').forEach((s) => s.addEventListener('click', () => applyTheme(s.dataset.color)));
  $('color-picker').addEventListener('input', (e) => applyTheme(e.target.value));
  $('bg-alpha-slider').addEventListener('input', (e) => applyBgAlpha(Number(e.target.value)));
  $('win-opacity-slider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $('win-opacity-val').textContent = `${v}%`;
    api.setOpacity(v / 100);
  });

  document.querySelectorAll('.peak-radius-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.peak-radius-btn').forEach((b) => b.classList.toggle('active', b === btn));
      state.tsunamiPeakRadiusKm = Number(btn.dataset.km);
      if (state.tsunamiPeak) findAndAnimateHighestPoint();
    });
  });
  $('btn-tsunami-peak').addEventListener('click', findAndAnimateHighestPoint);
  $('btn-tsunami-clear').addEventListener('click', clearTsunamiPeak);
  $('btn-tsunami-banner-close').addEventListener('click', clearTsunamiPeak);

  async function handleSearch() {
    const q = $('address-input').value.trim();
    if (!q) return;
    $('btn-search').textContent = '...';
    const res = await geocodeAddress(q);
    $('btn-search').textContent = '検索解析';
    if (res) scanLocation(res.lat, res.lng, res.title, true);
    else $('tele-address').textContent = 'エラー: 住所が見つかりませんでした（市区町村名や7桁郵便番号をお試しください）';
  }
  $('btn-search').addEventListener('click', handleSearch);
  $('address-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') handleSearch(); });

  $('layer-sealevel').addEventListener('change', (e) => setSeaLevelActive(e.target.checked));
  $('sealevel-slider').addEventListener('input', (e) => setSeaLevelActive(true, Number(e.target.value)));
  document.querySelectorAll('.sea-preset').forEach((btn) => {
    btn.addEventListener('click', () => setSeaLevelActive(true, Number(btn.dataset.m)));
  });

  $('btn-sea-play').addEventListener('click', () => {
    if (state.seaPlayTimer) {
      clearInterval(state.seaPlayTimer);
      state.seaPlayTimer = null;
      $('btn-sea-play').classList.remove('active');
      $('btn-sea-play').textContent = '上昇再生';
      return;
    }
    setSeaLevelActive(true);
    $('btn-sea-play').classList.add('active');
    $('btn-sea-play').textContent = '停止';
    let cur = state.seaLevelMeters >= 95 ? 0 : state.seaLevelMeters;
    state.seaPlayTimer = setInterval(() => {
      cur = cur >= 100 ? 0 : +(cur + 1.5).toFixed(1);
      updateSeaLevelVisuals(cur);
    }, 180);
  });

  $('btn-sea-japan').addEventListener('click', () => {
    setSeaLevelActive(true);
    map.flyTo([36.0, 137.5], 6, { duration: 0.9 });
  });

  // Seismic Simulator Controls (Shindo 3~7)
  document.querySelectorAll('.shindo-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.shindo-btn').forEach((b) => b.classList.toggle('active', b === btn));
      state.simShindo = btn.dataset.shindo;
      state.simMag = Number(btn.dataset.mag);
      $('sim-shindo-label').textContent = `震度${state.simShindo} (M${state.simMag})`;
    });
  });

  $('sim-depth-slider').addEventListener('input', (e) => {
    state.simDepth = Number(e.target.value);
    $('sim-depth-val').textContent = `${state.simDepth} km`;
  });

  $('btn-sim-quake').addEventListener('click', () => {
    const baseLat = state.hasTarget ? state.lat : 35.6812;
    const baseLng = state.hasTarget ? state.lng : 139.7671;
    triggerEarthquakeWave({
      lat: baseLat - 0.85,
      lng: baseLng + 0.95,
      mag: state.simMag,
      depth: state.simDepth,
      shindo: state.simShindo,
      place: '想定震源域（到達シミュレーション）',
      isSimulation: true
    });
  });

  // Tsunami Wave Simulator Controls
  document.querySelectorAll('.tsunami-sim-hbtn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tsunami-sim-hbtn').forEach((b) => b.classList.toggle('active', b === btn));
      state.simTsunamiHeight = Number(btn.dataset.hm);
      state.simTsunamiGrade = btn.dataset.grade || '大津波警報級';
      $('sim-tsunami-label').textContent = `${state.simTsunamiHeight} m (${state.simTsunamiGrade})`;
    });
  });

  if ($('btn-sim-tsunami')) {
    $('btn-sim-tsunami').addEventListener('click', () => {
      const baseLat = state.hasTarget ? state.lat : 33.52;
      const baseLng = state.hasTarget ? state.lng : 130.53;
      triggerTsunamiWave({
        lat: baseLat + 0.55,
        lng: baseLng - 0.65,
        heightM: state.simTsunamiHeight,
        grade: state.simTsunamiGrade,
        place: '沖合想定波源（到達シミュレーション）'
      });
    });
  }
  if ($('btn-stop-tsunami')) $('btn-stop-tsunami').addEventListener('click', clearTsunamiSim);
  if ($('btn-tsunami-japan-view')) $('btn-tsunami-japan-view').addEventListener('click', () => map.flyTo([36.2, 137.8], 5, { duration: 0.9 }));
  if ($('btn-tsunami-sim-escape')) $('btn-tsunami-sim-escape').addEventListener('click', findAndAnimateHighestPoint);

  $('btn-refresh-quakes').addEventListener('click', loadOfficialQuakeHistory);
  $('btn-stop-quake').addEventListener('click', clearQuakeDisplay);
  $('btn-quake-stop-floating').addEventListener('click', () => {
    if (state.activeQuake) clearQuakeDisplay();
    if (state.activeTsunami) clearTsunamiSim();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.activeQuake) clearQuakeDisplay();
      if (state.activeTsunami) clearTsunamiSim();
      if (state.mapClickMode) setMapClickMode(null);
    }
  });
  $('btn-japan-view').addEventListener('click', () => map.flyTo([36.2, 137.8], 5, { duration: 0.9 }));

  $('win-min').addEventListener('click', () => api.minimize());
  $('win-max').addEventListener('click', () => api.maximize());
  $('win-hide').addEventListener('click', () => api.hide());

  $('btn-compact').addEventListener('click', () => api.toggleCompact());
  api.onCompactChanged((isCompact) => {
    $('app-shell').classList.toggle('compact', isCompact);
    $('compact-hud').classList.toggle('hidden', !isCompact);
    setTimeout(() => { map.invalidateSize(); resizeFxCanvas(); }, 250);
  });

  $('layer-rain').addEventListener('change', (e) => {
    if (e.target.checked) startRainRadar();
    else stopRainRadar();
  });
  $('layer-rain-particles').addEventListener('change', (e) => {
    state.rainParticlesEnabled = e.target.checked;
  });
  $('btn-rain-check-now').addEventListener('click', checkLocalRainfallNow);

  $('btn-refresh-incidents').addEventListener('click', () => {
    if (!state.hasTarget) return;
    $('incident-list').innerHTML = '<div class="empty-msg">周辺インテルを再取得中...</div>';
    fetchLocalIncidents(state.lat, state.lng, state.address, []);
  });

  $('btn-import-csv').addEventListener('click', async () => {
    const res = await api.importCsv();
    if (res.canceled) return;
    if (res.error) { $('csv-status').textContent = `読込エラー: ${res.error}`; return; }
    const lines = res.content.split(/\r?\n/).filter(Boolean);
    csvGroup.clearLayers();
    let count = 0;
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      let lat = null, lng = null;
      for (const c of cols) {
        const num = Number(c);
        if (!Number.isNaN(num)) {
          if (lat === null && num >= 20 && num <= 46) lat = num;
          else if (lng === null && num >= 122 && num <= 154) lng = num;
        }
      }
      if (lat !== null && lng !== null) {
        const icon = L.divIcon({
          className: 'incident-beacon-icon',
          html: `<div class="incident-beacon-wrap"><div class="incident-beacon-ring"></div><div class="incident-beacon-core"></div></div>`,
          iconSize: [24, 24], iconAnchor: [12, 12]
        });
        L.marker([lat, lng], { icon }).bindPopup(`<b>CSV RISK POINT</b><br>${cols.slice(0, 3).join(' / ')}`).addTo(csvGroup);
        count++;
      }
    }
    $('csv-status').textContent = `${res.filename}: ${count}件を赤色パルスでプロット`;
  });

  $('btn-pdf-open').addEventListener('click', () => $('pdf-modal').classList.remove('hidden'));
  $('btn-pdf-close').addEventListener('click', () => $('pdf-modal').classList.add('hidden'));

  async function doExportPdf(mode) {
    $('pdf-modal').classList.add('hidden');
    const html = buildChecksheetHtml(mode);
    const res = await api.exportPdf({ html, defaultFilename: `GEO-SENTINEL-Checksheet-${mode}.pdf` });
    if (res.ok) api.notify({ title: 'GEO-SENTINEL // PDF出力完了', body: 'A4統合チェックシートPDFを保存しました', silent: true });
  }
  $('btn-export-pdf-dark').addEventListener('click', () => doExportPdf('dark'));
  $('btn-export-pdf-light').addEventListener('click', () => doExportPdf('light'));


  // =========================================================
  // Weather HUD: Overflow-Free Responsive Reflow + 4-Edge Resize + Header Drag Move
  // =========================================================
  (() => {
    const whEl = $('weather-hud');
    const dragBar = $('wh-drag-bar');
    if (!whEl) return;

    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    function applyWeatherReflow() {
      const rect = whEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const w = rect.width;
      const h = rect.height;
      const ratio = w / h;

      // Classify extreme & normal aspect ratios cleanly
      const isStrip = (h < 178) || (ratio >= 2.15 && w >= 320);
      const isNarrow = !isStrip && (w < 272);
      const isWide = !isStrip && !isNarrow && (w >= 415);

      const strip2x2 = isStrip && (w < 430);
      const narrowStack = isNarrow && (h >= 278);
      const narrowHeroCol = isNarrow && (w < 228) && (h >= 240);

      // Hide secondary lines/canvas when box is tiny so content NEVER overflows or clips
      const hideSub = (h < 156) || (isStrip && h < 146) || (isNarrow && h < 228) || (isNarrow && !narrowStack && h < 210);
      const hideCanvas = (w < 220 && h < 180) || (isStrip && w < 305) || (h < 126);
      const compactPad = (h < 190) || (w < 255);

      whEl.classList.toggle('wh-mode-strip', isStrip);
      whEl.classList.toggle('wh-strip-2x2', strip2x2);
      whEl.classList.toggle('wh-mode-wide', isWide);
      whEl.classList.toggle('wh-mode-narrow', isNarrow);
      whEl.classList.toggle('wh-narrow-stack', narrowStack);
      whEl.classList.toggle('wh-narrow-hero-col', narrowHeroCol);
      whEl.classList.toggle('wh-hide-sub', hideSub);
      whEl.classList.toggle('wh-hide-canvas', hideCanvas);
      whEl.classList.toggle('wh-compact-pad', compactPad);

      // Dynamic CSS variable scaling proportional to exact box width & height
      const pad = compactPad ? 7 : 10;
      const gap = compactPad ? 5 : 8;
      let tempSize, condSize, valSize, labelSize, subSize, canvasW, canvasH;

      if (isStrip) {
        const innerH = Math.max(56, h - 42);
        tempSize = clamp(Math.round(innerH * 0.42), 18, 36);
        condSize = clamp(Math.round(innerH * 0.16), 10, 13);
        valSize = clamp(Math.round(innerH * 0.21), 11, 16);
        labelSize = clamp(Math.round(innerH * 0.12), 8.5, 10);
        subSize = 9.5;
        canvasH = clamp(Math.round(innerH * 0.78), 38, 72);
        canvasW = clamp(Math.round(canvasH * 1.15), 42, 84);
      } else if (isNarrow) {
        tempSize = clamp(Math.round(Math.min(w * 0.135, h * 0.13)), 20, 32);
        condSize = clamp(Math.round(w * 0.052), 10, 12.5);
        valSize = clamp(Math.round(Math.min(w * 0.068, h * 0.065)), 11, 15);
        labelSize = 9;
        subSize = 9.5;
        canvasH = clamp(Math.round(Math.min(h * 0.22, w * 0.26)), 38, 64);
        canvasW = clamp(Math.round(canvasH * 1.12), 44, 72);
      } else {
        tempSize = clamp(Math.round(Math.min(w * 0.115, h * 0.165)), 24, 48);
        condSize = clamp(Math.round(Math.min(w * 0.042, h * 0.058)), 11, 15);
        valSize = clamp(Math.round(Math.min(w * 0.052, h * 0.07)), 12, 18);
        labelSize = clamp(Math.round(h * 0.042), 9, 11);
        subSize = clamp(Math.round(h * 0.042), 9.5, 11);
        canvasH = clamp(Math.round(h * 0.28), 46, 94);
        canvasW = clamp(Math.round(canvasH * 1.2), 56, 118);
      }

      whEl.style.setProperty('--wh-pad', `${pad}px`);
      whEl.style.setProperty('--wh-gap', `${gap}px`);
      whEl.style.setProperty('--wh-temp-size', `${tempSize}px`);
      whEl.style.setProperty('--wh-cond-size', `${condSize}px`);
      whEl.style.setProperty('--wh-val-size', `${valSize}px`);
      whEl.style.setProperty('--wh-label-size', `${labelSize}px`);
      whEl.style.setProperty('--wh-sub-size', `${subSize}px`);
      whEl.style.setProperty('--wh-canvas-w', `${canvasW}px`);
      whEl.style.setProperty('--wh-canvas-h', `${canvasH}px`);
    }

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => applyWeatherReflow());
      ro.observe(whEl);
    }

    let activeEdge = null;
    let activeHandleEl = null;
    let isMoving = false;
    let startX = 0, startY = 0, startW = 0, startH = 0, startLeft = 0, startTop = 0;

    function lockToTopLeftCoords() {
      const rect = whEl.getBoundingClientRect();
      const parentRect = whEl.parentElement.getBoundingClientRect();
      startW = rect.width;
      startH = rect.height;
      startLeft = rect.left - parentRect.left;
      startTop = rect.top - parentRect.top;

      whEl.style.right = 'auto';
      whEl.style.bottom = 'auto';
      whEl.style.left = `${Math.round(startLeft)}px`;
      whEl.style.top = `${Math.round(startTop)}px`;
      whEl.style.width = `${Math.round(startW)}px`;
      whEl.style.height = `${Math.round(startH)}px`;
    }

    whEl.querySelectorAll('.wh-edge').forEach((edgeEl) => {
      edgeEl.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        activeEdge = edgeEl.dataset.edge;
        activeHandleEl = edgeEl;
        startX = e.clientX;
        startY = e.clientY;
        lockToTopLeftCoords();

        const isVert = activeEdge === 'top' || activeEdge === 'bottom';
        edgeEl.classList.add(isVert ? 'active-v' : 'active-h');
        document.body.style.cursor = isVert ? 'ns-resize' : 'ew-resize';
      });
    });

    if (dragBar) {
      dragBar.addEventListener('mousedown', (e) => {
        if (e.target && e.target.closest('button')) return;
        e.preventDefault();
        e.stopPropagation();
        isMoving = true;
        startX = e.clientX;
        startY = e.clientY;
        lockToTopLeftCoords();
        document.body.style.cursor = 'move';
      });
    }

    window.addEventListener('mousemove', (e) => {
      if (!activeEdge && !isMoving) return;
      const parentRect = whEl.parentElement.getBoundingClientRect();
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const minW = 196, maxW = Math.min(720, parentRect.width - 16);
      const minH = 112, maxH = Math.min(540, parentRect.height - 54);

      if (isMoving) {
        const nextLeft = clamp(startLeft + dx, 8, Math.max(8, parentRect.width - startW - 8));
        const nextTop = clamp(startTop + dy, 8, Math.max(8, parentRect.height - startH - 38));
        whEl.style.left = `${Math.round(nextLeft)}px`;
        whEl.style.top = `${Math.round(nextTop)}px`;
        return;
      }

      let nextW = startW;
      let nextH = startH;
      let nextLeft = startLeft;
      let nextTop = startTop;

      if (activeEdge === 'right') {
        const availW = parentRect.width - startLeft - 8;
        nextW = clamp(startW + dx, minW, Math.min(maxW, availW));
      } else if (activeEdge === 'left') {
        const maxExpandLeft = startLeft + startW - 8;
        const clampedW = clamp(startW - dx, minW, Math.min(maxW, maxExpandLeft));
        nextLeft = startLeft + (startW - clampedW);
        nextW = clampedW;
      } else if (activeEdge === 'bottom') {
        const availH = parentRect.height - startTop - 38;
        nextH = clamp(startH + dy, minH, Math.min(maxH, availH));
      } else if (activeEdge === 'top') {
        const maxExpandTop = startTop + startH - 8;
        const clampedH = clamp(startH - dy, minH, Math.min(maxH, maxExpandTop));
        nextTop = startTop + (startH - clampedH);
        nextH = clampedH;
      }

      whEl.style.left = `${Math.round(nextLeft)}px`;
      whEl.style.top = `${Math.round(nextTop)}px`;
      whEl.style.width = `${Math.round(nextW)}px`;
      whEl.style.height = `${Math.round(nextH)}px`;
      applyWeatherReflow();
    });

    window.addEventListener('mouseup', () => {
      if (!activeEdge && !isMoving) return;
      if (activeHandleEl) activeHandleEl.classList.remove('active-v', 'active-h');
      activeEdge = null;
      activeHandleEl = null;
      isMoving = false;
      document.body.style.cursor = '';
      applyWeatherReflow();
    });

    applyWeatherReflow();
  })();

  // =========================================================
  // Boot (Restore Persistent Bases from OS userData + localStorage)
  // =========================================================
  async function bootApp() {
    connectP2PQuake();
    loadOfficialQuakeHistory();

    // Sync with OS userData/geo-sentinel-bases.json if available
    if (api && typeof api.loadBases === 'function') {
      try {
        const res = await api.loadBases();
        if (res && res.ok && res.data && Array.isArray(res.data.bases)) {
          const fromDisk = normalizeBasesList(res.data.bases);
          const diskHasSaved = fromDisk && fromDisk.some((b) => b.data);
          const localHasSaved = state.bases.some((b) => b.data);
          if (fromDisk && (diskHasSaved || !localHasSaved)) {
            state.bases = fromDisk;
            const diskIdx = Number(res.data.activeBaseIdx);
            if (!Number.isNaN(diskIdx) && diskIdx >= 0 && diskIdx < state.bases.length) {
              state.activeBaseIdx = diskIdx;
            }
            const payloadStr = JSON.stringify(state.bases);
            localStorage.setItem('geo_sentinel_bases_v25', payloadStr);
            localStorage.setItem('geo_sentinel_active_base_v25', String(state.activeBaseIdx));
            renderBaseSlots();
          } else if (localHasSaved && !diskHasSaved) {
            persistBases();
          }
        }
      } catch (_) {}
    }

    // Auto-restore active registered base (or first saved base) on startup
    let bootBase = state.bases[state.activeBaseIdx] && state.bases[state.activeBaseIdx].data;
    if (!bootBase) {
      const firstIdx = state.bases.findIndex((b) => b && b.data);
      if (firstIdx !== -1) {
        state.activeBaseIdx = firstIdx;
        renderBaseSlots();
        bootBase = state.bases[firstIdx].data;
      }
    }
    if (bootBase) {
      $('address-input').value = bootBase.address;
      const dur = startBaseFlightFx(36.2, 137.5, bootBase.lat, bootBase.lng, bootBase.address, null);
      scanLocation(bootBase.lat, bootBase.lng, bootBase.address, false, { flyDuration: dur });
    }
  }

  bootApp();
})();
