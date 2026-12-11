const { app, BrowserWindow, Tray, Menu, ipcMain, Notification, dialog, shell, nativeImage, net, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

let mainWindow = null;
let tray = null;
let isQuitting = false;
let isCompactMode = false;
let normalBounds = { width: 1540, height: 940 };

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });
}

function setupTileCorsHeaders() {
  session.defaultSession.webRequest.onHeadersReceived(
    {
      urls: [
        'https://cyberjapandata.gsi.go.jp/*',
        'https://disaportaldata.gsi.go.jp/*',
        'https://www.jma.go.jp/*',
        'https://tilecache.rainviewer.com/*'
      ]
    },
    (details, callback) => {
      const headers = { ...details.responseHeaders };
      Object.keys(headers).forEach((k) => {
        if (k.toLowerCase() === 'access-control-allow-origin') delete headers[k];
      });
      headers['Access-Control-Allow-Origin'] = ['*'];
      callback({ responseHeaders: headers });
    }
  );
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: normalBounds.width,
    height: normalBounds.height,
    minWidth: 460,
    minHeight: 360,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: true,
    show: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile('index.html');

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function showMainWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleMainWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    showMainWindow();
  }
}

function toggleCompactMode(forceState) {
  if (!mainWindow) return;
  const nextState = typeof forceState === 'boolean' ? forceState : !isCompactMode;
  if (nextState === isCompactMode) return;
  isCompactMode = nextState;

  if (isCompactMode) {
    normalBounds = mainWindow.getBounds();
    mainWindow.setSize(520, 460, true);
    mainWindow.setAlwaysOnTop(true, 'floating');
  } else {
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setSize(normalBounds.width || 1540, normalBounds.height || 940, true);
  }
  mainWindow.webContents.send('ui:compact-changed', isCompactMode);
}

function createTray() {
  const icon1x = path.join(__dirname, 'assets', 'trayIcon.png');
  const icon2x = path.join(__dirname, 'assets', 'trayIcon@2x.png');

  let trayIcon;
  if (process.platform === 'darwin') {
    trayIcon = nativeImage.createEmpty();
    if (fs.existsSync(icon1x)) {
      trayIcon.addRepresentation({ scaleFactor: 1.0, width: 18, height: 18, buffer: fs.readFileSync(icon1x) });
    }
    if (fs.existsSync(icon2x)) {
      trayIcon.addRepresentation({ scaleFactor: 2.0, width: 36, height: 36, buffer: fs.readFileSync(icon2x) });
    }
    if (trayIcon.isEmpty()) {
      trayIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 18, height: 18 });
    }
    trayIcon.setTemplateImage(false);
  } else {
    trayIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 });
  }

  tray = new Tray(trayIcon);
  tray.setToolTip('GEO-SENTINEL // 防災・リスク監視コンソール');

  const contextMenu = Menu.buildFromTemplate([
    { label: 'GEO-SENTINEL を表示 / 隠す', click: () => toggleMainWindow() },
    { label: 'コンパクト常駐モード切替', click: () => { showMainWindow(); toggleCompactMode(); } },
    { type: 'separator' },
    {
      label: '完全終了 (Quit)',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.on('click', () => toggleMainWindow());
  tray.on('right-click', () => tray.popUpContextMenu(contextMenu));
}

ipcMain.on('window:minimize', () => mainWindow && mainWindow.minimize());
ipcMain.on('window:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window:hide', () => mainWindow && mainWindow.hide());
ipcMain.on('window:quit', () => {
  isQuitting = true;
  app.quit();
});
ipcMain.on('window:set-opacity', (_e, val) => {
  if (mainWindow) mainWindow.setOpacity(Math.min(1, Math.max(0.35, Number(val) || 1)));
});
ipcMain.on('window:toggle-compact', (_e, forceState) => {
  toggleCompactMode(forceState);
});

ipcMain.on('quake:alert-popup', () => {
  if (!mainWindow) return;
  if (isCompactMode) toggleCompactMode(false);
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.setAlwaysOnTop(true, 'floating');
  mainWindow.focus();
  setTimeout(() => {
    if (mainWindow && !isCompactMode) mainWindow.setAlwaysOnTop(false);
  }, 5000);
});

ipcMain.on('notify:send', (_e, { title, body, silent = false }) => {
  if (!Notification.isSupported()) return;
  const n = new Notification({
    title: title || 'GEO-SENTINEL',
    body: body || '',
    silent: Boolean(silent),
    icon: path.join(__dirname, 'assets', 'icon.png')
  });
  n.on('click', () => showMainWindow());
  n.show();
});


// Persistent registered bases storage in OS userData directory (survives restarts & updates)
function getBasesFilePath() {
  return path.join(app.getPath('userData'), 'geo-sentinel-bases.json');
}


// Hybrid Geolocation: Windows OS Location API (PowerShell) -> Multi-provider HTTPS IP Fallback (Mac/Win)
function fetchWindowsNativeLocation() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    const psScript = [
      'Add-Type -AssemblyName System.Device;',
      '$w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::High);',
      '$w.Start();',
      '$limit = (Get-Date).AddSeconds(6);',
      'while (($w.Status -ne "Ready" -or $w.Position.Location.IsUnknown) -and (Get-Date) -lt $limit) { Start-Sleep -Milliseconds 200 }',
      '$loc = $w.Position.Location;',
      '$w.Stop();',
      'if (-not $loc.IsUnknown) { Write-Output ("{0},{1},{2}" -f $loc.Latitude, $loc.Longitude, $loc.HorizontalAccuracy) }'
    ].join(' ');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 8500, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const line = stdout.trim().split(/\r?\n/).pop() || '';
        const parts = line.split(',');
        if (parts.length >= 2) {
          const lat = Number(parts[0]);
          const lng = Number(parts[1]);
          const accuracy = parts[2] ? Number(parts[2]) : null;
          if (!Number.isNaN(lat) && !Number.isNaN(lng) && (lat !== 0 || lng !== 0)) {
            return resolve({ ok: true, lat, lng, accuracy, source: 'windows-os' });
          }
        }
        resolve(null);
      }
    );
  });
}

async function fetchIpFallbackLocation() {
  const providers = [
    {
      url: 'https://ipwho.is/?lang=ja',
      parse: (d) => {
        if (d && d.success !== false && typeof d.latitude === 'number' && typeof d.longitude === 'number') {
          return { lat: d.latitude, lng: d.longitude, cityLabel: [d.region, d.city].filter(Boolean).join('') };
        }
        return null;
      }
    },
    {
      url: 'https://ipapi.co/json/',
      parse: (d) => {
        if (d && !d.error && typeof d.latitude === 'number' && typeof d.longitude === 'number') {
          return { lat: d.latitude, lng: d.longitude, cityLabel: [d.region, d.city].filter(Boolean).join('') };
        }
        return null;
      }
    },
    {
      url: 'https://get.geojs.io/v1/ip/geo.json',
      parse: (d) => {
        const lat = Number(d && d.latitude);
        const lng = Number(d && d.longitude);
        if (!Number.isNaN(lat) && !Number.isNaN(lng) && (lat !== 0 || lng !== 0)) {
          return { lat, lng, cityLabel: [d.region, d.city].filter(Boolean).join('') };
        }
        return null;
      }
    }
  ];

  for (const p of providers) {
    try {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 5500);
      const res = await net.fetch(p.url, {
        headers: { 'User-Agent': 'GEO-SENTINEL/2.6.1 (Desktop Disaster Monitor)' },
        signal: controller.signal
      });
      clearTimeout(tid);
      if (!res.ok) continue;
      const data = await res.json();
      const parsed = p.parse(data);
      if (parsed) {
        return { ok: true, lat: parsed.lat, lng: parsed.lng, cityLabel: parsed.cityLabel || '', source: 'ip' };
      }
    } catch (_) {}
  }
  return { ok: false, error: 'All geolocation providers failed' };
}

ipcMain.handle('geo:get-location', async () => {
  if (process.platform === 'win32') {
    const winLoc = await fetchWindowsNativeLocation();
    if (winLoc && winLoc.ok) return winLoc;
  }
  return await fetchIpFallbackLocation();
});

ipcMain.handle('bases:load', async () => {
  try {
    const filePath = getBasesFilePath();
    if (!fs.existsSync(filePath)) return { ok: true, data: null };
    const raw = fs.readFileSync(filePath, 'utf-8');
    return { ok: true, data: JSON.parse(raw) };
  } catch (err) {
    return { ok: false, error: err.message || 'Load bases failed' };
  }
});

ipcMain.handle('bases:save', async (_e, payload) => {
  try {
    const filePath = getBasesFilePath();
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message || 'Save bases failed' };
  }
});

ipcMain.handle('api:fetch-json', async (_e, { url, method = 'GET', body = null, headers = {}, timeout = 16000 }) => {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    const res = await net.fetch(url, {
      method,
      headers: {
        'User-Agent': 'GEO-SENTINEL/2.6.1 (Desktop Disaster Monitor)',
        ...headers
      },
      body: body || undefined,
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    }
    const text = await res.text();
    try {
      return { ok: true, data: JSON.parse(text) };
    } catch {
      return { ok: true, data: text };
    }
  } catch (err) {
    return { ok: false, error: err.message || 'Fetch error' };
  }
});

ipcMain.handle('shell:open-external', async (_e, url) => {
  if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

ipcMain.handle('csv:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'リスクデータCSVを選択（緯度・経度列を含むCSV）',
    filters: [{ name: 'CSV Files', extensions: ['csv', 'txt'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths.length) return { canceled: true };
  try {
    const content = fs.readFileSync(filePaths[0], 'utf-8');
    return { canceled: false, filename: path.basename(filePaths[0]), content };
  } catch (err) {
    return { canceled: false, error: err.message };
  }
});

ipcMain.handle('pdf:export-checksheet', async (_e, { html, defaultFilename }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '統合リスクチェックシートPDFを保存',
    defaultPath: defaultFilename || 'GEO-SENTINEL-Checksheet.pdf',
    filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
  });
  if (canceled || !filePath) return { ok: false, canceled: true };

  const pdfWin = new BrowserWindow({
    show: false,
    width: 794,
    height: 1123,
    webPreferences: { offscreen: true }
  });

  try {
    await pdfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((r) => setTimeout(r, 350));
    const pdfBuffer = await pdfWin.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      landscape: false,
      margins: { top: 0.2, bottom: 0.2, left: 0.2, right: 0.2 }
    });
    fs.writeFileSync(filePath, pdfBuffer);
    pdfWin.close();
    shell.showItemInFolder(filePath);
    return { ok: true, filePath };
  } catch (err) {
    if (!pdfWin.isDestroyed()) pdfWin.close();
    return { ok: false, error: err.message };
  }
});

app.whenReady().then(() => {
  setupTileCorsHeaders();
  if (process.platform === 'darwin' && app.dock) {
    try {
      app.dock.setIcon(path.join(__dirname, 'assets', 'icon.png'));
    } catch (_) {}
  }
  createWindow();
  createTray();
  app.on('activate', () => showMainWindow());
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
