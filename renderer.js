// GEO-SENTINEL v3.4.2 Renderer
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
    tsunamiTimeBudgetMin: Number(localStorage.getItem('geo_sentinel_evac_budget_v29') || 10),
    tsunamiIsochroneRing: null,
    tsunamiPeak: null,
    tsunamiCandidates: [],
    activeTsunamiCandIdx: 0,
    autoRoadMapEnabled: localStorage.getItem('geo_sentinel_auto_roadmap_v28') !== 'false',
    autoRoadMapActivated: false,
    lastValhallaReqAt: 0,
    aiConfig: (() => {
      try {
        const raw = localStorage.getItem('geo_sentinel_ai_cfg_v29');
        if (raw) {
          const parsed = JSON.parse(raw);
          const prov = ['ollama', 'builtin', 'gemini'].includes(parsed.provider) ? parsed.provider : 'ollama';
          return {
            provider: prov,
            geminiKey: String(parsed.geminiKey || ''),
            geminiModel: String(parsed.geminiModel || 'gemini-3.8-flash'),
            geminiCustomModel: String(parsed.geminiCustomModel || ''),
            ollamaUrl: String(parsed.ollamaUrl || 'http://127.0.0.1:11434'),
            ollamaModel: String(parsed.ollamaModel || 'gemma4:26b'),
            ollamaCustomModel: String(parsed.ollamaCustomModel || ''),
            autoFallbackBuiltin: parsed.autoFallbackBuiltin !== false,
            includeAerial: parsed.includeAerial !== false
          };
        }
      } catch (_) {}
      // Default to FREE local Ollama (with seamless built-in free fallback!)
      return {
        provider: 'ollama',
        geminiKey: '',
        geminiModel: 'gemini-3.8-flash',
        geminiCustomModel: '',
        ollamaUrl: 'http://127.0.0.1:11434',
        ollamaModel: 'gemma4:26b',
        ollamaCustomModel: '',
        autoFallbackBuiltin: true,
        includeAerial: true
      };
    })(),
    simTsunamiHeight: 10,
    simTsunamiGrade: '大津波警報級',
    activeTsunami: null,
    tsunamiRunToken: 0,
    tsunamiViewportToken: 0,
    tsunamiViewportTimer: null,
    tsunamiHdMode: localStorage.getItem('geo_sentinel_ts_hd_v33') || 'standard',
    tsunamiLinkedDem: false,
    tsunamiAlphaPercent: Number(localStorage.getItem('geo_sentinel_ts_alpha_v33') || 64),
    basesCompareCache: null,
    lastGeoAccuracyM: null,
    // Configurable P2P Seismic Auto-Alert Threshold (Shindo 3~7: 30,40,45,50,55,60,70)
    quakeAlertMinScale: (() => {
      const v = Number(localStorage.getItem('geo_sentinel_quake_min_scale_v27'));
      return [30, 40, 45, 50, 55, 60, 70].includes(v) ? v : 30;
    })(),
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
    dragStartTime: 0,
    pinCalloutCollapsed: false,
    pinCalloutLastDomAt: 0,
    pinCalloutLastKey: ''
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
    const clamped = Math.min(24, Math.max(11, Number(px) || 16));
    state.fontSize = clamped;
    document.documentElement.style.setProperty('--base-font', `${clamped}px`);
    if ($('font-size-val')) $('font-size-val').textContent = `${clamped}px`;
    if ($('font-size-slider')) $('font-size-slider').value = clamped;
    if ($('font-size-quick-slider')) $('font-size-quick-slider').value = clamped;
    if ($('btn-font-quick-reset')) $('btn-font-quick-reset').textContent = `${clamped}px`;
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

  function tileEdgeToLatLng(txFloat, tyFloat, z) {
    const n = Math.pow(2, z);
    const lng = (txFloat / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tyFloat / n))));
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

  function decodeDemTile(z, x, y, skipGlobalFallback = false) {
    const key = `${z}/${x}/${y}${skipGlobalFallback ? '/jp' : ''}`;
    if (demElevationCache.has(key)) return Promise.resolve(demElevationCache.get(key));
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(tid);
        resolve(val);
      };
      const tid = setTimeout(() => done(null), 6500);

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
            done(elevArr);
          } catch (_) { done(null); }
        };
        img.onerror = () => {
          if (fallbackUrl && !settled) loadUrl(fallbackUrl, null);
          else done(null);
        };
        img.src = url;
      };
      const primary = `https://cyberjapandata.gsi.go.jp/xyz/dem_png/${z}/${x}/${y}.png`;
      const fallback = (!skipGlobalFallback && z <= 8) ? `https://cyberjapandata.gsi.go.jp/xyz/demgm_png/${z}/${x}/${y}.png` : null;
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
  // Time-Budget High-Ground Routing (5/10/15/30 min) + Valhalla Road/Track + DEM A* (v2.9)
  // =========================================================
  const tsunamiGroup = L.layerGroup().addTo(map);

  const SURFACE_META = {
    paved:   { label: '舗装路',       color: '#00f0ff', mult: 1.00, dashed: false },
    track:   { label: '林道・山道',   color: '#ff9900', mult: 0.60, dashed: false },
    steps:   { label: '階段',         color: '#ffe600', mult: 0.55, dashed: false },
    offroad: { label: '地形登坂A*',   color: '#ff33cc', mult: 0.30, dashed: true  }
  };

  function sleepMs(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function decodePolyline6(str, precision = 6) {
    const coords = [];
    let index = 0;
    let lat = 0;
    let lng = 0;
    const factor = Math.pow(10, precision);
    while (index < str.length) {
      let shift = 0;
      let result = 0;
      let byte;
      do {
        byte = str.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < str.length);
      const dlat = (result & 1) ? ~(result >> 1) : (result >> 1);
      lat += dlat;

      shift = 0;
      result = 0;
      do {
        byte = str.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < str.length);
      const dlng = (result & 1) ? ~(result >> 1) : (result >> 1);
      lng += dlng;

      coords.push([lat / factor, lng / factor]);
    }
    return coords;
  }

  async function valhallaPostJson(endpointPath, bodyObj, timeout = 9500) {
    const now = Date.now();
    const waitMs = Math.max(0, 1100 - (now - state.lastValhallaReqAt));
    if (waitMs > 0) await sleepMs(waitMs);
    state.lastValhallaReqAt = Date.now();
    return api.fetchJson({
      url: `https://valhalla1.openstreetmap.de${endpointPath}`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyObj),
      timeout
    });
  }

  // Fetch exact pedestrian road+forest-track reachable area polygon for 5/10/15/30 min
  async function fetchValhallaIsochrone(lat, lng, minutes) {
    try {
      const res = await valhallaPostJson('/isochrone', {
        locations: [{ lat: Number(lat.toFixed(6)), lon: Number(lng.toFixed(6)) }],
        costing: 'pedestrian',
        costing_options: {
          pedestrian: {
            walking_speed: 4.0,
            use_tracks: 0.85,
            use_hills: 0.65,
            max_hiking_difficulty: 3
          }
        },
        contours: [{ time: Number(minutes) }],
        polygons: true,
        denoise: 0.3,
        generalize: 15
      }, 8000);
      if (res.ok && res.data && Array.isArray(res.data.features) && res.data.features[0]) {
        const geom = res.data.features[0].geometry;
        if (geom && geom.type === 'Polygon' && Array.isArray(geom.coordinates[0])) {
          return geom.coordinates[0].map(([lo, la]) => [la, lo]);
        }
        if (geom && geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates[0]?.[0])) {
          return geom.coordinates[0][0].map(([lo, la]) => [la, lo]);
        }
      }
    } catch (_) {}
    return null;
  }

  function pointInPolygon(lat, lng, ring) {
    if (!Array.isArray(ring) || ring.length < 3) return true;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const yi = ring[i][0], xi = ring[i][1];
      const yj = ring[j][0], xj = ring[j][1];
      const intersect = ((yi > lat) !== (yj > lat)) &&
        (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function classifyValhallaEdge(edge) {
    if (!edge) return 'paved';
    const use = String(edge.use || '').toLowerCase();
    const surf = String(edge.surface || '').toLowerCase();
    const sac = Number(edge.sac_scale || 0);

    if (use === 'steps' || use === 'stairs') return 'steps';
    const unpavedSurfaces = new Set([
      'compacted', 'dirt', 'gravel', 'path', 'impassable', 'unpaved',
      'earth', 'ground', 'grass', 'mud', 'sand', 'woodchips', 'pebblestone', 'rock'
    ]);
    if (use === 'track' || use === 'trail' || use === 'bridleway' || sac > 0 || unpavedSurfaces.has(surf)) {
      return 'track';
    }
    if (use === 'path' || use === 'mountain_bike') return 'track';
    return 'paved';
  }

  function classifyManeuverBaseline(maneuver) {
    if (!maneuver) return 'paved';
    const instr = String(maneuver.instruction || '').toLowerCase();
    const names = Array.isArray(maneuver.street_names) ? maneuver.street_names.join(' ') : '';
    if (instr.includes('階段') || instr.includes('steps') || instr.includes('stairs')) return 'steps';
    if (names.includes('林道') || names.includes('登山') || names.includes('遊歩道') || instr.includes('林道') || instr.includes('track') || instr.includes('trail')) {
      return 'track';
    }
    return 'paved';
  }

  async function enrichValhallaSurfaceTypes(encodedShape, coordsCount, baselineTypes) {
    const segTypes = [...baselineTypes];
    try {
      const tr = await valhallaPostJson('/trace_attributes', {
        encoded_polyline: encodedShape,
        costing: 'pedestrian',
        shape_match: 'edge_walk',
        filters: {
          attributes: [
            'edge.surface',
            'edge.use',
            'edge.road_class',
            'edge.sac_scale',
            'edge.begin_shape_index',
            'edge.end_shape_index',
            'edge.names'
          ],
          action: 'include'
        }
      }, 9000);

      if (tr.ok && tr.data && Array.isArray(tr.data.edges) && tr.data.edges.length) {
        for (const edge of tr.data.edges) {
          const sType = classifyValhallaEdge(edge);
          const bIdx = Math.max(0, Number(edge.begin_shape_index ?? 0));
          const eIdx = Math.min(coordsCount - 1, Number(edge.end_shape_index ?? (coordsCount - 1)));
          for (let i = bIdx; i < eIdx && i < segTypes.length; i++) {
            segTypes[i] = sType;
          }
        }
        return { segTypes, hasExactSurface: true };
      }
    } catch (_) {}
    return { segTypes, hasExactSurface: false };
  }

  async function fetchValhallaRoadAndTrackRoute(fromLat, fromLng, toLat, toLng, withExactSurface = false) {
    const reqBody = {
      locations: [
        { lat: Number(fromLat.toFixed(6)), lon: Number(fromLng.toFixed(6)), radius: 45 },
        { lat: Number(toLat.toFixed(6)), lon: Number(toLng.toFixed(6)), radius: 140 }
      ],
      costing: 'pedestrian',
      costing_options: {
        pedestrian: {
          walking_speed: 4.0,
          use_tracks: 0.85,
          use_hills: 0.65,
          max_hiking_difficulty: 3,
          step_penalty: 15
        }
      },
      units: 'kilometers',
      language: 'ja-JP',
      directions_options: { units: 'kilometers', language: 'ja-JP' }
    };

    const res = await valhallaPostJson('/route', reqBody, 9500);
    if (res.ok && res.data && res.data.trip && Array.isArray(res.data.trip.legs) && res.data.trip.legs[0]) {
      const leg = res.data.trip.legs[0];
      if (leg.shape) {
        const coords = decodePolyline6(leg.shape, 6);
        if (coords.length >= 2) {
          const segTypes = new Array(coords.length - 1).fill('paved');
          if (Array.isArray(leg.maneuvers)) {
            for (const m of leg.maneuvers) {
              const st = classifyManeuverBaseline(m);
              const bIdx = Math.max(0, Number(m.begin_shape_index ?? 0));
              const eIdx = Math.min(coords.length - 1, Number(m.end_shape_index ?? (coords.length - 1)));
              for (let i = bIdx; i < eIdx && i < segTypes.length; i++) {
                segTypes[i] = st;
              }
            }
          }

          let finalSegTypes = segTypes;
          let hasExactSurface = false;
          if (withExactSurface) {
            const enriched = await enrichValhallaSurfaceTypes(leg.shape, coords.length, segTypes);
            finalSegTypes = enriched.segTypes;
            hasExactSurface = enriched.hasExactSurface;
          }

          return {
            engine: 'valhalla',
            isRoadRoute: true,
            encodedShape: leg.shape,
            coords,
            segTypes: finalSegTypes,
            hasExactSurface,
            snappedEnd: coords[coords.length - 1]
          };
        }
      }
    }

    const osrmUrl = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${fromLng.toFixed(6)},${fromLat.toFixed(6)};${toLng.toFixed(6)},${toLat.toFixed(6)}?overview=full&geometries=geojson&steps=true`;
    const osrmRes = await api.fetchJson({ url: osrmUrl, timeout: 7500 });
    if (osrmRes.ok && osrmRes.data && osrmRes.data.code === 'Ok' && Array.isArray(osrmRes.data.routes) && osrmRes.data.routes[0]) {
      const rt = osrmRes.data.routes[0];
      if (rt.geometry && Array.isArray(rt.geometry.coordinates) && rt.geometry.coordinates.length >= 2) {
        const coords = rt.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        const segTypes = new Array(coords.length - 1).fill('paved');
        return {
          engine: 'osrm',
          isRoadRoute: true,
          encodedShape: null,
          coords,
          segTypes,
          hasExactSurface: false,
          snappedEnd: coords[coords.length - 1]
        };
      }
    }

    return null;
  }

  function calcEvacSpeedKmh(slope, surfaceType = 'paved') {
    const clampedSlope = Math.max(-0.65, Math.min(0.65, slope));
    const baseKmh = 4.8 * Math.exp(-3.5 * Math.abs(clampedSlope + 0.05));
    const mult = (SURFACE_META[surfaceType] && SURFACE_META[surfaceType].mult) ? SURFACE_META[surfaceType].mult : 1.0;
    return Math.max(0.45, baseKmh * mult);
  }

  class MinHeap {
    constructor() { this.arr = []; }
    push(node) {
      this.arr.push(node);
      let i = this.arr.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (this.arr[p].f <= this.arr[i].f) break;
        [this.arr[p], this.arr[i]] = [this.arr[i], this.arr[p]];
        i = p;
      }
    }
    pop() {
      if (!this.arr.length) return null;
      const top = this.arr[0];
      const last = this.arr.pop();
      if (this.arr.length) {
        this.arr[0] = last;
        let i = 0;
        const n = this.arr.length;
        while (true) {
          let s = i;
          const l = (i << 1) + 1;
          const r = l + 1;
          if (l < n && this.arr[l].f < this.arr[s].f) s = l;
          if (r < n && this.arr[r].f < this.arr[s].f) s = r;
          if (s === i) break;
          [this.arr[i], this.arr[s]] = [this.arr[s], this.arr[i]];
          i = s;
        }
      }
      return top;
    }
    get size() { return this.arr.length; }
  }

  async function findDemTerrainAscentPath(startLat, startLng, goalLat, goalLng) {
    const z = 14;
    const stepPx = 3;
    const tS = lngLatToTile(startLng, startLat, z);
    const tG = lngLatToTile(goalLng, goalLat, z);

    const gxs = tS.x * 256 + Math.floor(tS.fx * 256);
    const gys = tS.y * 256 + Math.floor(tS.fy * 256);
    const gxg = tG.x * 256 + Math.floor(tG.fx * 256);
    const gyg = tG.y * 256 + Math.floor(tG.fy * 256);

    const padPx = 40;
    const minGx = Math.min(gxs, gxg) - padPx;
    const maxGx = Math.max(gxs, gxg) + padPx;
    const minGy = Math.min(gys, gyg) - padPx;
    const maxGy = Math.max(gys, gyg) + padPx;

    const minTx = Math.floor(minGx / 256);
    const maxTx = Math.floor(maxGx / 256);
    const minTy = Math.floor(minGy / 256);
    const maxTy = Math.floor(maxGy / 256);

    if ((maxTx - minTx + 1) * (maxTy - minTy + 1) > 16) {
      return [[startLat, startLng], [goalLat, goalLng]];
    }

    const tileMap = new Map();
    const tasks = [];
    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        tasks.push(decodeDemTile(z, tx, ty).then((arr) => {
          if (arr) tileMap.set(`${tx}/${ty}`, arr);
        }));
      }
    }
    await Promise.all(tasks);

    const getElevAtGlobalPx = (gx, gy) => {
      const tx = Math.floor(gx / 256);
      const ty = Math.floor(gy / 256);
      const arr = tileMap.get(`${tx}/${ty}`);
      if (!arr) return NaN;
      const px = ((gx % 256) + 256) % 256;
      const py = ((gy % 256) + 256) % 256;
      return arr[py * 256 + px];
    };

    const cols = Math.floor((maxGx - minGx) / stepPx) + 1;
    const rows = Math.floor((maxGy - minGy) / stepPx) + 1;
    if (cols * rows > 16000 || cols < 2 || rows < 2) {
      return [[startLat, startLng], [goalLat, goalLng]];
    }

    const sc = Math.max(0, Math.min(cols - 1, Math.round((gxs - minGx) / stepPx)));
    const sr = Math.max(0, Math.min(rows - 1, Math.round((gys - minGy) / stepPx)));
    const gc = Math.max(0, Math.min(cols - 1, Math.round((gxg - minGx) / stepPx)));
    const gr = Math.max(0, Math.min(rows - 1, Math.round((gyg - minGy) / stepPx)));

    const cellM = (156543.03392 * Math.cos((startLat * Math.PI) / 180) / Math.pow(2, z)) * stepPx;
    const maxOffroadMs = (calcEvacSpeedKmh(-0.05, 'offroad') * 1000) / 3600;

    const total = cols * rows;
    const elevGrid = new Float32Array(total);
    for (let r = 0; r < rows; r++) {
      const gy = minGy + r * stepPx;
      for (let c = 0; c < cols; c++) {
        const gx = minGx + c * stepPx;
        elevGrid[r * cols + c] = getElevAtGlobalPx(gx, gy);
      }
    }

    const gCost = new Float32Array(total);
    gCost.fill(Infinity);
    const parent = new Int32Array(total);
    parent.fill(-1);
    const closed = new Uint8Array(total);

    const startId = sr * cols + sc;
    const goalId = gr * cols + gc;
    gCost[startId] = 0;

    const heap = new MinHeap();
    const hEst = (c, r) => (Math.hypot(gc - c, gr - r) * cellM) / maxOffroadMs;
    heap.push({ id: startId, f: hEst(sc, sr) });

    const dirs = [
      [-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1],
      [-1, -1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [1, 1, Math.SQRT2]
    ];

    let bestId = startId;
    let bestGoalDist = Math.hypot(gc - sc, gr - sr);
    let expanded = 0;
    const maxExpand = 11000;

    while (heap.size > 0 && expanded < maxExpand) {
      const cur = heap.pop();
      const cid = cur.id;
      if (closed[cid]) continue;
      closed[cid] = 1;
      expanded++;

      const cc = cid % cols;
      const cr = Math.floor(cid / cols);
      const dGoal = Math.hypot(gc - cc, gr - cr);
      if (dGoal < bestGoalDist) {
        bestGoalDist = dGoal;
        bestId = cid;
      }
      if (cid === goalId) {
        bestId = goalId;
        break;
      }

      const h1 = elevGrid[cid];
      for (const [dc, dr, dMul] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nid = nr * cols + nc;
        if (closed[nid]) continue;

        const h2 = elevGrid[nid];
        if (Number.isNaN(h2) && nid !== goalId) continue;

        const dxM = cellM * dMul;
        let slope = 0;
        if (!Number.isNaN(h1) && !Number.isNaN(h2)) {
          slope = (h2 - h1) / dxM;
        }
        const absS = Math.abs(slope);
        let cliffPenalty = 1.0;
        if (absS > 0.85) cliffPenalty = 24.0;
        else if (absS > 0.60) cliffPenalty = 7.5;
        else if (absS > 0.42) cliffPenalty = 2.2;

        const speedMs = (calcEvacSpeedKmh(slope, 'offroad') * 1000) / 3600;
        const stepSec = (dxM / speedMs) * cliffPenalty;
        const nextG = gCost[cid] + stepSec;
        if (nextG < gCost[nid]) {
          gCost[nid] = nextG;
          parent[nid] = cid;
          heap.push({ id: nid, f: nextG + hEst(nc, nr) });
        }
      }
    }

    const rev = [];
    let curr = bestId;
    while (curr !== -1) {
      const c = curr % cols;
      const r = Math.floor(curr / cols);
      const gx = minGx + c * stepPx;
      const gy = minGy + r * stepPx;
      const tx = Math.floor(gx / 256);
      const ty = Math.floor(gy / 256);
      const px = ((gx % 256) + 256) % 256;
      const py = ((gy % 256) + 256) % 256;
      const ll = tilePixelToLatLng(tx, ty, px, py, z);
      rev.push([ll.lat, ll.lng]);
      curr = parent[curr];
    }
    rev.reverse();

    if (rev.length < 2) {
      return [[startLat, startLng], [goalLat, goalLng]];
    }
    rev[0] = [startLat, startLng];
    if (bestId === goalId) rev[rev.length - 1] = [goalLat, goalLng];
    return rev;
  }

  function densifyTypedSegments(typedSegments, maxStepM = 12) {
    const outCoords = [];
    const outTypes = [];
    for (const seg of typedSegments) {
      if (!seg || !Array.isArray(seg.coords) || seg.coords.length < 2) continue;
      for (let i = 1; i < seg.coords.length; i++) {
        const [lat1, lng1] = seg.coords[i - 1];
        const [lat2, lng2] = seg.coords[i];
        const segM = calcDistanceKm(lat1, lng1, lat2, lng2) * 1000;
        if (outCoords.length === 0) outCoords.push([lat1, lng1]);
        const steps = Math.max(1, Math.min(60, Math.ceil(segM / maxStepM)));
        for (let s = 1; s <= steps; s++) {
          const f = s / steps;
          outCoords.push([lat1 + (lat2 - lat1) * f, lng1 + (lng2 - lng1) * f]);
          outTypes.push(seg.type);
        }
      }
    }
    return { coords: outCoords, segTypes: outTypes };
  }

  function buildTypedSegments(coords, segTypes) {
    const grouped = [];
    if (!Array.isArray(coords) || coords.length < 2) return grouped;
    let curType = segTypes[0] || 'paved';
    let curCoords = [coords[0]];
    for (let i = 1; i < coords.length; i++) {
      const t = segTypes[i - 1] || curType;
      if (t !== curType) {
        grouped.push({ type: curType, coords: curCoords });
        curType = t;
        curCoords = [coords[i - 1], coords[i]];
      } else {
        curCoords.push(coords[i]);
      }
    }
    if (curCoords.length >= 2) grouped.push({ type: curType, coords: curCoords });
    return grouped;
  }

  async function sampleDemElevationsAlongRoute(coords, z = 14) {
    const uniqueTiles = new Map();
    const lookups = coords.map(([lat, lng]) => {
      const t = lngLatToTile(lng, lat, z);
      const key = `${z}/${t.x}/${t.y}`;
      if (!uniqueTiles.has(key)) uniqueTiles.set(key, { x: t.x, y: t.y });
      const px = Math.min(255, Math.max(0, Math.floor(t.fx * 256)));
      const py = Math.min(255, Math.max(0, Math.floor(t.fy * 256)));
      return { key, idx: py * 256 + px };
    });

    const tileData = new Map();
    await Promise.all(Array.from(uniqueTiles.entries()).map(async ([key, { x, y }]) => {
      const arr = await decodeDemTile(z, x, y);
      if (arr) tileData.set(key, arr);
    }));

    const raw = lookups.map(({ key, idx }) => {
      const arr = tileData.get(key);
      if (!arr) return NaN;
      const h = arr[idx];
      return Number.isNaN(h) ? NaN : h;
    });

    let lastValid = NaN;
    for (let i = 0; i < raw.length; i++) {
      if (!Number.isNaN(raw[i])) lastValid = raw[i];
      else if (!Number.isNaN(lastValid)) raw[i] = lastValid;
    }
    let nextValid = NaN;
    for (let i = raw.length - 1; i >= 0; i--) {
      if (!Number.isNaN(raw[i])) nextValid = raw[i];
      else if (!Number.isNaN(nextValid)) raw[i] = nextValid;
    }
    return raw;
  }

  function formatEvacDuration(sec) {
    const s = Math.max(10, Math.round(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m === 0) return `約${r}秒`;
    if (r === 0 || m >= 10) return `約${Math.round(s / 60)}分`;
    return `${m}分${String(r).padStart(2, '0')}秒`;
  }

  function getTimeTierBadge(sec) {
    const mins = sec / 60;
    if (mins <= 5.2) return '✓ 5分圏内';
    if (mins <= 10.3) return '✓ 10分圏内';
    if (mins <= 15.4) return '✓ 15分圏内';
    if (mins <= 30.5) return '✓ 30分圏内';
    return '⚠ 30分超（要早期避難）';
  }

  // Strictly enforces time budget (e.g. 5/10/15/30 min) by finding the highest elevation reachable ON THE ROUTE within maxBudgetSec!
  async function analyzeMultimodalRoute(
    fromLat, fromLng, toLat, toLng, roadObj,
    fallbackStartElev = null, fallbackEndElev = null,
    allowOffroadTail = true, maxBudgetSec = null
  ) {
    let typedSegments = [];
    let isRoadRoute = false;
    let hasOffroadTail = false;
    let engine = 'dem-astar';

    if (roadObj && Array.isArray(roadObj.coords) && roadObj.coords.length >= 2) {
      isRoadRoute = true;
      engine = roadObj.engine || 'valhalla';
      typedSegments = buildTypedSegments(roadObj.coords, roadObj.segTypes || []);
      const roadEnd = roadObj.coords[roadObj.coords.length - 1];
      const gapM = calcDistanceKm(roadEnd[0], roadEnd[1], toLat, toLng) * 1000;

      if (allowOffroadTail && gapM > 45 && gapM <= 1100) {
        const ascentPath = await findDemTerrainAscentPath(roadEnd[0], roadEnd[1], toLat, toLng);
        if (ascentPath && ascentPath.length >= 2) {
          typedSegments.push({ type: 'offroad', coords: ascentPath });
          hasOffroadTail = true;
        }
      }
    } else {
      const ascentPath = await findDemTerrainAscentPath(fromLat, fromLng, toLat, toLng);
      typedSegments.push({ type: 'offroad', coords: ascentPath });
      hasOffroadTail = true;
    }

    const dense = densifyTypedSegments(typedSegments, 12);
    const elevs = await sampleDemElevationsAlongRoute(dense.coords, 14);

    // Precompute cumulative distance & slope×surface time for every dense point
    const cumSec = new Float64Array(dense.coords.length);
    const cumDist = new Float64Array(dense.coords.length);
    const stepSecs = new Float64Array(dense.coords.length);
    const stepDists = new Float64Array(dense.coords.length);
    const stepSlopes = new Float64Array(dense.coords.length);

    for (let i = 1; i < dense.coords.length; i++) {
      const [lat1, lng1] = dense.coords[i - 1];
      const [lat2, lng2] = dense.coords[i];
      const dxM = calcDistanceKm(lat1, lng1, lat2, lng2) * 1000;
      const sType = dense.segTypes[i - 1] || 'paved';
      const h1 = elevs[i - 1];
      const h2 = elevs[i];
      let slope = 0;
      if (dxM >= 0.2 && !Number.isNaN(h1) && !Number.isNaN(h2)) {
        slope = Math.max(-0.65, Math.min(0.65, (h2 - h1) / dxM));
      }
      const speedKmh = calcEvacSpeedKmh(slope, sType);
      const segSec = dxM >= 0.2 ? ((dxM / 1000) / speedKmh) * 3600 : 0;
      stepSecs[i] = segSec;
      stepDists[i] = dxM;
      stepSlopes[i] = slope;
      cumSec[i] = cumSec[i - 1] + segSec;
      cumDist[i] = cumDist[i - 1] + dxM;
    }

    // Time-budget truncation: if total time exceeds maxBudgetSec, stop at the highest-elevation reachable point <= maxBudgetSec!
    let endIdx = dense.coords.length - 1;
    let trimmedToBudget = false;
    if (typeof maxBudgetSec === 'number' && maxBudgetSec > 0 && cumSec[endIdx] > maxBudgetSec) {
      trimmedToBudget = true;
      let maxReachIdx = 1;
      for (let i = 1; i < dense.coords.length; i++) {
        if (cumSec[i] <= maxBudgetSec) maxReachIdx = i;
        else break;
      }
      // Among reachable points within the budget, pick the highest elevation (avoiding dipping back down at the end)
      let bestReachIdx = maxReachIdx;
      let bestReachElev = !Number.isNaN(elevs[maxReachIdx]) ? elevs[maxReachIdx] : -9999;
      const minIdx = Math.max(1, Math.floor(maxReachIdx * 0.25));
      for (let i = minIdx; i <= maxReachIdx; i++) {
        const h = elevs[i];
        if (!Number.isNaN(h) && h > bestReachElev + 0.8) {
          bestReachElev = h;
          bestReachIdx = i;
        }
      }
      endIdx = Math.max(1, bestReachIdx);
    }

    // Slice dense arrays & rebuild clean typedSegments up to endIdx
    const usedCoords = dense.coords.slice(0, endIdx + 1);
    const usedTypes = dense.segTypes.slice(0, endIdx);
    const usedElevs = elevs.slice(0, endIdx + 1);
    const finalTypedSegments = buildTypedSegments(usedCoords, usedTypes);
    const finalHasOffroad = finalTypedSegments.some((s) => s.type === 'offroad');

    const breakdown = {
      paved:   { distM: 0, sec: 0 },
      track:   { distM: 0, sec: 0 },
      steps:   { distM: 0, sec: 0 },
      offroad: { distM: 0, sec: 0 }
    };

    let totalDistM = 0;
    let elevGainM = 0;
    let elevLossM = 0;
    let maxGradePct = 0;
    let totalSec = 0;

    for (let i = 1; i <= endIdx; i++) {
      const dxM = stepDists[i];
      if (dxM < 0.2) continue;
      const sType = usedTypes[i - 1] || 'paved';
      const h1 = usedElevs[i - 1];
      const h2 = usedElevs[i];
      if (!Number.isNaN(h1) && !Number.isNaN(h2)) {
        const dh = h2 - h1;
        if (dh > 0.12) elevGainM += dh;
        else if (dh < -0.12) elevLossM += Math.abs(dh);
        if (dxM >= 6 && stepSlopes[i] > 0) {
          const pct = stepSlopes[i] * 100;
          if (pct > maxGradePct) maxGradePct = pct;
        }
      }
      totalDistM += dxM;
      totalSec += stepSecs[i];
      const bucket = breakdown[sType] || breakdown.paved;
      bucket.distM += dxM;
      bucket.sec += stepSecs[i];
    }

    Object.values(breakdown).forEach((b) => {
      b.distM = Math.round(b.distM);
      b.sec = Math.round(b.sec);
      b.min = b.distM > 0 ? Math.max(1, Math.round(b.sec / 60)) : 0;
      b.avgKmh = b.sec > 0 ? Number(((b.distM / 1000) / (b.sec / 3600)).toFixed(1)) : 0;
    });

    const startElev = !Number.isNaN(usedElevs[0]) ? Number(usedElevs[0].toFixed(1)) : fallbackStartElev;
    const endElev = !Number.isNaN(usedElevs[usedElevs.length - 1]) ? Number(usedElevs[usedElevs.length - 1].toFixed(1)) : fallbackEndElev;
    const finalPt = usedCoords[usedCoords.length - 1];
    const finalLat = finalPt[0];
    const finalLng = finalPt[1];
    const straightDistM = Math.round(calcDistanceKm(fromLat, fromLng, finalLat, finalLng) * 1000);
    const roundedDistM = Math.max(straightDistM, Math.round(totalDistM));

    const flatSec = ((roundedDistM / 1000) / 4.0) * 3600;
    const estMin = Math.max(1, Math.round(totalSec / 60));
    const flatMin = Math.max(1, Math.round(flatSec / 60));
    const avgKmh = totalSec > 0 ? Number(((roundedDistM / 1000) / (totalSec / 3600)).toFixed(1)) : 4.0;
    const deltaAlt = (startElev !== null && endElev !== null) ? Number((endElev - startElev).toFixed(1)) : null;

    const profile = [];
    const stepIdx = Math.max(1, Math.floor(usedElevs.length / 44));
    for (let i = 0; i < usedElevs.length; i += stepIdx) {
      if (!Number.isNaN(usedElevs[i])) {
        profile.push({ h: usedElevs[i], type: usedTypes[Math.min(i, usedTypes.length - 1)] || 'paved' });
      }
    }
    if (!Number.isNaN(usedElevs[usedElevs.length - 1])) {
      profile.push({ h: usedElevs[usedElevs.length - 1], type: usedTypes[usedTypes.length - 1] || 'paved' });
    }

    // Score strictly prioritizes altitude actually gained within the time budget + road reliability
    const gainScore = deltaAlt !== null ? deltaAlt : 0;
    const offroadPenalty = breakdown.offroad.distM > 0 ? Math.min(20, breakdown.offroad.distM / 22) : 0;
    const efficiencyScore = (gainScore * 1.45) + (gainScore > 0 ? (gainScore / Math.max(1, totalSec / 60)) * 2.5 : 0) + (isRoadRoute ? 10 : -18) - offroadPenalty;

    return {
      lat: finalLat,
      lng: finalLng,
      requestedLat: toLat,
      requestedLng: toLng,
      engine,
      encodedShape: roadObj ? roadObj.encodedShape : null,
      hasExactSurface: Boolean(roadObj && roadObj.hasExactSurface),
      routeCoords: usedCoords,
      typedSegments: finalTypedSegments,
      isRoadRoute,
      hasOffroadTail: finalHasOffroad,
      trimmedToBudget,
      budgetMin: maxBudgetSec ? Math.round(maxBudgetSec / 60) : null,
      timeTierBadge: getTimeTierBadge(totalSec),
      timeStr: formatEvacDuration(totalSec),
      roadDistM: roundedDistM,
      straightDistM,
      elev: endElev,
      startElev,
      deltaAlt,
      elevGainM: Number(elevGainM.toFixed(1)),
      elevLossM: Number(elevLossM.toFixed(1)),
      maxGradePct: Math.min(55, Math.round(maxGradePct)),
      estSec: Math.round(totalSec),
      estMin,
      flatMin,
      avgKmh,
      breakdown,
      bearing: calcBearing(fromLat, fromLng, finalLat, finalLng),
      profile,
      efficiencyScore
    };
  }

  function renderSurfaceBreakdown(pk) {
    const el = $('tsunami-surface-breakdown');
    if (!el) return;
    if (!pk || !pk.breakdown) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    const items = [];
    const order = [
      ['paved', '舗装路', ''],
      ['track', '林道・山道', 'sb-track'],
      ['steps', '階段', 'sb-steps'],
      ['offroad', '地形登坂A*', 'sb-offroad']
    ];
    for (const [key, label, cls] of order) {
      const b = pk.breakdown[key];
      if (b && b.distM > 0) {
        items.push(`<div class="sb-chip ${cls}"><b>${label} (×${SURFACE_META[key].mult.toFixed(2)})</b>${b.distM}m ／ ${formatEvacDuration(b.sec)} (${b.avgKmh}km/h)</div>`);
      }
    }
    if (!items.length) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    el.classList.remove('hidden');
    el.innerHTML = items.join('');
  }

  function renderElevationSparkline(pk) {
    const box = $('tsunami-elev-chart');
    if (!box) return;
    const prof = pk && Array.isArray(pk.profile) ? pk.profile : [];
    if (prof.length < 2) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const vals = prof.map((p) => (typeof p === 'number' ? p : p.h));
    const minH = Math.min(...vals);
    const maxH = Math.max(...vals);
    const span = Math.max(2, maxH - minH);
    const W = 280, H = 58, padX = 4, padY = 6;

    const coords = prof.map((p, i) => {
      const h = typeof p === 'number' ? p : p.h;
      const type = (typeof p === 'object' && p.type) ? p.type : 'paved';
      const x = padX + (i / (prof.length - 1)) * (W - padX * 2);
      const y = (H - padY) - ((h - minH) / span) * (H - padY * 2);
      return { x, y, type };
    });

    const areaPoints = `${padX},${H - padY} ` + coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ') + ` ${W - padX},${H - padY}`;
    const segLines = [];
    for (let i = 1; i < coords.length; i++) {
      const c0 = coords[i - 1], c1 = coords[i];
      const meta = SURFACE_META[c1.type] || SURFACE_META.paved;
      const dash = meta.dashed ? ' stroke-dasharray="3,2"' : '';
      segLines.push(`<line x1="${c0.x.toFixed(1)}" y1="${c0.y.toFixed(1)}" x2="${c1.x.toFixed(1)}" y2="${c1.y.toFixed(1)}" stroke="${meta.color}" stroke-width="2.4"${dash} />`);
    }

    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="tec-head">
        <span>標高断面 (平均${pk.avgKmh}km/h)</span>
        <span>累積登り +${pk.elevGainM}m / 最大${pk.maxGradePct}%</span>
      </div>
      <svg class="tec-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <defs>
          <linearGradient id="tsElevGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#00f0ff" stop-opacity="0.34" />
            <stop offset="100%" stop-color="#00f0ff" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        <polygon points="${areaPoints}" fill="url(#tsElevGrad)" />
        ${segLines.join('')}
      </svg>
      <div class="tec-foot">
        <span>現在地 ${pk.startElev !== null ? pk.startElev + 'm' : '---'}</span>
        <span>到達点 ${pk.elev !== null ? pk.elev + 'm' : '---'} (${pk.roadDistM}m / ${pk.timeStr})</span>
      </div>
    `;
  }

  function buildRouteModeTag(pk) {
    const parts = [];
    if (pk.breakdown.paved.distM > 0) parts.push('舗装路');
    if (pk.breakdown.track.distM > 0) parts.push('林道・山道');
    if (pk.breakdown.steps.distM > 0) parts.push('階段');
    if (pk.breakdown.offroad.distM > 0) parts.push('地形登坂A*');
    return parts.length ? parts.join('＋') : '道路沿い';
  }

  function applyTsunamiRouteResult(res, titleLabel = '高台避難点') {
    const pk = { ...res, titleLabel, startTime: performance.now() };
    state.tsunamiPeak = pk;
    tsunamiGroup.clearLayers();

    if (state.autoRoadMapEnabled && !state.showOrigMap) {
      state.autoRoadMapActivated = true;
      applyOrigMapSettings(true, Math.max(55, state.origMapOpacity));
    }

    // Draw Valhalla Isochrone reachable-time boundary polygon if available
    if (Array.isArray(state.tsunamiIsochroneRing) && state.tsunamiIsochroneRing.length >= 3) {
      L.polygon(state.tsunamiIsochroneRing, {
        color: '#00f0ff',
        weight: 1.8,
        dashArray: '6, 5',
        fillColor: '#00f0ff',
        fillOpacity: 0.06,
        interactive: false
      }).addTo(tsunamiGroup);
    }

    const deltaLabel = pk.deltaAlt !== null ? `${pk.deltaAlt >= 0 ? '+' : ''}${pk.deltaAlt}m` : '---';
    const routeTag = buildRouteModeTag(pk);
    const budgetTag = pk.budgetMin ? `[${pk.budgetMin}分以内]` : `[${pk.timeTierBadge}]`;
    const trimNote = pk.trimmedToBudget ? ` ※制限${pk.budgetMin}分で到達可能な最高点` : '';

    for (const seg of pk.typedSegments) {
      const meta = SURFACE_META[seg.type] || SURFACE_META.paved;
      L.polyline(seg.coords, {
        color: meta.color, weight: 9, opacity: 0.08
      }).bindPopup(
        `<b>▲ ${titleLabel} ${budgetTag} [${meta.label}区間]</b><br>` +
        `全体構成: ${routeTag}<br>` +
        `到達標高: <b>${pk.elev !== null ? pk.elev + 'm' : 'N/A'}</b> (現在地比 Δ${deltaLabel})<br>` +
        `実歩行距離: <b>${pk.roadDistM}m</b> (直線 ${pk.straightDistM}m)<br>` +
        `累積登り: <b>+${pk.elevGainM}m</b> / 最大勾配 ${pk.maxGradePct}%<br>` +
        `実効平均時速: <b>${pk.avgKmh} km/h</b> ／ 到達時間: <b>${pk.timeStr}</b>`
      ).addTo(tsunamiGroup);
    }

    if (pk.hasOffroadTail && pk.typedSegments.length >= 2) {
      const offSeg = pk.typedSegments.find((s) => s.type === 'offroad');
      if (offSeg && offSeg.coords && offSeg.coords[0]) {
        const transIcon = L.divIcon({
          className: 'tsunami-trans-marker',
          html: `<div style="padding:2px 6px;background:rgba(28,6,22,0.94);border:1.5px solid #ff33cc;color:#ff7ae6;font-size:10px;font-weight:800;font-family:monospace;white-space:nowrap;">ここから地形登坂A*</div>`,
          iconSize: [118, 20], iconAnchor: [59, 10]
        });
        L.marker(offSeg.coords[0], { icon: transIcon }).addTo(tsunamiGroup);
      }
    }

    const peakIcon = L.divIcon({
      className: 'tsunami-peak-marker',
      html: `<div style="padding:3px 7px;background:rgba(4,18,26,0.95);border:2px solid #00f0ff;color:#00f0ff;font-size:11px;font-weight:800;font-family:monospace;white-space:nowrap;box-shadow:0 0 14px #00f0ff;">▲ ${pk.elev !== null ? pk.elev + 'm' : '到達点'} (${pk.timeStr})</div>`,
      iconSize: [164, 24], iconAnchor: [82, 12]
    });
    L.marker([pk.lat, pk.lng], { icon: peakIcon })
      .bindPopup(
        `<b>▲ ${titleLabel} ${budgetTag}</b><br>` +
        `標高: <b>${pk.elev !== null ? pk.elev + 'm' : 'N/A'}</b> (Δ${deltaLabel})<br>` +
        `実距離: <b>${pk.roadDistM}m</b> ／ 累積登り +${pk.elevGainM}m<br>` +
        `到達時間: <b>${pk.timeStr}</b> (実効${pk.avgKmh}km/h)${trimNote}`
      )
      .addTo(tsunamiGroup);

    const mainSummary = `${titleLabel} ${budgetTag} 標高${pk.elev !== null ? pk.elev + 'm' : '---'} (Δ${deltaLabel}) ／ ${pk.timeStr} ／ 実距離 ${pk.roadDistM}m`;
    const subSummary = `${routeTag} ・ 実効${pk.avgKmh}km/h ・ 累積登り +${pk.elevGainM}m ・ 最大勾配 ${pk.maxGradePct}%${trimNote}`;

    $('tsunami-peak-info').innerHTML = `<span style="color:#00f0ff;font-weight:800;">▲ ${mainSummary}</span><br><span style="color:#a5f3fc;font-size:0.92em;">${subSummary}</span>`;
    $('tsunami-banner').classList.remove('hidden');
    if ($('tsunami-banner-stamp')) {
      $('tsunami-banner-stamp').textContent = pk.budgetMin
        ? `${pk.budgetMin}分以内 到達可能高台ルート作動`
        : `指定目的地ルート作動 (${pk.timeTierBadge})`;
    }
    $('tsunami-banner-detail').textContent = mainSummary;
    if ($('tsunami-banner-sub')) $('tsunami-banner-sub').textContent = subSummary;
    $('btn-tsunami-peak').classList.add('active');

    renderSurfaceBreakdown(pk);
    renderElevationSparkline(pk);

    // If Tsunami Simulation is active, refresh its safety verdict comparison against this evacuation time!
    if (state.activeTsunami && state.activeTsunami.simData) {
      updateTsunamiSimVerdictUI(state.activeTsunami);
    }

    if ($('ai-diag-status')) {
      $('ai-diag-status').textContent = '準備完了 // 「✦ AI安全予測を実行」でルート＋津波リスクを監査できます';
    }

    const bounds = L.latLngBounds(pk.routeCoords);
    bounds.extend([state.lat, state.lng]);
    map.fitBounds(bounds.pad(0.28), { maxZoom: 16, animate: true });
    playAlertTone('rain');
  }

  function renderTsunamiCandidateButtons() {
    const container = $('tsunami-candidates');
    if (!container) return;
    if (!state.tsunamiCandidates.length) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }
    container.classList.remove('hidden');
    container.innerHTML = '';
    state.tsunamiCandidates.forEach((cand, idx) => {
      const btn = document.createElement('button');
      btn.className = `tsunami-cand-btn ${idx === state.activeTsunamiCandIdx ? 'active' : ''}`;
      const deltaStr = cand.deltaAlt !== null ? `${cand.deltaAlt >= 0 ? '+' : ''}${cand.deltaAlt}m` : '---';
      btn.innerHTML = `
        <span class="tc-tag">${cand.badgeLabel}</span>
        <span class="tc-metrics">${cand.elev !== null ? cand.elev + 'm' : '---'}(Δ${deltaStr}) / ${cand.timeStr} / ${cand.roadDistM}m</span>
      `;
      btn.addEventListener('click', async () => {
        state.activeTsunamiCandIdx = idx;
        renderTsunamiCandidateButtons();
        if (cand.engine === 'valhalla' && cand.encodedShape && !cand.hasExactSurface) {
          $('tsunami-peak-info').textContent = '舗装路・林道・階段の路面属性を詳細取得中...';
          const roadCoords = [];
          for (const seg of cand.typedSegments) {
            if (seg.type === 'offroad') continue;
            for (let i = 0; i < seg.coords.length; i++) {
              if (roadCoords.length && i === 0) continue;
              roadCoords.push(seg.coords[i]);
            }
          }
          if (roadCoords.length >= 2) {
            const baseTypes = new Array(roadCoords.length - 1).fill('paved');
            const enriched = await enrichValhallaSurfaceTypes(cand.encodedShape, roadCoords.length, baseTypes);
            const budgetSec = (cand.budgetMin || state.tsunamiTimeBudgetMin) * 60;
            const updated = await analyzeMultimodalRoute(
              state.lat, state.lng, cand.requestedLat, cand.requestedLng,
              { engine: 'valhalla', isRoadRoute: true, encodedShape: cand.encodedShape, coords: roadCoords, segTypes: enriched.segTypes, hasExactSurface: enriched.hasExactSurface },
              state.elevation, cand.elev, cand.hasOffroadTail, budgetSec
            );
            updated.badgeLabel = cand.badgeLabel;
            state.tsunamiCandidates[idx] = updated;
            renderTsunamiCandidateButtons();
            applyTsunamiRouteResult(updated, updated.badgeLabel);
            return;
          }
        }
        applyTsunamiRouteResult(cand, cand.badgeLabel);
      });
      container.appendChild(btn);
    });
  }

  async function findAndAnimateHighestPoint() {
    if (!state.hasTarget) {
      $('tsunami-peak-info').textContent = '先に住所検索または「⌖ 地点解析」で監視地点を設定してください。';
      return null;
    }
    const budgetMin = state.tsunamiTimeBudgetMin || 10;
    const budgetSec = budgetMin * 60;
    // Realistic straight-line upper bound for a T-minute walk (4.2 km/h max)
    const maxRadiusKm = Math.min(2.4, Math.max(0.38, (budgetMin / 60) * 4.4));

    $('tsunami-peak-info').textContent = `避難制限 ${budgetMin}分以内の到達可能エリアとDEM標高をスキャン中...`;
    $('btn-tsunami-peak').textContent = `${budgetMin}分圏内解析中...`;

    // Query Valhalla pedestrian isochrone & local DEM tiles in parallel
    const z = 14;
    const tileSpan = maxRadiusKm > 1.4 ? 2 : 1;
    const centerTile = lngLatToTile(state.lng, state.lat, z);
    const tileTasks = [];
    for (let dx = -tileSpan; dx <= tileSpan; dx++) {
      for (let dy = -tileSpan; dy <= tileSpan; dy++) {
        const tx = centerTile.x + dx;
        const ty = centerTile.y + dy;
        tileTasks.push(decodeDemTile(z, tx, ty).then((arr) => ({ tx, ty, arr })));
      }
    }

    const [isoRing, demResults] = await Promise.all([
      fetchValhallaIsochrone(state.lat, state.lng, budgetMin),
      Promise.all(tileTasks)
    ]);
    state.tsunamiIsochroneRing = isoRing;

    const startElevBase = state.elevation !== null ? state.elevation : 0;
    const insideIsoSamples = [];
    const fallbackSamples = [];
    const minDistKm = budgetMin <= 5 ? 0.04 : 0.07;

    for (const { tx, ty, arr } of demResults) {
      if (!arr) continue;
      for (let py = 0; py < 256; py += 5) {
        for (let px = 0; px < 256; px += 5) {
          const h = arr[py * 256 + px];
          if (Number.isNaN(h)) continue;
          const pos = tilePixelToLatLng(tx, ty, px, py, z);
          const distKm = calcDistanceKm(state.lat, state.lng, pos.lat, pos.lng);
          if (distKm <= maxRadiusKm && distKm >= minDistKm) {
            const gain = h - startElevBase;
            const sample = {
              lat: pos.lat,
              lng: pos.lng,
              elev: Number(h.toFixed(1)),
              distKm,
              quickScore: gain - distKm * 6.5
            };
            fallbackSamples.push(sample);
            if (isoRing && pointInPolygon(pos.lat, pos.lng, isoRing)) {
              insideIsoSamples.push(sample);
            }
          }
        }
      }
    }

    const activePool = insideIsoSamples.length >= 12 ? insideIsoSamples : fallbackSamples;
    if (!activePool.length) {
      $('btn-tsunami-peak').textContent = '時間内の高台を探索';
      $('tsunami-peak-info').textContent = 'この地点周辺のDEM標高データを取得できませんでした。';
      return null;
    }

    // Select up to 3 spatially distinct high-ground candidates inside the time budget zone
    const minSepKm = budgetMin <= 5 ? 0.09 : (budgetMin <= 10 ? 0.14 : 0.22);
    const picks = [];
    const isFarEnough = (cand) => picks.every((p) => calcDistanceKm(p.lat, p.lng, cand.lat, cand.lng) >= minSepKm);

    const byHeight = [...activePool].sort((a, b) => b.elev - a.elev);
    if (byHeight[0]) picks.push({ ...byHeight[0], role: `${budgetMin}分最高到達` });

    const byScore = [...activePool].sort((a, b) => b.quickScore - a.quickScore);
    for (const c of byScore) {
      if (picks.length >= 2) break;
      if (isFarEnough(c)) picks.push({ ...c, role: '近場高台' });
    }
    for (const c of byHeight) {
      if (picks.length >= 3) break;
      if (isFarEnough(c)) picks.push({ ...c, role: '別方向高台' });
    }

    const evaluated = [];
    for (let i = 0; i < picks.length; i++) {
      const cand = picks[i];
      $('tsunami-peak-info').textContent = `${budgetMin}分圏内 候補 ${i + 1}/${picks.length} を道路・林道＋勾配速度で検証中...`;
      const routeObj = await fetchValhallaRoadAndTrackRoute(state.lat, state.lng, cand.lat, cand.lng, i === 0);
      const analyzed = await analyzeMultimodalRoute(
        state.lat, state.lng, cand.lat, cand.lng, routeObj,
        state.elevation, cand.elev, true, budgetSec
      );
      evaluated.push({ ...analyzed, rawRole: cand.role });

      // Also check road-only endpoint if off-road tail was used
      if (routeObj && analyzed.hasOffroadTail && analyzed.breakdown.offroad.distM >= 60) {
        const roadOnly = await analyzeMultimodalRoute(
          state.lat, state.lng, cand.lat, cand.lng, routeObj,
          state.elevation, cand.elev, false, budgetSec
        );
        if (roadOnly.deltaAlt !== null && roadOnly.deltaAlt >= 4) {
          evaluated.push({ ...roadOnly, rawRole: '全線道ルート' });
        }
      }
    }

    // Rank strictly by highest elevation actually gained within the time budget!
    evaluated.sort((a, b) => b.efficiencyScore - a.efficiencyScore);
    const dedup = [];
    for (const c of evaluated) {
      if (dedup.length >= 3) break;
      if (dedup.every((d) => calcDistanceKm(d.lat, d.lng, c.lat, c.lng) >= 0.05)) {
        dedup.push(c);
      }
    }

    // Enrich top-ranked winner with exact Valhalla surface attributes
    if (dedup[0] && dedup[0].engine === 'valhalla' && dedup[0].encodedShape && !dedup[0].hasExactSurface) {
      $('tsunami-peak-info').textContent = '最適ルートの舗装路・林道・階段の路面属性を詳細解析中...';
      const roadCoords = [];
      for (const seg of dedup[0].typedSegments) {
        if (seg.type === 'offroad') continue;
        for (let i = 0; i < seg.coords.length; i++) {
          if (roadCoords.length && i === 0) continue;
          roadCoords.push(seg.coords[i]);
        }
      }
      if (roadCoords.length >= 2) {
        const baseTypes = new Array(roadCoords.length - 1).fill('paved');
        const enriched = await enrichValhallaSurfaceTypes(dedup[0].encodedShape, roadCoords.length, baseTypes);
        const refreshed = await analyzeMultimodalRoute(
          state.lat, state.lng, dedup[0].requestedLat, dedup[0].requestedLng,
          { engine: 'valhalla', isRoadRoute: true, encodedShape: dedup[0].encodedShape, coords: roadCoords, segTypes: enriched.segTypes, hasExactSurface: enriched.hasExactSurface },
          state.elevation, dedup[0].elev, dedup[0].hasOffroadTail, budgetSec
        );
        refreshed.rawRole = dedup[0].rawRole;
        dedup[0] = refreshed;
      }
    }

    $('btn-tsunami-peak').textContent = '時間内の高台を探索';

    dedup.forEach((c, idx) => {
      if (idx === 0) c.badgeLabel = `${budgetMin}分最適高台`;
      else if (c.rawRole === '全線道ルート') c.badgeLabel = `${budgetMin}分全線道`;
      else c.badgeLabel = `${budgetMin}分候補 ${idx + 1}`;
    });

    state.tsunamiCandidates = dedup;
    state.activeTsunamiCandIdx = 0;
    renderTsunamiCandidateButtons();
    applyTsunamiRouteResult(dedup[0], dedup[0].badgeLabel);
    return dedup[0];
  }

  async function routeToCustomTsunamiPoint(destLat, destLng) {
    if (!state.hasTarget) {
      $('tsunami-peak-info').textContent = '先に住所検索または「⌖ 地点解析」で出発地点（監視拠点）を設定してください。';
      return;
    }
    state.tsunamiIsochroneRing = null;
    $('tsunami-peak-info').textContent = '指定ポイントまで道路・林道＋地形A*＋路面速度を解析中...';
    const [routeObj, destElev, placeName] = await Promise.all([
      fetchValhallaRoadAndTrackRoute(state.lat, state.lng, destLat, destLng, true),
      fetchElevation(destLat, destLng),
      reverseGeocodeFull(destLat, destLng)
    ]);

    // Custom destination is NOT truncated so user sees exact arrival time & tier badge (5/10/15/30分圏内)
    const analyzed = await analyzeMultimodalRoute(state.lat, state.lng, destLat, destLng, routeObj, state.elevation, destElev, true, null);
    const shortName = (placeName && !placeName.startsWith('指定地点')) ? `指定先: ${placeName}` : '指定高台ポイント';
    state.tsunamiCandidates = [];
    renderTsunamiCandidateButtons();
    applyTsunamiRouteResult(analyzed, shortName);
  }

  function clearTsunamiPeak() {
    state.tsunamiPeak = null;
    state.tsunamiIsochroneRing = null;
    state.tsunamiCandidates = [];
    state.activeTsunamiCandIdx = 0;
    tsunamiGroup.clearLayers();
    $('tsunami-banner').classList.add('hidden');
    $('btn-tsunami-peak').classList.remove('active');
    if ($('tsunami-candidates')) {
      $('tsunami-candidates').classList.add('hidden');
      $('tsunami-candidates').innerHTML = '';
    }
    if ($('tsunami-surface-breakdown')) {
      $('tsunami-surface-breakdown').classList.add('hidden');
      $('tsunami-surface-breakdown').innerHTML = '';
    }
    if ($('tsunami-elev-chart')) {
      $('tsunami-elev-chart').classList.add('hidden');
      $('tsunami-elev-chart').innerHTML = '';
    }
    if ($('ai-aerial-preview-wrap')) $('ai-aerial-preview-wrap').classList.add('hidden');
    if ($('ai-diagnosis-result')) {
      $('ai-diagnosis-result').classList.add('hidden');
      $('ai-diagnosis-result').innerHTML = '';
    }
    if ($('ai-diag-status')) {
      $('ai-diag-status').textContent = '待機中 // 実行でルート未作成時は自動探索→AI予測まで一括実行';
    }
    $('tsunami-peak-info').textContent = '待機中 // 5・10・15・30分から選んで探索（または地図クリック指定）';

    if (state.autoRoadMapActivated) {
      state.autoRoadMapActivated = false;
      applyOrigMapSettings(false);
    }
  }

  // =========================================================
  // AI Route & Tsunami Safety Prediction (Free Ollama Default + Built-in Free Offline + Optional Gemini)
  // =========================================================
  function persistAiConfig() {
    localStorage.setItem('geo_sentinel_ai_cfg_v29', JSON.stringify(state.aiConfig));
    syncAiProviderUI();
  }

  function getActiveAiModel() {
    const cfg = state.aiConfig;
    if (cfg.provider === 'builtin') return 'GEO-SENTINEL 内蔵推論';
    if (cfg.provider === 'ollama') {
      return cfg.ollamaModel === 'custom' ? (cfg.ollamaCustomModel.trim() || 'gemma4:26b') : cfg.ollamaModel;
    }
    return cfg.geminiModel === 'custom' ? (cfg.geminiCustomModel.trim() || 'gemini-3.8-flash') : cfg.geminiModel;
  }

  function syncAiProviderUI() {
    const cfg = state.aiConfig;
    const prov = cfg.provider;
    if ($('btn-ai-prov-ollama')) $('btn-ai-prov-ollama').classList.toggle('active', prov === 'ollama');
    if ($('btn-ai-prov-builtin')) $('btn-ai-prov-builtin').classList.toggle('active', prov === 'builtin');
    if ($('btn-ai-prov-gemini')) $('btn-ai-prov-gemini').classList.toggle('active', prov === 'gemini');

    if ($('ai-pane-ollama')) $('ai-pane-ollama').classList.toggle('hidden', prov !== 'ollama');
    if ($('ai-pane-builtin')) $('ai-pane-builtin').classList.toggle('hidden', prov !== 'builtin');
    if ($('ai-pane-gemini')) $('ai-pane-gemini').classList.toggle('hidden', prov !== 'gemini');

    if ($('ai-gemini-custom-model')) $('ai-gemini-custom-model').classList.toggle('hidden', cfg.geminiModel !== 'custom');
    if ($('ai-ollama-custom-model')) $('ai-ollama-custom-model').classList.toggle('hidden', cfg.ollamaModel !== 'custom');

    const badgeText = (() => {
      if (prov === 'builtin') return '無料: 内蔵防災推論';
      const mdl = getActiveAiModel();
      const shortMdl = mdl.length > 13 ? mdl.slice(0, 12) + '…' : mdl;
      return prov === 'ollama' ? `無料OLLAMA: ${shortMdl}` : `GEMINI: ${shortMdl}`;
    })();
    if ($('ai-active-provider-badge')) $('ai-active-provider-badge').textContent = badgeText;
    if ($('ai-quake-provider-badge')) $('ai-quake-provider-badge').textContent = badgeText;
  }

  function loadImageCrossOrigin(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  // Composite GSI Seamless Aerial Photo + Evacuation Route + DEM Tsunami Inundation Footprint
  async function captureAerialCompositeSnapshot(pk, tsActive) {
    if (!state.hasTarget && !pk) return null;
    try {
      const W = 640, H = 420;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#090d14';
      ctx.fillRect(0, 0, W, H);

      let minLat = state.lat, maxLat = state.lat, minLng = state.lng, maxLng = state.lng;
      if (pk && Array.isArray(pk.routeCoords) && pk.routeCoords.length >= 2) {
        for (const [la, ln] of pk.routeCoords) {
          if (la < minLat) minLat = la;
          if (la > maxLat) maxLat = la;
          if (ln < minLng) minLng = ln;
          if (ln > maxLng) maxLng = ln;
        }
      } else if (tsActive && tsActive.simData) {
        const b = tsActive.simData.bounds;
        minLat = Math.max(b.south, state.lat - 0.03);
        maxLat = Math.min(b.north, state.lat + 0.03);
        minLng = Math.max(b.west, state.lng - 0.04);
        maxLng = Math.min(b.east, state.lng + 0.04);
      } else {
        minLat -= 0.008; maxLat += 0.008; minLng -= 0.01; maxLng += 0.01;
      }

      const cLat = (minLat + maxLat) * 0.5;
      const cLng = (minLng + maxLng) * 0.5;
      const spanKm = Math.max(0.25, calcDistanceKm(minLat, minLng, maxLat, maxLng));
      let z = 16;
      if (spanKm > 6.0) z = 12;
      else if (spanKm > 3.2) z = 13;
      else if (spanKm > 1.8) z = 14;
      else if (spanKm > 0.85) z = 15;
      else if (spanKm < 0.32) z = 17;

      const n = Math.pow(2, z);
      const llToWorldPx = (lat, lng) => {
        const x = ((lng + 180) / 360) * n * 256;
        const rad = (lat * Math.PI) / 180;
        const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n * 256;
        return { x, y };
      };

      const centerW = llToWorldPx(cLat, cLng);
      const originX = centerW.x - W * 0.5;
      const originY = centerW.y - H * 0.5;

      const startTx = Math.floor(originX / 256);
      const endTx = Math.floor((originX + W) / 256);
      const startTy = Math.floor(originY / 256);
      const endTy = Math.floor((originY + H) / 256);

      const tileTasks = [];
      for (let tx = startTx; tx <= endTx; tx++) {
        for (let ty = startTy; ty <= endTy; ty++) {
          const url = `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${tx}/${ty}.jpg`;
          tileTasks.push(loadImageCrossOrigin(url).then((img) => ({ img, tx, ty })));
        }
      }
      const tiles = await Promise.all(tileTasks);
      let drawnTiles = 0;
      for (const { img, tx, ty } of tiles) {
        if (!img) continue;
        ctx.drawImage(img, Math.round(tx * 256 - originX), Math.round(ty * 256 - originY), 256, 256);
        drawnTiles++;
      }
      if (drawnTiles === 0) return null;

      // Overlay DEM Tsunami Inundation Footprint onto aerial photo if active
      if (tsActive && tsActive.simData && tsActive.simData.fullCanvas) {
        const b = tsActive.simData.bounds;
        const nw = llToWorldPx(b.north, b.west);
        const se = llToWorldPx(b.south, b.east);
        ctx.save();
        ctx.globalAlpha = 0.68;
        ctx.drawImage(
          tsActive.simData.fullCanvas,
          nw.x - originX, nw.y - originY,
          se.x - nw.x, se.y - nw.y
        );
        ctx.restore();
      }

      // Overlay Color-Coded Evacuation Route if active
      if (pk && Array.isArray(pk.typedSegments)) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const seg of pk.typedSegments) {
          const meta = SURFACE_META[seg.type] || SURFACE_META.paved;
          const pts = seg.coords.map(([la, ln]) => {
            const wp = llToWorldPx(la, ln);
            return { x: wp.x - originX, y: wp.y - originY };
          });
          if (pts.length < 2) continue;

          ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          ctx.lineWidth = 7;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();

          ctx.strokeStyle = meta.color;
          ctx.lineWidth = 4;
          if (meta.dashed) ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      const drawPin = (wx, wy, label, bg) => {
        const px = wx - originX, py = wy - originY;
        ctx.beginPath();
        ctx.arc(px, py, 11, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, px, py + 0.5);
      };

      const sPt = llToWorldPx(state.lat, state.lng);
      drawPin(sPt.x, sPt.y, 'S', '#ff002b');
      if (pk) {
        const gPt = llToWorldPx(pk.lat, pk.lng);
        drawPin(gPt.x, gPt.y, 'G', '#00aacc');
      }

      ctx.fillStyle = 'rgba(4, 8, 14, 0.84)';
      ctx.fillRect(0, H - 24, W, 24);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textAlign = 'left';
      const legendParts = [`S:現在地(${state.elevation ?? '?'}m)`];
      if (pk) legendParts.push(`G:高台(${pk.elev ?? '?'}m / ${pk.timeStr})`);
      if (tsActive && tsActive.simData) legendParts.push(`青網掛:津波${tsActive.heightM}m地形浸水予測`);
      legendParts.push('青:舗装 橙:林道 黄:階段 桃点線:A*');
      ctx.fillText(legendParts.join(' | '), 8, H - 8);

      return canvas.toDataURL('image/jpeg', 0.82);
    } catch (_) {
      return null;
    }
  }

  function renderAiDiagnosisMarkdown(rawText, metaHeader) {
    const esc = (s) => String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const inlineFmt = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

    const lines = String(rawText || '').split(/\r?\n/);
    const blocks = [`<div class="ai-diag-meta">${esc(metaHeader)}</div>`];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (/^#{1,4}\s+/.test(line)) {
        blocks.push(`<div class="ai-diag-h">${inlineFmt(line.replace(/^#{1,4}\s+/, ''))}</div>`);
      } else if (/^[-*•・]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
        blocks.push(`<div class="ai-diag-li">${inlineFmt(line)}</div>`);
      } else {
        blocks.push(`<div class="ai-diag-p">${inlineFmt(line)}</div>`);
      }
    }
    return blocks.join('');
  }

  // Free Built-in Geophysical & Tactical Safety Inference Engine (Zero API Key, Zero Hallucination, Always Works)
  function generateBuiltinSafetyPrediction(pk, tsActive, fallbackReason = '') {
    const lines = [];
    const nowDt = new Date();
    const hour = nowDt.getHours();
    const isNight = (hour >= 18 || hour < 5);
    const rainMm = state.weather && typeof state.weather.precip === 'number' ? state.weather.precip : 0;
    const elev = state.elevation;
    const gInfo = state.groundInfo;

    // 1. Overall Safety Rank & Conclusion
    let rank = 'A';
    let verdictLine = '';
    const ts = tsActive && tsActive.simData ? tsActive.simData : null;

    if (ts) {
      rank = ts.safetyRank;
      lines.push(`- **引き波・第2波・退水時間予測**: 到達から約12分後（発生約 **${ts.drawdownStartMin}分**）に強い引き波が始まり、約 **${ts.wave2PeakMin}分** に **1.28倍増幅した第2波（最大${ts.peakWaveH.toFixed(1)}m）** が襲来します。主退水目安は **約${ts.mainDrainHours}時間**、低地残留冠水（約${ts.residualAreaKm2.toFixed(2)}km²）と続波を含めた警報解除目安は **${ts.advisoryLiftText}** です。`);
      if (ts.targetFlooded) {
        const arrMin = Math.max(1, Math.round(ts.targetArrivalSec / 60));
        verdictLine = `想定津波高 **${tsActive.heightM}m** に対し、現在地（標高${elev ?? '?'}m）は **発生から約${arrMin}分後に最大水深 ${ts.targetDepthM.toFixed(1)}m で浸水到達** する予測です。直ちに高台避難が必要です。`;
      } else {
        const marginM = elev !== null ? (elev - tsActive.heightM).toFixed(1) : '?';
        verdictLine = `現在地（標高 **${elev ?? '?'}m**）は想定津波高 ${tsActive.heightM}m を上回る高台・内陸地形（標高余裕 **+${marginM}m**）にあり、**地形障壁により直接浸水は回避できる可能性が高い（${ts.safetyTitle}）** と判定されます。`;
      }
    } else if (pk) {
      const gain = pk.deltaAlt !== null ? pk.deltaAlt : 0;
      const offM = pk.breakdown.offroad.distM;
      const trackM = pk.breakdown.track.distM;
      if (gain >= 15 && offM === 0 && pk.maxGradePct <= 18) rank = 'S';
      else if (gain >= 8 && offM <= 80) rank = 'A';
      else if (gain >= 3) rank = 'B';
      else rank = 'C';
      if ((isNight || rainMm >= 2) && (offM > 60 || trackM > 250)) {
        rank = rank === 'S' ? 'A' : (rank === 'A' ? 'B' : 'C');
      }
      verdictLine = `制限時間 **${pk.budgetMin || state.tsunamiTimeBudgetMin}分枠** で到達標高 **${pk.elev ?? '?'}m（現在地比 ${gain >= 0 ? '+' : ''}${gain}m）** まで **${pk.timeStr}（実歩行${pk.roadDistM}m）** で移動可能です。`;
    } else {
      rank = (elev !== null && elev >= 20) ? 'A' : 'B';
      verdictLine = `現在地（${state.address}／標高${elev ?? '?'}m）の基本地形・防災データを評価しました。`;
    }

    lines.push(`### 1. 総合安全ランク [${rank}] と結論`);
    lines.push(verdictLine);
    if (fallbackReason) {
      lines.push(`- （注記: ${fallbackReason}。ローカルVLM航空写真監査を有効にする場合はターミナルで **ollama pull gemma4:26b** を実行してください）`);
    }

    // 2. Tsunami Inland Penetration & High-Ground Risk Assessment
    if (ts) {
      lines.push('### 2. 津波の陸地侵入パターン・到達時間予測（DEM物理解析）');
      const coastMin = Math.max(1, Math.round(ts.coastArrivalSec / 60));
      lines.push(`- **海岸到達と侵入方向**: 波源（${tsActive.place}）から最寄り海岸まで **約${coastMin}分**（海上距離約${ts.oceanDistKm.toFixed(1)}km）で第1波が到達し、主に **${ts.invasionDir}方向の低地・湾奥・河川沿い** から内陸へ遡上します。`);
      if (ts.maxInlandKm > 0) {
        lines.push(`- **内陸侵入と高台による遮蔽**: 浸水は低地伝いに最大 **約${ts.maxInlandKm.toFixed(2)}km**（推定浸水面積 約${ts.floodedAreaKm2.toFixed(2)}km²）まで拡大しますが、標高${tsActive.heightM}m以上の丘陵・台地斜面に到達した地点でせき止められます。`);
      } else {
        lines.push(`- **内陸距離と地形障壁**: 現在地周辺は海岸線から十分に離れた内陸・高標高域のため、想定津波高${tsActive.heightM}mの直接遡上域外です。`);
      }
      if (ts.targetFlooded) {
        const arrMin = Math.max(1, Math.round(ts.targetArrivalSec / 60));
        if (pk) {
          const marginMin = Math.round((ts.targetArrivalSec - pk.estSec) / 60);
          const marginMsg = marginMin >= 3
            ? `避難ルート所要 **${pk.timeStr}** に対し **約+${marginMin}分の余裕あり（逃げ切り可能）**`
            : (marginMin >= 0
              ? `避難ルート所要 **${pk.timeStr}** に対し余裕わずか **+${marginMin}分（即時出発必須）**`
              : `避難ルート所要 **${pk.timeStr}** では到達（約${arrMin}分）に間に合わない恐れ → **5分圏内の近場高台または鉄筋3階以上へ垂直避難**`);
          lines.push(`- **到達時間 vs 避難ルート判定**: 津波到達 **約${arrMin}分** ／ ${marginMsg}`);
        } else {
          lines.push(`- **到達までの猶予**: 発生から **約${arrMin}分** で浸水開始予測。5分〜10分以内で到達できる高台ルートを即座に確認してください。`);
        }
      } else {
        const nearDistStr = ts.nearestFloodDistM < 99000 ? `最寄り浸水域まで約 **${ts.nearestFloodDistM}m**` : '周辺広域に浸水到達なし';
        lines.push(`- **高台リスク低減判定**: ${ts.safetyReason}（${nearDistStr}）。ただし周辺の低地幹線道路や橋梁が冠水し **孤立・停電・断水** が起きる可能性には備えてください。`);
      }
    }

    // 3. Evacuation Route & Surface/Slope Analysis
    if (pk) {
      lines.push('### 3. 時間内避難ルート・路面・勾配の妥当性');
      const bd = pk.breakdown;
      const segs = [];
      if (bd.paved.distM > 0) segs.push(`舗装路 ${bd.paved.distM}m(${bd.paved.avgKmh}km/h)`);
      if (bd.track.distM > 0) segs.push(`林道・山道 ${bd.track.distM}m(${bd.track.avgKmh}km/h)`);
      if (bd.steps.distM > 0) segs.push(`階段 ${bd.steps.distM}m(${bd.steps.avgKmh}km/h)`);
      if (bd.offroad.distM > 0) segs.push(`道なき地形登坂A* ${bd.offroad.distM}m(${bd.offroad.avgKmh}km/h)`);
      lines.push(`- **路面内訳と実効速度**: ${segs.join(' ＋ ')} ／ 全体平均 **${pk.avgKmh}km/h**、累積登り **+${pk.elevGainM}m**、最大勾配 **${pk.maxGradePct}%**。`);
      if (pk.trimmedToBudget) {
        lines.push(`- **制限時間カット適用**: 山頂まで行かずとも **${pk.budgetMin}分で確実に辿り着ける最高標高点（${pk.elev}m）** を目標に設定済みです。`);
      }
      if (bd.offroad.distM > 0) {
        lines.push(`- **未舗装斜面リスク**: 後半に **${bd.offroad.distM}m** の地形登坂区間を含みます。足元不良・藪・私有地柵の可能性に注意し、可能なら「全線道」候補を優先してください。`);
      } else if (bd.track.distM > 0) {
        lines.push(`- **林道・山道区間**: 未舗装路（${bd.track.distM}m）を含むため、雨天時は泥濘・落石による減速を見込んでください。`);
      } else {
        lines.push('- **全線舗装の優位性**: 舗装路中心で転倒・滑落リスクが低く、夜間や悪天候でも再現性の高い避難ルートです。');
      }
    }

    // 4. Weather, Time-of-Day, Ground & Candidate Comparison
    lines.push('### 4. 気象・時間帯・地盤リスクと候補比較');
    const wxText = state.weather ? `${state.weather.label}（気温${state.weather.temp}℃／降水${rainMm}mm/h／風速${state.weather.wind}m/s）` : '気象未取得';
    lines.push(`- **現在の環境条件**: ${isNight ? '夜間（視界不良・ヘッドライト必須）' : '昼間〜薄暮'} ／ ${wxText}`);
    if (gInfo && gInfo.arv) {
      const arvNote = gInfo.arv >= 1.8 ? '表層地盤が揺れやすく、地震直後のブロック塀倒壊・液状化による道路寸断に警戒' : '表層地盤増幅率は比較的安定域';
      lines.push(`- **地盤・地形区分（J-SHIS）**: ${gInfo.jname}（増幅率 ${gInfo.arv.toFixed(2)}）— ${arvNote}。`);
    }
    if (state.tsunamiCandidates.length >= 2) {
      const alt = state.tsunamiCandidates[1];
      lines.push(`- **別候補との比較**: 候補2「${alt.badgeLabel}」は標高${alt.elev}m・${alt.timeStr}（実距離${alt.roadDistM}m）。主ルートが倒木・土砂で通行止めの場合の迂回先として記憶しておいてください。`);
    }

    // 5. Concrete Actionable Advice
    lines.push('### 5. 現場での具体的避難アクション');
    if (ts && !ts.targetFlooded) {
      lines.push('1. 現在地は高台・非浸水圏のため、**むやみに低地や海岸方面へ下りない**こと（自動車での様子見移動は厳禁）。');
      lines.push('2. 地震の揺れに伴う建物の損傷・ブロック塀・急傾斜地の亀裂を確認し、危険があれば時間内高台ルート上の開けた場所へ移動。');
      lines.push('3. 周辺低地の冠水による停電・断水・孤立に備え、飲料水確保とモバイル電源充電・家族への連絡（171）を優先。');
    } else {
      lines.push(`1. ${isNight ? '両手が空くヘッドライト・懐中電灯を持ち、' : ''}靴底の厚い運動靴で**徒歩避難**を開始（車避難は渋滞で津波に飲まれる危険が大）。`);
      lines.push('2. 沿岸部・河川沿いの道路は津波が遡上してくるため、**川と直角方向の高台へ登るルート**を最優先に選択。');
      lines.push('3. 第1波より第2波・第3波が高くなるケースが多いため、警報解除まで絶対に低地へ戻らないこと。');
    }

    return lines.join('\n');
  }

  async function runAiRouteDiagnosis(opts = {}) {
    if (!state.hasTarget) {
      $('ai-diag-status').textContent = '先に住所検索または「⌖ 地点解析」で監視地点を設定してください。';
      return;
    }

    // Never dead-end: if neither route nor tsunami sim is active yet, auto-calculate time-budget high-ground route first!
    if (!state.tsunamiPeak && !state.activeTsunami && !opts.skipAutoRoute) {
      $('ai-diag-status').textContent = `${state.tsunamiTimeBudgetMin}分以内の高台ルートを自動算出してからAI予測を実行します...`;
      await findAndAnimateHighestPoint();
    }

    const cfg = state.aiConfig;
    const model = getActiveAiModel();
    const btn = $('btn-ai-diagnose');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'AI予測中...';
    }

    const pk = state.tsunamiPeak;
    const tsActive = state.activeTsunami;

    // Capture aerial + route + tsunami inundation snapshot
    let aerialDataUrl = null;
    if (cfg.includeAerial) {
      $('ai-diag-status').textContent = '国土地理院 航空写真＋ルート/津波浸水を合成中...';
      aerialDataUrl = await captureAerialCompositeSnapshot(pk, tsActive);
      if (aerialDataUrl && $('ai-aerial-preview-wrap') && $('ai-aerial-preview-img')) {
        $('ai-aerial-preview-img').src = aerialDataUrl;
        $('ai-aerial-preview-wrap').classList.remove('hidden');
      }
    } else if ($('ai-aerial-preview-wrap')) {
      $('ai-aerial-preview-wrap').classList.add('hidden');
    }

    // Direct Built-in Free Offline Inference Mode
    if (cfg.provider === 'builtin') {
      const report = generateBuiltinSafetyPrediction(pk, tsActive, '');
      const metaHeader = 'BUILTIN // 無料内蔵防災推論エンジン（オフライン・設定不要）';
      $('ai-diag-status').innerHTML = `<span style="color:#00ff66;">✓ 予測完了 (${metaHeader})</span>`;
      const resultEl = $('ai-diagnosis-result');
      resultEl.innerHTML = renderAiDiagnosisMarkdown(report, metaHeader);
      resultEl.classList.remove('hidden');
      if (btn) { btn.disabled = false; btn.textContent = '✦ AI安全予測を実行'; }
      return;
    }

    if (cfg.provider === 'gemini' && !cfg.geminiKey.trim()) {
      const report = generateBuiltinSafetyPrediction(pk, tsActive, 'Gemini APIキー未設定のため内蔵無料推論で代替実行');
      const metaHeader = 'BUILTIN FALLBACK // 無料内蔵防災推論（Geminiキー未設定）';
      $('ai-diag-status').innerHTML = `<span style="color:#ffe600;">✓ 内蔵無料推論で完了（Gemini利用時は⚙設定でキー入力）</span>`;
      const resultEl = $('ai-diagnosis-result');
      resultEl.innerHTML = renderAiDiagnosisMarkdown(report, metaHeader);
      resultEl.classList.remove('hidden');
      if (btn) { btn.disabled = false; btn.textContent = '✦ AI安全予測を実行'; }
      return;
    }

    $('ai-diag-status').textContent = `${cfg.provider.toUpperCase()} (${model}) へ地形・津波・航空写真データを送信して予測中...`;

    const nowDt = new Date();
    const hour = nowDt.getHours();
    const timeBand = (hour >= 18 || hour < 5) ? '夜間（暗所・視界不良リスク高）' : ((hour < 7 || hour >= 16) ? '薄暮・早朝' : '昼間');
    const ts = tsActive && tsActive.simData ? tsActive.simData : null;

    const telemetryPayload = {
      location: state.address,
      targetElevationM: state.elevation,
      groundInfo: state.groundInfo,
      timestampJst: nowDt.toLocaleString('ja-JP'),
      timeOfDay: timeBand,
      weather: state.weather ? {
        condition: state.weather.label,
        tempC: state.weather.temp,
        precipMmH: state.weather.precip,
        windMs: state.weather.wind
      } : '未取得',
      evacuationTimeBudgetMin: state.tsunamiTimeBudgetMin,
      selectedRoute: pk ? {
        label: pk.titleLabel,
        budgetMin: pk.budgetMin,
        trimmedToBudget: pk.trimmedToBudget,
        startElevationM: pk.startElev,
        goalElevationM: pk.elev,
        altitudeGainNetM: pk.deltaAlt,
        cumulativeClimbM: pk.elevGainM,
        maxSlopePercent: pk.maxGradePct,
        totalRoadDistanceM: pk.roadDistM,
        estimatedTimeStr: pk.timeStr,
        estimatedTimeSec: pk.estSec,
        effectiveAvgSpeedKmh: pk.avgKmh,
        surfaceBreakdown: pk.breakdown
      } : null,
      tsunamiPhysicalSimulation: ts ? {
        waveSourcePlace: tsActive.place,
        assumedHeightM: tsActive.heightM,
        grade: tsActive.grade,
        oceanDistanceToCoastKm: Number(ts.oceanDistKm.toFixed(1)),
        coastArrivalMin: Math.round(ts.coastArrivalSec / 60),
        invasionDirection: ts.invasionDir,
        maxInlandPenetrationKm: Number(ts.maxInlandKm.toFixed(2)),
        estimatedFloodedAreaKm2: Number(ts.floodedAreaKm2.toFixed(2)),
        targetFlooded: ts.targetFlooded,
        targetArrivalMin: ts.targetFlooded ? Math.round(ts.targetArrivalSec / 60) : null,
        targetPredictedDepthM: ts.targetFlooded ? Number(ts.targetDepthM.toFixed(1)) : 0,
        nearestFloodedDistM: ts.nearestFloodDistM < 99000 ? ts.nearestFloodDistM : null,
        wave2AmplifiedHeightM: Number(ts.peakWaveH.toFixed(1)),
        drawdownStartMin: ts.drawdownStartMin,
        wave2PeakMin: ts.wave2PeakMin,
        mainDrainageHours: ts.mainDrainHours,
        advisoryLiftEstimate: ts.advisoryLiftText,
        residualPoolingAreaKm2: Number(ts.residualAreaKm2.toFixed(2)),
        physicalHighGroundVerdict: `${ts.safetyRank}: ${ts.safetyTitle} (${ts.safetyReason})`
      } : null,
      otherRouteCandidates: state.tsunamiCandidates.map((c, idx) => ({
        rank: idx + 1,
        label: c.badgeLabel,
        goalElevM: c.elev,
        deltaAltM: c.deltaAlt,
        distM: c.roadDistM,
        timeStr: c.timeStr,
        pavedM: c.breakdown.paved.distM,
        trackM: c.breakdown.track.distM,
        offroadAstarM: c.breakdown.offroad.distM
      }))
    };

    const systemPrompt = [
      'あなたは日本の実戦防災・津波地形解析の専門家（GEO-SENTINEL戦術予測AI）です。',
      '提供された時間制限避難ルートデータ、DEM物理津波浸水シミュレーション結果、国土地理院標高・J-SHIS地盤・気象・時間帯データ、および添付の航空写真＋ルート/浸水画像のみを厳密な根拠として診断してください。',
      '【厳守事項】データにない施設名・道路名・数値を絶対に捏造しないこと。高台であることによるリスク低減と、逆に周辺低地冠水による孤立リスクの両面を正確に評価し、日本語で簡潔・的確に回答すること。'
    ].join('\n');

    const userPrompt = [
      '以下の実測・物理シミュレーションデータ（および添付の航空写真＋ルート/津波浸水画像）を総合監査し、次の5項目で回答してください：',
      '### 1. 総合安全ランク (S/A/B/C/D) と結論（現在地が高台で安全そうか、即避難が必要か）',
      '### 2. 津波の陸地侵入パターン・到達時間予測（どの方向・低地から侵入し、高台でどこまで防げるか）',
      '### 3. 時間内避難ルート（5/10/15/30分）と路面・勾配の妥当性',
      '### 4. 航空写真・気象・時間帯リスクと優先推奨候補',
      '### 5. 現場での具体的な避難行動（3点）',
      '',
      '```json',
      JSON.stringify(telemetryPayload, null, 2),
      '```'
    ].join('\n');

    const res = await api.aiDiagnose({
      provider: cfg.provider,
      apiKey: cfg.geminiKey,
      model,
      ollamaUrl: cfg.ollamaUrl,
      systemPrompt,
      userPrompt,
      imageBase64: aerialDataUrl
    });

    if (btn) {
      btn.disabled = false;
      btn.textContent = '✦ AI安全予測を実行';
    }

    if (!res || !res.ok) {
      if (cfg.provider === 'ollama' && cfg.autoFallbackBuiltin) {
        const report = generateBuiltinSafetyPrediction(pk, tsActive, res ? res.error : 'ローカルOllama未接続');
        const metaHeader = 'BUILTIN AUTO-FALLBACK // 無料内蔵防災推論（Ollama未起動のため自動切替）';
        $('ai-diag-status').innerHTML = `<span style="color:#00ff66;">✓ 無料内蔵防災推論で即時完了（Ollama起動時は自動でローカルLLMを使用）</span>`;
        const resultEl = $('ai-diagnosis-result');
        resultEl.innerHTML = renderAiDiagnosisMarkdown(report, metaHeader);
        resultEl.classList.remove('hidden');
        return;
      }
      $('ai-diag-status').innerHTML = `<span style="color:#ff5c77;">診断エラー: ${res ? res.error : '応答なし'}</span>`;
      return;
    }

    const modeTag = res.usedVision ? '航空写真+数値マルチモーダル予測' : '数値・地形テキスト予測';
    const noteStr = res.note ? ` [${res.note}]` : '';
    const metaHeader = `${res.provider.toUpperCase()} / ${res.model}${noteStr} // ${modeTag}`;
    $('ai-diag-status').innerHTML = `<span style="color:#00ff66;">✓ 予測完了 (${metaHeader})</span>`;
    const resultEl = $('ai-diagnosis-result');
    resultEl.innerHTML = renderAiDiagnosisMarkdown(res.text, metaHeader);
    resultEl.classList.remove('hidden');
  }

  // =========================================================
  // Unified AI Dispatcher (v3.0: Free Ollama -> Auto Built-in Free Fallback -> Optional Gemini)
  // =========================================================
  async function callUnifiedAi({ systemPrompt, userPrompt, imageBase64 = null, builtinGenerator }) {
    const cfg = state.aiConfig;
    const model = getActiveAiModel();

    if (cfg.provider === 'builtin') {
      return {
        ok: true,
        text: builtinGenerator(''),
        metaHeader: 'BUILTIN // 無料内蔵防災推論エンジン（オフライン・設定不要）',
        isFallback: false
      };
    }

    if (cfg.provider === 'gemini' && !cfg.geminiKey.trim()) {
      return {
        ok: true,
        text: builtinGenerator('Gemini APIキー未設定のため内蔵無料推論で代替実行'),
        metaHeader: 'BUILTIN FALLBACK // 無料内蔵防災推論（Geminiキー未設定）',
        isFallback: true
      };
    }

    const res = await api.aiDiagnose({
      provider: cfg.provider,
      apiKey: cfg.geminiKey,
      model,
      ollamaUrl: cfg.ollamaUrl,
      systemPrompt,
      userPrompt,
      imageBase64
    });

    if (!res || !res.ok) {
      if (cfg.provider === 'ollama' && cfg.autoFallbackBuiltin) {
        return {
          ok: true,
          text: builtinGenerator(res ? res.error : 'ローカルOllama未接続'),
          metaHeader: 'BUILTIN AUTO-FALLBACK // 無料内蔵防災推論（Ollama未起動のため自動切替）',
          isFallback: true
        };
      }
      return { ok: false, error: res ? res.error : 'AI応答なし' };
    }

    const modeTag = res.usedVision ? '航空写真+数値マルチモーダル予測' : '数値・地形テキスト予測';
    const noteStr = res.note ? ` [${res.note}]` : '';
    return {
      ok: true,
      text: res.text,
      metaHeader: `${res.provider.toUpperCase()} / ${res.model}${noteStr} // ${modeTag}`,
      isFallback: false
    };
  }

  // =========================================================
  // v3.0 AI Feature A: Seismic + Tsunami Auto-Forecast & Domino Prediction
  // =========================================================
  async function estimateQuakeTsunamiRisk(epiLat, epiLng, mag, depthKm) {
    const epiElev = await fetchElevation(epiLat, epiLng);
    const isOffshore = (epiElev === null || epiElev <= 0.8);
    const refLat = state.hasTarget ? state.lat : 33.59;
    const refLng = state.hasTarget ? state.lng : 130.40;
    const distKm = calcDistanceKm(refLat, refLng, epiLat, epiLng);
    const estArrivalMin = Math.max(2, Math.round(distKm / 5.2));

    let riskLevel = '低（津波の心配ほぼなし）';
    let riskHigh = false;
    let estHeightM = 0;
    let grade = '津波なし';
    let summary = '';

    if (isOffshore) {
      if (mag >= 7.8 && depthKm <= 60) {
        estHeightM = depthKm <= 30 ? 20 : 15;
        grade = '大津波警報級（超巨大）';
        riskLevel = '極高（大津波警戒）';
        riskHigh = true;
      } else if (mag >= 7.2 && depthKm <= 60) {
        estHeightM = depthKm <= 30 ? 10 : 5;
        grade = '大津波警報級';
        riskLevel = '高（大津波警戒）';
        riskHigh = true;
      } else if (mag >= 6.6 && depthKm <= 60) {
        estHeightM = 3;
        grade = '津波警報級';
        riskLevel = '中（津波警戒）';
        riskHigh = true;
      } else if (mag >= 6.0 && depthKm <= 50) {
        estHeightM = 1;
        grade = '津波注意報級';
        riskLevel = '注意（海面変動）';
      } else {
        riskLevel = '低（深発または小規模）';
      }
      summary = estHeightM >= 3
        ? `海域震源（M${mag}・深さ${depthKm}km）により **想定津波高 ${estHeightM}m（${grade}）** の発生恐れ。沿岸まで約${estArrivalMin}分予測。`
        : `海域震源ですが深さ${depthKm}km・M${mag}のため大規模津波リスクは限定的（念のため海岸から離れること）。`;
    } else {
      riskLevel = '低（内陸震源）';
      summary = `内陸震源（震源標高 約${epiElev}m）のため直接津波の発生リスクは低い見込み（ただし沿岸の海底地すべり・河川堤防損傷には注意）。`;
    }

    return { isOffshore, epiElev, riskLevel, riskHigh, estHeightM, grade, estArrivalMin, distKm, summary };
  }

  function generateBuiltinQuakePrediction(qCtx, fallbackReason = '') {
    const lines = [];
    const nowDt = new Date();
    const isNight = (nowDt.getHours() >= 18 || nowDt.getHours() < 5);
    const rainMm = state.weather && typeof state.weather.precip === 'number' ? state.weather.precip : 0;
    const g = state.groundInfo;
    const elev = state.elevation;
    const tf = qCtx.tsunamiForecast;

    const sSec = Math.round(qCtx.sArrivalSec);
    const rank = (qCtx.mag >= 7.2 || (g && g.arv >= 2.0) || (tf && tf.estHeightM >= 5 && elev !== null && elev < tf.estHeightM)) ? 'D' : (qCtx.mag >= 6.5 ? 'C' : 'B');

    lines.push(`### 1. 総合危険度ランク [${rank}] とS波猶予`);
    lines.push(`- 想定 **震度${qCtx.shindo}（M${qCtx.mag}／深さ${qCtx.depth}km）**、監視地点まで直線 **${Math.round(qCtx.distKm)}km**。主要動（S波）到達まで **約${sSec}秒**。`);
    if (fallbackReason) lines.push(`- （注記: ${fallbackReason}）`);

    lines.push('### 2. 地盤増幅・液状化・建物被害リスク');
    if (g && g.arv) {
      const arvDesc = g.arv >= 1.8 ? '表層地盤増幅率が高く（' + g.arv.toFixed(2) + '）、想定よりさらに強い揺れ・液状化・ブロック塀倒壊リスクが高い地点です。'
        : '表層地盤増幅率は ' + g.arv.toFixed(2) + '（' + g.jname + '）で比較的締まった地盤ですが、家具転倒・ガラス飛散対策は必須です。';
      lines.push(`- **J-SHIS地盤判定**: ${arvDesc}`);
    } else {
      lines.push(`- **標高・地形**: 標高 ${elev ?? '?'}m。地震直後のブロック塀・古い木造家屋・自動販売機付近は避けてください。`);
    }

    lines.push('### 3. 地震連動・津波発生予想');
    if (tf) {
      lines.push(`- **震源判定**: ${tf.summary.replace(/\*\*/g, '')}`);
      if (tf.estHeightM >= 3 && elev !== null) {
        const safeMargin = elev - tf.estHeightM;
        lines.push(safeMargin >= 2
          ? `- **現在地の標高判定**: 標高 **${elev}m** は想定津波高 ${tf.estHeightM}m に対し **+${safeMargin.toFixed(1)}m 余裕**。直接浸水リスクは低いですが沿岸低地への移動は厳禁です。`
          : `- **現在地の標高警告**: 標高 **${elev}m** は想定津波高 ${tf.estHeightM}m に対し浸水圏内。揺れが収まり次第、直ちに高台または3階以上へ避難してください。`);
      }
    }

    lines.push('### 4. 発生0分〜24時間 ドミノ災害タイムライン');
    lines.push(`- **0〜10分**: 激しい揺れ・家具転倒・停電発生。${isNight ? '夜間のため視界ゼロに備え足元の靴・ライトを即確保。' : 'ガラス飛散と余震に警戒。'}`);
    lines.push(`- **10分〜1時間**: ${tf && tf.estHeightM >= 3 ? `沿岸部へ第1波（約${tf.estArrivalMin}分）〜第2波津波が襲来。` : '幹線道路の信号停止・大渋滞と緊急車両の通行障害が発生。'}${rainMm >= 1 ? ` 降雨（${rainMm}mm/h）により緩んだ斜面の土砂崩れリスク急増。` : ''}`);
    lines.push(`- **1〜24時間**: 通電火災・断水・通信輻輳。${state.weather ? `現在気温 ${state.weather.temp}℃ のため防寒・体温維持と飲料水確保が最優先。` : '飲料水確保と家族連絡（171）を優先。'}`);

    lines.push('### 5. 今すぐ取るべき具体的行動（3点）');
    lines.push('1. **最初の60秒は外へ飛び出さず**、机の下や柱の近くで頭部と首を保護する。');
    lines.push('2. 揺れが収まったらガスの元栓を閉め、避難時は通電火災防止のためブレーカーを落とす。');
    lines.push(tf && tf.estHeightM >= 3
      ? '3. 「🌊 この震源で津波地形侵入を検証」を押し、実際の浸水範囲と時間内高台ルートを確認する。'
      : '3. 周辺道路のブロック塀・踏切・ガラス張りの建物を避け、右パネル「AI最善避難先・即断ナビ」で安全な退避先へ移動する。');
    return lines.join('\n');
  }

  async function runAiQuakePrediction() {
    const btn = $('btn-ai-quake-predict');
    if (btn) { btn.disabled = true; btn.textContent = 'AI地震・津波予測中...'; }
    if ($('ai-quake-status')) $('ai-quake-status').textContent = '震源・地盤・津波発生予想・天候・時間帯を統合解析中...';

    const refLat = state.hasTarget ? state.lat : 33.59;
    const refLng = state.hasTarget ? state.lng : 130.40;
    let qCtx;
    if (state.activeQuake) {
      qCtx = { ...state.activeQuake };
      if (!qCtx.tsunamiForecast) {
        qCtx.tsunamiForecast = await estimateQuakeTsunamiRisk(qCtx.lat, qCtx.lng, qCtx.mag, qCtx.depth);
      }
    } else {
      const simLat = refLat - 0.65;
      const simLng = refLng + 0.75;
      const distKm = calcDistanceKm(refLat, refLng, simLat, simLng);
      const sArrivalSec = Math.sqrt(distKm * distKm + state.simDepth * state.simDepth) / 3.5;
      const tf = await estimateQuakeTsunamiRisk(simLat, simLng, state.simMag, state.simDepth);
      qCtx = {
        lat: simLat, lng: simLng, mag: state.simMag, depth: state.simDepth,
        shindo: state.simShindo, place: '想定震源域（シミュレーター設定）',
        distKm, sArrivalSec, tsunamiForecast: tf
      };
    }

    const nowDt = new Date();
    const payload = {
      targetAddress: state.address,
      targetElevationM: state.elevation,
      groundInfo: state.groundInfo,
      weather: state.weather || '未取得',
      timeJst: nowDt.toLocaleString('ja-JP'),
      earthquake: {
        place: qCtx.place,
        shindo: qCtx.shindo,
        magnitude: qCtx.mag,
        depthKm: qCtx.depth,
        distanceKm: Math.round(qCtx.distKm),
        sWaveArrivalSec: Math.round(qCtx.sArrivalSec)
      },
      tsunamiForecast: qCtx.tsunamiForecast,
      nearestShelters: state.evacuations.slice(0, 3).map((s) => ({
        name: s.name, distM: s.distM, deltaAltM: s.deltaAlt, flags: s.flags
      }))
    };

    const res = await callUnifiedAi({
      systemPrompt: 'あなたは日本の地震・津波・複合災害（ドミノ災害）予測の専門家です。提供された実測値・震源・地盤・津波予想・気象データのみを根拠に、誇張や捏造なく簡潔・実践的に日本語で診断してください。',
      userPrompt: [
        '以下の地震・地盤・津波連動データから、次の5項目で回答してください：',
        '### 1. 総合危険度ランク (S/A/B/C/D) とS波到達猶予',
        '### 2. 地盤増幅・液状化・建物被害リスク',
        '### 3. 地震連動・津波発生予想（海域/内陸判定・想定波高・現在地標高との比較）',
        '### 4. 発生0分〜24時間 ドミノ災害タイムライン（停電・道路寸断・天候・夜間）',
        '### 5. 今すぐ取るべき具体的行動（3点）',
        '',
        '```json',
        JSON.stringify(payload, null, 2),
        '```'
      ].join('\n'),
      imageBase64: null,
      builtinGenerator: (reason) => generateBuiltinQuakePrediction(qCtx, reason)
    });

    if (btn) { btn.disabled = false; btn.textContent = '✦ AI地震・津波連動予測を実行'; }
    if (!res.ok) {
      if ($('ai-quake-status')) $('ai-quake-status').innerHTML = `<span style="color:#ff5c77;">予測エラー: ${res.error}</span>`;
      return;
    }
    if ($('ai-quake-status')) $('ai-quake-status').innerHTML = `<span style="color:#00ff66;">✓ 予測完了 (${res.metaHeader})</span>`;
    const outEl = $('ai-quake-result');
    if (outEl) {
      outEl.innerHTML = renderAiDiagnosisMarkdown(res.text, res.metaHeader);
      outEl.classList.remove('hidden');
    }
  }

  // =========================================================
  // v3.0 AI Feature B: Instant Best Evacuation Navigator (今この瞬間の最善避難先・即断ナビ)
  // =========================================================
  function computeBestEvacuationDecision() {
    const nowDt = new Date();
    const isNight = (nowDt.getHours() >= 18 || nowDt.getHours() < 5);
    const rainMm = state.weather && typeof state.weather.precip === 'number' ? state.weather.precip : 0;
    const ts = state.activeTsunami && state.activeTsunami.simData ? state.activeTsunami.simData : null;
    const eq = state.activeQuake;

    const candidates = [];

    if (ts && !ts.targetFlooded && state.elevation !== null) {
      candidates.push({
        id: 'stay-high',
        title: `現在地（高台・標高${state.elevation}m）で屋内安全待機`,
        type: '高台待機',
        lat: state.lat, lng: state.lng,
        score: ts.safetyRank === 'A' ? 96 : 82,
        distM: 0, walkMin: 0, deltaAlt: 0,
        pros: `津波高${state.activeTsunami.heightM}mに対し直接浸水なし（判定${ts.safetyRank}）。低地へ降りる方が危険。`,
        cons: ts.safetyRank === 'B' ? `周囲${ts.nearestFloodDistM}m先まで浸水し孤立・停電の恐れ。` : '建物の揺れ損傷・火災がないか要確認。'
      });
    }

    if (state.tsunamiPeak) {
      const pk = state.tsunamiPeak;
      const gain = pk.deltaAlt !== null ? pk.deltaAlt : 0;
      let sc = 78 + Math.min(18, Math.max(-10, gain * 0.6)) - (pk.breakdown.offroad.distM > 40 ? 12 : 0);
      if (isNight && pk.breakdown.offroad.distM > 30) sc -= 12;
      if (rainMm >= 2 && pk.breakdown.track.distM > 150) sc -= 8;
      if (ts && ts.targetFlooded) sc += 15;
      candidates.push({
        id: 'high-route',
        title: `高台避難点（${pk.titleLabel}・標高${pk.elev ?? '?'}m）`,
        type: '時間内高台ルート',
        lat: pk.lat, lng: pk.lng,
        score: Math.round(sc),
        distM: pk.roadDistM, walkMin: pk.estMin, deltaAlt: pk.deltaAlt,
        pros: `現在地比 +${gain}m の高台へ ${pk.timeStr}（実距離${pk.roadDistM}m）で到達可能。`,
        cons: pk.breakdown.offroad.distM > 0 ? `後半に未舗装A*区間 ${pk.breakdown.offroad.distM}m あり（夜間・雨天注意）。` : '屋外高台のため雨風・寒さ対策が必要。'
      });
    }

    const floodNeed = $('layer-flood').checked || rainMm >= 5;
    const tsunamiNeed = $('layer-tsunami').checked || Boolean(ts && ts.targetFlooded) || Boolean(eq && eq.tsunamiForecast && eq.tsunamiForecast.estHeightM >= 3);
    const landNeed = $('layer-debris').checked || $('layer-steep').checked || rainMm >= 10;

    state.evacuations.forEach((s, idx) => {
      const fl = s.flags || {};
      let sc = 80 - Math.min(28, s.distM / 45);
      const ngReasons = [];
      if (s.deltaAlt !== null) {
        if (s.deltaAlt >= 10) sc += 14;
        else if (s.deltaAlt >= 0) sc += 4;
        else if (s.deltaAlt < -3) {
          sc -= (tsunamiNeed || floodNeed) ? 35 : 14;
          ngReasons.push(`現在地より低地 (Δ${s.deltaAlt}m)`);
        }
      }
      if (tsunamiNeed && !fl.tsunami) { sc -= 32; ngReasons.push('津波非対応'); }
      if (floodNeed && !fl.flood) { sc -= 28; ngReasons.push('洪水非対応'); }
      if (landNeed && !fl.landslide) { sc -= 24; ngReasons.push('土砂非対応'); }
      if (eq && !fl.quake) { sc -= 20; ngReasons.push('地震非対応'); }

      candidates.push({
        id: `shelter-${idx}`,
        title: s.name,
        type: '指定緊急避難場所',
        lat: s.lat, lng: s.lng,
        score: Math.round(sc),
        distM: s.distM, walkMin: s.walkMin, deltaAlt: s.deltaAlt,
        flags: fl,
        ngReasons,
        pros: `徒歩約${s.walkMin}分（${s.distM}m / ${s.bearing.dir}）・標高差 ${s.deltaAlt !== null ? (s.deltaAlt >= 0 ? '+' : '') + s.deltaAlt + 'm' : 'N/A'}`,
        cons: ngReasons.length ? ngReasons.join('・') : '特段の重大欠格なし'
      });
    });

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0] || null;
    const worstNg = candidates.find((c) => c !== best && (c.ngReasons && c.ngReasons.length > 0)) || (candidates.length > 1 ? candidates[candidates.length - 1] : null);
    return { best, worstNg, candidates, isNight, rainMm };
  }

  async function runAiInstantEvacNav() {
    if (!state.hasTarget) {
      $('ai-evac-status').textContent = '先に住所検索または「⌖ 地点解析」で監視地点を設定してください。';
      return;
    }
    const btn = $('btn-ai-instant-evac');
    if (btn) { btn.disabled = true; btn.textContent = '最善避難先を即断中...'; }
    $('ai-evac-status').textContent = '時刻・天候・標高差・避難所適格性・災害状況を総合判定中...';

    const dec = computeBestEvacuationDecision();
    const cardEl = $('ai-evac-best-card');
    if (dec.best && cardEl) {
      cardEl.classList.remove('hidden');
      const ngHtml = dec.worstNg
        ? `<div class="aeb-ng">⚠ 避けるべき候補: <b>${dec.worstNg.title}</b>（${dec.worstNg.cons}）</div>`
        : '';
      cardEl.innerHTML =
        `<div class="aeb-kicker">✓ INSTANT BEST CHOICE // 今この瞬間の最善の1択</div>` +
        `<div class="aeb-title">${dec.best.title}</div>` +
        `<div>${dec.best.pros}</div>` +
        ngHtml +
        `<button id="btn-focus-best-evac" class="btn-aqua" style="width:100%; margin-top:7px; padding:5px 8px; font-size:11px;">📍 最善先へマップ移動</button>`;
      if ($('btn-focus-best-evac')) {
        $('btn-focus-best-evac').addEventListener('click', () => {
          map.flyTo([dec.best.lat, dec.best.lng], 16, { duration: 0.75 });
        });
      }
    }

    const builtinEvac = (reason) => {
      const lines = [];
      lines.push('### 1. 最善の1択と即断理由');
      if (dec.best) {
        lines.push(`- **推奨先**: **${dec.best.title}**（${dec.best.type}／${dec.best.pros}）`);
        lines.push(`- **環境条件**: ${dec.isNight ? '夜間（視界不良・舗装路優先）' : '昼間'} ／ 降水 ${dec.rainMm}mm/h ／ 現在地標高 ${state.elevation ?? '?'}m`);
      } else {
        lines.push('- 周辺避難所データが未取得です。左「津波」タブの「時間内の高台を探索」を実行してください。');
      }
      if (reason) lines.push(`- （注記: ${reason}）`);
      if (dec.worstNg) {
        lines.push('### 2. 近いが避けるべきNG候補');
        lines.push(`- **${dec.worstNg.title}**: ${dec.worstNg.cons} のため、無条件に最寄りだからと向かうのは危険です。`);
      }
      lines.push('### 3. 今すぐ動くための注意点');
      lines.push(`- ${dec.isNight ? 'ヘッドライト・懐中電灯で足元を照らし、側溝やブロック塀から離れて' : '落下物・ガラス片に注意し、'}必ず徒歩で移動してください。`);
      return lines.join('\n');
    };

    const res = await callUnifiedAi({
      systemPrompt: 'あなたは緊急避難の即断ナビゲーターAIです。提供された実測データのみに基づき、「今この瞬間に迷わず向かうべき最善の1択」と「近くても避けるべきNG候補とその理由」を日本語で極めて簡潔（250字以内）に断言してください。',
      userPrompt: '次の実測候補リストから、1. 最善の1択と理由、2. 避けるべきNG候補と理由、3. 移動時の注意点を簡潔に出力してください:\n```json\n' + JSON.stringify({
        address: state.address, elevationM: state.elevation,
        isNight: dec.isNight, rainMmH: dec.rainMm,
        activeQuake: state.activeQuake ? { shindo: state.activeQuake.shindo, mag: state.activeQuake.mag } : null,
        activeTsunami: state.activeTsunami && state.activeTsunami.simData ? { heightM: state.activeTsunami.heightM, targetFlooded: state.activeTsunami.simData.targetFlooded, rank: state.activeTsunami.simData.safetyRank } : null,
        rankedCandidates: dec.candidates
      }, null, 2) + '\n```',
      builtinGenerator: builtinEvac
    });

    if (btn) { btn.disabled = false; btn.textContent = '✦ 今この瞬間の最善避難先を即断'; }
    if (!res.ok) {
      $('ai-evac-status').innerHTML = `<span style="color:#ff5c77;">判定エラー: ${res.error}</span>`;
      return;
    }
    $('ai-evac-status').innerHTML = `<span style="color:#00ff66;">✓ 即断完了 (${res.metaHeader})</span>`;
    $('ai-evac-result').innerHTML = renderAiDiagnosisMarkdown(res.text, res.metaHeader);
    $('ai-evac-result').classList.remove('hidden');
  }

  // =========================================================
  // v3.0 AI Feature C: Regional Incident & Safety Briefing (AI 治安・危険箇所ブリーフィング)
  // =========================================================
  async function runAiIncidentBriefing() {
    if (!state.hasTarget) {
      $('ai-incident-status').textContent = '先に住所検索または「⌖ 地点解析」で監視地点を設定してください。';
      return;
    }
    const btn = $('btn-ai-incident-brief');
    if (btn) { btn.disabled = true; btn.textContent = 'AIブリーフィング生成中...'; }
    $('ai-incident-status').textContent = '地域報道・踏切・主要交差点・治安インフラを要約解析中...';

    const newsItems = state.incidents.filter((i) => i.kind === '報道インテル');
    const trafficItems = state.incidents.filter((i) => i.kind !== '報道インテル');
    const isNight = (new Date().getHours() >= 18 || new Date().getHours() < 5);

    const builtinInc = (reason) => {
      const lines = [];
      lines.push('### 1. 直近の地域インシデント 3行ブリーフィング');
      lines.push(`- **報道件数**: ${state.address}周辺で **${newsItems.length}件** の地域報道、**${trafficItems.length}箇所** の実測交通危険点（踏切・主要交差点）を検出。`);
      if (newsItems.length) {
        const titles = newsItems.slice(0, 2).map((n) => `「${n.title.slice(0, 34)}」`).join(' / ');
        lines.push(`- **主要トピック**: ${titles} などが報告されており、周辺道路・火災・防犯面の警戒が必要です。`);
      } else {
        lines.push('- **主要トピック**: 直近で重大な事件・火災報道は少ないものの、夜間の死角や交通事故への基本警戒を維持してください。');
      }
      lines.push(`- **緊急拠点距離**: 警察 ${state.facilities.police ? state.facilities.police.distM + 'm' : '1.5km圏外'} ／ 消防 ${state.facilities.fire ? state.facilities.fire.distM + 'm' : '1.5km圏外'} ／ 医療 ${state.facilities.hospital ? state.facilities.hospital.distM + 'm' : '1.5km圏外'}。`);
      if (reason) lines.push(`- （注記: ${reason}）`);

      lines.push('### 2. 避難・夜間移動時に避けるべき危険箇所');
      if (trafficItems.length) {
        trafficItems.slice(0, 3).forEach((t) => lines.push(`- **${t.kind}**: ${t.title}（${t.badge}）— 地震・停電時の遮断機閉鎖や信号滅灯による渋滞・衝突リスク。`));
      } else {
        lines.push('- 半径1km圏内に踏切・主要信号の密集はありませんが、幹線道路横断時は信号停止に注意。');
      }
      lines.push('### 3. 防犯・交通安全の実践チェック（3点）');
      lines.push(`1. ${isNight ? '現在は夜間帯のため、街灯の多い大通り・人目のあるルートを優先する。' : '通学・帰宅時間帯の主要交差点では右左折車と死角に注意する。'}`);
      lines.push('2. 災害避難時は**踏切を渡らずに済む側の避難先**を優先し、遮断機閉じ込めを回避する。');
      lines.push('3. 自治体の公開CSV（不審者・事故マップ等）を読み込むと、ピンポイントで赤色パルス監視に追加可能。');
      return lines.join('\n');
    };

    const res = await callUnifiedAi({
      systemPrompt: 'あなたは地域の防犯・防災インテリジェンス分析官です。提供された地域報道タイトル・踏切/主要交差点の実測データ・緊急施設距離のみを根拠に、捏造せず簡潔にブリーフィングしてください。',
      userPrompt: [
        '以下の地域インシデント実測データを要約し、次の3項目で簡潔に回答してください：',
        '### 1. 直近の地域インシデント 3行ブリーフィング',
        '### 2. 避難・夜間移動時に避けるべき危険箇所',
        '### 3. 防犯・交通安全の実践チェック（3点）',
        '',
        '```json',
        JSON.stringify({
          location: state.address,
          isNight,
          newsReports: newsItems.map((n) => ({ title: n.title, badge: n.badge })),
          trafficHazards: trafficItems.map((t) => ({ kind: t.kind, title: t.title, badge: t.badge })),
          noiseWarnings: state.noise ? state.noise.warnings : [],
          emergencyFacilities: state.facilities
        }, null, 2),
        '```'
      ].join('\n'),
      builtinGenerator: builtinInc
    });

    if (btn) { btn.disabled = false; btn.textContent = '✦ AI治安・危険ブリーフィング生成'; }
    if (!res.ok) {
      $('ai-incident-status').innerHTML = `<span style="color:#ff5c77;">要約エラー: ${res.error}</span>`;
      return;
    }
    $('ai-incident-status').innerHTML = `<span style="color:#00ff66;">✓ 生成完了 (${res.metaHeader})</span>`;
    $('ai-incident-result').innerHTML = renderAiDiagnosisMarkdown(res.text, res.metaHeader);
    $('ai-incident-result').classList.remove('hidden');
  }

  // =========================================================
  // v3.0 AI Feature D: Bases 1~3 Honest Safety Comparison (拠点1〜3 本音の安全性比較鑑定)
  // =========================================================
  async function evaluateSingleBaseMetrics(slotLabel, lat, lng, address) {
    const [elev, ground, shelters, osmEls] = await Promise.all([
      fetchElevation(lat, lng),
      fetchGroundInfo(lat, lng),
      fetchGsiOfficialShelters(lat, lng),
      fetchOsmContext(lat, lng)
    ]);

    const topShelter = shelters[0] || null;
    const noiseDist = { majorRoad: 9999, railway: 9999, industrial: 9999 };
    let hospDist = 9999, shopDist = 9999;
    if (Array.isArray(osmEls)) {
      for (const el of osmEls) {
        const eLat = el.lat ?? el.center?.lat;
        const eLng = el.lon ?? el.center?.lon;
        if (eLat == null || eLng == null) continue;
        const dM = Math.round(calcDistanceKm(lat, lng, eLat, eLng) * 1000);
        const tg = el.tags || {};
        if (['hospital', 'clinic'].includes(tg.amenity) && dM < hospDist) hospDist = dM;
        if (['supermarket', 'convenience'].includes(tg.shop) && dM < shopDist) shopDist = dM;
        if (['motorway', 'trunk', 'primary'].includes(tg.highway) && dM < noiseDist.majorRoad) noiseDist.majorRoad = dM;
        if (['rail', 'subway', 'tram'].includes(tg.railway) && dM < noiseDist.railway) noiseDist.railway = dM;
        if (tg.landuse === 'industrial' && dM < noiseDist.industrial) noiseDist.industrial = dM;
      }
    }

    let sGround = 82;
    if (ground && ground.arv) {
      if (ground.arv >= 2.0) sGround -= 28;
      else if (ground.arv >= 1.5) sGround -= 14;
      else sGround += 8;
    }
    if (elev !== null && elev < 5) sGround -= 15;
    sGround = Math.min(98, Math.max(30, sGround));

    let sEnv = 92;
    if (noiseDist.majorRoad <= 120) sEnv -= 25;
    else if (noiseDist.majorRoad <= 300) sEnv -= 8;
    if (noiseDist.railway <= 150) sEnv -= 22;
    if (noiseDist.industrial <= 350) sEnv -= 15;
    sEnv = Math.max(25, sEnv);

    let sEvac = 56;
    if (topShelter && topShelter.distM <= 500) sEvac += 24;
    else if (topShelter && topShelter.distM <= 1200) sEvac += 14;
    if (hospDist <= 1200) sEvac += 10;
    if (shopDist <= 800) sEvac += 8;
    sEvac = Math.min(98, sEvac);

    const avg = Math.round((sGround + sEnv + sEvac) / 3);
    const rank = avg >= 78 ? 'A' : (avg >= 60 ? 'B' : 'C');

    return {
      slotLabel, address, lat, lng,
      elev,
      arv: ground && ground.arv ? Number(ground.arv.toFixed(2)) : null,
      jname: ground && ground.jname ? ground.jname : '取得圏外',
      nearestShelter: topShelter ? `${topShelter.name} (${topShelter.distM}m)` : '3.5km圏外',
      shelterDistM: topShelter ? topShelter.distM : 9999,
      hospDistM: hospDist < 9999 ? hospDist : null,
      sGround, sEnv, sEvac, avg, rank
    };
  }

  async function runAiBasesComparison() {
    const targets = [];
    state.bases.forEach((slot, idx) => {
      if (slot && slot.data) {
        targets.push({ slotLabel: `拠点${idx + 1}`, ...slot.data });
      }
    });
    if (state.hasTarget && targets.length < 3) {
      const dup = targets.some((t) => calcDistanceKm(t.lat, t.lng, state.lat, state.lng) < 0.08);
      if (!dup) {
        targets.push({ slotLabel: '現在表示地点', lat: state.lat, lng: state.lng, address: state.address });
      }
    }

    if (!targets.length) {
      $('bases-compare-status').textContent = '比較対象がありません。先に住所検索・地点解析を行い、拠点1〜3へ登録してください。';
      return;
    }

    const btn = $('btn-run-bases-compare');
    if (btn) { btn.disabled = true; btn.textContent = '全拠点の実測データ取得＆AI鑑定中...'; }
    $('bases-compare-status').textContent = `${targets.length}地点の標高・J-SHIS地盤・避難所・OSMインフラを並列実測中...`;
    $('btn-export-bases-pdf').classList.add('hidden');

    const rows = await Promise.all(targets.map((t) => evaluateSingleBaseMetrics(t.slotLabel, t.lat, t.lng, t.address)));
    const sorted = [...rows].sort((a, b) => b.avg - a.avg);

    const tblWrap = $('bases-compare-table-wrap');
    tblWrap.innerHTML = `
      <table class="bc-table">
        <thead>
          <tr>
            <th>拠点</th><th>住所</th><th>総合判定</th><th>標高</th><th>地盤増幅率(地形)</th><th>最寄避難所</th><th>地盤/環境/避難</th>
          </tr>
        </thead>
        <tbody>
          ${sorted.map((r, i) => `
            <tr>
              <td><b>${i === 0 ? '👑 ' : ''}${r.slotLabel}</b></td>
              <td>${r.address}</td>
              <td><span class="bc-rank-pill rank-${r.rank.toLowerCase()}">${r.rank}</span> <b>${r.avg}点</b></td>
              <td>${r.elev !== null ? r.elev + 'm' : 'N/A'}</td>
              <td>${r.arv !== null ? r.arv : 'N/A'} (${r.jname})</td>
              <td>${r.nearestShelter}</td>
              <td>${r.sGround} / ${r.sEnv} / ${r.sEvac}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    tblWrap.classList.remove('hidden');

    $('bases-compare-status').textContent = '実測比較完了 // AIによる本音の安全性比較鑑定を生成中...';

    const builtinCompare = (reason) => {
      const lines = [];
      const top = sorted[0];
      const bot = sorted[sorted.length - 1];
      lines.push('### 1. 本音の総合生存ランキング');
      sorted.forEach((r, idx) => {
        lines.push(`${idx + 1}. **${r.slotLabel}（${r.address}）** — 判定 **${r.rank}（${r.avg}点）** ／ 標高 ${r.elev ?? '?'}m ／ 地盤増幅 ${r.arv ?? 'N/A'}`);
      });
      if (sorted.length === 1) {
        lines.push('- （ヒント: 上部バーの「＋」「登録」で拠点2・拠点3を登録すると、複数拠点のガチ比較ができます）');
      }
      if (reason) lines.push(`- （注記: ${reason}）`);

      lines.push('### 2. 各拠点の「最大の強み」と「致命的な弱点（忖度なし）」');
      sorted.forEach((r) => {
        const weak = [];
        if (r.elev !== null && r.elev < 8) weak.push(`低地（標高${r.elev}m）による水害・津波浸水リスク`);
        if (r.arv !== null && r.arv >= 1.7) weak.push(`表層地盤増幅率${r.arv}で揺れが増幅・液状化しやすい`);
        if (r.shelterDistM > 800) weak.push(`最寄避難所まで${r.shelterDistM}mとやや遠い`);
        if (r.sEnv < 75) weak.push('幹線道路・線路・工業地近接による騒音・交通障害リスク');
        const weakTxt = weak.length ? weak.join('、') : '大きな構造的欠点は見当たらず、停電・断水時の長期孤立対策が焦点';
        lines.push(`- **${r.slotLabel}**: 強み＝標高${r.elev ?? '?'}m＆総合${r.avg}点（最寄避難所: ${r.nearestShelter}） ／ 弱点＝**${weakTxt}**。`);
      });

      if (sorted.length >= 2) {
        lines.push('### 3. 災害種別ごとの勝敗');
        const bestQuake = [...sorted].sort((a, b) => (a.arv ?? 1.5) - (b.arv ?? 1.5))[0];
        const bestWater = [...sorted].sort((a, b) => (b.elev ?? 0) - (a.elev ?? 0))[0];
        lines.push(`- **大地震（揺れにくさ）**: **${bestQuake.slotLabel}** が優位（増幅率 ${bestQuake.arv ?? 'N/A'}）。`);
        lines.push(`- **津波・洪水（水害耐性）**: **${bestWater.slotLabel}** が優位（標高 ${bestWater.elev ?? '?'}m）。`);
        lines.push(`- **総合判定**: 現状では **${top.slotLabel}** が最有力、**${bot.slotLabel}** は優先的な補強が必要です。`);
      }

      lines.push('### 4. 今すぐ打つべき現実的な補強策');
      lines.push(`1. ${top.slotLabel}を主拠点（最終合流先）とし、最低3日分の水・非常食・ポータブル電源を集中備蓄。`);
      lines.push('2. 標高が低い・増幅率が高い拠点では、家具固定と5分以内高台ルート・垂直避難先の事前実地確認を徹底。');
      lines.push('3. 拠点間を結ぶ道路が液状化・冠水で寸断された場合の連絡ルール（171・集合基準）を決めておく。');
      return lines.join('\n');
    };

    const res = await callUnifiedAi({
      systemPrompt: 'あなたは不動産防災・危機管理の辛口プロ鑑定士です。提供された複数拠点の実測データのみを根拠に、忖度なしの本音で「生存しやすさ」「致命的な弱点」「災害種別ごとの勝敗」「現実的な補強策」を日本語で比較鑑定してください。データにない事実は絶対に捏造しないでください。',
      userPrompt: [
        '以下の登録拠点の実測データから、次の4項目で本音の比較鑑定を行ってください：',
        '### 1. 本音の総合生存ランキング（決定的な差）',
        '### 2. 各拠点の「最大の強み」と「致命的な弱点（忖度なし）」',
        '### 3. 災害種別ごとの勝敗（大地震 / 水害・津波 / 避難しやすさ）',
        '### 4. 今すぐ打つべき現実的な補強策（3点）',
        '',
        '```json',
        JSON.stringify(sorted, null, 2),
        '```'
      ].join('\n'),
      builtinGenerator: builtinCompare
    });

    if (btn) { btn.disabled = false; btn.textContent = '✦ 実測データを取得して本音比較を実行'; }
    if (!res.ok) {
      $('bases-compare-status').innerHTML = `<span style="color:#ff5c77;">鑑定エラー: ${res.error}</span>`;
      return;
    }

    state.basesCompareCache = { rows: sorted, aiText: res.text, metaHeader: res.metaHeader };
    $('bases-compare-status').innerHTML = `<span style="color:#00ff66;">✓ 鑑定完了 (${res.metaHeader})</span>`;
    $('bases-compare-ai-result').innerHTML = renderAiDiagnosisMarkdown(res.text, res.metaHeader);
    $('bases-compare-ai-result').classList.remove('hidden');
    $('btn-export-bases-pdf').classList.remove('hidden');
  }

  async function exportBasesComparePdf() {
    if (!state.basesCompareCache) return;
    const { rows, aiText, metaHeader } = state.basesCompareCache;
    const nowStr = new Date().toLocaleString('ja-JP');
    const trRows = rows.map((r, i) => `
      <tr>
        <td><b>${i + 1}位 ${r.slotLabel}</b></td>
        <td>${r.address}</td>
        <td><b>${r.rank} (${r.avg}点)</b></td>
        <td>${r.elev !== null ? r.elev + 'm' : 'N/A'}</td>
        <td>${r.arv !== null ? r.arv : 'N/A'} (${r.jname})</td>
        <td>${r.nearestShelter}</td>
      </tr>`).join('');
    const htmlAi = renderAiDiagnosisMarkdown(aiText, metaHeader);
    const pdfHtml = `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><style>
      @page { size: A4; margin: 10mm; }
      body { font-family: "Hiragino Mincho ProN", "Yu Mincho", serif; background:#ffffff; color:#0f172a; margin:0; padding:12px; font-size:11px; line-height:1.5; }
      h1 { font-size:17px; color:#7e22ce; border-bottom:2.5px solid #7e22ce; padding-bottom:5px; margin:0 0 8px 0; }
      table { width:100%; border-collapse:collapse; margin-bottom:12px; font-size:10px; }
      th, td { border:1px solid #cbd5e1; padding:5px 6px; text-align:left; }
      th { background:#f3e8ff; color:#581c87; }
      .ai-diag-meta { font-size:9.5px; color:#6b21a8; margin-bottom:6px; font-family:monospace; }
      .ai-diag-h { font-weight:900; color:#7e22ce; margin-top:9px; margin-bottom:3px; font-size:12px; }
      .ai-diag-li { margin-left:14px; margin-bottom:2px; }
      .ai-diag-p { margin-bottom:4px; }
      .foot { margin-top:10px; border-top:1px solid #cbd5e1; padding-top:4px; font-size:9px; color:#475569; display:flex; justify-content:space-between; }
    </style></head><body>
      <h1>GEO-SENTINEL v3.1 // AI 拠点1〜3「本音の安全性比較」鑑定書</h1>
      <table><thead><tr><th>順位・拠点</th><th>住所</th><th>総合判定</th><th>標高</th><th>地盤増幅率</th><th>最寄避難所</th></tr></thead><tbody>${trRows}</tbody></table>
      <div>${htmlAi}</div>
      <div class="foot"><span>生成日時: ${nowStr}</span><span>GEO-SENTINEL v3.1 AI Appraisal</span></div>
    </body></html>`;
    const res = await api.exportPdf({ html: pdfHtml, defaultFilename: 'GEO-SENTINEL-Bases-Comparison.pdf' });
    if (res.ok) api.notify({ title: 'GEO-SENTINEL // 比較鑑定PDF出力完了', body: 'A4拠点比較鑑定レポートを保存しました', silent: true });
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

    if (typeof state.lastGeoAccuracyM === 'number' && state.lastGeoAccuracyM > 0 && state.lastGeoAccuracyM <= 500) {
      L.circle([state.lat, state.lng], {
        radius: state.lastGeoAccuracyM,
        color: '#00f0ff',
        weight: 1.5,
        dashArray: '4, 4',
        fillColor: '#00f0ff',
        fillOpacity: 0.12,
        interactive: false
      }).addTo(homeGroup);
    }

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

      state.lastGeoAccuracyM = null;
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
    if ($('btn-click-quake')) {
      $('btn-click-quake').classList.toggle('active', mode === 'quake');
      $('btn-click-quake').textContent = mode === 'quake'
        ? '✕ 震源指定中… 地図をクリック（再押下で解除）'
        : '✕ 地図で震源をクリックして開始';
    }
    if ($('btn-click-tsunami')) {
      $('btn-click-tsunami').classList.toggle('active', mode === 'tsunami');
      $('btn-click-tsunami').textContent = mode === 'tsunami'
        ? '◎ 波源指定中… 地図の海をクリック（再押下で解除）'
        : '◎ 地図で波源をクリックして開始';
    }
    if ($('btn-tsunami-pick-dest')) $('btn-tsunami-pick-dest').classList.toggle('btn-aqua', mode === 'tsunami-dest');
    if (mode === 'point') {
      $('pick-banner-text').textContent = '⌖ 地図上の調べたい場所をクリックしてください（任意の地点の危険度を即時解析）';
      $('pick-banner').classList.remove('hidden');
      $('map').style.cursor = 'crosshair';
    } else if (mode === 'quake') {
      $('pick-banner-text').textContent = `✕ 地図上の好きな場所をクリックして震源を指定してください（想定震度${state.simShindo}・深さ${state.simDepth}km）`;
      $('pick-banner').classList.remove('hidden');
      $('map').style.cursor = 'crosshair';
    } else if (mode === 'tsunami') {
      $('pick-banner-text').textContent = `◎ 地図上の好きな海域をクリックして津波波源を指定してください（想定津波高 ${state.simTsunamiHeight}m）`;
      $('pick-banner').classList.remove('hidden');
      $('map').style.cursor = 'crosshair';
    } else if (mode === 'tsunami-dest') {
      $('pick-banner-text').textContent = '▲ 地図上の逃げたい高台・目的地をクリックしてください（道路沿い距離・高低差込み到着時間を算出）';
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
  if ($('btn-tsunami-pick-dest')) {
    $('btn-tsunami-pick-dest').addEventListener('click', () => {
      if (!state.hasTarget) {
        $('tsunami-peak-info').textContent = '先に住所検索または「⌖ 地点解析」で出発地点を設定してください。';
        return;
      }
      setMapClickMode(state.mapClickMode === 'tsunami-dest' ? null : 'tsunami-dest');
    });
  }
  $('btn-pick-cancel').addEventListener('click', () => setMapClickMode(null));

  map.on('click', async (e) => {
    if (!state.mapClickMode) return;
    const mode = state.mapClickMode;
    setMapClickMode(null);
    const { lat, lng } = e.latlng;
    if (mode === 'point') {
      state.lastGeoAccuracyM = null;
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
        place: `指定波源 (${lat.toFixed(2)}, ${lng.toFixed(2)})`,
        isCustomSource: true
      });
    } else if (mode === 'tsunami-dest') {
      routeToCustomTsunamiPoint(lat, lng);
    }
  });

  function hideGeoNoticeBanner() {
    if ($('geo-notice-banner')) $('geo-notice-banner').classList.add('hidden');
  }

  function showGeoNoticeBanner(message) {
    if ($('geo-notice-text')) $('geo-notice-text').textContent = message;
    if ($('geo-notice-banner')) $('geo-notice-banner').classList.remove('hidden');
  }

  if ($('btn-geo-open-os-settings')) {
    $('btn-geo-open-os-settings').addEventListener('click', () => {
      if (api && typeof api.openLocationSettings === 'function') {
        api.openLocationSettings();
      }
    });
  }
  if ($('btn-geo-retry')) {
    $('btn-geo-retry').addEventListener('click', () => {
      hideGeoNoticeBanner();
      locateCurrentPosition();
    });
  }
  if ($('btn-geo-notice-close')) {
    $('btn-geo-notice-close').addEventListener('click', hideGeoNoticeBanner);
  }

  function tryBrowserGeolocation(timeoutMs = 2500) {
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
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 }
      );
    });
  }

  async function locateCurrentPosition() {
    const btn = $('btn-locate');
    btn.textContent = 'OS測位中...';
    hideGeoNoticeBanner();
    $('tele-address').textContent = 'OS高精度位置情報（macOS CoreLocation / Windows位置情報）を取得中...（初回は許可ダイアログで「許可」を押してください）';

    // Priority 1: Native OS CoreLocation (Mac) / WinRT Geolocator (Win) directly via main process
    let loc = null;
    if (api && typeof api.getLocation === 'function') {
      loc = await api.getLocation();
    }
    if (!loc || !loc.ok) {
      const bLoc = await tryBrowserGeolocation(2500);
      if (bLoc && bLoc.ok) loc = bLoc;
    }

    btn.textContent = '◎ 現在地';
    if (!loc || !loc.ok || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') {
      const errDetail = (loc && loc.error) ? `（${loc.error}）` : '';
      $('tele-address').textContent = `現在地を取得できませんでした${errDetail}`;
      showGeoNoticeBanner(`⚠ OS位置情報を取得できませんでした${errDetail}。システム設定で位置情報を許可するか、地図URL/座標を検索欄に貼り付けてください。`);
      return;
    }

    const isNativeOs = (loc.source === 'macos-corelocation' || loc.source === 'windows-os' || loc.source === 'browser-os');
    state.lastGeoAccuracyM = isNativeOs && typeof loc.accuracy === 'number' ? Math.round(loc.accuracy) : null;

    const label = await reverseGeocodeFull(loc.lat, loc.lng);
    const displayLabel = label || loc.cityLabel || `現在地 (${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)})`;
    $('address-input').value = displayLabel;

    const prevLat = state.hasTarget ? state.lat : map.getCenter().lat;
    const prevLng = state.hasTarget ? state.lng : map.getCenter().lng;
    const dur = startBaseFlightFx(prevLat, prevLng, loc.lat, loc.lng, displayLabel, null);
    await scanLocation(loc.lat, loc.lng, displayLabel, true, { flyDuration: dur });

    const accStr = (typeof loc.accuracy === 'number' && loc.accuracy > 0) ? ` ±${Math.round(loc.accuracy)}m` : '';
    if (loc.source === 'macos-corelocation') {
      hideGeoNoticeBanner();
      $('tele-address').textContent = `解析地点: ${displayLabel} [macOS CoreLocation 高精度${accStr}]`;
    } else if (loc.source === 'windows-os') {
      hideGeoNoticeBanner();
      $('tele-address').textContent = `解析地点: ${displayLabel} [Windows OS 高精度測位${accStr}]`;
    } else if (loc.source === 'ip') {
      const reason = loc.nativeError ? `理由: ${loc.nativeError}` : 'OS位置情報が未許可またはWi-Fiオフのため';
      $('tele-address').textContent = `解析地点: ${displayLabel} [IP測位(プロバイダ拠点) // OS位置情報許可で高精度化可]`;
      showGeoNoticeBanner(`⚠ プロバイダ位置(IP測位)にフォールバック中（${reason}）—「GEO-SENTINEL 現在地測位」を許可して再測位するか、ピンを自宅へドラッグして「登録」してください。`);
    } else {
      hideGeoNoticeBanner();
      $('tele-address').textContent = `解析地点: ${displayLabel} [OS高精度測位${accStr}]`;
    }
  }
  $('btn-locate').addEventListener('click', locateCurrentPosition);

  // =========================================================
  // Official Data APIs (+ Direct Coordinate & Google/Apple Maps URL Support v3.1)
  // =========================================================
  function parseDirectCoordinatesOrMapUrl(rawQuery) {
    const q = String(rawQuery || '').trim()
      .replace(/[，、]/g, ',')
      .replace(/　/g, ' ');

    const inJapanOrValid = (la, ln) => (
      !Number.isNaN(la) && !Number.isNaN(ln) &&
      la >= -90 && la <= 90 && ln >= -180 && ln <= 180
    );

    // 1. Raw lat, lng (e.g. "33.5184, 130.5349" or "33.5184 130.5349")
    const rawPair = q.match(/^(-?\d{1,2}\.\d+)\s*[,\s]\s*(-?\d{1,3}\.\d+)$/);
    if (rawPair) {
      const la = Number(rawPair[1]), ln = Number(rawPair[2]);
      if (inJapanOrValid(la, ln)) return { lat: la, lng: ln };
    }

    // 2. Google Maps / Apple Maps URLs (@lat,lng / !3dlat!4dlng / ll=lat,lng / q=lat,lng / coordinate=lat,lng)
    const patterns = [
      /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
      /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
      /[?&](?:ll|sll|q|query|coordinate)=(-?\d{1,2}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i
    ];
    for (const pat of patterns) {
      const m = q.match(pat);
      if (m) {
        const la = Number(m[1]), ln = Number(m[2]);
        if (inJapanOrValid(la, ln)) return { lat: la, lng: ln };
      }
    }
    return null;
  }

  async function geocodeAddress(query) {
    let q = query.trim();
    if (!q) return null;

    // Clear accuracy circle when user searches manually
    state.lastGeoAccuracyM = null;

    // Support direct coordinates or Google Maps / Apple Maps URL paste (1-meter exact!)
    const directCoord = parseDirectCoordinatesOrMapUrl(q);
    if (directCoord) {
      const resolvedAddr = await reverseGeocodeFull(directCoord.lat, directCoord.lng);
      return {
        lat: directCoord.lat,
        lng: directCoord.lng,
        title: resolvedAddr || `指定座標 (${directCoord.lat.toFixed(5)}, ${directCoord.lng.toFixed(5)})`
      };
    }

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
    if (state.activeQuake) {
      const q = state.activeQuake;
      q.distKm = calcDistanceKm(lat, lng, q.lat, q.lng);
      q.sArrivalSec = Math.sqrt(q.distKm * q.distKm + q.depth * q.depth) / (q.sSpeed || 3.5);
      $('quake-dist-text').textContent = `拠点まで ${Math.round(q.distKm)}km ｜ P波(青) 6.0km/s・S波(赤) 3.5km/s`;
      state.pinCalloutLastKey = '';
    }
    if (state.activeTsunami && state.activeTsunami.simData) {
      state.pinCalloutLastKey = '';
    }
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

  let whCanvasBoxW = 58;
  let whCanvasBoxH = 48;
  let whLastDrawAt = 0;

  function animateWeatherMiniFx(nowTs) {
    if (!whCtx || !state.weather || $('weather-hud').classList.contains('hidden')) {
      requestAnimationFrame(animateWeatherMiniFx);
      return;
    }
    const nowMs = typeof nowTs === 'number' ? nowTs : performance.now();
    if (nowMs - whLastDrawAt < 42) {
      requestAnimationFrame(animateWeatherMiniFx);
      return;
    }
    whLastDrawAt = nowMs;

    const cw = Math.max(36, whCanvasBoxW);
    const ch = Math.max(32, whCanvasBoxH);
    if (whCanvas.width !== cw || whCanvas.height !== ch) {
      whCanvas.width = cw;
      whCanvas.height = ch;
    }

    const t = nowMs / 1000;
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

  // =========================================================
  // v3.3.1: Pin-Anchored Earthquake & Tsunami Damage Forecast Engine
  // =========================================================
  function jmaInstrumentalToLabel(iJma) {
    if (iJma >= 6.5) return '7';
    if (iJma >= 6.0) return '6強';
    if (iJma >= 5.5) return '6弱';
    if (iJma >= 5.0) return '5強';
    if (iJma >= 4.5) return '5弱';
    if (iJma >= 3.5) return '4';
    if (iJma >= 2.5) return '3';
    if (iJma >= 1.5) return '2';
    if (iJma >= 0.5) return '1';
    return '0';
  }

  // Si & Midorikawa (1999) PGV600 + J-SHIS ARV + Fujimoto & Midorikawa (2005) PGV->I_JMA
  function estimateLocalQuakeImpactAtPin(q) {
    if (!q || !state.hasTarget) return null;
    const distKm = calcDistanceKm(state.lat, state.lng, q.lat, q.lng);
    const depthKm = Math.max(5, Number(q.depth) || 20);
    const mag = Number(q.mag) || 6.5;
    const arvIsReal = Boolean(state.groundInfo && typeof state.groundInfo.arv === 'number' && state.groundInfo.arv > 0);
    const arv = arvIsReal ? state.groundInfo.arv : 1.35;

    const faultHalfKm = 0.5 * Math.pow(10, 0.5 * mag - 1.85);
    const effHoriz = Math.max(0, distKm - faultHalfKm * 0.8);
    const effDepth = Math.max(3.5, depthKm - faultHalfKm * 0.45);
    const xKm = Math.sqrt(effHoriz * effHoriz + effDepth * effDepth);

    const log10Pgv600 =
      0.58 * mag +
      0.0038 * Math.min(100, depthKm) -
      Math.log10(xKm + 0.0028 * Math.pow(10, 0.50 * mag)) -
      0.002 * xKm -
      1.29;
    const pgv = Math.max(0.05, Math.pow(10, log10Pgv600) * arv);
    const iJma = Math.max(0.0, Math.min(7.2, 2.68 + 1.72 * Math.log10(pgv)));
    const localShindo = jmaInstrumentalToLabel(iJma);

    let sevClass = 'sev-safe';
    let buildingText = '屋内被害はほぼなし（棚の小物落下程度）';
    let infraText = 'ライフライン影響はほぼなし';

    if (iJma >= 6.0) {
      sevClass = 'sev-critical';
      buildingText = '耐震性の低い木造の全半壊・外壁/ブロック塀倒壊・家具の激しい飛散転倒';
      infraText = '広域停電・断水・ガス遮断・道路寸断の恐れ極めて高';
    } else if (iJma >= 5.5) {
      sevClass = 'sev-critical';
      buildingText = '固定していない家具の大部分が転倒・ブロック塀倒壊・窓ガラス破損多発';
      infraText = '停電・断水・エレベーター閉じ込め・交通マヒ警戒';
    } else if (iJma >= 5.0) {
      sevClass = 'sev-high';
      buildingText = '棚の食器/本が多数落下・未固定タンス転倒・ブロック塀損壊リスク';
      infraText = '一部地域で停電・水道管破損・エレベーター停止';
    } else if (iJma >= 4.5) {
      sevClass = 'sev-high';
      buildingText = '棚の物落下・補強なしブロック塀ひび割れ・照明の激しい揺れ';
      infraText = 'ガスメーター自動遮断・鉄道運転見合わせ注意';
    } else if (iJma >= 3.5) {
      sevClass = 'sev-mid';
      buildingText = '座りの悪い置物が倒れる程度・建物の構造被害ほぼなし';
      infraText = '鉄道の一時安全確認停止程度';
    }

    // Liquefaction risk from J-SHIS ARV + estimated intensity
    let liqTag = '低';
    if (iJma >= 5.0 && arv >= 1.8) liqTag = '極めて高（噴砂・地盤沈下警戒）';
    else if (iJma >= 4.5 && arv >= 1.55) liqTag = '中〜高（軟弱地盤・道路段差注意）';
    else if (iJma >= 5.5 && arv >= 1.35) liqTag = 'やや注意';

    // Tsunami linkage line
    let tsunamiLine = '震源の津波リスクを判定中...';
    const tf = q.tsunamiForecast;
    if (tf) {
      if (tf.estHeightM >= 3) {
        if (state.elevation !== null) {
          const margin = state.elevation - tf.estHeightM;
          tsunamiLine = margin < 2
            ? `<b style="color:#ff5c77;">⚠ 津波予想 ${tf.estHeightM}m</b>（標高${state.elevation}m → 浸水危険・即高台避難）`
            : `<b style="color:#00f0ff;">🌊 津波予想 ${tf.estHeightM}m</b>（標高${state.elevation}m・余裕+${margin.toFixed(1)}m／低地注意）`;
        } else {
          tsunamiLine = `<b style="color:#00f0ff;">🌊 津波予想 ${tf.estHeightM}m</b>（${tf.grade}・沿岸約${tf.estArrivalMin}分）`;
        }
      } else {
        tsunamiLine = `${tf.riskLevel}（直接津波の心配は低い見込み）`;
      }
    }

    const hypoDist = Math.sqrt(distKm * distKm + depthKm * depthKm);
    const pArrivalSec = hypoDist / (q.pSpeed || 6.0);
    const sArrivalSec = hypoDist / (q.sSpeed || 3.5);

    return {
      distKm, depthKm, iJma, localShindo, pgv, arv, arvIsReal,
      sevClass, buildingText, infraText, liqTag, tsunamiLine,
      pArrivalSec, sArrivalSec
    };
  }

  function sampleLiveTsunamiPinStatus(ts) {
    if (!ts || !ts.simData || !state.hasTarget) return null;
    const sd = ts.simData;
    const simSec = ts.simElapsedSec || 0;

    // Pick highest-resolution layer that actually contains the pinned location
    let bestLayer = null;
    if (sd.viewportHdLayer && sd.viewportHdLayer.latLngToCell && sd.viewportHdLayer.latLngToCell(state.lat, state.lng).inBounds) {
      bestLayer = sd.viewportHdLayer;
    } else if (sd.targetDetailLayer && sd.targetDetailLayer.latLngToCell && sd.targetDetailLayer.latLngToCell(state.lat, state.lng).inBounds) {
      bestLayer = sd.targetDetailLayer;
    } else if (sd.broadLayer && sd.broadLayer.latLngToCell && sd.broadLayer.latLngToCell(state.lat, state.lng).inBounds) {
      bestLayer = sd.broadLayer;
    }

    let flooded = sd.targetFlooded;
    let maxDepthM = sd.targetDepthM || 0;
    let arrivalSec = sd.targetArrivalSec;
    let liveDepthM = 0;
    let isResidual = false;

    if (bestLayer) {
      const cell = bestLayer.latLngToCell(state.lat, state.lng);
      const tid = cell.r * bestLayer.cols + cell.c;
      const arr = bestLayer.arrivalGrid[tid];
      if (!bestLayer.seaMask[tid] && Number.isFinite(arr) && bestLayer.depthGrid[tid] > 0.08) {
        const effElev = state.elevation !== null ? state.elevation : bestLayer.elevGrid[tid];
        const localPeak = (bestLayer.localWaveHGrid[tid] || ts.heightM) * 1.28;
        if (effElev === null || Number.isNaN(effElev) || effElev < localPeak + 0.5) {
          flooded = true;
          arrivalSec = arr;
          maxDepthM = Math.max(0.2, Math.min(localPeak, bestLayer.depthGrid[tid]));
          if (bestLayer.instDepthBuf && bestLayer.instDepthBuf[tid] > 0.06) {
            liveDepthM = bestLayer.instDepthBuf[tid];
            isResidual = Boolean(bestLayer.residualFlagBuf && bestLayer.residualFlagBuf[tid]);
          }
        }
      }
    }

    const elevStr = state.elevation !== null ? `${state.elevation}m` : 'N/A';
    let sevClass = 'sev-safe';
    let bigVal = '浸水なし';
    let bigSub = `判定 ${sd.safetyRank}`;
    let liveStatus = '';
    let liveHit = false;
    let liveMeta = '';
    let damageText = '';
    let waterText = '';
    let evacText = '';

    if (flooded) {
      sevClass = maxDepthM >= 2.0 ? 'sev-critical' : 'sev-high';
      bigVal = `最大 ${maxDepthM.toFixed(1)}m`;
      bigSub = liveDepthM > 0.08 ? `現在 ${liveDepthM.toFixed(1)}m` : `標高 ${elevStr}`;

      const remain = (arrivalSec || sd.coastArrivalSec) - simSec;
      if (remain > 0) {
        const rm = Math.floor(remain / 60);
        const rs = Math.floor(remain % 60);
        liveStatus = `浸水到達まで あと ${String(rm).padStart(2, '0')}分${String(rs).padStart(2, '0')}秒`;
      } else if (isResidual) {
        liveStatus = `💧 低地残留冠水中 (約 ${liveDepthM.toFixed(1)}m)`;
      } else if (liveDepthM > 0.08) {
        liveStatus = `⚠ 浸水到達中 (現在水深 ${liveDepthM.toFixed(1)}m)`;
        liveHit = true;
      } else {
        liveStatus = `◀ 引き波・一時退水中 (第2波警戒)`;
      }
      liveMeta = `第1波到達 約${Math.max(1, Math.round((arrivalSec || sd.coastArrivalSec) / 60))}分 ／ 標高 ${elevStr}`;

      if (maxDepthM >= 5.0) {
        damageText = '<b>2階まで水没・木造全壊流出</b>の危険（鉄筋3階以上・高台へ即時退避）';
      } else if (maxDepthM >= 2.0) {
        damageText = '<b>1階天井〜2階浸水・車両流出・木造損壊</b>（徒歩移動不能・即時高台避難）';
      } else if (maxDepthM >= 0.5) {
        damageText = '<b>床上浸水・成人でも流水で歩行困難</b>・車両水没（低地滞留厳禁）';
      } else {
        damageText = '<b>床下〜床上浸水・足元すくわれ危険</b>（早めの高台移動推奨）';
      }
      waterText = `第2波MAX 発生約<b>${sd.wave2PeakMin}分</b> ／ 主退水目安 約<b>${sd.mainDrainHours}時間</b>`;

      if (state.tsunamiPeak) {
        const marginMin = Math.round(((arrivalSec || sd.coastArrivalSec) - state.tsunamiPeak.estSec) / 60);
        evacText = marginMin >= 0
          ? `<b style="color:#00ff66;">✓ 高台ルート(${state.tsunamiPeak.timeStr})で余裕 +${marginMin}分</b>`
          : `<b style="color:#ff5c77;">⚠ 現ルート(${state.tsunamiPeak.timeStr})では間に合わず・垂直避難</b>`;
      } else {
        evacText = `「▲ 時間内高台ルート」で逃げ切り可否を即検証可能`;
      }
    } else if (sd.safetyRank === 'B') {
      sevClass = 'sev-mid';
      bigVal = '周辺浸水';
      bigSub = `判定 B / 標高${elevStr}`;
      liveStatus = `直接浸水回避見込み（最寄浸水 ${sd.nearestFloodDistM}m）`;
      liveMeta = `波源距離 約${Math.round(sd.srcToTargetKm)}km ／ 想定波高 ${ts.heightM}m`;
      damageText = `<b>現在地は非浸水</b>だが、${sd.nearestFloodDistM}m先の低地が冠水 → <b>周辺道路寸断・停電・孤立</b>に警戒`;
      waterText = `主退水目安 約<b>${sd.mainDrainHours}時間</b> ／ 警報解除目安 <b>${sd.advisoryLiftText}</b>`;
      evacText = `低地・海岸方面へ絶対に下りず、飲料水と電源を確保して高台待機`;
    } else {
      sevClass = 'sev-safe';
      bigVal = '浸水なし';
      bigSub = `判定 A / 標高${elevStr}`;
      const distNote = sd.targetOutOfRange
        ? `波源から約${Math.round(sd.srcToTargetKm)}km離隔`
        : (sd.nearestFloodDistM < 99000 ? `最寄浸水 ${(sd.nearestFloodDistM / 1000).toFixed(1)}km先` : '周辺広域に浸水なし');
      liveStatus = `高台・地形遮蔽により直接浸水なし`;
      liveMeta = `${distNote} ／ 想定波高 ${ts.heightM}m`;
      damageText = `<b>直接の津波浸水被害なし</b>（地震の揺れ・停電・周辺低地冠水による交通寸断のみ注意）`;
      waterText = `最寄沿岸第1波 約<b>${Math.max(1, Math.round(sd.coastArrivalSec / 60))}分</b> ／ 解除目安 <b>${sd.advisoryLiftText}</b>`;
      evacText = `高台待機を維持（様子見で沿岸・河川へ近づく行動は厳禁）`;
    }

    return {
      sevClass, bigVal, bigSub, liveStatus, liveHit, liveMeta,
      rows: [
        ['被害想定', damageText],
        ['水位・退水', waterText],
        ['避難・行動', evacText]
      ]
    };
  }

  function hidePinImpactCallout() {
    const el = $('pin-impact-callout');
    if (el) el.classList.add('hidden');
    state.pinCalloutLastKey = '';
  }

  function updatePinImpactCalloutAndLeader(now) {
    const el = $('pin-impact-callout');
    if (!el) return;

    const hasQuake = Boolean(state.activeQuake);
    const hasTsunami = Boolean(state.activeTsunami && state.activeTsunami.simData);
    if (!state.hasTarget || (!hasQuake && !hasTsunami) || state.isDraggingPoint) {
      if (!el.classList.contains('hidden')) el.classList.add('hidden');
      return;
    }

    const pinPt = map.latLngToContainerPoint([state.lat, state.lng]);
    const mapW = fxCanvas.width;
    const mapH = fxCanvas.height;

    // Hide cleanly if the pinned location is panned well outside the map viewport
    if (pinPt.x < -30 || pinPt.x > mapW + 30 || pinPt.y < -30 || pinPt.y > mapH + 30) {
      if (!el.classList.contains('hidden')) el.classList.add('hidden');
      return;
    }

    if (el.classList.contains('hidden')) el.classList.remove('hidden');
    el.classList.toggle('pic-collapsed', Boolean(state.pinCalloutCollapsed));

    // Update textual forecast at ~8 Hz (or immediately on mode change) to keep 60fps silky smooth
    if (now - state.pinCalloutLastDomAt >= 120 || !state.pinCalloutLastKey) {
      state.pinCalloutLastDomAt = now;
      if ($('pic-place')) $('pic-place').textContent = state.address || 'ピン地点';

      if (hasQuake) {
        const q = state.activeQuake;
        const imp = estimateLocalQuakeImpactAtPin(q);
        if (imp) {
          const elapsedSec = (now - q.startTime) / 1000;
          const remS = imp.sArrivalSec - elapsedSec;
          const remP = imp.pArrivalSec - elapsedSec;
          let liveStatus = '';
          let liveHit = false;
          if (remS > 0) {
            const pTag = remP > 0 ? `P波 ${remP.toFixed(1)}秒 / ` : 'P波到達済 / ';
            liveStatus = `${pTag}S波まで ${remS.toFixed(1)}秒`;
          } else {
            liveStatus = `⚠ 主要動(S波) 到達済 (推定震度${imp.localShindo})`;
            liveHit = true;
          }

          el.classList.remove('sev-critical', 'sev-high', 'sev-mid', 'sev-safe');
          el.classList.add(imp.sevClass);
          $('pic-kicker').textContent = 'ピン地点 地震被害想定';
          $('pic-big-val').textContent = `震度 ${imp.localShindo}`;
          $('pic-big-sub').textContent = `計測${imp.iJma.toFixed(1)} / PGV ${Math.round(imp.pgv)}`;
          $('pic-live-status').textContent = liveStatus;
          $('pic-live-status').classList.toggle('is-hit', liveHit);
          $('pic-live-meta').textContent = `震源距離 ${Math.round(imp.distKm)}km ／ 地盤増幅 ARV ${imp.arv.toFixed(2)}${imp.arvIsReal ? '(実測)' : '(標準)'}`;

          const rowsKey = `Q|${imp.localShindo}|${imp.arv.toFixed(2)}|${imp.tsunamiLine}`;
          if (state.pinCalloutLastKey !== rowsKey) {
            state.pinCalloutLastKey = rowsKey;
            $('pic-rows').innerHTML = [
              ['建物・屋内', imp.buildingText],
              ['地盤・設備', `液状化: <b>${imp.liqTag}</b> ／ ${imp.infraText}`],
              ['津波連動', imp.tsunamiLine]
            ].map(([k, v]) => `<div class="pic-row"><span class="pic-row-lbl">${k}</span><span class="pic-row-val">${v}</span></div>`).join('');
          }
        }
      } else if (hasTsunami) {
        const tImp = sampleLiveTsunamiPinStatus(state.activeTsunami);
        if (tImp) {
          el.classList.remove('sev-critical', 'sev-high', 'sev-mid', 'sev-safe');
          el.classList.add(tImp.sevClass);
          $('pic-kicker').textContent = 'ピン地点 津波被害想定';
          $('pic-big-val').textContent = tImp.bigVal;
          $('pic-big-sub').textContent = tImp.bigSub;
          $('pic-live-status').textContent = tImp.liveStatus;
          $('pic-live-status').classList.toggle('is-hit', tImp.liveHit);
          $('pic-live-meta').textContent = tImp.liveMeta;

          const rowsKey = `T|${tImp.sevClass}|${tImp.bigVal}|${tImp.rows.map((r) => r[1]).join('|')}`;
          if (state.pinCalloutLastKey !== rowsKey) {
            state.pinCalloutLastKey = rowsKey;
            $('pic-rows').innerHTML = tImp.rows
              .map(([k, v]) => `<div class="pic-row"><span class="pic-row-lbl">${k}</span><span class="pic-row-val">${v}</span></div>`)
              .join('');
          }
        }
      }
    }

    // Smart non-overlapping positioning beside the pin + glowing leader line on fxCanvas
    const boxW = el.offsetWidth || 298;
    const boxH = el.offsetHeight || 156;

    // Respect active top banner height so the callout never collides with it
    let topSafeY = 16;
    const activeBanner = hasQuake ? $('quake-banner') : $('tsunami-sim-banner');
    if (activeBanner && !activeBanner.classList.contains('hidden')) {
      topSafeY = Math.max(topSafeY, activeBanner.offsetTop + activeBanner.offsetHeight + 10);
    }
    const bottomSafeY = mapH - 46;

    const placeRight = (pinPt.x + 36 + boxW <= mapW - 12);
    let boxX = placeRight ? (pinPt.x + 36) : (pinPt.x - 36 - boxW);
    boxX = Math.max(10, Math.min(mapW - boxW - 10, boxX));

    let boxY = pinPt.y - boxH * 0.48;
    boxY = Math.max(topSafeY, Math.min(bottomSafeY - boxH, boxY));

    el.style.transform = `translate3d(${Math.round(boxX)}px, ${Math.round(boxY)}px, 0)`;

    // Draw crisp tactical leader line from exact pin center to nearest vertical edge of callout
    const anchorX = placeRight ? boxX : (boxX + boxW);
    const anchorY = Math.max(boxY + 18, Math.min(boxY + boxH - 18, pinPt.y));
    const midX = pinPt.x + (anchorX - pinPt.x) * 0.42;

    const lineColor = el.classList.contains('sev-critical') ? '#ff002b'
      : (el.classList.contains('sev-high') ? '#ff7b00'
      : (el.classList.contains('sev-mid') ? '#ffe600'
      : (el.classList.contains('sev-safe') ? '#00ff66' : '#00f0ff')));

    fxCtx.save();
    fxCtx.strokeStyle = lineColor;
    fxCtx.lineWidth = 2;
    fxCtx.shadowColor = lineColor;
    fxCtx.shadowBlur = 10;
    fxCtx.beginPath();
    fxCtx.moveTo(pinPt.x, pinPt.y);
    fxCtx.lineTo(midX, anchorY);
    fxCtx.lineTo(anchorX, anchorY);
    fxCtx.stroke();

    fxCtx.beginPath();
    fxCtx.arc(anchorX, anchorY, 3.5, 0, Math.PI * 2);
    fxCtx.fillStyle = '#ffffff';
    fxCtx.fill();
    fxCtx.restore();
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
    $('quake-banner').classList.remove('hidden', 'sim-banner-collapsed');
    if ($('btn-quake-collapse')) $('btn-quake-collapse').textContent = '▲';
    syncFloatingStopControl();
    $('btn-stop-quake').classList.add('stop-highlight');
    $('quake-stamp-title').textContent = isSimulation ? '地震波到達シミュレーション' : '緊急地震速報';
    $('quake-mode-stamp').textContent = isSimulation ? `到達検証 (想定震度${shindo})` : 'すぐにげて！・身を守れ';
    $('quake-shindo-caption').textContent = isSimulation ? '想定震度' : '最大震度';
    $('quake-shindo-display').textContent = shindo;
    $('quake-epi-text').textContent = `震源: ${place} ／ M${mag} ／ 深さ ${depth}km`;
    $('quake-dist-text').textContent = `拠点まで ${Math.round(distKm)}km ｜ P波(青) 6.0km/s・S波(赤) 3.5km/s`;

    $('ws-dot').className = 'live-dot alert';
    $('ws-status-pill').textContent = isSimulation ? `検証中:震度${shindo}` : `警報:震度${shindo}`;
    $('compact-status').textContent = `${isSimulation ? '検証' : '地震'}: ${place} 震度${shindo}`;

    const bounds = state.hasTarget
      ? L.latLngBounds([[lat, lng], [state.lat, state.lng]])
      : L.latLngBounds([[lat - 1.5, lng - 1.5], [lat + 1.5, lng + 1.5]]);
    map.fitBounds(bounds.pad(0.5), { maxZoom: 8, animate: true });

    // v3.0: Automatically assess Tsunami Occurrence & Height from this Earthquake Epicenter
    if ($('quake-tsunami-link-box')) {
      $('quake-tsunami-link-box').classList.remove('hidden', 'risk-high');
      if ($('qtl-risk-badge')) $('qtl-risk-badge').textContent = '解析中...';
      if ($('qtl-detail')) $('qtl-detail').textContent = '震源の海域/内陸・M・深さから津波発生リスクを算出中...';
    }
    if ($('quake-banner-tsunami-text')) $('quake-banner-tsunami-text').textContent = '津波リスク解析中...';
    if ($('btn-quake-launch-tsunami')) $('btn-quake-launch-tsunami').classList.add('hidden');
    if ($('btn-quake-banner-tsunami')) $('btn-quake-banner-tsunami').classList.add('hidden');

    estimateQuakeTsunamiRisk(lat, lng, mag, depth).then((tf) => {
      if (!state.activeQuake || state.activeQuake.lat !== lat || state.activeQuake.lng !== lng) return;
      state.activeQuake.tsunamiForecast = tf;
      state.pinCalloutLastKey = '';
      if ($('quake-tsunami-link-box')) {
        $('quake-tsunami-link-box').classList.toggle('risk-high', tf.riskHigh);
        if ($('qtl-risk-badge')) $('qtl-risk-badge').textContent = tf.riskLevel;
        if ($('qtl-detail')) $('qtl-detail').innerHTML = tf.summary.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
      }
      if ($('quake-banner-tsunami-text')) {
        $('quake-banner-tsunami-text').innerHTML = tf.estHeightM >= 3
          ? `<span style="color:#00f0ff;font-weight:800;">🌊 津波予想: ${tf.estHeightM}m (${tf.grade}・約${tf.estArrivalMin}分)</span>`
          : `<span style="color:#94a3b8;">津波予想: ${tf.riskLevel}</span>`;
      }
      if (tf.estHeightM >= 3) {
        if ($('btn-quake-launch-tsunami')) {
          $('btn-quake-launch-tsunami').textContent = `🌊 想定津波${tf.estHeightM}mを地形侵入シミュレート`;
          $('btn-quake-launch-tsunami').classList.remove('hidden');
        }
        if ($('btn-quake-banner-tsunami')) {
          $('btn-quake-banner-tsunami').textContent = `🌊 津波${tf.estHeightM}m連動検証`;
          $('btn-quake-banner-tsunami').classList.remove('hidden');
        }
      }
    });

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
    if ($('quake-tsunami-link-box')) $('quake-tsunami-link-box').classList.add('hidden');
    $('btn-stop-quake').classList.remove('stop-highlight');
    $('ws-dot').className = state.wsConnected ? 'live-dot online' : 'live-dot connecting';
    $('ws-status-pill').textContent = `P2P 震度${scaleNumToLabel(state.quakeAlertMinScale)}+実監視`;
    $('compact-status').textContent = '地震: 異常なし';
    hidePinImpactCallout();
    syncFloatingStopControl();
  }

  function formatMinSec(totalSec) {
    if (totalSec <= 0) return `到達<span class="cd-unit">!</span>`;
    const mins = Math.floor(totalSec / 60);
    const secs = Math.floor(totalSec % 60);
    return `${String(mins).padStart(2, '0')}<span class="cd-unit">分</span>${String(secs).padStart(2, '0')}<span class="cd-unit">秒</span>`;
  }

  // =========================================================
  // Physical DEM Tsunami 2D Ocean + Crisp Viewport-HD Terrain-Locked Simulator v3.3
  // (Exact Web Mercator 0-Drift Alignment + TypedMinHeap + Zoom-Adaptive 15m/8m DEM + Sharp Contours)
  // =========================================================
  class TypedMinHeap {
    constructor(initialCap = 16384) {
      this.cap = initialCap;
      this.ids = new Int32Array(initialCap);
      this.fs = new Float64Array(initialCap);
      this.size = 0;
    }
    _grow() {
      const nextCap = this.cap * 2;
      const nIds = new Int32Array(nextCap);
      const nFs = new Float64Array(nextCap);
      nIds.set(this.ids);
      nFs.set(this.fs);
      this.ids = nIds;
      this.fs = nFs;
      this.cap = nextCap;
    }
    push(id, f) {
      if (this.size >= this.cap) this._grow();
      let i = this.size++;
      this.ids[i] = id;
      this.fs[i] = f;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (this.fs[p] <= this.fs[i]) break;
        const tid = this.ids[p]; const tf = this.fs[p];
        this.ids[p] = this.ids[i]; this.fs[p] = this.fs[i];
        this.ids[i] = tid; this.fs[i] = tf;
        i = p;
      }
    }
    popId() {
      const topId = this.ids[0];
      this.size--;
      if (this.size > 0) {
        this.ids[0] = this.ids[this.size];
        this.fs[0] = this.fs[this.size];
        let i = 0;
        const n = this.size;
        while (true) {
          let s = i;
          const l = (i << 1) + 1;
          const r = l + 1;
          if (l < n && this.fs[l] < this.fs[s]) s = l;
          if (r < n && this.fs[r] < this.fs[s]) s = r;
          if (s === i) break;
          const tid = this.ids[i]; const tf = this.fs[i];
          this.ids[i] = this.ids[s]; this.fs[i] = this.fs[s];
          this.ids[s] = tid; this.fs[s] = tf;
          i = s;
        }
      }
      return topId;
    }
  }

  function evalTsunamiHydrograph(tauSec) {
    if (tauSec < 0) {
      return { env: 0, phaseId: 'approach', phaseLabel: '🌊 沖合伝播中（上陸前）', phaseClass: '', isDrawdown: false };
    }
    if (tauSec < 720) {
      const f = tauSec / 720;
      const env = 0.14 + 0.86 * Math.sin(f * Math.PI * 0.5);
      return { env, phaseId: 'wave1', phaseLabel: '🌊 第1波 押し波（侵入中）', phaseClass: '', isDrawdown: false };
    }
    if (tauSec < 1560) {
      const f = (tauSec - 720) / 840;
      const env = 1.00 - 0.78 * (0.5 - 0.5 * Math.cos(f * Math.PI));
      return { env, phaseId: 'drawdown1', phaseLabel: '◀ 第1波 引き波・流出流警戒', phaseClass: 'is-drawdown', isDrawdown: true };
    }
    if (tauSec < 2400) {
      const f = (tauSec - 1560) / 840;
      const env = 0.22 + 1.06 * Math.sin(f * Math.PI * 0.5);
      return { env, phaseId: 'wave2', phaseLabel: '⚠ 第2波 最大押し波 (1.28倍増幅)', phaseClass: 'is-wave2', isDrawdown: false };
    }
    if (tauSec < 3600) {
      const f = (tauSec - 2400) / 1200;
      const env = 1.28 - 1.04 * (0.5 - 0.5 * Math.cos(f * Math.PI));
      return { env, phaseId: 'drawdown2', phaseLabel: '◀ 第2波 強い引き波（海側逆流）', phaseClass: 'is-drawdown', isDrawdown: true };
    }
    if (tauSec < 4440) {
      const f = (tauSec - 3600) / 840;
      const env = 0.24 + 0.62 * Math.sin(f * Math.PI * 0.5);
      return { env, phaseId: 'wave3', phaseLabel: '🌊 第3波 押し波（続波警戒）', phaseClass: '', isDrawdown: false };
    }
    if (tauSec < 7500) {
      const f = (tauSec - 4440) / 3060;
      const env = 0.86 * Math.pow(1 - f, 1.55) + 0.04 * f;
      return { env, phaseId: 'drain', phaseLabel: '💧 退水・排水期（低地は残留冠水）', phaseClass: 'is-drain', isDrawdown: true };
    }
    return { env: 0.04, phaseId: 'drain', phaseLabel: '💧 退水完了・低地残留冠水', phaseClass: 'is-drain', isDrawdown: true };
  }

  function calcOceanAttenuatedWaveH(baseHeightM, oceanTravelM) {
    const distKm = Math.max(0, oceanTravelM / 1000);
    return baseHeightM / Math.pow(1 + distKm / 88, 0.52);
  }

  // Exact Web Mercator Grid Loader (0-pixel alignment drift with Leaflet map tiles!)
  async function loadDemRasterGridRect(minTx, maxTx, minTy, maxTy, z, stepPx, refLat, skipGlobalFallback = true) {
    const tileMap = new Map();
    const tasks = [];
    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        tasks.push(decodeDemTile(z, tx, ty, skipGlobalFallback).then((arr) => {
          if (arr) tileMap.set(`${tx}/${ty}`, arr);
        }));
      }
    }
    await Promise.all(tasks);

    const totalPxX = (maxTx - minTx + 1) * 256;
    const totalPxY = (maxTy - minTy + 1) * 256;
    const cols = Math.floor(totalPxX / stepPx);
    const rows = Math.floor(totalPxY / stepPx);
    const total = cols * rows;

    const elevGrid = new Float32Array(total);
    const rawWater = new Uint8Array(total);
    let waterCount = 0;

    for (let r = 0; r < rows; r++) {
      const pyGlobal = r * stepPx + Math.floor(stepPx * 0.5);
      const ty = minTy + Math.floor(pyGlobal / 256);
      const py = pyGlobal % 256;
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const pxGlobal = c * stepPx + Math.floor(stepPx * 0.5);
        const tx = minTx + Math.floor(pxGlobal / 256);
        const px = pxGlobal % 256;
        const arr = tileMap.get(`${tx}/${ty}`);
        const id = rowOff + c;
        if (!arr) {
          elevGrid[id] = NaN;
          rawWater[id] = 1;
          waterCount++;
        } else {
          const h = arr[py * 256 + px];
          elevGrid[id] = h;
          if (Number.isNaN(h) || h <= 0.35) {
            rawWater[id] = 1;
            waterCount++;
          }
        }
      }
    }

    // Exact Web Mercator outer pixel boundaries (matches drawImage 1:1 with zero drift!)
    const endTxFloat = minTx + (cols * stepPx) / 256;
    const endTyFloat = minTy + (rows * stepPx) / 256;
    const nw = tileEdgeToLatLng(minTx, minTy, z);
    const se = tileEdgeToLatLng(endTxFloat, endTyFloat, z);
    const cellM = (156543.03392 * Math.cos((refLat * Math.PI) / 180) / Math.pow(2, z)) * stepPx;

    const cellToLatLng = (c, r) => tileEdgeToLatLng(
      minTx + ((c + 0.5) * stepPx) / 256,
      minTy + ((r + 0.5) * stepPx) / 256,
      z
    );
    const latLngToCell = (lat, lng) => {
      const t = lngLatToTile(lng, lat, z);
      const gx = (t.x + t.fx - minTx) * 256;
      const gy = (t.y + t.fy - minTy) * 256;
      return {
        c: Math.max(0, Math.min(cols - 1, Math.floor(gx / stepPx))),
        r: Math.max(0, Math.min(rows - 1, Math.floor(gy / stepPx))),
        inBounds: gx >= 0 && gx < cols * stepPx && gy >= 0 && gy < rows * stepPx
      };
    };

    return {
      z, minTx, maxTx, minTy, maxTy, endTxFloat, endTyFloat, stepPx,
      cols, rows, total, cellM, elevGrid, rawWater, waterCount,
      bounds: { north: nw.lat, west: nw.lng, south: se.lat, east: se.lng },
      cellToLatLng, latLngToCell
    };
  }

  async function loadDemRasterGrid(centerLat, centerLng, z, tileSpan, stepPx, skipGlobalFallback = true) {
    const cTile = lngLatToTile(centerLng, centerLat, z);
    return loadDemRasterGridRect(
      cTile.x - tileSpan, cTile.x + tileSpan,
      cTile.y - tileSpan, cTile.y + tileSpan,
      z, stepPx, centerLat, skipGlobalFallback
    );
  }

  // Convert an exclusion layer's Mercator bounds into exact cell-rect coordinates inside a parent layer
  function projectBoundsToCellRect(parentLayer, childBounds) {
    const nw = lngLatToTile(childBounds.west, childBounds.north, parentLayer.z);
    const se = lngLatToTile(childBounds.east, childBounds.south, parentLayer.z);
    const c0 = Math.floor(((nw.x + nw.fx - parentLayer.minTx) * 256) / parentLayer.stepPx);
    const r0 = Math.floor(((nw.y + nw.fy - parentLayer.minTy) * 256) / parentLayer.stepPx);
    const c1 = Math.ceil(((se.x + se.fx - parentLayer.minTx) * 256) / parentLayer.stepPx);
    const r1 = Math.ceil(((se.y + se.fy - parentLayer.minTy) * 256) / parentLayer.stepPx);
    return { c0, r0, c1, r1 };
  }

  // Ultra-Crisp Terrain-Hugging Renderer (Sharp Contours + Micro-Relief + Clean Ocean Crest)
  function renderTsunamiLayerCanvas(layer, simElapsedSec, targetCanvas, opts = {}) {
    const {
      cols, rows, arrivalGrid, oceanArrivalGrid, localWaveHGrid,
      elevGrid, inlandDistGrid, seaMask, poolMask,
      coastArrivalSec, decayScaleM, heightM
    } = layer;

    const total = cols * rows;
    const instDepth = layer.instDepthBuf;
    const residualFlag = layer.residualFlagBuf;
    instDepth.fill(0);
    residualFlag.fill(0);

    const drawOceanFront = Boolean(opts.drawOceanFront && oceanArrivalGrid);
    const excludeRects = Array.isArray(opts.excludeLandBounds)
      ? opts.excludeLandBounds.map((eb) => projectBoundsToCellRect(layer, eb))
      : [];
    const alphaMult = (opts.alphaOverride != null ? opts.alphaOverride : (state.tsunamiAlphaPercent || 64)) / 100;
    const coastTau = simElapsedSec - coastArrivalSec;
    const globalHydro = evalTsunamiHydrograph(coastTau);

    for (let i = 0; i < total; i++) {
      if (seaMask[i]) continue;
      const arrT = arrivalGrid[i];
      if (!Number.isFinite(arrT) || arrT > simElapsedSec) continue;

      const h = elevGrid[i];
      if (Number.isNaN(h)) continue;

      const localTau = simElapsedSec - arrT;
      const hydro = evalTsunamiHydrograph(localTau);
      const atten = Math.exp(-inlandDistGrid[i] / decayScaleM);
      const baseLocalH = localWaveHGrid ? localWaveHGrid[i] : heightM;
      const effWaveH = baseLocalH * hydro.env * atten;
      let d = effWaveH - h;

      if (d <= 0.08 && poolMask[i] && localTau > 420) {
        const drainDecay = Math.max(0.18, Math.exp(-Math.max(0, localTau - 1200) / 6800));
        const poolDepth = Math.min(1.6, Math.max(0.25, (baseLocalH * 0.28 * atten - h) * drainDecay));
        if (poolDepth > 0.12) {
          d = poolDepth;
          residualFlag[i] = 1;
        }
      }

      if (d > 0.06) {
        instDepth[i] = d;
      }
    }

    const ctx = targetCanvas.getContext('2d');
    const imgData = ctx.createImageData(cols, rows);
    const out = imgData.data;
    const hasExcl = excludeRects.length > 0;

    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const i = rowOff + c;
        const idx = i * 4;

        // 1. Crisp 360° Sea-Only Wavefront (sharp glowing crest, zero muddy fog!)
        if (seaMask[i]) {
          if (!drawOceanFront) continue;
          const oArr = oceanArrivalGrid[i];
          if (!Number.isFinite(oArr) || oArr > simElapsedSec) continue;
          const oTau = simElapsedSec - oArr;

          if (oTau < 65) {
            // Razor-sharp luminous leading crest
            out[idx] = 220; out[idx + 1] = 252; out[idx + 2] = 255;
            out[idx + 3] = Math.round(175 + 75 * (1 - oTau / 65));
          } else if (oTau < 240) {
            // Clean thin cyan wake right behind crest
            const fade = 1 - (oTau - 65) / 175;
            out[idx] = 0; out[idx + 1] = 220; out[idx + 2] = 255;
            out[idx + 3] = Math.round(28 + 85 * fade * fade);
          } else if (oTau >= 2100 && oTau < 2175) {
            // Wave 2 amplified crest (crisp violet-white)
            out[idx] = 235; out[idx + 1] = 185; out[idx + 2] = 255;
            out[idx + 3] = Math.round(160 + 85 * (1 - (oTau - 2100) / 75));
          } else if (oTau >= 2175 && oTau < 2360) {
            const fade = 1 - (oTau - 2175) / 185;
            out[idx] = 160; out[idx + 1] = 120; out[idx + 2] = 255;
            out[idx + 3] = Math.round(24 + 78 * fade * fade);
          } else if (oTau >= 3600 && oTau < 3675) {
            // Wave 3 crest
            out[idx] = 140; out[idx + 1] = 245; out[idx + 2] = 255;
            out[idx + 3] = Math.round(135 + 75 * (1 - (oTau - 3600) / 75));
          }
          continue;
        }

        // Skip coarse land pixels strictly covered by an HD Viewport/Detail layer
        if (hasExcl) {
          let skip = false;
          for (let e = 0; e < excludeRects.length; e++) {
            const er = excludeRects[e];
            if (c >= er.c0 && c <= er.c1 && r >= er.r0 && r <= er.r1) { skip = true; break; }
          }
          if (skip) continue;
        }

        // 2. Crisp Terrain-Locked Land Inundation Rendering
        const d = instDepth[i];
        const dL = c > 0 ? instDepth[i - 1] : 0;
        const dR = c < cols - 1 ? instDepth[i + 1] : 0;
        const dU = r > 0 ? instDepth[i - cols] : 0;
        const dD = r < rows - 1 ? instDepth[i + cols] : 0;

        // Subtle 1px dark contrast halo right outside flooded terrain edge -> snaps crisply against hills & map!
        if (d <= 0.06) {
          if (dL > 0.06 || dR > 0.06 || dU > 0.06 || dD > 0.06) {
            out[idx] = 2; out[idx + 1] = 14; out[idx + 2] = 26;
            out[idx + 3] = Math.round(Math.min(215, 165 * alphaMult + 45));
          }
          continue;
        }

        const localTau = simElapsedSec - arrivalGrid[i];
        const minN = Math.min(
          c > 0 ? (seaMask[i - 1] ? d : dL) : d,
          c < cols - 1 ? (seaMask[i + 1] ? d : dR) : d,
          r > 0 ? (seaMask[i - cols] ? d : dU) : d,
          r < rows - 1 ? (seaMask[i + cols] ? d : dD) : d
        );

        const isOuterEdge = (minN <= 0.06);
        const is5mLine = (d >= 5.0 && minN < 5.0);
        const is2mLine = (d >= 2.0 && minN < 2.0);
        const is05mLine = (d >= 0.5 && minN < 0.5);

        if (isOuterEdge) {
          // Razor-sharp wet terrain boundary (bright white-cyan while advancing, crisp aqua when steady)
          if (localTau < 150 && !globalHydro.isDrawdown) {
            out[idx] = 235; out[idx + 1] = 254; out[idx + 2] = 255;
            out[idx + 3] = 248;
          } else {
            out[idx] = 115; out[idx + 1] = 242; out[idx + 2] = 255;
            out[idx + 3] = Math.round(Math.min(240, 175 + alphaMult * 65));
          }
        } else if (is5mLine) {
          out[idx] = 255; out[idx + 1] = 68; out[idx + 2] = 112;
          out[idx + 3] = 242;
        } else if (is2mLine) {
          out[idx] = 255; out[idx + 1] = 232; out[idx + 2] = 36;
          out[idx + 3] = 238;
        } else if (is05mLine) {
          out[idx] = 165; out[idx + 1] = 246; out[idx + 2] = 255;
          out[idx + 3] = 225;
        } else if (residualFlag[i]) {
          out[idx] = 162; out[idx + 1] = 88; out[idx + 2] = 255;
          out[idx + 3] = Math.round(Math.min(215, 255 * alphaMult * 0.92));
        } else {
          // Crisp Stepped Depth Bands + Subtle DEM Terrain Micro-Relief Shading
          const hL = (c > 0 && !Number.isNaN(elevGrid[i - 1])) ? elevGrid[i - 1] : elevGrid[i];
          const hR = (c < cols - 1 && !Number.isNaN(elevGrid[i + 1])) ? elevGrid[i + 1] : elevGrid[i];
          const reliefBoost = Math.max(-22, Math.min(22, (hL - hR) * 4.5));

          let cr, cg, cb, baseOp;
          if (d < 0.5) {
            cr = 0; cg = 228; cb = 255; baseOp = 0.72;
          } else if (d < 2.0) {
            cr = 0; cg = 148; cb = 255; baseOp = 0.86;
          } else if (d < 5.0) {
            cr = 34; cg = 74; cb = 238; baseOp = 0.96;
          } else {
            cr = 92; cg = 34; cb = 206; baseOp = 1.08;
          }
          if (globalHydro.isDrawdown && globalHydro.phaseId !== 'drain') {
            cr = Math.min(255, cr + 34);
            cg = Math.min(255, cg + 18);
          }
          out[idx] = Math.max(0, Math.min(255, Math.round(cr + reliefBoost)));
          out[idx + 1] = Math.max(0, Math.min(255, Math.round(cg + reliefBoost)));
          out[idx + 2] = Math.max(0, Math.min(255, Math.round(cb + reliefBoost * 0.5)));
          out[idx + 3] = Math.round(Math.max(72, Math.min(228, 255 * alphaMult * baseOp)));
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return globalHydro;
  }

  // High-Res Terrain-Locked Coastal/Viewport Solver seeded from Broad Ocean + Broad Land Edges!
  async function computeHighResInundationRect(minTx, maxTx, minTy, maxTy, z, stepPx, refLat, broadLayer, baseHeightM) {
    const grid = await loadDemRasterGridRect(minTx, maxTx, minTy, maxTy, z, stepPx, refLat, true);
    await sleepMs(0);

    const { cols, rows, total, cellM, elevGrid, rawWater, bounds, cellToLatLng } = grid;

    // 1. Identify connected ocean from grid borders + verify against broadLayer seaMask (prevents inland lakes!)
    const seaMask = new Uint8Array(total);
    const q = new Int32Array(total);
    let qHead = 0, qTail = 0;
    const seedSea = (c, r) => {
      const id = r * cols + c;
      if (rawWater[id] && !seaMask[id]) {
        const pos = cellToLatLng(c, r);
        const oCheck = broadLayer.sampleOceanAt(pos.lat, pos.lng);
        if (oCheck) {
          seaMask[id] = 1;
          q[qTail++] = id;
        }
      }
    };
    for (let c = 0; c < cols; c++) { seedSea(c, 0); seedSea(c, rows - 1); }
    for (let r = 0; r < rows; r++) { seedSea(0, r); seedSea(cols - 1, r); }
    while (qHead < qTail) {
      const cid = q[qHead++];
      const cc = cid % cols;
      const cr = (cid - cc) / cols;
      if (cc > 0 && rawWater[cid - 1] && !seaMask[cid - 1]) { seaMask[cid - 1] = 1; q[qTail++] = cid - 1; }
      if (cc < cols - 1 && rawWater[cid + 1] && !seaMask[cid + 1]) { seaMask[cid + 1] = 1; q[qTail++] = cid + 1; }
      if (cr > 0 && rawWater[cid - cols] && !seaMask[cid - cols]) { seaMask[cid - cols] = 1; q[qTail++] = cid - cols; }
      if (cr < rows - 1 && rawWater[cid + cols] && !seaMask[cid + cols]) { seaMask[cid + cols] = 1; q[qTail++] = cid + cols; }
    }

    const arrivalGrid = new Float64Array(total);
    arrivalGrid.fill(Infinity);
    const closed = new Uint8Array(total);
    const depthGrid = new Float32Array(total);
    const localWaveHGrid = new Float32Array(total);
    const inlandDistGrid = new Float32Array(total);
    inlandDistGrid.fill(Infinity);
    const flowDirX = new Float32Array(total);
    const flowDirY = new Float32Array(total);
    const poolMask = new Uint8Array(total);

    const decayScaleM = 2900 + baseHeightM * 310;
    const heap = new TypedMinHeap(16384);
    let minCoastArr = Infinity;

    // 2A. Seed from every exact HD coastline cell touching connected sea
    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const id = rowOff + c;
        if (seaMask[id]) continue;
        const h = elevGrid[id];
        if (Number.isNaN(h)) continue;

        const touchesSea =
          (c > 0 && seaMask[id - 1]) ||
          (c < cols - 1 && seaMask[id + 1]) ||
          (r > 0 && seaMask[id - cols]) ||
          (r < rows - 1 && seaMask[id + cols]);

        if (touchesSea) {
          const pos = cellToLatLng(c, r);
          const sampled = broadLayer.sampleOceanAt(pos.lat, pos.lng);
          if (!sampled || !Number.isFinite(sampled.arrSec)) continue;

          const coastH = sampled.waveH;
          const peakCoastH = coastH * 1.28;
          if (h >= peakCoastH - 0.05) continue;

          arrivalGrid[id] = sampled.arrSec;
          localWaveHGrid[id] = coastH;
          depthGrid[id] = Math.max(0.1, peakCoastH - h);
          inlandDistGrid[id] = 0;
          if (sampled.arrSec < minCoastArr) minCoastArr = sampled.arrSec;
          heap.push(id, sampled.arrSec);
        }
      }
    }

    // 2B. Also seed from HD outer-border land cells already flooded in broadLayer
    //     (so zooming deep into an inland river/plain without ocean on screen STILL renders crisp HD flooding!)
    const seedBorderLand = (c, r) => {
      const id = r * cols + c;
      if (seaMask[id] || Number.isFinite(arrivalGrid[id])) return;
      const h = elevGrid[id];
      if (Number.isNaN(h)) return;
      const pos = cellToLatLng(c, r);
      const bLand = broadLayer.sampleLandAt(pos.lat, pos.lng);
      if (!bLand) return;
      const effPeak = bLand.waveH * 1.28 * Math.exp(-bLand.inlandDistM / decayScaleM);
      if (h >= effPeak - 0.05) return;
      arrivalGrid[id] = bLand.arrSec;
      localWaveHGrid[id] = bLand.waveH;
      depthGrid[id] = effPeak - h;
      inlandDistGrid[id] = bLand.inlandDistM;
      if (bLand.arrSec < minCoastArr) minCoastArr = bLand.arrSec;
      heap.push(id, bLand.arrSec);
    };
    for (let c = 0; c < cols; c++) { seedBorderLand(c, 0); seedBorderLand(c, rows - 1); }
    for (let r = 1; r < rows - 1; r++) { seedBorderLand(0, r); seedBorderLand(cols - 1, r); }

    const dcs = [-1, 1, 0, 0, -1, 1, -1, 1];
    const drs = [0, 0, -1, 1, -1, -1, 1, 1];
    const dMuls = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

    let floodedCount = 0;
    let residualCount = 0;
    let maxInlandM = 0;

    while (heap.size > 0) {
      const cid = heap.popId();
      if (closed[cid]) continue;
      closed[cid] = 1;
      const curT = arrivalGrid[cid];

      const cc = cid % cols;
      const cr = (cid - cc) / cols;
      const curDistM = inlandDistGrid[cid];
      const h1 = elevGrid[cid];
      const baseLocalH = localWaveHGrid[cid];
      const peakLocalH = baseLocalH * 1.28;

      floodedCount++;
      if (curDistM > maxInlandM) maxInlandM = curDistM;
      if (!Number.isNaN(h1) && h1 <= 2.4 && curDistM >= 140) {
        poolMask[cid] = 1;
        residualCount++;
      }

      for (let k = 0; k < 8; k++) {
        const nc = cc + dcs[k];
        const nr = cr + drs[k];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nid = nr * cols + nc;
        if (closed[nid] || seaMask[nid]) continue;
        const h2 = elevGrid[nid];
        if (Number.isNaN(h2)) continue;

        const stepM = cellM * dMuls[k];
        // Low-elevation riverbeds/channels conduct wave inland cleanly; steeper terrain slows & blocks sharply
        const frictionMult = (h2 <= 2.2) ? 0.58 : (h2 <= 4.5 ? 0.85 : 1.05);
        const nextDistM = curDistM + stepM * frictionMult;
        const effWaveH = peakLocalH * Math.exp(-nextDistM / decayScaleM);
        if (h2 >= effWaveH - 0.05) continue;

        const localDepth = effWaveH - h2;
        const slopeUp = Math.max(0, (h2 - h1) / stepM);
        const surgeMs = Math.min(11.5, Math.max(0.9, (0.60 * Math.sqrt(9.81 * Math.max(0.35, localDepth))) / (1 + slopeUp * 5.0)));
        const nextT = curT + (stepM / surgeMs);

        if (nextT + 1e-6 < arrivalGrid[nid]) {
          arrivalGrid[nid] = nextT;
          localWaveHGrid[nid] = baseLocalH;
          depthGrid[nid] = localDepth;
          inlandDistGrid[nid] = nextDistM;
          flowDirX[nid] = dcs[k] / dMuls[k];
          flowDirY[nid] = drs[k] / dMuls[k];
          heap.push(nid, nextT);
        }
      }
    }

    const flowSamples = [];
    const stride = Math.max(10, Math.floor(Math.min(cols, rows) / 14));
    for (let r = stride; r < rows - stride; r += stride) {
      for (let c = stride; c < cols - stride; c += stride) {
        const id = r * cols + c;
        if (seaMask[id] || !Number.isFinite(arrivalGrid[id])) continue;
        if (Math.hypot(flowDirX[id], flowDirY[id]) < 0.2) continue;
        const ll = cellToLatLng(c, r);
        flowSamples.push({ id, lat: ll.lat, lng: ll.lng, vx: flowDirX[id], vy: flowDirY[id] });
      }
    }

    const liveCanvas = document.createElement('canvas');
    liveCanvas.width = cols;
    liveCanvas.height = rows;
    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = cols;
    fullCanvas.height = rows;

    const layer = {
      z, minTx, minTy, stepPx, cols, rows, cellM, bounds,
      cellToLatLng, latLngToCell: grid.latLngToCell,
      heightM: baseHeightM, decayScaleM,
      arrivalGrid, oceanArrivalGrid: null, localWaveHGrid,
      depthGrid, elevGrid, inlandDistGrid, seaMask, poolMask,
      instDepthBuf: new Float32Array(total),
      residualFlagBuf: new Uint8Array(total),
      flowSamples,
      coastArrivalSec: Number.isFinite(minCoastArr) ? minCoastArr : broadLayer.coastArrivalSec,
      floodedCount, residualCount, maxInlandM,
      liveCanvas, fullCanvas
    };

    if (floodedCount > 0) {
      renderTsunamiLayerCanvas(layer, layer.coastArrivalSec + 2340, fullCanvas, { drawOceanFront: false, alphaOverride: 68 });
    }
    return layer;
  }

  async function computeDetailCoastalLayer(centerLat, centerLng, z, tileSpan, stepPx, broadLayer, baseHeightM) {
    const cTile = lngLatToTile(centerLng, centerLat, z);
    return computeHighResInundationRect(
      cTile.x - tileSpan, cTile.x + tileSpan,
      cTile.y - tileSpan, cTile.y + tileSpan,
      z, stepPx, centerLat, broadLayer, baseHeightM
    );
  }

  // Dynamic Zoom-Adaptive Viewport-HD Refinement (runs automatically whenever you zoom in or pan!)
  async function refreshViewportHdTsunamiLayer() {
    const ts = state.activeTsunami;
    if (!ts || !ts.simData || !ts.simData.broadLayer) return;
    const sd = ts.simData;
    const bl = sd.broadLayer;
    const curZoom = map.getZoom();

    if (curZoom < 10) {
      if (sd.viewportHdLayer) {
        sd.viewportHdLayer = null;
        sd.lastPaintSimSec = -999;
      }
      if ($('tsunami-hd-badge')) $('tsunami-hd-badge').textContent = `広域 ${Math.round(bl.cellM)}m精度`;
      return;
    }

    const vb = map.getBounds();
    // Skip if viewport is completely outside broad simulation domain
    if (
      vb.getSouth() > bl.bounds.north || vb.getNorth() < bl.bounds.south ||
      vb.getWest() > bl.bounds.east || vb.getEast() < bl.bounds.west
    ) {
      return;
    }

    const isUltra = (state.tsunamiHdMode === 'ultra');
    const targetZ = Math.min(14, Math.max(11, Math.round(curZoom)));
    const nwT = lngLatToTile(vb.getWest(), vb.getNorth(), targetZ);
    const seT = lngLatToTile(vb.getEast(), vb.getSouth(), targetZ);

    let minTx = nwT.x - 1;
    let maxTx = seT.x + 1;
    let minTy = nwT.y - 1;
    let maxTy = seT.y + 1;

    // Clamp tile span to max 5x5 tiles centered on viewport so fetch & solve stay instant!
    const maxSpanTiles = isUltra ? 5 : 4;
    if (maxTx - minTx + 1 > maxSpanTiles) {
      const midX = Math.floor((nwT.x + seT.x) / 2);
      minTx = midX - Math.floor(maxSpanTiles / 2);
      maxTx = minTx + maxSpanTiles - 1;
    }
    if (maxTy - minTy + 1 > maxSpanTiles) {
      const midY = Math.floor((nwT.y + seT.y) / 2);
      minTy = midY - Math.floor(maxSpanTiles / 2);
      maxTy = minTy + maxSpanTiles - 1;
    }

    const tilesX = maxTx - minTx + 1;
    const tilesY = maxTy - minTy + 1;
    const rawPixels = tilesX * 256 * tilesY * 256;
    const maxCells = isUltra ? 260000 : 125000;
    const stepPx = Math.max(isUltra ? 1 : 2, Math.ceil(Math.sqrt(rawPixels / maxCells)));

    const vpKey = `${targetZ}/${minTx}-${maxTx}/${minTy}-${maxTy}/s${stepPx}`;
    if (sd.viewportHdKey === vpKey && sd.viewportHdLayer) return;

    const myVpToken = ++state.tsunamiViewportToken;
    const myRunToken = state.tsunamiRunToken;
    if ($('tsunami-hd-badge')) $('tsunami-hd-badge').textContent = `HD地形解析中 (z${targetZ})...`;

    try {
      const hdLayer = await computeHighResInundationRect(
        minTx, maxTx, minTy, maxTy, targetZ, stepPx,
        map.getCenter().lat, bl, ts.heightM
      );
      if (myVpToken !== state.tsunamiViewportToken || myRunToken !== state.tsunamiRunToken || !state.activeTsunami) return;
      sd.viewportHdLayer = hdLayer.floodedCount > 0 ? hdLayer : null;
      sd.viewportHdKey = vpKey;
      sd.lastPaintSimSec = -999;
      if ($('tsunami-hd-badge')) {
        $('tsunami-hd-badge').textContent = hdLayer.floodedCount > 0
          ? `HD ${Math.max(8, Math.round(hdLayer.cellM))}m精度 (z${targetZ})`
          : `広域 ${Math.round(bl.cellM)}m精度`;
      }
    } catch (_) {}
  }

  function scheduleViewportHdRefresh(delayMs = 260) {
    if (!state.activeTsunami || !state.activeTsunami.simData) return;
    clearTimeout(state.tsunamiViewportTimer);
    state.tsunamiViewportTimer = setTimeout(() => {
      refreshViewportHdTsunamiLayer();
    }, delayMs);
  }

  map.on('moveend zoomend', () => {
    if (state.activeTsunami && state.activeTsunami.simData) {
      scheduleViewportHdRefresh(240);
    }
  });

  async function computeTsunamiInundationSimulation(srcLat, srcLng, heightM, opts = {}) {
    const hasTarget = Boolean(state.hasTarget);
    const refLat = hasTarget ? state.lat : srcLat;
    const refLng = hasTarget ? state.lng : srcLng;
    const srcToTargetKm = calcDistanceKm(srcLat, srcLng, refLat, refLng);

    // Choose broad grid zoom centered on EPICENTER (stepPx=3 -> crisp 426x426 grid, solved in <50ms via TypedMinHeap!)
    const curZoom = map.getZoom();
    const useWideZ8 = (curZoom <= 8) || (opts.isCustomSource && srcToTargetKm > 120);
    const broadZ = useWideZ8 ? 8 : 9;
    const broadStep = (state.tsunamiHdMode === 'ultra') ? 2 : 3;
    const broadGrid = await loadDemRasterGrid(srcLat, srcLng, broadZ, 2, broadStep, true);
    await sleepMs(0);

    const { cols, rows, total, cellM, elevGrid, rawWater, bounds, cellToLatLng, latLngToCell } = broadGrid;

    // 1. Locate sea seed cell at (or nearest to) clicked epicenter
    const srcCell = latLngToCell(srcLat, srcLng);
    let seedC = srcCell.c, seedR = srcCell.r;
    let seedId = seedR * cols + seedC;

    if (!rawWater[seedId]) {
      let bestDist = Infinity;
      let foundId = -1;
      const searchR = 45;
      for (let dr = -searchR; dr <= searchR; dr++) {
        const nr = seedR + dr;
        if (nr < 0 || nr >= rows) continue;
        for (let dc = -searchR; dc <= searchR; dc++) {
          const nc = seedC + dc;
          if (nc < 0 || nc >= cols) continue;
          const nid = nr * cols + nc;
          if (rawWater[nid]) {
            const d2 = dr * dr + dc * dc;
            if (d2 < bestDist) { bestDist = d2; foundId = nid; }
          }
        }
      }
      if (foundId !== -1) {
        seedId = foundId;
        seedC = foundId % cols;
        seedR = (foundId - seedC) / cols;
      }
    }

    // 2. Flood-fill connected ocean from epicenter seed
    const seaMask = new Uint8Array(total);
    if (rawWater[seedId]) {
      const q = new Int32Array(total);
      let qHead = 0, qTail = 0;
      seaMask[seedId] = 1;
      q[qTail++] = seedId;
      while (qHead < qTail) {
        const cid = q[qHead++];
        const cc = cid % cols;
        const cr = (cid - cc) / cols;
        if (cc > 0 && rawWater[cid - 1] && !seaMask[cid - 1]) { seaMask[cid - 1] = 1; q[qTail++] = cid - 1; }
        if (cc < cols - 1 && rawWater[cid + 1] && !seaMask[cid + 1]) { seaMask[cid + 1] = 1; q[qTail++] = cid + 1; }
        if (cr > 0 && rawWater[cid - cols] && !seaMask[cid - cols]) { seaMask[cid - cols] = 1; q[qTail++] = cid - cols; }
        if (cr < rows - 1 && rawWater[cid + cols] && !seaMask[cid + cols]) { seaMask[cid + cols] = 1; q[qTail++] = cid + cols; }
      }
    }

    // 3. Classify shallow coastal water
    const coastTier = new Uint8Array(total);
    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const id = rowOff + c;
        if (!seaMask[id]) continue;
        if (
          (c > 0 && !seaMask[id - 1]) || (c < cols - 1 && !seaMask[id + 1]) ||
          (r > 0 && !seaMask[id - cols]) || (r < rows - 1 && !seaMask[id + cols])
        ) {
          coastTier[id] = 1;
        }
      }
    }
    for (let r = 1; r < rows - 1; r++) {
      const rowOff = r * cols;
      for (let c = 1; c < cols - 1; c++) {
        const id = rowOff + c;
        if (!seaMask[id] || coastTier[id] === 1) continue;
        if (
          coastTier[id - 1] === 1 || coastTier[id + 1] === 1 ||
          coastTier[id - cols] === 1 || coastTier[id + cols] === 1
        ) {
          coastTier[id] = 2;
        }
      }
    }

    // 4. 2D Sea-Only Dijkstra Propagation from Epicenter (TypedMinHeap + Float64 + closed guard)
    const oceanArrivalGrid = new Float64Array(total);
    oceanArrivalGrid.fill(Infinity);
    const oceanClosed = new Uint8Array(total);
    const oceanTravelDistGrid = new Float32Array(total);
    oceanTravelDistGrid.fill(Infinity);

    const dcs = [-1, 1, 0, 0, -1, 1, -1, 1];
    const drs = [0, 0, -1, 1, -1, -1, 1, 1];
    const dMuls = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

    const oceanHeap = new TypedMinHeap(32768);
    if (seaMask[seedId]) {
      oceanArrivalGrid[seedId] = 0;
      oceanTravelDistGrid[seedId] = 0;
      oceanHeap.push(seedId, 0);
    }

    const landArrivalGrid = new Float64Array(total);
    landArrivalGrid.fill(Infinity);
    const landClosed = new Uint8Array(total);
    const localWaveHGrid = new Float32Array(total);
    const depthGrid = new Float32Array(total);
    const inlandDistGrid = new Float32Array(total);
    inlandDistGrid.fill(Infinity);
    const flowDirX = new Float32Array(total);
    const flowDirY = new Float32Array(total);
    const poolMask = new Uint8Array(total);

    const landHeap = new TypedMinHeap(16384);
    let firstLandfall = null;
    let firstCoastArrivalSec = Infinity;
    let firstOceanDistKm = 0;

    while (oceanHeap.size > 0) {
      const cid = oceanHeap.popId();
      if (oceanClosed[cid]) continue;
      oceanClosed[cid] = 1;
      const curT = oceanArrivalGrid[cid];

      const cc = cid % cols;
      const cr = (cid - cc) / cols;
      const curTravelM = oceanTravelDistGrid[cid];
      const tier = coastTier[cid];
      const seaSpeedMs = tier === 1 ? 42.0 : (tier === 2 ? 88.0 : 155.0);

      for (let k = 0; k < 8; k++) {
        const nc = cc + dcs[k];
        const nr = cr + drs[k];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nid = nr * cols + nc;
        const stepM = cellM * dMuls[k];
        const nextTravelM = curTravelM + stepM;

        if (seaMask[nid]) {
          if (oceanClosed[nid]) continue;
          const nTier = coastTier[nid];
          const avgSpeed = 0.5 * (seaSpeedMs + (nTier === 1 ? 42.0 : (nTier === 2 ? 88.0 : 155.0)));
          const nextT = curT + (stepM / avgSpeed);
          if (nextT + 1e-6 < oceanArrivalGrid[nid]) {
            oceanArrivalGrid[nid] = nextT;
            oceanTravelDistGrid[nid] = nextTravelM;
            oceanHeap.push(nid, nextT);
          }
        } else {
          const hLand = elevGrid[nid];
          if (Number.isNaN(hLand)) continue;
          const landfallT = curT + (stepM / 34.0);
          const localH = calcOceanAttenuatedWaveH(heightM, nextTravelM);
          const peakLocalH = localH * 1.28;

          if (landfallT < firstCoastArrivalSec) {
            firstCoastArrivalSec = landfallT;
            firstOceanDistKm = nextTravelM / 1000;
            const lfPos = cellToLatLng(nc, nr);
            firstLandfall = { lat: lfPos.lat, lng: lfPos.lng, dKm: firstOceanDistKm, arrSec: landfallT };
          }

          if (hLand < peakLocalH - 0.05 && landfallT + 1e-6 < landArrivalGrid[nid]) {
            landArrivalGrid[nid] = landfallT;
            localWaveHGrid[nid] = localH;
            depthGrid[nid] = peakLocalH - hLand;
            inlandDistGrid[nid] = 0;
            flowDirX[nid] = dcs[k] / dMuls[k];
            flowDirY[nid] = drs[k] / dMuls[k];
            landHeap.push(nid, landfallT);
          }
        }
      }
    }

    // 5. Propagate Broad Land Inundation across ALL hit coastlines
    const decayScaleM = 3600 + heightM * 360;
    let broadFloodedCount = 0;
    let broadResidualCount = 0;
    let broadMaxInlandM = 0;

    await sleepMs(0);
    while (landHeap.size > 0) {
      const cid = landHeap.popId();
      if (landClosed[cid]) continue;
      landClosed[cid] = 1;
      const curT = landArrivalGrid[cid];

      const cc = cid % cols;
      const cr = (cid - cc) / cols;
      const curDistM = inlandDistGrid[cid];
      const h1 = elevGrid[cid];
      const baseLocalH = localWaveHGrid[cid];
      const peakLocalH = baseLocalH * 1.28;

      broadFloodedCount++;
      if (curDistM > broadMaxInlandM) broadMaxInlandM = curDistM;
      if (!Number.isNaN(h1) && h1 <= 2.4 && curDistM >= cellM) {
        poolMask[cid] = 1;
        broadResidualCount++;
      }

      for (let k = 0; k < 8; k++) {
        const nc = cc + dcs[k];
        const nr = cr + drs[k];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nid = nr * cols + nc;
        if (landClosed[nid] || seaMask[nid]) continue;
        const h2 = elevGrid[nid];
        if (Number.isNaN(h2)) continue;

        const stepM = cellM * dMuls[k];
        const frictionMult = (h2 <= 2.5) ? 0.62 : 1.0;
        const nextDistM = curDistM + stepM * frictionMult;
        const effWaveH = peakLocalH * Math.exp(-nextDistM / decayScaleM);
        if (h2 >= effWaveH - 0.05) continue;

        const localDepth = effWaveH - h2;
        const slopeUp = Math.max(0, (h2 - h1) / stepM);
        const surgeMs = Math.min(11.0, Math.max(0.95, (0.58 * Math.sqrt(9.81 * Math.max(0.35, localDepth))) / (1 + slopeUp * 4.5)));
        const nextT = curT + (stepM / surgeMs);

        if (nextT + 1e-6 < landArrivalGrid[nid]) {
          landArrivalGrid[nid] = nextT;
          localWaveHGrid[nid] = baseLocalH;
          depthGrid[nid] = localDepth;
          inlandDistGrid[nid] = nextDistM;
          flowDirX[nid] = dcs[k] / dMuls[k];
          flowDirY[nid] = drs[k] / dMuls[k];
          landHeap.push(nid, nextT);
        }
      }
    }

    const coastArrivalSec = Number.isFinite(firstCoastArrivalSec) ? Math.max(45, Math.round(firstCoastArrivalSec)) : 180;
    const peakWaveH = heightM * 1.28;

    // Exact Web Mercator samplers for HD detail & viewport layers
    const sampleOceanAt = (lat, lng) => {
      const cell = latLngToCell(lat, lng);
      if (!cell.inBounds) return null;
      let bestArr = Infinity;
      let bestDistM = Infinity;
      for (let dr = -2; dr <= 2; dr++) {
        const nr = cell.r + dr;
        if (nr < 0 || nr >= rows) continue;
        for (let dc = -2; dc <= 2; dc++) {
          const nc = cell.c + dc;
          if (nc < 0 || nc >= cols) continue;
          const nid = nr * cols + nc;
          if (seaMask[nid] && Number.isFinite(oceanArrivalGrid[nid])) {
            if (oceanArrivalGrid[nid] < bestArr) {
              bestArr = oceanArrivalGrid[nid];
              bestDistM = oceanTravelDistGrid[nid];
            }
          }
        }
      }
      if (!Number.isFinite(bestArr)) return null;
      return { arrSec: bestArr, travelM: bestDistM, waveH: calcOceanAttenuatedWaveH(heightM, bestDistM) };
    };

    const sampleLandAt = (lat, lng) => {
      const cell = latLngToCell(lat, lng);
      if (!cell.inBounds) return null;
      let bestArr = Infinity;
      let bestWaveH = 0;
      let bestDist = Infinity;
      for (let dr = -1; dr <= 1; dr++) {
        const nr = cell.r + dr;
        if (nr < 0 || nr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const nc = cell.c + dc;
          if (nc < 0 || nc >= cols) continue;
          const nid = nr * cols + nc;
          if (!seaMask[nid] && Number.isFinite(landArrivalGrid[nid])) {
            if (landArrivalGrid[nid] < bestArr) {
              bestArr = landArrivalGrid[nid];
              bestWaveH = localWaveHGrid[nid];
              bestDist = inlandDistGrid[nid];
            }
          }
        }
      }
      if (!Number.isFinite(bestArr)) return null;
      return { arrSec: bestArr, waveH: bestWaveH, inlandDistM: bestDist };
    };

    const broadLiveCanvas = document.createElement('canvas');
    broadLiveCanvas.width = cols;
    broadLiveCanvas.height = rows;
    const broadFullCanvas = document.createElement('canvas');
    broadFullCanvas.width = cols;
    broadFullCanvas.height = rows;

    const broadLayer = {
      z: broadZ, minTx: broadGrid.minTx, minTy: broadGrid.minTy, stepPx: broadStep,
      cols, rows, cellM, bounds, cellToLatLng, latLngToCell,
      heightM, decayScaleM,
      arrivalGrid: landArrivalGrid,
      oceanArrivalGrid,
      localWaveHGrid,
      depthGrid, elevGrid, inlandDistGrid, seaMask, poolMask,
      instDepthBuf: new Float32Array(total),
      residualFlagBuf: new Uint8Array(total),
      flowSamples: [],
      coastArrivalSec,
      floodedCount: broadFloodedCount,
      residualCount: broadResidualCount,
      maxInlandM: broadMaxInlandM,
      liveCanvas: broadLiveCanvas,
      fullCanvas: broadFullCanvas,
      sampleOceanAt,
      sampleLandAt
    };

    // 6. Build Crisp High-Res Coastal Detail Layer(s) at First Landfall & Monitoring Base
    const detailLayers = [];
    let targetDetailLayer = null;
    const detailStep = (state.tsunamiHdMode === 'ultra') ? 2 : 3;

    if (firstLandfall) {
      const lfDetail = await computeDetailCoastalLayer(
        firstLandfall.lat, firstLandfall.lng,
        useWideZ8 ? 12 : 13, 1, detailStep, broadLayer, heightM
      );
      if (lfDetail && lfDetail.floodedCount > 0) {
        detailLayers.push(lfDetail);
      }
    }

    if (hasTarget) {
      const targetInsideFirstDetail = detailLayers.some((dl) => dl.latLngToCell(refLat, refLng).inBounds);
      if (targetInsideFirstDetail) {
        targetDetailLayer = detailLayers[0];
      } else if (latLngToCell(refLat, refLng).inBounds) {
        const nearCheck = await computeDetailCoastalLayer(refLat, refLng, 13, 1, detailStep, broadLayer, heightM);
        if (nearCheck && nearCheck.floodedCount > 0) {
          detailLayers.push(nearCheck);
          targetDetailLayer = nearCheck;
        }
      }
    }

    // 7. Evaluate Monitoring Base Safety Verdict (using Exact Web Mercator Cell Lookup!)
    let targetFlooded = false;
    let targetArrivalSec = null;
    let targetDepthM = 0;
    let nearestFloodDistM = 99999;
    let nearestFloodLatLng = null;
    let targetOutOfRange = false;

    const evalLayer = targetDetailLayer || broadLayer;
    const evalCell = hasTarget ? evalLayer.latLngToCell(refLat, refLng) : { inBounds: false };

    if (!hasTarget) {
      targetOutOfRange = false;
    } else if (!evalCell.inBounds) {
      targetOutOfRange = true;
    } else {
      const eCols = evalLayer.cols, eRows = evalLayer.rows;
      const tc = evalCell.c, tr = evalCell.r;
      const tid = tr * eCols + tc;
      const gridElev = !Number.isNaN(evalLayer.elevGrid[tid]) ? evalLayer.elevGrid[tid] : state.elevation;
      const effElev = state.elevation !== null ? state.elevation : gridElev;
      const localPeakAtTarget = (evalLayer.localWaveHGrid[tid] || heightM) * 1.28;

      if (Number.isFinite(evalLayer.arrivalGrid[tid]) && evalLayer.depthGrid[tid] > 0.08) {
        if (effElev === null || effElev < localPeakAtTarget + 0.5) {
          targetFlooded = true;
          targetArrivalSec = evalLayer.arrivalGrid[tid];
          targetDepthM = Math.max(0.2, Math.min(localPeakAtTarget, evalLayer.depthGrid[tid]));
          nearestFloodDistM = 0;
          nearestFloodLatLng = { lat: refLat, lng: refLng };
        }
      }

      if (!targetFlooded && evalLayer.floodedCount > 0) {
        for (let r = 0; r < eRows; r++) {
          const rowOff = r * eCols;
          for (let c = 0; c < eCols; c++) {
            const id = rowOff + c;
            if (!Number.isFinite(evalLayer.arrivalGrid[id]) || evalLayer.seaMask[id]) continue;
            const dM = Math.hypot(c - tc, r - tr) * evalLayer.cellM;
            if (dM < nearestFloodDistM) {
              nearestFloodDistM = Math.round(dM);
              nearestFloodLatLng = evalLayer.cellToLatLng(c, r);
            }
          }
        }
      }
    }

    const effectiveTargetElev = state.elevation;
    const coastMin = Math.max(1, Math.round(coastArrivalSec / 60));
    const drawdownStartMin = coastMin + 12;
    const wave2PeakMin = coastMin + 38;
    const maxInlandM = Math.max(broadMaxInlandM, ...detailLayers.map((d) => d.maxInlandM || 0));
    const mainDrainHours = Number((1.3 + heightM * 0.13 + (maxInlandM / 1000) * 0.22).toFixed(1));
    const advisoryLiftText = heightM >= 15 ? '24時間以上' : (heightM >= 10 ? '12〜24時間' : (heightM >= 5 ? '6〜12時間' : '3〜6時間'));

    let safetyRank = 'A';
    let safetyTitle = '高台・安全圏（直接浸水なし）';
    let safetyReason = '';
    if (targetOutOfRange) {
      safetyRank = 'A';
      safetyTitle = '監視地点は遠隔・地形遮蔽域';
      safetyReason = `波源から約${Math.round(srcToTargetKm)}km離れており、監視地点（${state.address}）への直接浸水影響なし`;
    } else if (targetFlooded) {
      if (targetDepthM >= 2.0) {
        safetyRank = 'D';
        safetyTitle = '極めて危険（2m超浸水・即時高台避難）';
        safetyReason = `発生約${Math.max(1, Math.round(targetArrivalSec / 60))}分後に浸水開始・第2波最大水深 約${targetDepthM.toFixed(1)}m予測`;
      } else {
        safetyRank = 'C';
        safetyTitle = '浸水警戒（早期高台避難が必要）';
        safetyReason = `発生約${Math.max(1, Math.round(targetArrivalSec / 60))}分後に浸水開始・最大水深 約${targetDepthM.toFixed(1)}m予測`;
      }
    } else if (nearestFloodDistM < 800) {
      safetyRank = 'B';
      safetyTitle = '高台で非浸水（周辺冠水・孤立注意）';
      safetyReason = `標高${effectiveTargetElev ?? '?'}mにより直接浸水は回避見込みだが、${nearestFloodDistM}m先の低地まで浸水`;
    } else {
      safetyRank = 'A';
      safetyTitle = '高台・地形遮蔽で安全圏（直接浸水なし）';
      const nearNote = nearestFloodDistM < 99000 ? `最寄浸水域まで約${(nearestFloodDistM / 1000).toFixed(1)}km` : '監視地点周辺に浸水到達せず';
      safetyReason = `標高${effectiveTargetElev ?? '?'}m・地形障壁により監視地点への浸水なし（${nearNote}）`;
    }

    const floodedAreaKm2 = (broadFloodedCount * cellM * cellM) / 1e6;
    const residualAreaKm2 = (broadResidualCount * cellM * cellM) / 1e6;
    const invasionBearing = firstLandfall
      ? calcBearing(firstLandfall.lat, firstLandfall.lng, srcLat, srcLng)
      : calcBearing(refLat, refLng, srcLat, srcLng);

    renderTsunamiLayerCanvas(broadLayer, coastArrivalSec + 2340, broadFullCanvas, {
      drawOceanFront: false, alphaOverride: 64
    });

    const primaryAerialLayer = targetDetailLayer || detailLayers[0] || broadLayer;

    return {
      z: broadZ,
      bounds: primaryAerialLayer.bounds,
      fullCanvas: primaryAerialLayer.fullCanvas,
      broadLayer,
      detailLayers,
      viewportHdLayer: null,
      viewportHdKey: '',
      targetDetailLayer,
      heightM,
      peakWaveH,
      oceanDistKm: firstOceanDistKm,
      coastArrivalSec,
      drawdownStartMin,
      wave2PeakMin,
      mainDrainHours,
      advisoryLiftText,
      maxInlandKm: maxInlandM / 1000,
      floodedCount: broadFloodedCount + detailLayers.reduce((s, d) => s + d.floodedCount, 0),
      floodedAreaKm2,
      residualAreaKm2,
      firstLandfall,
      nearestFloodDistM,
      nearestFloodLatLng,
      invasionDir: invasionBearing.dir,
      targetFlooded,
      targetArrivalSec,
      targetDepthM,
      targetOutOfRange,
      srcToTargetKm,
      safetyRank,
      safetyTitle,
      safetyReason,
      lastPaintSimSec: -999,
      lastHydro: evalTsunamiHydrograph(-1)
    };
  }

  function updateTsunamiSimVerdictUI(ts) {
    if (!ts || !ts.simData) return;
    const s = ts.simData;
    const coastMin = Math.max(1, Math.round(s.coastArrivalSec / 60));

    if (s.targetFlooded) {
      const arrMin = Math.max(1, Math.round(s.targetArrivalSec / 60));
      let evacCmp = '';
      if (state.tsunamiPeak) {
        const marginMin = Math.round((s.targetArrivalSec - state.tsunamiPeak.estSec) / 60);
        evacCmp = marginMin >= 0
          ? ` ／ ルート(${state.tsunamiPeak.timeStr})余裕 +${marginMin}分`
          : ` ／ ⚠ 現ルート(${state.tsunamiPeak.timeStr})は到達超過`;
      }
      $('tsunami-sim-elev-verdict').innerHTML =
        `<span style="color:#ff5c77;font-weight:800;">⚠ 監視地点浸水[${s.safetyRank}]: 約${arrMin}分後 最大${s.targetDepthM.toFixed(1)}m${evacCmp}</span>`;
      if ($('tsunami-sim-countdown-label')) $('tsunami-sim-countdown-label').textContent = '監視地点へ到達';
    } else if (s.targetOutOfRange) {
      $('tsunami-sim-elev-verdict').innerHTML =
        `<span style="color:#00ff66;font-weight:800;">✓ 監視地点は遠隔安全圏 (波源から約${Math.round(s.srcToTargetKm)}km)</span>`;
      if ($('tsunami-sim-countdown-label')) $('tsunami-sim-countdown-label').textContent = '最寄沿岸へ第1波';
    } else {
      const nearText = s.nearestFloodDistM < 99000 ? `最寄浸水${s.nearestFloodDistM >= 1000 ? (s.nearestFloodDistM / 1000).toFixed(1) + 'km' : s.nearestFloodDistM + 'm'}` : '監視地点周辺に浸水なし';
      const color = s.safetyRank === 'A' ? '#00ff66' : '#ffe600';
      $('tsunami-sim-elev-verdict').innerHTML =
        `<span style="color:${color};font-weight:800;">✓ 監視地点[${s.safetyRank}] 安全 (${nearText})</span>`;
      if ($('tsunami-sim-countdown-label')) $('tsunami-sim-countdown-label').textContent = '最寄沿岸へ第1波';
    }

    const box = $('tsunami-sim-verdict-box');
    if (box) {
      box.className = `tsunami-verdict-box rank-${s.safetyRank.toLowerCase()}`;
      box.innerHTML =
        `<div class="tvb-head"><span>HD地形連動・多波浸水判定</span><span class="tvb-rank">監視地 ${s.safetyRank}</span></div>` +
        `<div><b>${s.safetyTitle}</b></div>` +
        `<div>${s.safetyReason}</div>` +
        `<div style="color:#a5f3fc;margin-top:4px;border-top:1px solid rgba(255,255,255,0.14);padding-top:4px;">` +
        `🌊 波源最寄沿岸 第1波上陸: <b>約${coastMin}分</b> ／ ◀ 引き波開始: <b>約${s.drawdownStartMin}分</b><br>` +
        `⚠ 第2波最大(1.28倍): <b>約${s.wave2PeakMin}分</b> ／ 広域浸水面積: <b>約${s.floodedAreaKm2.toFixed(1)}km²</b><br>` +
        `💧 主退水目安: <b>約${s.mainDrainHours}時間</b> ／ 警報解除目安: <b>${s.advisoryLiftText}</b>` +
        `</div>`;
    }
  }

  function setTsunamiSimTimeMin(targetMin, pauseSim = false) {
    if (!state.activeTsunami || !state.activeTsunami.simData) return;
    const ts = state.activeTsunami;
    const clampedSec = Math.max(0, Math.min(180 * 60, targetMin * 60));
    ts.simElapsedSec = clampedSec;
    ts.lastFrameNow = performance.now();
    if (pauseSim) {
      ts.paused = true;
      if ($('btn-tsunami-playpause')) $('btn-tsunami-playpause').textContent = '▶ 再生';
    }
    ts.simData.lastPaintSimSec = -999;
  }

  async function triggerTsunamiWave({ lat, lng, heightM = 10, grade = '大津波警報級', place = '想定津波波源', isCustomSource = true }) {
    if (state.activeQuake) clearQuakeDisplay();

    const myToken = ++state.tsunamiRunToken;
    state.tsunamiViewportToken++;
    clearTimeout(state.tsunamiViewportTimer);

    const refLat = state.hasTarget ? state.lat : lat;
    const refLng = state.hasTarget ? state.lng : lng;
    const distKm = calcDistanceKm(refLat, refLng, lat, lng);

    $('tsunami-sim-banner').classList.remove('hidden', 'sim-banner-collapsed');
    if ($('btn-tsunami-collapse')) $('btn-tsunami-collapse').textContent = '▲';
    $('tsunami-sim-grade-pill').textContent = `${grade} // HD地形・海洋2D計算中...`;
    $('tsunami-sim-height-display').textContent = `${heightM}m`;
    $('tsunami-sim-epi-text').textContent = `波源: ${place} ／ 想定津波高 ${heightM}m`;
    $('tsunami-sim-dist-text').textContent = `精密Web Mercator DEMで360°海洋伝播＋高精細沿岸浸水を計算中...`;
    $('tsunami-sim-elev-verdict').textContent = 'HD地形物理シミュレーション計算中...';
    if ($('btn-stop-tsunami')) $('btn-stop-tsunami').classList.add('stop-highlight-aqua');

    let simData = null;
    try {
      simData = await computeTsunamiInundationSimulation(lat, lng, heightM, { isCustomSource });
    } catch (err) {
      if (myToken !== state.tsunamiRunToken) return;
      $('tsunami-sim-grade-pill').textContent = '計算エラー';
      $('tsunami-sim-dist-text').textContent = `シミュレーション計算に失敗しました (${err && err.message ? err.message : '不明なエラー'})`;
      $('tsunami-sim-elev-verdict').textContent = '別の海域をクリックするか停止を押してください';
      return;
    }
    if (myToken !== state.tsunamiRunToken) return;

    const tsObj = {
      lat, lng, heightM, grade, place, distKm, isCustomSource,
      timeScale: 90,
      simElapsedSec: 0,
      lastFrameNow: performance.now(),
      paused: false,
      arrivedNotified: false,
      simData
    };
    state.activeTsunami = tsObj;

    if (state.autoRoadMapEnabled && !state.showOrigMap) {
      state.autoRoadMapActivated = true;
      applyOrigMapSettings(true, Math.max(50, state.origMapOpacity));
    }

    tsunamiSimGroup.clearLayers();
    const srcIcon = L.divIcon({
      className: 'tsunami-src-marker',
      html: `<div style="color:#00f0ff;font-size:26px;font-weight:900;text-shadow:0 0 18px #00f0ff, 0 0 5px #fff;line-height:1;">◎</div>`,
      iconSize: [26, 26], iconAnchor: [13, 13]
    });
    L.marker([lat, lng], { icon: srcIcon })
      .bindPopup(`<b>◎ 津波波源: ${place}</b><br>想定津波高: <b>${heightM}m</b> (第2波最大 ${(heightM * 1.28).toFixed(1)}m)<br>波源最寄沿岸 第1波到達 約${Math.round(simData.coastArrivalSec / 60)}分 ／ 主退水目安 約${simData.mainDrainHours}時間`)
      .addTo(tsunamiSimGroup);

    if (simData.firstLandfall) {
      const lfIcon = L.divIcon({
        className: 'tsunami-lf-marker',
        html: `<div style="padding:2px 6px;background:rgba(4,20,34,0.92);border:1.5px solid #00f0ff;color:#00f0ff;font-size:10px;font-weight:800;font-family:monospace;white-space:nowrap;">🌊 第1波上陸点 (約${Math.round(simData.coastArrivalSec / 60)}分)</div>`,
        iconSize: [148, 20], iconAnchor: [74, 10]
      });
      L.marker([simData.firstLandfall.lat, simData.firstLandfall.lng], { icon: lfIcon }).addTo(tsunamiSimGroup);
    }

    $('tsunami-sim-grade-pill').textContent = simData.targetFlooded
      ? `${grade} ｜ 監視地${simData.safetyRank} 要避難`
      : `${grade} ｜ 広域HD浸水稼働中`;
    $('tsunami-sim-dist-text').textContent =
      `最寄沿岸 第1波 約${Math.round(simData.coastArrivalSec / 60)}分 ｜ 引き波 約${simData.drawdownStartMin}分 ｜ 主退水 約${simData.mainDrainHours}h（ズームで15m精度自動切替）`;

    if ($('tsunami-timeline-box')) $('tsunami-timeline-box').classList.remove('hidden');
    if ($('btn-tsunami-playpause')) $('btn-tsunami-playpause').textContent = '⏸ 停止';
    if ($('tsunami-hd-badge')) {
      const bestCell = simData.detailLayers[0] ? Math.round(simData.detailLayers[0].cellM) : Math.round(simData.broadLayer.cellM);
      $('tsunami-hd-badge').textContent = `HD ${bestCell}m精度`;
    }

    updateTsunamiSimVerdictUI(tsObj);

    if ($('btn-stop-tsunami')) $('btn-stop-tsunami').classList.add('stop-highlight-aqua');
    $('compact-status').textContent = `津波[${simData.safetyRank}]: ${place} (${heightM}m)`;

    // Smart camera framing: NEVER pull back to Fukuoka when clicking distant waters
    if (isCustomSource && distKm > 110) {
      const focusPts = [[lat, lng]];
      if (simData.firstLandfall) focusPts.push([simData.firstLandfall.lat, simData.firstLandfall.lng]);
      const curZ = map.getZoom();
      if (curZ > 11) {
        map.fitBounds(L.latLngBounds(focusPts).pad(0.65), { maxZoom: 10, minZoom: 8, animate: true });
      } else {
        map.panTo([lat, lng], { animate: true });
      }
    } else {
      const fitPts = [[lat, lng]];
      if (state.hasTarget) fitPts.push([refLat, refLng]);
      if (simData.firstLandfall) fitPts.push([simData.firstLandfall.lat, simData.firstLandfall.lng]);
      map.fitBounds(L.latLngBounds(fitPts).pad(0.38), { maxZoom: 12, minZoom: 8, animate: true });
    }

    // Trigger immediate Viewport-HD refinement if already zoomed in
    scheduleViewportHdRefresh(350);

    syncFloatingStopControl();
    playAlertTone(simData.targetFlooded ? 'quake' : 'rain');
  }

  function jumpTsunamiToPhase(phaseKey) {
    if (!state.activeTsunami || !state.activeTsunami.simData) return;
    const cMin = Math.round(state.activeTsunami.simData.coastArrivalSec / 60);
    const mapMin = {
      wave1: cMin + 10,
      drawdown: cMin + 21,
      wave2: cMin + 39,
      drain: cMin + 95
    };
    setTsunamiSimTimeMin(mapMin[phaseKey] ?? (cMin + 39), false);
  }

  function jumpTsunamiToMaxInundation() {
    jumpTsunamiToPhase('wave2');
  }

  function clearTsunamiSim() {
    state.tsunamiRunToken++;
    state.tsunamiViewportToken++;
    clearTimeout(state.tsunamiViewportTimer);
    state.activeTsunami = null;
    tsunamiSimGroup.clearLayers();
    $('tsunami-sim-banner').classList.add('hidden');
    if ($('tsunami-timeline-box')) $('tsunami-timeline-box').classList.add('hidden');
    if ($('tsunami-sim-verdict-box')) $('tsunami-sim-verdict-box').classList.add('hidden');
    if ($('btn-stop-tsunami')) $('btn-stop-tsunami').classList.remove('stop-highlight-aqua');
    if ($('tsunami-hd-badge')) $('tsunami-hd-badge').textContent = 'ズーム連動HD地形';
    if (state.autoRoadMapActivated && !state.tsunamiPeak) {
      state.autoRoadMapActivated = false;
      applyOrigMapSettings(false);
    }
    $('compact-status').textContent = '地震: 異常なし';
    hidePinImpactCallout();
    syncFloatingStopControl();
  }

  function kmToPixelsAtLat(km, lat) {
    const centerPt = map.latLngToContainerPoint([lat, state.lng]);
    const offsetPt = map.latLngToContainerPoint([lat + (km / 111.32), state.lng]);
    return Math.abs(centerPt.y - offsetPt.y);
  }

  let fxCanvasHasContent = false;

  function animateFx() {
    const hasAnyFx = Boolean(
      state.rainParticlesEnabled ||
      (state.tsunamiPeak && state.hasTarget) ||
      state.activeQuake ||
      (state.isDraggingPoint && state.dragLat !== null && state.dragLng !== null) ||
      (state.activeTsunami && state.activeTsunami.simData) ||
      state.flightAnim
    );

    if (!hasAnyFx) {
      if (fxCanvasHasContent) {
        fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
        fxCanvasHasContent = false;
      }
      requestAnimationFrame(animateFx);
      return;
    }

    const now = performance.now();
    fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
    fxCanvasHasContent = true;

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
      const rawSegs = (Array.isArray(pk.typedSegments) && pk.typedSegments.length)
        ? pk.typedSegments
        : [{ type: pk.isRoadRoute ? 'paved' : 'offroad', coords: pk.routeCoords || [[state.lat, state.lng], [pk.lat, pk.lng]] }];

      // Flatten segments into ordered screen points keeping per-edge surface type
      const pts = [];
      const edgeTypes = [];
      for (const seg of rawSegs) {
        if (!seg || !Array.isArray(seg.coords) || seg.coords.length < 2) continue;
        for (let i = 0; i < seg.coords.length; i++) {
          const sp = map.latLngToContainerPoint([seg.coords[i][0], seg.coords[i][1]]);
          if (pts.length > 0 && i === 0) continue;
          if (pts.length > 0) edgeTypes.push(seg.type || 'paved');
          pts.push(sp);
        }
      }

      if (pts.length >= 2) {
        const cumLen = [0];
        for (let i = 1; i < pts.length; i++) {
          cumLen.push(cumLen[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
        }
        const totalPx = cumLen[cumLen.length - 1];

        const pointAtDist = (targetD) => {
          if (targetD <= 0) return { x: pts[0].x, y: pts[0].y, angle: Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x), type: edgeTypes[0] || 'paved' };
          for (let i = 1; i < pts.length; i++) {
            if (cumLen[i] >= targetD || i === pts.length - 1) {
              const segLen = Math.max(0.001, cumLen[i] - cumLen[i - 1]);
              const f = Math.min(1, Math.max(0, (targetD - cumLen[i - 1]) / segLen));
              return {
                x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f,
                y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f,
                angle: Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x),
                type: edgeTypes[i - 1] || 'paved'
              };
            }
          }
          const last = pts[pts.length - 1];
          return { x: last.x, y: last.y, angle: 0, type: edgeTypes[edgeTypes.length - 1] || 'paved' };
        };

        if (totalPx > 4) {
          const elapsed = (now - pk.startTime) / 1000;
          const progress = Math.min(1, elapsed / 1.05);
          const activeLen = totalPx * progress;

          fxCtx.save();
          fxCtx.lineCap = 'round';
          fxCtx.lineJoin = 'round';

          // Draw each edge colored by its exact surface type (paved=cyan, track=orange, steps=yellow, offroad=magenta dashed)
          for (let i = 1; i < pts.length; i++) {
            const d0 = cumLen[i - 1];
            const d1 = cumLen[i];
            if (d0 >= activeLen) break;
            const pA = pts[i - 1];
            const pB = d1 <= activeLen ? pts[i] : pointAtDist(activeLen);
            const sType = edgeTypes[i - 1] || 'paved';
            const meta = SURFACE_META[sType] || SURFACE_META.paved;

            // Dark contrast halo so route stays crisp over GSI Standard Map underlay
            fxCtx.strokeStyle = 'rgba(0, 0, 0, 0.58)';
            fxCtx.lineWidth = 8.5;
            fxCtx.setLineDash([]);
            fxCtx.beginPath();
            fxCtx.moveTo(pA.x, pA.y);
            fxCtx.lineTo(pB.x, pB.y);
            fxCtx.stroke();

            // Vivid surface-coded core line
            fxCtx.strokeStyle = meta.color;
            fxCtx.lineWidth = 3.8;
            if (meta.dashed) fxCtx.setLineDash([8, 6]);
            fxCtx.beginPath();
            fxCtx.moveTo(pA.x, pA.y);
            fxCtx.lineTo(pB.x, pB.y);
            fxCtx.stroke();
            fxCtx.setLineDash([]);
          }

          // Animated directional chevrons flowing along actual road & forest track turns
          const step = 38;
          const speedPx = (now * 0.085) % step;
          fxCtx.strokeStyle = '#ffffff';
          fxCtx.lineWidth = 2.0;
          for (let d = speedPx; d < activeLen - 14; d += step) {
            const p = pointAtDist(d);
            fxCtx.save();
            fxCtx.translate(p.x, p.y);
            fxCtx.rotate(p.angle);
            fxCtx.beginPath();
            fxCtx.moveTo(-5, -5); fxCtx.lineTo(4, 0); fxCtx.lineTo(-5, 5);
            fxCtx.stroke();
            fxCtx.restore();
          }

          // Racing luminous orb matching current surface color
          const pulseD = ((elapsed * 0.55) % 1) * totalPx;
          if (pulseD <= activeLen) {
            const orb = pointAtDist(pulseD);
            const oMeta = SURFACE_META[orb.type] || SURFACE_META.paved;
            fxCtx.beginPath();
            fxCtx.arc(orb.x, orb.y, 5.8, 0, Math.PI * 2);
            fxCtx.fillStyle = '#ffffff';
            fxCtx.shadowColor = oMeta.color;
            fxCtx.shadowBlur = 16;
            fxCtx.fill();
          }

          // Pulsing beacon rings at high-ground destination
          if (progress >= 0.96) {
            const destPt = pts[pts.length - 1];
            const ringR = 14 + ((elapsed * 26) % 28);
            const ringAlpha = Math.max(0, 1 - (ringR - 14) / 28);
            fxCtx.beginPath();
            fxCtx.arc(destPt.x, destPt.y, ringR, 0, Math.PI * 2);
            fxCtx.strokeStyle = `rgba(0, 240, 255, ${ringAlpha})`;
            fxCtx.lineWidth = 2.5;
            fxCtx.stroke();
          }
          fxCtx.restore();
        }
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

    // Physical DEM 2D Ocean Wavefront + Crisp Viewport-HD Terrain-Locked Animation (v3.3)
    if (state.activeTsunami && state.activeTsunami.simData) {
      const ts = state.activeTsunami;
      const sd = ts.simData;
      const dtReal = Math.min(0.12, Math.max(0, (now - ts.lastFrameNow) / 1000));
      ts.lastFrameNow = now;
      if (!ts.paused) {
        ts.simElapsedSec += dtReal * ts.timeScale;
        if (ts.simElapsedSec > 180 * 60) {
          ts.simElapsedSec = 180 * 60;
          ts.paused = true;
          if ($('btn-tsunami-playpause')) $('btn-tsunami-playpause').textContent = '▶ 再生';
        }
      }
      const simElapsedSec = ts.simElapsedSec;

      const activeHdLayers = [];
      if (sd.viewportHdLayer) {
        activeHdLayers.push(sd.viewportHdLayer);
        // Include non-overlapping static detail layers too
        for (const dl of (sd.detailLayers || [])) {
          const vpB = sd.viewportHdLayer.bounds;
          const overlaps = !(dl.bounds.south > vpB.north || dl.bounds.north < vpB.south || dl.bounds.west > vpB.east || dl.bounds.east < vpB.west);
          if (!overlaps) activeHdLayers.push(dl);
        }
      } else {
        for (const dl of (sd.detailLayers || [])) activeHdLayers.push(dl);
      }

      if (Math.abs(simElapsedSec - sd.lastPaintSimSec) >= 4) {
        sd.lastPaintSimSec = simElapsedSec;
        const exclBounds = activeHdLayers.map((dl) => dl.bounds);
        sd.lastHydro = renderTsunamiLayerCanvas(sd.broadLayer, simElapsedSec, sd.broadLayer.liveCanvas, {
          drawOceanFront: true,
          excludeLandBounds: exclBounds
        });
        for (const dl of activeHdLayers) {
          renderTsunamiLayerCanvas(dl, simElapsedSec, dl.liveCanvas, {
            drawOceanFront: false
          });
        }
      }
      const hydro = sd.lastHydro || evalTsunamiHydrograph(simElapsedSec - sd.coastArrivalSec);

      // 1. Draw Broad Ocean 360° Crisp Wavefront + Multi-Coast Inundation
      const bl = sd.broadLayer;
      if (bl) {
        const nwPt = map.latLngToContainerPoint([bl.bounds.north, bl.bounds.west]);
        const sePt = map.latLngToContainerPoint([bl.bounds.south, bl.bounds.east]);
        const drawW = sePt.x - nwPt.x;
        const drawH = sePt.y - nwPt.y;
        if (drawW > 4 && drawH > 4) {
          fxCtx.save();
          // Crisp nearest-edge pixel draw so coastline & wavefront NEVER look muddy or blurred!
          fxCtx.imageSmoothingEnabled = false;
          fxCtx.drawImage(bl.liveCanvas, Math.round(nwPt.x), Math.round(nwPt.y), Math.round(drawW), Math.round(drawH));
          fxCtx.restore();
        }
      }

      // 2. Draw Razor-Sharp Viewport-HD & Coastal Detail Layers + Flow Direction Vectors
      for (const dl of activeHdLayers) {
        if (simElapsedSec < dl.coastArrivalSec - 60 || dl.floodedCount <= 0) continue;
        const nwPt = map.latLngToContainerPoint([dl.bounds.north, dl.bounds.west]);
        const sePt = map.latLngToContainerPoint([dl.bounds.south, dl.bounds.east]);
        const drawW = sePt.x - nwPt.x;
        const drawH = sePt.y - nwPt.y;
        if (drawW > 4 && drawH > 4) {
          fxCtx.save();
          fxCtx.imageSmoothingEnabled = false;
          fxCtx.drawImage(dl.liveCanvas, Math.round(nwPt.x), Math.round(nwPt.y), Math.round(drawW), Math.round(drawH));

          if (dl.flowSamples && dl.flowSamples.length && hydro.phaseId !== 'drain' && drawW > 110) {
            const dirSign = hydro.isDrawdown ? -1 : 1;
            const pulseShift = ((now * 0.025) % 12) - 6;
            fxCtx.strokeStyle = hydro.isDrawdown ? 'rgba(255, 204, 0, 0.92)' : 'rgba(235, 252, 255, 0.9)';
            fxCtx.lineWidth = 1.7;
            fxCtx.lineCap = 'round';
            for (const fs of dl.flowSamples) {
              if (dl.instDepthBuf[fs.id] < 0.25 || dl.residualFlagBuf[fs.id]) continue;
              const sp = map.latLngToContainerPoint([fs.lat, fs.lng]);
              if (sp.x < -10 || sp.x > fxCanvas.width + 10 || sp.y < -10 || sp.y > fxCanvas.height + 10) continue;
              const vx = fs.vx * dirSign;
              const vy = fs.vy * dirSign;
              const x0 = sp.x + vx * pulseShift - vx * 5;
              const y0 = sp.y + vy * pulseShift - vy * 5;
              const x1 = x0 + vx * 11;
              const y1 = y0 + vy * 11;
              const ang = Math.atan2(vy, vx);
              fxCtx.beginPath();
              fxCtx.moveTo(x0, y0);
              fxCtx.lineTo(x1, y1);
              fxCtx.moveTo(x1 - Math.cos(ang - 0.55) * 4.5, y1 - Math.sin(ang - 0.55) * 4.5);
              fxCtx.lineTo(x1, y1);
              fxCtx.lineTo(x1 - Math.cos(ang + 0.55) * 4.5, y1 - Math.sin(ang + 0.55) * 4.5);
              fxCtx.stroke();
            }
          }
          fxCtx.restore();
        }
      }

      const simMins = Math.floor(simElapsedSec / 60);
      const simRemSec = Math.floor(simElapsedSec % 60);
      const simTenth = Math.floor((simElapsedSec - Math.floor(simElapsedSec)) * 10);
      $('tsunami-sim-elapsed').innerHTML = `${String(simMins).padStart(2, '0')}:${String(simRemSec).padStart(2, '0')}<span class="elapsed-ms">.${simTenth}</span>`;

      const targetRefArrival = sd.targetFlooded ? sd.targetArrivalSec : sd.coastArrivalSec;
      const remainSimSec = Math.max(0, targetRefArrival - simElapsedSec);
      $('tsunami-sim-countdown').innerHTML = formatMinSec(remainSimSec);

      if ($('tsunami-phase-badge')) {
        $('tsunami-phase-badge').textContent = hydro.phaseLabel;
        $('tsunami-phase-badge').className = `ttb-phase ${hydro.phaseClass}`;
      }
      if ($('tsunami-banner-phase')) {
        $('tsunami-banner-phase').textContent = hydro.phaseLabel;
        $('tsunami-banner-phase').className = `ts-banner-phase-pill ${hydro.phaseClass}`;
      }
      if ($('tsunami-timeline-clock')) $('tsunami-timeline-clock').textContent = `発生 +${String(simMins).padStart(2, '0')}分`;
      if ($('tsunami-timeline-slider') && document.activeElement !== $('tsunami-timeline-slider')) {
        $('tsunami-timeline-slider').value = String(Math.min(180, simMins));
      }

      if (remainSimSec <= 0 && !ts.arrivedNotified) {
        ts.arrivedNotified = true;
        if (sd.targetFlooded) playAlertTone('quake');
      }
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

    updatePinImpactCalloutAndLeader(now);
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
      const isMajor = maxScale >= state.quakeAlertMinScale;
      const place = h.name || '震源情報確認中';
      const mag = (h.magnitude && h.magnitude > -1) ? `M${h.magnitude.toFixed(1)}` : 'M不明';
      const depth = (h.depth && h.depth > -1) ? `深さ${h.depth}km` : '深さ不明';
      const timeStr = (eq.time || item.time || '').slice(5, 16);

      const div = document.createElement('div');
      div.className = `quake-hist-item ${isMajor ? 'major' : ''}`;
      div.dataset.scale = String(maxScale);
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
      $('ws-status-pill').textContent = `P2P 震度${scaleNumToLabel(state.quakeAlertMinScale)}+実監視`;
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.code === 551) loadOfficialQuakeHistory();
        if (data.code === 556 && !data.cancelled && data.earthquake && data.earthquake.hypocenter) {
          const h = data.earthquake.hypocenter;
          const areas = Array.isArray(data.areas) ? data.areas : [];
          const maxAreaScale = areas.reduce((mx, a) => Math.max(mx, a.scaleFrom || 0), 0);
          const minScale = state.quakeAlertMinScale;
          if (maxAreaScale > 0 && maxAreaScale < minScale) return;
          if (h.latitude && h.longitude && h.latitude !== -200) {
            triggerEarthquakeWave({
              lat: h.latitude, lng: h.longitude,
              mag: h.magnitude || 6.0, depth: Math.max(10, h.depth || 10),
              place: h.name || '震源地不明', shindo: maxAreaScale >= minScale ? scaleNumToLabel(maxAreaScale) : scaleNumToLabel(minScale),
              isSimulation: false
            });
          }
        } else if (data.code === 551 && data.earthquake && data.earthquake.hypocenter) {
          const h = data.earthquake.hypocenter;
          const maxScale = data.earthquake.maxScale || 0;
          if (maxScale < state.quakeAlertMinScale) return;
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
    <span>GEO-SENTINEL v3.4.2</span>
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
  if ($('font-size-quick-slider')) {
    $('font-size-quick-slider').addEventListener('input', (e) => applyFontSize(Number(e.target.value)));
  }
  if ($('btn-font-quick-down')) {
    $('btn-font-quick-down').addEventListener('click', () => applyFontSize(state.fontSize - 1));
  }
  if ($('btn-font-quick-up')) {
    $('btn-font-quick-up').addEventListener('click', () => applyFontSize(state.fontSize + 1));
  }
  if ($('btn-font-quick-reset')) {
    $('btn-font-quick-reset').addEventListener('click', () => applyFontSize(16));
  }
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); applyFontSize(state.fontSize + 1); }
    else if (e.key === '-') { e.preventDefault(); applyFontSize(state.fontSize - 1); }
    else if (e.key === '0') { e.preventDefault(); applyFontSize(16); }
  });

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

  function syncTimeBudgetUI() {
    document.querySelectorAll('.time-budget-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.min) === state.tsunamiTimeBudgetMin);
    });
    if ($('evac-budget-badge')) $('evac-budget-badge').textContent = `${state.tsunamiTimeBudgetMin}分以内`;
  }
  syncTimeBudgetUI();
  document.querySelectorAll('.time-budget-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tsunamiTimeBudgetMin = Number(btn.dataset.min) || 10;
      localStorage.setItem('geo_sentinel_evac_budget_v29', String(state.tsunamiTimeBudgetMin));
      syncTimeBudgetUI();
      if (state.hasTarget && state.tsunamiPeak) findAndAnimateHighestPoint();
    });
  });
  $('btn-tsunami-peak').addEventListener('click', findAndAnimateHighestPoint);
  $('btn-tsunami-clear').addEventListener('click', clearTsunamiPeak);
  $('btn-tsunami-banner-close').addEventListener('click', clearTsunamiPeak);

  if ($('tsunami-auto-roadmap')) {
    $('tsunami-auto-roadmap').checked = state.autoRoadMapEnabled;
    $('tsunami-auto-roadmap').addEventListener('change', (e) => {
      state.autoRoadMapEnabled = e.target.checked;
      localStorage.setItem('geo_sentinel_auto_roadmap_v28', String(state.autoRoadMapEnabled));
    });
  }

  // AI Route Safety Diagnosis & Settings Bindings
  if ($('ai-gemini-key')) $('ai-gemini-key').value = state.aiConfig.geminiKey;
  if ($('ai-gemini-model')) $('ai-gemini-model').value = state.aiConfig.geminiModel;
  if ($('ai-gemini-custom-model')) $('ai-gemini-custom-model').value = state.aiConfig.geminiCustomModel;
  if ($('ai-ollama-url')) $('ai-ollama-url').value = state.aiConfig.ollamaUrl;
  if ($('ai-ollama-model')) {
    const sel = $('ai-ollama-model');
    if (Array.from(sel.options).some((o) => o.value === state.aiConfig.ollamaModel)) {
      sel.value = state.aiConfig.ollamaModel;
    } else if (state.aiConfig.ollamaModel) {
      const opt = document.createElement('option');
      opt.value = state.aiConfig.ollamaModel;
      opt.textContent = `${state.aiConfig.ollamaModel} (保存済)`;
      sel.insertBefore(opt, sel.lastElementChild);
      sel.value = state.aiConfig.ollamaModel;
    }
  }
  if ($('ai-ollama-custom-model')) $('ai-ollama-custom-model').value = state.aiConfig.ollamaCustomModel;
  if ($('ai-include-aerial')) $('ai-include-aerial').checked = state.aiConfig.includeAerial;
  syncAiProviderUI();

  if ($('btn-ai-prov-gemini')) {
    $('btn-ai-prov-gemini').addEventListener('click', () => {
      state.aiConfig.provider = 'gemini';
      persistAiConfig();
    });
  }
  if ($('btn-ai-prov-ollama')) {
    $('btn-ai-prov-ollama').addEventListener('click', () => {
      state.aiConfig.provider = 'ollama';
      persistAiConfig();
    });
  }
  if ($('btn-ai-prov-builtin')) {
    $('btn-ai-prov-builtin').addEventListener('click', () => {
      state.aiConfig.provider = 'builtin';
      persistAiConfig();
    });
  }
  if ($('ai-auto-fallback')) {
    $('ai-auto-fallback').checked = state.aiConfig.autoFallbackBuiltin;
    $('ai-auto-fallback').addEventListener('change', (e) => {
      state.aiConfig.autoFallbackBuiltin = e.target.checked;
      persistAiConfig();
    });
  }
  if ($('btn-ai-key-toggle') && $('ai-gemini-key')) {
    $('btn-ai-key-toggle').addEventListener('click', () => {
      const inp = $('ai-gemini-key');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });
  }
  if ($('ai-gemini-key')) {
    $('ai-gemini-key').addEventListener('input', (e) => {
      state.aiConfig.geminiKey = e.target.value.trim();
      persistAiConfig();
    });
  }
  if ($('ai-gemini-model')) {
    $('ai-gemini-model').addEventListener('change', (e) => {
      state.aiConfig.geminiModel = e.target.value;
      persistAiConfig();
    });
  }
  if ($('ai-gemini-custom-model')) {
    $('ai-gemini-custom-model').addEventListener('input', (e) => {
      state.aiConfig.geminiCustomModel = e.target.value.trim();
      persistAiConfig();
    });
  }
  if ($('ai-ollama-url')) {
    $('ai-ollama-url').addEventListener('input', (e) => {
      state.aiConfig.ollamaUrl = e.target.value.trim() || 'http://127.0.0.1:11434';
      persistAiConfig();
    });
  }
  if ($('ai-ollama-model')) {
    $('ai-ollama-model').addEventListener('change', (e) => {
      state.aiConfig.ollamaModel = e.target.value;
      persistAiConfig();
    });
  }
  if ($('ai-ollama-custom-model')) {
    $('ai-ollama-custom-model').addEventListener('input', (e) => {
      state.aiConfig.ollamaCustomModel = e.target.value.trim();
      persistAiConfig();
    });
  }
  if ($('ai-include-aerial')) {
    $('ai-include-aerial').addEventListener('change', (e) => {
      state.aiConfig.includeAerial = e.target.checked;
      persistAiConfig();
    });
  }
  if ($('btn-ai-ollama-detect')) {
    $('btn-ai-ollama-detect').addEventListener('click', async () => {
      $('ai-settings-status').textContent = 'ローカルOllamaの導入済モデルを検索中...';
      const res = await api.ollamaListModels(state.aiConfig.ollamaUrl);
      if (!res || !res.ok) {
        $('ai-settings-status').innerHTML = `<span style="color:#ff5c77;">検出失敗: ${res ? res.error : '接続エラー'}</span>`;
        return;
      }
      if (!res.models.length) {
        $('ai-settings-status').textContent = 'Ollamaは起動中ですがモデルが見つかりません（例: ollama pull qwen3:14b）';
        return;
      }
      const sel = $('ai-ollama-model');
      const customOpt = sel.querySelector('option[value="custom"]');
      for (const mName of res.models) {
        if (!Array.from(sel.options).some((o) => o.value === mName)) {
          const opt = document.createElement('option');
          opt.value = mName;
          opt.textContent = `${mName} (検出済)`;
          sel.insertBefore(opt, customOpt);
        }
      }
      sel.value = res.models[0];
      state.aiConfig.ollamaModel = res.models[0];
      persistAiConfig();
      $('ai-settings-status').innerHTML = `<span style="color:#00ff66;">✓ ${res.models.length}件のモデルを検出しました（選択中: ${res.models[0]}）</span>`;
    });
  }
  if ($('btn-ai-test-conn')) {
    $('btn-ai-test-conn').addEventListener('click', async () => {
      const cfg = state.aiConfig;
      if (cfg.provider === 'builtin') {
        $('ai-settings-status').innerHTML = '<span style="color:#00ff66;">✓ 内蔵無料防災推論エンジン: 常時稼働中（オフライン・設定不要）</span>';
        return;
      }
      const model = getActiveAiModel();
      $('ai-settings-status').textContent = `${cfg.provider.toUpperCase()} (${model}) へ接続テスト中...`;
      const res = await api.aiDiagnose({
        provider: cfg.provider,
        apiKey: cfg.geminiKey,
        model,
        ollamaUrl: cfg.ollamaUrl,
        systemPrompt: '簡潔に日本語で1行だけ返答してください。',
        userPrompt: '接続テストです。「GEO-SENTINEL AI接続正常」とだけ返答してください。',
        imageBase64: null
      });
      if (res && res.ok) {
        const noteStr = res.note ? ` [${res.note}]` : '';
        $('ai-settings-status').innerHTML = `<span style="color:#00ff66;">✓ 接続成功 (${res.model}${noteStr}): ${res.text.slice(0, 60)}</span>`;
      } else {
        $('ai-settings-status').innerHTML = `<span style="color:#ff5c77;">✕ ${res ? res.error : '応答なし'}</span>`;
      }
    });
  }
  if ($('btn-ai-diagnose')) {
    $('btn-ai-diagnose').addEventListener('click', runAiRouteDiagnosis);
  }
  if ($('btn-ai-open-settings')) {
    $('btn-ai-open-settings').addEventListener('click', () => {
      const gearBtn = document.querySelector('.tab-btn[data-panel="left"][data-tab="left-visual"]');
      if (gearBtn) gearBtn.click();
      setTimeout(() => {
        const blk = $('settings-ai-block');
        if (blk) blk.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    });
  }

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

  // Configurable P2P Auto-Detection Shindo Threshold (Shindo 3~7)
  function applyQuakeMinScale(scaleNum) {
    const valid = [30, 40, 45, 50, 55, 60, 70].includes(Number(scaleNum)) ? Number(scaleNum) : 30;
    state.quakeAlertMinScale = valid;
    localStorage.setItem('geo_sentinel_quake_min_scale_v27', String(valid));
    const lbl = scaleNumToLabel(valid);

    document.querySelectorAll('.qmin-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.scale) === valid));
    if ($('quake-min-label')) $('quake-min-label').textContent = `震度${lbl}以上`;
    if ($('quake-min-badge')) $('quake-min-badge').textContent = `震度${lbl}+`;
    if ($('quake-min-rule-text')) $('quake-min-rule-text').textContent = `最大震度${lbl}以上`;
    if (state.wsConnected && !state.activeQuake && $('ws-status-pill')) {
      $('ws-status-pill').textContent = `P2P 震度${lbl}+実監視`;
    }
    document.querySelectorAll('#quake-history-list .quake-hist-item').forEach((item) => {
      const sc = Number(item.dataset.scale || 0);
      item.classList.toggle('major', sc >= valid);
    });
  }

  document.querySelectorAll('.qmin-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyQuakeMinScale(Number(btn.dataset.scale)));
  });
  applyQuakeMinScale(state.quakeAlertMinScale);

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

  // Seismic simulation starts directly via map epicenter click (btn-click-quake)

  // Tsunami Wave Simulator Controls
  document.querySelectorAll('.tsunami-sim-hbtn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tsunami-sim-hbtn').forEach((b) => b.classList.toggle('active', b === btn));
      state.simTsunamiHeight = Number(btn.dataset.hm);
      state.simTsunamiGrade = btn.dataset.grade || '大津波警報級';
      $('sim-tsunami-label').textContent = `${state.simTsunamiHeight} m (${state.simTsunamiGrade})`;
    });
  });

  // Tsunami simulation starts directly via map wave-source click (btn-click-tsunami)
  if ($('btn-stop-tsunami')) $('btn-stop-tsunami').addEventListener('click', clearTsunamiSim);
  if ($('btn-tsunami-japan-view')) $('btn-tsunami-japan-view').addEventListener('click', () => map.flyTo([36.2, 137.8], 5, { duration: 0.9 }));
  if ($('btn-tsunami-sim-escape')) $('btn-tsunami-sim-escape').addEventListener('click', findAndAnimateHighestPoint);
  if ($('btn-tsunami-jump-max')) $('btn-tsunami-jump-max').addEventListener('click', jumpTsunamiToMaxInundation);
  if ($('btn-tsunami-banner-max')) $('btn-tsunami-banner-max').addEventListener('click', jumpTsunamiToMaxInundation);
  if ($('btn-quake-collapse')) {
    $('btn-quake-collapse').addEventListener('click', () => {
      const collapsed = $('quake-banner').classList.toggle('sim-banner-collapsed');
      $('btn-quake-collapse').textContent = collapsed ? '▼' : '▲';
    });
  }
  if ($('btn-tsunami-collapse')) {
    $('btn-tsunami-collapse').addEventListener('click', () => {
      const collapsed = $('tsunami-sim-banner').classList.toggle('sim-banner-collapsed');
      $('btn-tsunami-collapse').textContent = collapsed ? '▼' : '▲';
    });
  }
  if ($('btn-tsunami-sim-ai')) {
    $('btn-tsunami-sim-ai').addEventListener('click', () => {
      const tsTab = document.querySelector('.tab-btn[data-panel="left"][data-tab="left-tsunami"]');
      if (tsTab) tsTab.click();
      runAiRouteDiagnosis({ skipAutoRoute: true });
      setTimeout(() => {
        const resEl = $('ai-diagnosis-result');
        if (resEl) resEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 150);
    });
  }

  $('btn-refresh-quakes').addEventListener('click', loadOfficialQuakeHistory);
  $('btn-stop-quake').addEventListener('click', clearQuakeDisplay);
  $('btn-quake-stop-floating').addEventListener('click', () => {
    if (state.activeQuake) clearQuakeDisplay();
    if (state.activeTsunami) clearTsunamiSim();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if ($('update-modal') && !$('update-modal').classList.contains('hidden')) {
        $('update-modal').classList.add('hidden');
        return;
      }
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
  // Weather HUD: Compact Default (246x178), Overflow-Free Reflow, 4-Edge Resize (min 158x92) & Persistence
  // =========================================================
  (() => {
    const whEl = $('weather-hud');
    const dragBar = $('wh-drag-bar');
    if (!whEl) return;

    const WH_STORAGE_KEY = 'geo_sentinel_wh_geom_v312';
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    // Restore user-adjusted Weather HUD size if saved
    try {
      const saved = JSON.parse(localStorage.getItem(WH_STORAGE_KEY) || 'null');
      if (saved && typeof saved.w === 'number' && typeof saved.h === 'number') {
        whEl.style.width = `${clamp(Math.round(saved.w), 158, 720)}px`;
        whEl.style.height = `${clamp(Math.round(saved.h), 92, 540)}px`;
      }
    } catch (_) {}

    function persistWeatherGeom() {
      try {
        const rect = whEl.getBoundingClientRect();
        if (rect.width >= 150 && rect.height >= 88) {
          localStorage.setItem(WH_STORAGE_KEY, JSON.stringify({
            w: Math.round(rect.width),
            h: Math.round(rect.height)
          }));
        }
      } catch (_) {}
    }

    function applyWeatherReflow() {
      const rect = whEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const w = rect.width;
      const h = rect.height;
      const ratio = w / h;

      // Clean layout mode thresholds tuned for compact 246x178 default down to 158x92
      const isStrip = (h < 142) || (ratio >= 2.05 && w >= 290);
      const isNarrow = !isStrip && (w < 210);
      const isWide = !isStrip && !isNarrow && (w >= 390);

      const strip2x2 = isStrip && (w < 395);
      const narrowStack = isNarrow && (h >= 245);
      const narrowHeroCol = isNarrow && (w < 192) && (h >= 210);

      const hideSub = (h < 144) || (isStrip && h < 126) || (isNarrow && h < 195);
      const hideCanvas = (w < 195 && h < 152) || (isStrip && w < 260) || (h < 108);
      const compactPad = (h < 195) || (w < 275);

      whEl.classList.toggle('wh-mode-strip', isStrip);
      whEl.classList.toggle('wh-strip-2x2', strip2x2);
      whEl.classList.toggle('wh-mode-wide', isWide);
      whEl.classList.toggle('wh-mode-narrow', isNarrow);
      whEl.classList.toggle('wh-narrow-stack', narrowStack);
      whEl.classList.toggle('wh-narrow-hero-col', narrowHeroCol);
      whEl.classList.toggle('wh-hide-sub', hideSub);
      whEl.classList.toggle('wh-hide-canvas', hideCanvas);
      whEl.classList.toggle('wh-compact-pad', compactPad);

      const pad = compactPad ? 6 : 9;
      const gap = compactPad ? 4 : 7;
      let tempSize, condSize, valSize, labelSize, subSize, canvasW, canvasH;

      if (isStrip) {
        const innerH = Math.max(46, h - 36);
        tempSize = clamp(Math.round(innerH * 0.42), 16, 34);
        condSize = clamp(Math.round(innerH * 0.16), 9.5, 12.5);
        valSize = clamp(Math.round(innerH * 0.21), 10.5, 15);
        labelSize = clamp(Math.round(innerH * 0.12), 8, 9.5);
        subSize = 8.5;
        canvasH = clamp(Math.round(innerH * 0.74), 32, 64);
        canvasW = clamp(Math.round(canvasH * 1.15), 36, 74);
      } else if (isNarrow) {
        tempSize = clamp(Math.round(Math.min(w * 0.13, h * 0.135)), 18, 28);
        condSize = clamp(Math.round(w * 0.052), 9.5, 11.5);
        valSize = clamp(Math.round(Math.min(w * 0.064, h * 0.068)), 10.5, 13.5);
        labelSize = 8.5;
        subSize = 8.5;
        canvasH = clamp(Math.round(Math.min(h * 0.22, w * 0.25)), 32, 54);
        canvasW = clamp(Math.round(canvasH * 1.12), 36, 62);
      } else {
        tempSize = clamp(Math.round(Math.min(w * 0.11, h * 0.155)), 22, 44);
        condSize = clamp(Math.round(Math.min(w * 0.044, h * 0.062)), 10, 14);
        valSize = clamp(Math.round(Math.min(w * 0.051, h * 0.07)), 11, 17);
        labelSize = clamp(Math.round(h * 0.046), 8.5, 10.5);
        subSize = clamp(Math.round(h * 0.048), 8.5, 10.5);
        canvasH = clamp(Math.round(h * 0.265), 38, 86);
        canvasW = clamp(Math.round(canvasH * 1.18), 46, 104);
      }

      whEl.style.setProperty('--wh-pad', `${pad}px`);
      whEl.style.setProperty('--wh-gap', `${gap}px`);
      whEl.style.setProperty('--wh-temp-size', `${tempSize}px`);
      whEl.style.setProperty('--wh-cond-size', `${condSize}px`);
      whEl.style.setProperty('--wh-val-size', `${valSize}px`);
      whEl.style.setProperty('--wh-label-size', `${labelSize}px`);
      whEl.style.setProperty('--wh-sub-size', `${subSize}px`);
      whCanvasBoxW = canvasW;
      whCanvasBoxH = canvasH;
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
      const minW = 158, maxW = Math.min(720, parentRect.width - 16);
      const minH = 92, maxH = Math.min(540, parentRect.height - 54);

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
      const wasResizing = Boolean(activeEdge);
      activeEdge = null;
      activeHandleEl = null;
      isMoving = false;
      document.body.style.cursor = '';
      applyWeatherReflow();
      if (wasResizing) persistWeatherGeom();
    });

    applyWeatherReflow();
  })();

  // =========================================================
  // v3.0 Event Bindings (Tsunami Alpha/Timeline, Seismic AI+Tsunami, Instant Evac, Incident Briefing, Bases Compare)
  // =========================================================
  function applyTsunamiHdMode(mode) {
    state.tsunamiHdMode = mode === 'ultra' ? 'ultra' : 'standard';
    localStorage.setItem('geo_sentinel_ts_hd_v33', state.tsunamiHdMode);
    if ($('btn-ts-hd-std')) $('btn-ts-hd-std').classList.toggle('active', state.tsunamiHdMode === 'standard');
    if ($('btn-ts-hd-ultra')) $('btn-ts-hd-ultra').classList.toggle('active', state.tsunamiHdMode === 'ultra');
    if ($('tsunami-res-label')) {
      $('tsunami-res-label').textContent = state.tsunamiHdMode === 'ultra'
        ? '超精密HD (実標高1:1・約8m精度)'
        : '標準HD (ズーム自動精密化)';
    }
    if (state.activeTsunami && state.activeTsunami.simData) {
      state.activeTsunami.simData.viewportHdKey = '';
      scheduleViewportHdRefresh(80);
    }
  }
  applyTsunamiHdMode(state.tsunamiHdMode);
  if ($('btn-ts-hd-std')) $('btn-ts-hd-std').addEventListener('click', () => applyTsunamiHdMode('standard'));
  if ($('btn-ts-hd-ultra')) $('btn-ts-hd-ultra').addEventListener('click', () => applyTsunamiHdMode('ultra'));

  if ($('tsunami-alpha-slider')) {
    $('tsunami-alpha-slider').value = String(state.tsunamiAlphaPercent);
    if ($('tsunami-alpha-val')) $('tsunami-alpha-val').textContent = `${state.tsunamiAlphaPercent}%`;
    $('tsunami-alpha-slider').addEventListener('input', (e) => {
      state.tsunamiAlphaPercent = Number(e.target.value) || 64;
      localStorage.setItem('geo_sentinel_ts_alpha_v33', String(state.tsunamiAlphaPercent));
      if ($('tsunami-alpha-val')) $('tsunami-alpha-val').textContent = `${state.tsunamiAlphaPercent}%`;
      if (state.activeTsunami && state.activeTsunami.simData) {
        state.activeTsunami.simData.lastPaintSimSec = -999;
      }
    });
  }

  if ($('tsunami-timeline-slider')) {
    $('tsunami-timeline-slider').addEventListener('input', (e) => {
      setTsunamiSimTimeMin(Number(e.target.value), true);
    });
  }
  if ($('btn-tsunami-playpause')) {
    $('btn-tsunami-playpause').addEventListener('click', () => {
      if (!state.activeTsunami) return;
      state.activeTsunami.paused = !state.activeTsunami.paused;
      state.activeTsunami.lastFrameNow = performance.now();
      $('btn-tsunami-playpause').textContent = state.activeTsunami.paused ? '▶ 再生' : '⏸ 停止';
    });
  }
  document.querySelectorAll('.ts-phase-jump').forEach((btn) => {
    btn.addEventListener('click', () => jumpTsunamiToPhase(btn.dataset.jump));
  });
  if ($('btn-tsunami-banner-drawdown')) {
    $('btn-tsunami-banner-drawdown').addEventListener('click', () => jumpTsunamiToPhase('drawdown'));
  }

  // Seismic AI & Tsunami Launch Bindings
  if ($('btn-ai-quake-predict')) $('btn-ai-quake-predict').addEventListener('click', runAiQuakePrediction);
  if ($('btn-quake-banner-ai')) {
    $('btn-quake-banner-ai').addEventListener('click', () => {
      const eqTab = document.querySelector('.tab-btn[data-panel="left"][data-tab="left-seismic"]');
      if (eqTab) eqTab.click();
      runAiQuakePrediction();
      setTimeout(() => {
        const el = $('ai-quake-result');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 150);
    });
  }
  const launchTsunamiFromActiveQuake = () => {
    if (!state.activeQuake || !state.activeQuake.tsunamiForecast) return;
    const q = state.activeQuake;
    const tf = q.tsunamiForecast;
    const tsTab = document.querySelector('.tab-btn[data-panel="left"][data-tab="left-tsunami"]');
    if (tsTab) tsTab.click();
    triggerTsunamiWave({
      lat: q.lat, lng: q.lng,
      heightM: Math.max(3, tf.estHeightM || 10),
      grade: tf.grade || '大津波警報級',
      place: `地震連動波源 (${q.place})`,
      isCustomSource: true
    });
  };
  if ($('btn-quake-launch-tsunami')) $('btn-quake-launch-tsunami').addEventListener('click', launchTsunamiFromActiveQuake);
  if ($('btn-quake-banner-tsunami')) $('btn-quake-banner-tsunami').addEventListener('click', launchTsunamiFromActiveQuake);

  // Instant Best Evacuation Navigator & Incident AI Briefing Bindings
  if ($('btn-ai-instant-evac')) $('btn-ai-instant-evac').addEventListener('click', runAiInstantEvacNav);
  if ($('btn-ai-incident-brief')) $('btn-ai-incident-brief').addEventListener('click', runAiIncidentBriefing);

  // Bases 1~3 Honest Safety Comparison Modal Bindings
  const openBasesCompareModal = () => {
    if ($('bases-compare-modal')) $('bases-compare-modal').classList.remove('hidden');
  };
  if ($('btn-bases-compare-open')) $('btn-bases-compare-open').addEventListener('click', openBasesCompareModal);
  if ($('btn-bases-compare-right')) $('btn-bases-compare-right').addEventListener('click', openBasesCompareModal);
  if ($('btn-bases-compare-close')) $('btn-bases-compare-close').addEventListener('click', () => $('bases-compare-modal').classList.add('hidden'));
  if ($('btn-run-bases-compare')) $('btn-run-bases-compare').addEventListener('click', runAiBasesComparison);
  if ($('btn-export-bases-pdf')) $('btn-export-bases-pdf').addEventListener('click', exportBasesComparePdf);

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

  if ($('btn-pic-toggle')) {
    $('btn-pic-toggle').addEventListener('click', () => {
      state.pinCalloutCollapsed = !state.pinCalloutCollapsed;
      $('btn-pic-toggle').textContent = state.pinCalloutCollapsed ? '＋' : '－';
      if ($('pin-impact-callout')) $('pin-impact-callout').classList.toggle('pic-collapsed', state.pinCalloutCollapsed);
    });
  }

  // =========================================================
  // v3.4.0: ConoHa Update Manager (Progress / Completion / Latest Indicator)
  // =========================================================
  const updateState = {
    currentVersion: '3.4.2',
    platform: '',
    platformLabel: '---',
    latestInfo: null,
    isChecking: false,
    isDownloading: false,
    downloadedFilePath: '',
    downloadedIsExe: false,
    releasePage: 'https://arayashiki.link/apps/bareq/geo-sentinel/'
  };

  function formatMb(bytes) {
    return (Number(bytes || 0) / (1024 * 1024)).toFixed(1);
  }

  function setUpdateStatusBanner(kind, icon, text) {
    const b = $('upd-status-banner');
    if (!b) return;
    b.className = `upd-status-banner is-${kind}`;
    if ($('upd-status-icon')) $('upd-status-icon').textContent = icon;
    if ($('upd-status-text')) $('upd-status-text').textContent = text;
  }

  function closeUpdateModal() {
    if ($('update-modal')) $('update-modal').classList.add('hidden');
  }

  async function runUpdateCheck(silent = false) {
    if (updateState.isChecking || updateState.isDownloading) return;
    updateState.isChecking = true;
    if (!silent) {
      setUpdateStatusBanner('idle', '↻', 'ConoHa 更新サーバーへ接続し、最新バージョンを確認中...');
      if ($('upd-new-ver')) $('upd-new-ver').textContent = '...';
      if ($('upd-release-date')) $('upd-release-date').textContent = '確認中';
      if ($('btn-upd-download')) $('btn-upd-download').classList.add('hidden');
      if ($('upd-done-box')) $('upd-done-box').classList.add('hidden');
      if ($('upd-progress-wrap')) $('upd-progress-wrap').classList.add('hidden');
    }

    let res = null;
    try {
      res = await api.checkUpdate();
    } catch (e) {
      res = { ok: false, error: e && e.message ? e.message : '確認エラー' };
    }
    updateState.isChecking = false;

    if (!res || !res.ok) {
      if (!silent) {
        if ($('upd-new-ver')) $('upd-new-ver').textContent = '取得不可';
        if ($('upd-release-date')) $('upd-release-date').textContent = '接続エラー';
        setUpdateStatusBanner('error', '⚠', (res && res.error) ? res.error : '更新サーバーへ接続できませんでした');
      }
      return;
    }

    updateState.latestInfo = res;
    updateState.currentVersion = res.currentVersion || updateState.currentVersion;
    updateState.releasePage = res.releasePage || updateState.releasePage;

    if ($('upd-cur-ver')) $('upd-cur-ver').textContent = `v${res.currentVersion}`;
    if ($('upd-new-ver')) $('upd-new-ver').textContent = `v${res.latestVersion}`;
    if ($('upd-platform-label')) $('upd-platform-label').textContent = res.platformLabel || updateState.platformLabel;
    if ($('upd-release-date')) $('upd-release-date').textContent = res.releaseDate ? `公開日 ${res.releaseDate}` : '最新リリース';
    if ($('upd-source-meta')) $('upd-source-meta').textContent = `接続元: ${res.sourceLabel}`;

    if (res.notes && res.notes.trim()) {
      if ($('upd-notes-body')) $('upd-notes-body').textContent = res.notes.trim();
      if ($('upd-notes-box')) $('upd-notes-box').classList.remove('hidden');
    } else if ($('upd-notes-box')) {
      $('upd-notes-box').classList.add('hidden');
    }

    const hdrBtn = $('btn-update-open');
    const hdrDot = $('update-header-dot');
    const hdrLbl = $('update-header-label');

    if (res.hasUpdate) {
      if (hdrBtn) hdrBtn.classList.add('has-update');
      if (hdrDot) hdrDot.classList.remove('hidden');
      if (hdrLbl) hdrLbl.textContent = `↻ 更新 v${res.latestVersion}`;

      setUpdateStatusBanner('available', '✦', `新バージョン v${res.latestVersion} が利用可能です！（現在 v${res.currentVersion}）`);
      const isWinExe = (res.platform === 'win32' || updateState.platform === 'win32') && String(res.fileName || res.downloadUrl || '').toLowerCase().endsWith('.exe');
      if ($('upd-auto-install-row')) {
        $('upd-auto-install-row').classList.toggle('hidden', !isWinExe);
      }
      if ($('btn-upd-download')) {
        if (res.downloadUrl) {
          $('btn-upd-download').textContent = isWinExe
            ? `⬇ v${res.latestVersion} をダウンロードして自動更新`
            : `⬇ v${res.latestVersion} をダウンロード`;
          $('btn-upd-download').classList.remove('hidden');
        } else {
          $('btn-upd-download').classList.add('hidden');
        }
      }
    } else {
      if (hdrBtn) hdrBtn.classList.remove('has-update');
      if (hdrDot) hdrDot.classList.add('hidden');
      if (hdrLbl) hdrLbl.textContent = `↻ v${res.currentVersion}`;

      setUpdateStatusBanner('latest', '✓', `最新バージョン (v${res.currentVersion}) を使用中です。更新の必要はありません。`);
      if ($('btn-upd-download')) $('btn-upd-download').classList.add('hidden');
    }
  }

  async function launchDownloadedInstaller() {
    if (!updateState.downloadedFilePath) return;
    if (updateState.downloadedIsExe && api && typeof api.installUpdateNow === 'function') {
      setUpdateStatusBanner('available', '▶', 'アプリを終了して .exe インストーラーを起動しています（更新完了後に自動再起動します）...');
      if ($('btn-upd-open-file')) $('btn-upd-open-file').disabled = true;
      const r = await api.installUpdateNow(updateState.downloadedFilePath);
      if (!r || !r.ok) {
        if ($('btn-upd-open-file')) $('btn-upd-open-file').disabled = false;
        setUpdateStatusBanner('error', '⚠', (r && r.error) ? r.error : 'インストーラーを起動できませんでした');
      }
      return;
    }
    api.openDownloadedFile(updateState.downloadedFilePath);
  }

  async function startUpdateDownload() {
    const info = updateState.latestInfo;
    if (!info || !info.downloadUrl || updateState.isDownloading) return;
    updateState.isDownloading = true;
    updateState.downloadedFilePath = '';
    updateState.downloadedIsExe = false;

    if ($('btn-upd-download')) $('btn-upd-download').classList.add('hidden');
    if ($('btn-upd-recheck')) $('btn-upd-recheck').disabled = true;
    if ($('btn-upd-cancel')) $('btn-upd-cancel').classList.remove('hidden');
    if ($('upd-done-box')) $('upd-done-box').classList.add('hidden');
    if ($('upd-progress-wrap')) $('upd-progress-wrap').classList.remove('hidden');
    if ($('upd-prog-fill')) $('upd-prog-fill').style.width = '0%';
    if ($('upd-prog-pct')) $('upd-prog-pct').textContent = '0%';
    setUpdateStatusBanner('available', '⬇', `v${info.latestVersion} をダウンロード中... (${info.fileName || '更新インストーラー'})`);

    const res = await api.downloadUpdate({
      url: info.downloadUrl,
      fallbackUrl: info.fallbackUrl || '',
      fileName: info.fileName
    });
    updateState.isDownloading = false;
    if ($('btn-upd-cancel')) $('btn-upd-cancel').classList.add('hidden');
    if ($('btn-upd-recheck')) $('btn-upd-recheck').disabled = false;

    if (res && res.ok) {
      updateState.downloadedFilePath = res.filePath;
      updateState.downloadedIsExe = Boolean(res.isExe || String(res.fileName || '').toLowerCase().endsWith('.exe'));
      if ($('upd-prog-fill')) $('upd-prog-fill').style.width = '100%';
      if ($('upd-prog-pct')) $('upd-prog-pct').textContent = '100%';
      if ($('upd-prog-label')) $('upd-prog-label').textContent = 'ダウンロード・整合性チェック完了';
      if ($('upd-done-path')) $('upd-done-path').textContent = `保存先: ${res.filePath}`;
      if ($('btn-upd-open-file')) {
        $('btn-upd-open-file').disabled = false;
        $('btn-upd-open-file').textContent = updateState.downloadedIsExe
          ? '▶ 今すぐ上書き更新＆自動再起動'
          : '▶ インストーラー (.dmg) を開く';
      }
      if ($('upd-done-box')) $('upd-done-box').classList.remove('hidden');

      const autoExec = updateState.downloadedIsExe && $('upd-auto-install') && $('upd-auto-install').checked;
      if (autoExec) {
        setUpdateStatusBanner('latest', '✓', `v${info.latestVersion} 準備完了！まもなく自動で終了して上書き更新＆再起動します...`);
        if ($('upd-done-title')) $('upd-done-title').textContent = '✓ 自動アップデートを開始します（操作不要）';
        setTimeout(() => launchDownloadedInstaller(), 1100);
      } else {
        setUpdateStatusBanner('latest', '✓', `更新準備OK！v${info.latestVersion} のダウンロードが完了しました`);
        if ($('upd-done-title')) $('upd-done-title').textContent = '✓ 更新ファイルのダウンロードが完了しました';
        api.notify({
          title: `GEO-SENTINEL v${info.latestVersion} ダウンロード完了`,
          body: `${res.fileName} を保存しました。ボタンからアップデートを完了してください。`,
          silent: state.muted
        });
      }
    } else if (res && res.canceled) {
      setUpdateStatusBanner('idle', '■', 'ダウンロードをキャンセルしました');
      if ($('btn-upd-download')) $('btn-upd-download').classList.remove('hidden');
    } else {
      setUpdateStatusBanner('error', '⚠', (res && res.error) ? res.error : 'ダウンロードに失敗しました');
      if ($('btn-upd-download')) $('btn-upd-download').classList.remove('hidden');
    }
  }

  if (api && typeof api.onUpdateProgress === 'function') {
    api.onUpdateProgress((p) => {
      if (!p) return;
      if (p.phase === 'connecting') {
        if ($('upd-prog-label')) $('upd-prog-label').textContent = `サーバー接続中: ${p.fileName || ''}`;
      } else if (p.phase === 'verifying') {
        if ($('upd-prog-label')) $('upd-prog-label').textContent = `ファイル破損・整合性をチェック中...`;
        if ($('upd-prog-pct')) $('upd-prog-pct').textContent = '99%';
      } else if (p.phase === 'downloading') {
        const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
        if ($('upd-prog-fill')) $('upd-prog-fill').style.width = `${pct}%`;
        if ($('upd-prog-pct')) $('upd-prog-pct').textContent = `${pct}%`;
        if ($('upd-prog-label')) $('upd-prog-label').textContent = `ダウンロード中: ${p.fileName || ''}`;
        const totStr = p.totalBytes > 0 ? `${formatMb(p.totalBytes)} MB` : '計測中';
        const spdStr = p.speedKbps > 0 ? ` (${p.speedKbps >= 1024 ? (p.speedKbps / 1024).toFixed(1) + ' MB/s' : p.speedKbps + ' KB/s'})` : '';
        if ($('upd-prog-detail')) $('upd-prog-detail').textContent = `${formatMb(p.receivedBytes)} MB / ${totStr}${spdStr}`;
      }
    });
  }

  if ($('btn-update-open')) {
    $('btn-update-open').addEventListener('click', () => {
      if ($('update-modal')) $('update-modal').classList.remove('hidden');
      if (!updateState.isDownloading && !updateState.downloadedFilePath) {
        runUpdateCheck(false);
      }
    });
  }
  if ($('btn-update-close')) $('btn-update-close').addEventListener('click', closeUpdateModal);
  if ($('btn-upd-close-bottom')) $('btn-upd-close-bottom').addEventListener('click', closeUpdateModal);
  if ($('update-modal')) {
    $('update-modal').addEventListener('click', (e) => {
      if (e.target === $('update-modal')) closeUpdateModal();
    });
  }
  if ($('btn-upd-recheck')) $('btn-upd-recheck').addEventListener('click', () => {
    updateState.downloadedFilePath = '';
    runUpdateCheck(false);
  });
  if ($('btn-upd-download')) $('btn-upd-download').addEventListener('click', startUpdateDownload);
  if ($('btn-upd-cancel')) $('btn-upd-cancel').addEventListener('click', () => api.cancelUpdateDownload());
  if ($('btn-upd-open-file')) $('btn-upd-open-file').addEventListener('click', launchDownloadedInstaller);
  if ($('btn-upd-reveal-file')) $('btn-upd-reveal-file').addEventListener('click', () => {
    api.revealDownloadedFile(updateState.downloadedFilePath);
  });
  if ($('btn-upd-open-page')) $('btn-upd-open-page').addEventListener('click', () => {
    api.openExternal(updateState.releasePage || 'https://arayashiki.link/apps/bareq/geo-sentinel/');
  });

  if (api && typeof api.getAppInfo === 'function') {
    api.getAppInfo().then((info) => {
      if (!info) return;
      updateState.currentVersion = info.version || '3.4.2';
      updateState.platform = info.platform || '';
      updateState.platformLabel = info.platformLabel || '---';
      if ($('upd-cur-ver')) $('upd-cur-ver').textContent = `v${updateState.currentVersion}`;
      if ($('upd-platform-label')) $('upd-platform-label').textContent = updateState.platformLabel;
      if ($('update-header-label')) $('update-header-label').textContent = `↻ v${updateState.currentVersion}`;
      if ($('upd-source-meta') && info.updateUrl) $('upd-source-meta').textContent = `接続先: ${info.updateUrl}`;
    }).catch(() => {});
  }
  // Silent startup check (lights up button dot if newer version is published on ConoHa)
  setTimeout(() => runUpdateCheck(true), 3200);

  // =========================================================
  // v3.4.0: Tactical CRT Sub-Monitor Engine (Sponsor / Video / Disaster Info + Emergency Auto-Override)
  // =========================================================
  const BUILTIN_MONITOR_ITEMS = [
    {
      channel: 'CH-01',
      tag: 'INFO',
      type: 'card',
      kicker: 'GEO-SENTINEL // FREE OPEN DEFENSE',
      title: '無料で使える防災監視コンソール',
      desc: '地震P/S波・津波HD地形侵入・時間内高台ルートを1画面で統合監視。ConoHaモニター配信対応。',
      ticker: 'CH-01: 登録拠点1〜3は自動保存されます。災害前に高台ルートを確認しておきましょう。',
      durationSec: 12,
      linkUrl: ''
    },
    {
      channel: 'CH-02',
      tag: 'GEAR',
      type: 'card',
      kicker: 'PREPAREDNESS // 停電・断水対策',
      title: '大容量ポータブル電源＆ソーラー備蓄',
      desc: '大規模地震・津波後の停電は72時間以上続くケースも。スマホ・照明・情報端末の電源確保が命綱になります。',
      ticker: 'CH-02 [備蓄案内]: 飲料水1人1日3L×3日分・モバイル電源・簡易トイレの定期点検を推奨。',
      durationSec: 12,
      linkUrl: ''
    },
    {
      channel: 'CH-03',
      tag: 'PROTOCOL',
      type: 'card',
      kicker: 'TSUNAMI // 第2波増幅の鉄則',
      title: '第1波が引いても絶対に低地へ戻らない',
      desc: '津波は第2波・第3波で1.2倍以上に増幅することがあります。警報解除まで高台待機を徹底してください。',
      ticker: 'CH-03 [防災ガイド]: 災害用伝言ダイヤル「171」・web171の使い方を家族で共有しましょう。',
      durationSec: 12,
      linkUrl: ''
    }
  ];

  const subMonitor = {
    items: [...BUILTIN_MONITOR_ITEMS],
    idx: 0,
    paused: false,
    collapsed: localStorage.getItem('geo_sentinel_sm_collapsed_v34') === 'true',
    slideStartedAt: performance.now(),
    isRemote: false,
    emergencyActive: false
  };

  function applySubMonitorCollapsed() {
    const dock = $('sub-monitor-dock');
    const btn = $('btn-sm-collapse');
    if (dock) dock.classList.toggle('is-collapsed', subMonitor.collapsed);
    if (btn) btn.textContent = subMonitor.collapsed ? '▲' : '▼';
    localStorage.setItem('geo_sentinel_sm_collapsed_v34', String(subMonitor.collapsed));
  }

  function renderSubMonitorSlide() {
    if (!subMonitor.items.length) return;
    const item = subMonitor.items[subMonitor.idx % subMonitor.items.length];
    const chCode = item.channel || `CH-0${(subMonitor.idx % 9) + 1}`;
    const tagTxt = String(item.tag || 'INFO').toUpperCase();
    const isPr = ['PR', 'SPONSOR', 'AD', 'GEAR'].includes(tagTxt);

    if ($('sm-ch-label')) $('sm-ch-label').textContent = `${chCode} // ${item.type === 'video' ? 'LIVE FEED' : 'BROADCAST'}`;
    if ($('sm-tag-pill')) {
      $('sm-tag-pill').textContent = tagTxt;
      $('sm-tag-pill').className = `sm-tag-pill${isPr ? ' is-pr' : ''}`;
    }

    const vidEl = $('sm-video');
    const imgEl = $('sm-image');
    const overlayEl = $('sm-card-overlay');
    const ctaEl = $('sm-card-cta');

    if (vidEl) { vidEl.classList.add('hidden'); try { vidEl.pause(); } catch (_) {} }
    if (imgEl) imgEl.classList.add('hidden');
    if (overlayEl) overlayEl.classList.remove('has-media-only');

    if (item.type === 'video' && item.mediaUrl && vidEl) {
      if (vidEl.getAttribute('src') !== item.mediaUrl) {
        vidEl.src = item.mediaUrl;
      }
      vidEl.classList.remove('hidden');
      vidEl.muted = true;
      vidEl.play().catch(() => {});
      if (overlayEl) overlayEl.classList.add('has-media-only');
    } else if (item.type === 'image' && item.mediaUrl && imgEl) {
      imgEl.src = item.mediaUrl;
      imgEl.classList.remove('hidden');
      if (overlayEl) overlayEl.classList.add('has-media-only');
    }

    if ($('sm-card-kicker')) $('sm-card-kicker').textContent = item.kicker || `${chCode} // SUB-MONITOR`;
    if ($('sm-card-title')) $('sm-card-title').textContent = item.title || '';
    if ($('sm-card-desc')) $('sm-card-desc').textContent = item.desc || '';
    if (ctaEl) {
      if (item.linkUrl) {
        ctaEl.textContent = item.ctaLabel || '↗ 詳細を開く';
        ctaEl.classList.remove('hidden');
      } else {
        ctaEl.classList.add('hidden');
      }
    }
    if ($('sm-source-dot')) $('sm-source-dot').textContent = subMonitor.isRemote ? 'CONOHA' : 'OFFLINE';
    if ($('sm-ticker-text')) $('sm-ticker-text').textContent = item.ticker || `${item.title} — ${item.desc}`;
    subMonitor.slideStartedAt = performance.now();
    if ($('sm-progress-fill')) $('sm-progress-fill').style.transform = 'scaleX(0)';
  }

  function stepSubMonitor(delta) {
    if (!subMonitor.items.length) return;
    subMonitor.idx = (subMonitor.idx + delta + subMonitor.items.length) % subMonitor.items.length;
    renderSubMonitorSlide();
  }

  async function loadRemoteMonitorFeed() {
    if (!api || typeof api.fetchMonitorFeed !== 'function') return;
    try {
      const res = await api.fetchMonitorFeed();
      if (res && res.ok && Array.isArray(res.items) && res.items.length > 0) {
        subMonitor.items = res.items;
        subMonitor.isRemote = true;
        subMonitor.idx = 0;
        renderSubMonitorSlide();
      }
    } catch (_) {}
  }

  function tickSubMonitor() {
    const isEmergency = Boolean(state.activeQuake || (state.activeTsunami && state.activeTsunami.simData));
    const dock = $('sub-monitor-dock');
    const emgEl = $('sm-emergency-screen');

    if (isEmergency !== subMonitor.emergencyActive) {
      subMonitor.emergencyActive = isEmergency;
      if (dock) dock.classList.toggle('is-emergency', isEmergency);
      if (emgEl) emgEl.classList.toggle('hidden', !isEmergency);
      const vidEl = $('sm-video');
      if (vidEl) {
        if (isEmergency) { try { vidEl.pause(); } catch (_) {} }
        else if (!subMonitor.paused && !vidEl.classList.contains('hidden')) { vidEl.play().catch(() => {}); }
      }
    }

    if (isEmergency) {
      if ($('sm-tag-pill')) {
        $('sm-tag-pill').textContent = 'ALERT';
        $('sm-tag-pill').className = 'sm-tag-pill is-emg';
      }
      if (state.activeQuake) {
        if ($('sm-emg-badge')) $('sm-emg-badge').textContent = `⚠ 地震警戒 震度${state.activeQuake.shindo}`;
        if ($('sm-emg-title')) $('sm-emg-title').textContent = '頭部保護・揺れが収まるまで待機';
        if ($('sm-emg-desc')) $('sm-emg-desc').textContent = `震源: ${state.activeQuake.place} / M${state.activeQuake.mag}（PR表示は自動停止中）`;
      } else if (state.activeTsunami) {
        if ($('sm-emg-badge')) $('sm-emg-badge').textContent = `🌊 津波警戒 ${state.activeTsunami.heightM}m`;
        if ($('sm-emg-title')) $('sm-emg-title').textContent = '直ちに高台・鉄筋3階以上へ避難';
        if ($('sm-emg-desc')) $('sm-emg-desc').textContent = `波源: ${state.activeTsunami.place}（PR表示は自動停止中）`;
      }
      return;
    }

    if (subMonitor.paused || subMonitor.collapsed || !subMonitor.items.length) return;
    const item = subMonitor.items[subMonitor.idx % subMonitor.items.length];
    const durMs = Math.max(5, Number(item.durationSec) || 12) * 1000;
    const elapsed = performance.now() - subMonitor.slideStartedAt;
    const pct = Math.min(100, (elapsed / durMs) * 100);
    if ($('sm-progress-fill')) $('sm-progress-fill').style.transform = `scaleX(${(pct / 100).toFixed(4)})`;
    if (elapsed >= durMs) {
      stepSubMonitor(1);
    }
  }

  applySubMonitorCollapsed();
  renderSubMonitorSlide();
  setInterval(tickSubMonitor, 250);
  setTimeout(loadRemoteMonitorFeed, 1800);
  setInterval(loadRemoteMonitorFeed, 30 * 60 * 1000);

  if ($('btn-sm-prev')) $('btn-sm-prev').addEventListener('click', () => stepSubMonitor(-1));
  if ($('btn-sm-next')) $('btn-sm-next').addEventListener('click', () => stepSubMonitor(1));
  if ($('btn-sm-pause')) {
    $('btn-sm-pause').addEventListener('click', () => {
      subMonitor.paused = !subMonitor.paused;
      $('btn-sm-pause').textContent = subMonitor.paused ? '▶' : '⏸';
      const vidEl = $('sm-video');
      if (vidEl && !vidEl.classList.contains('hidden')) {
        if (subMonitor.paused) { try { vidEl.pause(); } catch (_) {} }
        else { vidEl.play().catch(() => {}); }
      }
      if (!subMonitor.paused) subMonitor.slideStartedAt = performance.now();
    });
  }
  if ($('btn-sm-collapse')) {
    $('btn-sm-collapse').addEventListener('click', () => {
      subMonitor.collapsed = !subMonitor.collapsed;
      applySubMonitorCollapsed();
    });
  }
  if ($('sm-viewport')) {
    $('sm-viewport').addEventListener('click', () => {
      if (subMonitor.emergencyActive) return;
      const item = subMonitor.items[subMonitor.idx % subMonitor.items.length];
      if (item && item.linkUrl && /^https?:\/\//i.test(item.linkUrl)) {
        api.openExternal(item.linkUrl);
      }
    });
  }

  bootApp();
})();
