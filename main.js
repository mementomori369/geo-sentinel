const { app, BrowserWindow, Tray, Menu, ipcMain, Notification, dialog, shell, nativeImage, net, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const https = require('https');
const tls = require('tls');
const { execFile, spawn } = require('child_process');

const CONOHA_BASE_URL = 'https://arayashiki.link/apps/bareq/geo-sentinel/';
const CONOHA_UPDATE_JSON_URL = `${CONOHA_BASE_URL}latest.json`;
const CONOHA_MONITOR_JSON_URL = `${CONOHA_BASE_URL}monitor.json`;
const GITHUB_RELEASES_LATEST_API = 'https://api.github.com/repos/mementomori369/geo-sentinel/releases/latest';
const GITHUB_RELEASES_PAGE = 'https://github.com/mementomori369/geo-sentinel/releases';
let activeDownloadAbort = null;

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
    transparent: false,
    backgroundColor: '#050609',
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

  mainWindow.on('session-end', () => {
    isQuitting = true;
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


// =========================================================
// Hybrid High-Precision Geolocation v3.1
// macOS Native CoreLocation (GeoLocator.app) / Windows WinRT Geolocator -> Transparent IP Fallback
// =========================================================
function execFilePromise(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, opts, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function writeMacLocatorPlist(plistPath) {
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>GeoLocator</string>
  <key>CFBundleIdentifier</key>
  <string>com.geosentinel.locator</string>
  <key>CFBundleName</key>
  <string>GEO-SENTINEL Locator</string>
  <key>CFBundleDisplayName</key>
  <string>GEO-SENTINEL 現在地測位</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>3.4.2</string>
  <key>CFBundleVersion</key>
  <string>342</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSLocationUsageDescription</key>
  <string>GEO-SENTINELが現在地周辺の災害リスク・避難場所・気象情報を高精度に取得するために位置情報を使用します。</string>
  <key>NSLocationWhenInUseUsageDescription</key>
  <string>GEO-SENTINELが現在地周辺の災害リスク・避難場所・気象情報を高精度に取得するために位置情報を使用します。</string>
</dict>
</plist>
`;
  fs.writeFileSync(plistPath, plist, 'utf-8');
}

function formatExecError(res) {
  const parts = [];
  if (res.stderr && res.stderr.trim()) parts.push(res.stderr.trim());
  if (res.stdout && res.stdout.trim()) parts.push(res.stdout.trim());
  if (res.err) {
    if (res.err.killed && res.err.signal) parts.push(`timeout(${res.err.signal})`);
    else if (res.err.code) parts.push(String(res.err.code));
    else if (res.err.message) parts.push(res.err.message);
  }
  return parts.join(' / ').replace(/\s+/g, ' ').slice(0, 180) || 'unknown error';
}

async function ensureMacGeoLocatorApp() {
  // 1. Packaged DMG resource (Universal arm64 + x86_64 prebuilt in GitHub Actions)
  const candidates = [
    path.join(process.resourcesPath || '', 'GeoLocator.app'),
    path.join(__dirname, 'resources', 'GeoLocator.app')
  ];
  for (const appDir of candidates) {
    const bin = path.join(appDir, 'Contents', 'MacOS', 'GeoLocator');
    if (appDir && fs.existsSync(bin)) {
      return { ok: true, appDir, bin };
    }
  }

  // 2. Local npm start dev mode -> auto-compile once into userData/GeoLocator-v311.app
  const userAppDir = path.join(app.getPath('userData'), 'GeoLocator-v311.app');
  const userMacosDir = path.join(userAppDir, 'Contents', 'MacOS');
  const userBin = path.join(userMacosDir, 'GeoLocator');
  const userPlist = path.join(userAppDir, 'Contents', 'Info.plist');
  const objcSrc = path.join(__dirname, 'native', 'GeoLocator.m');
  const swiftSrc = path.join(__dirname, 'native', 'GeoLocator.swift');

  if (fs.existsSync(userBin) && fs.existsSync(userPlist)) {
    return { ok: true, appDir: userAppDir, bin: userBin };
  }

  // Safely check Xcode / Command Line Tools presence (never pop up OS CLT installer)
  const cltCheck = await execFilePromise('/usr/bin/xcode-select', ['-p'], { timeout: 3500 });
  if (cltCheck.err || !cltCheck.stdout.trim()) {
    return {
      ok: false,
      code: 'no_clt',
      error: '開発実行(npm start)用のCommand Line Tools未検出（配布版DMGでは不要）'
    };
  }

  try {
    fs.mkdirSync(userMacosDir, { recursive: true });
    let lastErr = '';

    // 2A. Primary: Ultra-fast Objective-C clang compile (~0.2s, zero module cache overhead)
    if (fs.existsSync(objcSrc)) {
      const clangBin = fs.existsSync('/usr/bin/clang') ? '/usr/bin/clang' : 'clang';
      const compC = await execFilePromise(
        clangBin,
        [
          '-O2', '-fobjc-arc', '-Wno-deprecated-declarations',
          '-framework', 'CoreLocation', '-framework', 'AppKit', '-framework', 'Foundation',
          objcSrc, '-o', userBin
        ],
        { timeout: 25000 }
      );
      if (!compC.err && fs.existsSync(userBin)) {
        fs.chmodSync(userBin, 0o755);
        writeMacLocatorPlist(userPlist);
        await execFilePromise('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', userAppDir], { timeout: 10000 });
        await execFilePromise('/usr/bin/xattr', ['-cr', userAppDir], { timeout: 5000 });
        return { ok: true, appDir: userAppDir, bin: userBin };
      }
      lastErr = `clang: ${formatExecError(compC)}`;
    }

    // 2B. Secondary fallback: Swift compile without -O (faster cold build, 60s timeout)
    if (fs.existsSync(swiftSrc)) {
      const swiftBin = fs.existsSync('/usr/bin/swiftc') ? '/usr/bin/swiftc' : 'swiftc';
      const compS = await execFilePromise(
        swiftBin,
        ['-framework', 'CoreLocation', '-framework', 'AppKit', '-framework', 'Foundation', swiftSrc, '-o', userBin],
        { timeout: 60000 }
      );
      if (!compS.err && fs.existsSync(userBin)) {
        fs.chmodSync(userBin, 0o755);
        writeMacLocatorPlist(userPlist);
        await execFilePromise('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', userAppDir], { timeout: 10000 });
        await execFilePromise('/usr/bin/xattr', ['-cr', userAppDir], { timeout: 5000 });
        return { ok: true, appDir: userAppDir, bin: userBin };
      }
      lastErr = `${lastErr ? lastErr + ' | ' : ''}swiftc: ${formatExecError(compS)}`;
    }

    return { ok: false, code: 'compile_failed', error: `測位ヘルパー生成失敗 (${lastErr || 'ソース不明'})` };
  } catch (e) {
    return { ok: false, code: 'compile_exception', error: `測位ヘルパー例外: ${e.message || 'unknown'}` };
  }
}

// Zero-compiler macOS CoreLocation fallback using built-in JXA (osascript)
async function fetchMacJxaLocationFallback() {
  const jxa = `
ObjC.import('CoreLocation');
ObjC.import('Foundation');
var mgr = $.CLLocationManager.alloc.init;
mgr.desiredAccuracy = $.kCLLocationAccuracyBest;
if (mgr.respondsToSelector('requestWhenInUseAuthorization')) { mgr.requestWhenInUseAuthorization; }
mgr.startUpdatingLocation;
var out = { ok: false, code: 'jxa_no_fix', error: 'JXA CoreLocation未取得' };
for (var i = 0; i < 40; i++) {
  $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.25));
  var loc = mgr.location;
  if (loc && !loc.isNil()) {
    var acc = loc.horizontalAccuracy;
    if (acc >= 0) {
      var coord = loc.coordinate;
      out = { ok: true, lat: coord.latitude, lng: coord.longitude, accuracy: Math.round(acc * 10) / 10, source: 'macos-corelocation' };
      break;
    }
  }
}
mgr.stopUpdatingLocation;
JSON.stringify(out);
`;
  const res = await execFilePromise('/usr/bin/osascript', ['-l', 'JavaScript', '-e', jxa], { timeout: 14000 });
  const text = (res.stdout || '').trim();
  if (text) {
    try {
      const parsed = JSON.parse(text.split(/\r?\n/).pop());
      if (parsed && parsed.ok && typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
        return parsed;
      }
    } catch (_) {}
  }
  return null;
}

async function fetchMacNativeLocation() {
  if (process.platform !== 'darwin') return null;

  const helper = await ensureMacGeoLocatorApp();
  if (!helper.ok) {
    const jxaLoc = await fetchMacJxaLocationFallback();
    if (jxaLoc && jxaLoc.ok) return jxaLoc;
    return { ok: false, code: helper.code, error: helper.error };
  }

  const outFile = path.join(os.tmpdir(), `geo-sentinel-loc-${process.pid}-${Date.now()}.json`);
  const readResultFile = () => {
    try {
      if (!fs.existsSync(outFile)) return null;
      const raw = fs.readFileSync(outFile, 'utf-8').trim();
      fs.unlinkSync(outFile);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      try { if (fs.existsSync(outFile)) fs.unlinkSync(outFile); } catch (__) {}
      return null;
    }
  };

  // Launch via LaunchServices (`open -W -n`) so macOS TCC location permission dialog displays reliably
  await execFilePromise('/usr/bin/open', ['-W', '-n', helper.appDir, '--args', outFile], { timeout: 36000 });
  let parsed = readResultFile();

  // Fallback: direct binary invocation if LaunchServices didn't write output
  if (!parsed) {
    const direct = await execFilePromise(helper.bin, [outFile], { timeout: 32000 });
    parsed = readResultFile();
    if (!parsed && direct.stdout) {
      try {
        const lastLine = direct.stdout.trim().split(/\r?\n/).pop() || '';
        parsed = JSON.parse(lastLine);
      } catch (_) {}
    }
  }

  if (parsed && parsed.ok && typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
    return {
      ok: true,
      lat: parsed.lat,
      lng: parsed.lng,
      accuracy: typeof parsed.accuracy === 'number' ? parsed.accuracy : null,
      altitude: typeof parsed.altitude === 'number' ? parsed.altitude : null,
      source: 'macos-corelocation'
    };
  }

  // Last resort before IP: try built-in JXA CoreLocation (uses Terminal's own TCC permission if granted)
  if (!parsed || (parsed.code !== 'denied' && parsed.code !== 'services_disabled')) {
    const jxaLoc = await fetchMacJxaLocationFallback();
    if (jxaLoc && jxaLoc.ok) return jxaLoc;
  }

  return {
    ok: false,
    code: (parsed && parsed.code) || 'corelocation_failed',
    error: (parsed && parsed.error) || 'macOS CoreLocationから位置情報を取得できませんでした（Wi-Fiと位置情報サービス許可を確認してください）'
  };
}

function fetchWindowsNativeLocation() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);

    // Try modern WinRT Windows.Devices.Geolocation.Geolocator first, then fallback to System.Device.Location
    const psScript = [
      '$ErrorActionPreference = "SilentlyContinue";',
      'try {',
      '  Add-Type -AssemblyName System.Runtime.WindowsRuntime;',
      '  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation`1" })[0];',
      '  function Await-WinRT($WinRtTask, $ResultType) {',
      '    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType);',
      '    $netTask = $asTask.Invoke($null, @($WinRtTask));',
      '    $netTask.Wait(7000) | Out-Null;',
      '    if ($netTask.IsCompleted) { return $netTask.Result } else { return $null }',
      '  }',
      '  [Windows.Devices.Geolocation.Geolocator, Windows.Devices.Geolocation, ContentType=WindowsRuntime] | Out-Null;',
      '  $g = New-Object Windows.Devices.Geolocation.Geolocator;',
      '  $g.DesiredAccuracy = [Windows.Devices.Geolocation.PositionAccuracy]::High;',
      '  $pos = Await-WinRT ($g.GetGeopositionAsync()) ([Windows.Devices.Geolocation.Geoposition]);',
      '  if ($pos -and $pos.Coordinate) {',
      '    $c = $pos.Coordinate.Point.Position;',
      '    $acc = $pos.Coordinate.Accuracy;',
      '    Write-Output ("OK,{0},{1},{2}" -f $c.Latitude, $c.Longitude, $acc);',
      '    exit 0;',
      '  }',
      '} catch {}',
      'try {',
      '  Add-Type -AssemblyName System.Device;',
      '  $w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::High);',
      '  $w.Start();',
      '  $limit = (Get-Date).AddSeconds(6);',
      '  while (($w.Status -ne "Ready" -or $w.Position.Location.IsUnknown) -and (Get-Date) -lt $limit) { Start-Sleep -Milliseconds 200 }',
      '  $st = $w.Permission.ToString();',
      '  $loc = $w.Position.Location;',
      '  $w.Stop();',
      '  if (-not $loc.IsUnknown) { Write-Output ("OK,{0},{1},{2}" -f $loc.Latitude, $loc.Longitude, $loc.HorizontalAccuracy); exit 0 }',
      '  if ($st -eq "Denied") { Write-Output "DENIED"; exit 0 }',
      '} catch {}',
      'Write-Output "UNAVAILABLE";'
    ].join(' ');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 14000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          return resolve({ ok: false, code: 'win_error', error: 'Windows位置情報API呼び出しに失敗しました' });
        }
        const line = stdout.trim().split(/\r?\n/).pop() || '';
        if (line === 'DENIED') {
          return resolve({ ok: false, code: 'denied', error: 'Windowsの位置情報プライバシー設定がOFFになっています' });
        }
        if (line.startsWith('OK,')) {
          const parts = line.split(',');
          const lat = Number(parts[1]);
          const lng = Number(parts[2]);
          const accuracy = parts[3] ? Number(parts[3]) : null;
          if (!Number.isNaN(lat) && !Number.isNaN(lng) && (lat !== 0 || lng !== 0)) {
            return resolve({ ok: true, lat, lng, accuracy, source: 'windows-os' });
          }
        }
        resolve({ ok: false, code: 'unavailable', error: 'Windows位置情報サービスがOFFまたはWi-Fi未検出です' });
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
        headers: { 'User-Agent': 'GEO-SENTINEL/3.4.2 (Desktop Disaster Monitor)' },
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
  let nativeRes = null;
  if (process.platform === 'darwin') {
    nativeRes = await fetchMacNativeLocation();
  } else if (process.platform === 'win32') {
    nativeRes = await fetchWindowsNativeLocation();
  }

  if (nativeRes && nativeRes.ok) {
    return nativeRes;
  }

  const ipRes = await fetchIpFallbackLocation();
  if (ipRes && ipRes.ok) {
    return {
      ...ipRes,
      nativeCode: nativeRes ? nativeRes.code : 'unsupported',
      nativeError: nativeRes ? nativeRes.error : ''
    };
  }
  return {
    ok: false,
    code: nativeRes ? nativeRes.code : 'failed',
    error: (nativeRes && nativeRes.error) || (ipRes && ipRes.error) || '現在地を取得できませんでした'
  };
});

ipcMain.handle('geo:open-settings', async () => {
  try {
    if (process.platform === 'darwin') {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices');
      return { ok: true };
    }
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:privacy-location');
      return { ok: true };
    }
    return { ok: false };
  } catch (err) {
    return { ok: false, error: err.message };
  }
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
        'User-Agent': 'GEO-SENTINEL/3.4.2 (Desktop Disaster Monitor)',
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


// =========================================================
// AI Route Safety Diagnosis IPC (Gemini API & Local Ollama)
// =========================================================
function stripThinkBlocks(text) {
  if (typeof text !== 'string') return '';
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

ipcMain.handle('ai:ollama-models', async (_e, baseUrl = 'http://127.0.0.1:11434') => {
  try {
    const cleanBase = String(baseUrl || 'http://127.0.0.1:11434').trim().replace(/\/+$/, '');
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5000);
    const res = await net.fetch(`${cleanBase}/api/tags`, { signal: controller.signal });
    clearTimeout(tid);
    if (!res.ok) return { ok: false, error: `Ollama HTTP ${res.status}` };
    const data = await res.json();
    const models = Array.isArray(data && data.models)
      ? data.models.map((m) => m.name).filter(Boolean)
      : [];
    return { ok: true, models };
  } catch (err) {
    return { ok: false, error: err.message || 'Ollamaに接続できません (ollama serve が起動中か確認してください)' };
  }
});

ipcMain.handle('ai:diagnose', async (_e, payload = {}) => {
  const {
    provider = 'gemini',
    apiKey = '',
    model = '',
    ollamaUrl = 'http://127.0.0.1:11434',
    systemPrompt = '',
    userPrompt = '',
    imageBase64 = null
  } = payload;

  if (provider === 'gemini') {
    const key = String(apiKey || '').trim();
    const mdl = String(model || 'gemini-3.8-flash').trim();
    if (!key) return { ok: false, error: 'Gemini APIキーが未設定です。⚙設定タブで入力してください。' };
    try {
      const parts = [{ text: userPrompt }];
      let usedVision = false;
      if (imageBase64 && typeof imageBase64 === 'string') {
        const cleanB64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
        parts.push({ inline_data: { mime_type: 'image/jpeg', data: cleanB64 } });
        usedVision = true;
      }

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent?key=${encodeURIComponent(key)}`;
      const bodyObj = {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 1800
        }
      };

      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 45000);
      const res = await net.fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj),
        signal: controller.signal
      });
      clearTimeout(tid);

      const rawText = await res.text();
      let json = null;
      try { json = JSON.parse(rawText); } catch (_) {}

      if (!res.ok) {
        const apiMsg = json && json.error && json.error.message ? json.error.message : `HTTP ${res.status}`;
        return { ok: false, error: `Gemini APIエラー (${res.status}): ${apiMsg}` };
      }

      const cand = json && Array.isArray(json.candidates) ? json.candidates[0] : null;
      const outParts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
      const textOut = outParts.map((p) => p.text || '').join('\n').trim();
      if (!textOut) return { ok: false, error: 'Geminiから有効な診断テキストを取得できませんでした。' };

      return { ok: true, text: textOut, provider: 'gemini', model: mdl, usedVision };
    } catch (err) {
      return { ok: false, error: `Gemini通信エラー: ${err.message || 'タイムアウトまたは接続失敗'}` };
    }
  }

  if (provider === 'ollama') {
    const cleanBase = String(ollamaUrl || 'http://127.0.0.1:11434').trim().replace(/\/+$/, '');
    let mdl = String(model || 'gemma4:26b').trim();
    let autoSwitchedNote = '';

    // Pre-check Ollama availability & auto-resolve installed model so it never fails on missing tag
    try {
      const tCtrl = new AbortController();
      const tId = setTimeout(() => tCtrl.abort(), 3500);
      const tagRes = await net.fetch(`${cleanBase}/api/tags`, { signal: tCtrl.signal });
      clearTimeout(tId);
      if (!tagRes.ok) {
        return { ok: false, fallbackBuiltin: true, error: `ローカルOllama応答エラー (HTTP ${tagRes.status})` };
      }
      const tagData = await tagRes.json();
      const installed = Array.isArray(tagData && tagData.models)
        ? tagData.models.map((m) => m.name).filter(Boolean)
        : [];
      if (!installed.length) {
        return {
          ok: false,
          fallbackBuiltin: true,
          error: 'Ollamaは起動中ですがモデル未導入です（例: ollama pull gemma4:26b）'
        };
      }
      const exactMatch = installed.find((n) => n === mdl || n === `${mdl}:latest` || n.startsWith(`${mdl}:`));
      if (!exactMatch) {
        // Automatically select the strongest installed local model
        const prefOrder = ['gemma4:31b', 'gemma4:26b', 'gemma4:12b', 'gemma4', 'qwen3:32b', 'qwen3:14b', 'qwen3', 'gemma3:27b', 'gemma3:12b', 'gemma3', 'qwen2.5', 'llama3'];
        let chosen = null;
        for (const pref of prefOrder) {
          chosen = installed.find((n) => n.toLowerCase().includes(pref));
          if (chosen) break;
        }
        mdl = chosen || installed[0];
        autoSwitchedNote = `導入済モデル ${mdl} を自動選択`;
      } else {
        mdl = exactMatch;
      }
    } catch (err) {
      return {
        ok: false,
        fallbackBuiltin: true,
        error: 'ローカルOllama未起動/未導入のため内蔵無料推論へ切替可能'
      };
    }

    const callOllama = async (withImage) => {
      const userMsg = { role: 'user', content: userPrompt };
      if (withImage && imageBase64 && typeof imageBase64 === 'string') {
        userMsg.images = [imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')];
      }
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 95000);
      const res = await net.fetch(`${cleanBase}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: mdl,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            userMsg
          ],
          options: { temperature: 0.25 }
        }),
        signal: controller.signal
      });
      clearTimeout(tid);
      const rawText = await res.text();
      let json = null;
      try { json = JSON.parse(rawText); } catch (_) {}
      return { ok: res.ok, status: res.status, json, rawText };
    };

    try {
      let usedVision = Boolean(imageBase64);
      let resp = await callOllama(usedVision);
      if (!resp.ok && usedVision) {
        usedVision = false;
        resp = await callOllama(false);
      }
      if (!resp.ok) {
        const msg = (resp.json && resp.json.error) ? resp.json.error : `HTTP ${resp.status}`;
        return { ok: false, fallbackBuiltin: true, error: `Ollamaエラー: ${msg}` };
      }
      const rawContent = (resp.json && resp.json.message && resp.json.message.content) ? resp.json.message.content : '';
      const cleaned = stripThinkBlocks(rawContent) || rawContent.trim();
      if (!cleaned) return { ok: false, fallbackBuiltin: true, error: 'Ollamaから空の応答が返されました。' };
      return { ok: true, text: cleaned, provider: 'ollama', model: mdl, usedVision, note: autoSwitchedNote };
    } catch (err) {
      return { ok: false, fallbackBuiltin: true, error: `Ollama通信エラー: ${err.message || 'タイムアウト'}` };
    }
  }

  return { ok: false, error: `未対応のプロバイダー: ${provider}` };
});


// =========================================================
// ConoHa Update Server + Monitor Feed Engine (v3.4.0)
// Includes targeted ConoHa WING shared-SSL hostname guard & GitHub Releases fallback
// =========================================================
function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function buildTlsCheckForHost(hostname) {
  return (host, cert) => {
    const stdErr = tls.checkServerIdentity(host, cert);
    if (!stdErr) return undefined;
    // Allow ConoHa WING shared certificate (*.conohawing.com) strictly for user's own arayashiki.link host
    if (hostname === 'arayashiki.link') {
      const cn = String(cert && cert.subject && cert.subject.CN ? cert.subject.CN : '').toLowerCase();
      const alt = String(cert && cert.subjectaltname ? cert.subjectaltname : '').toLowerCase();
      if (cn.includes('conohawing.com') || alt.includes('conohawing.com')) {
        return undefined;
      }
    }
    return stdErr;
  };
}

function httpGetTextWithRedirects(urlStr, timeoutMs = 10000, maxRedirects = 5) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const doReq = (targetUrl, hopsLeft) => {
      let parsed;
      try {
        parsed = new URL(targetUrl);
      } catch (e) {
        return done({ ok: false, error: `不正なURL: ${targetUrl}` });
      }
      const isHttps = parsed.protocol === 'https:';
      const mod = isHttps ? https : http;
      const reqOpts = {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: 'GET',
        headers: {
          'User-Agent': `GEO-SENTINEL/${app.getVersion()} (Desktop Disaster Monitor)`,
          'Accept': 'application/json, text/plain, */*',
          'Cache-Control': 'no-cache'
        },
        timeout: timeoutMs
      };
      if (isHttps) {
        reqOpts.checkServerIdentity = buildTlsCheckForHost(parsed.hostname);
      }

      const req = mod.request(reqOpts, (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && hopsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          return doReq(nextUrl, hopsLeft - 1);
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8');
          if (status >= 200 && status < 300) {
            done({ ok: true, status, text });
          } else {
            done({ ok: false, status, error: `HTTP ${status}` });
          }
        });
      });

      req.on('timeout', () => {
        req.destroy(new Error('タイムアウトしました'));
      });
      req.on('error', (err) => {
        done({ ok: false, error: err && err.message ? err.message : '通信エラー' });
      });
      req.end();
    };

    doReq(urlStr, maxRedirects);
  });
}

function selectPlatformDownload(downloadsObj = {}) {
  const plat = process.platform;
  const arch = process.arch;
  if (plat === 'darwin') {
    if (arch === 'arm64') {
      return downloadsObj.mac_arm64 || downloadsObj.macArm64 || downloadsObj.mac_silicon || downloadsObj.mac || null;
    }
    return downloadsObj.mac_x64 || downloadsObj.macX64 || downloadsObj.mac_intel || downloadsObj.mac || null;
  }
  if (plat === 'win32') {
    return downloadsObj.win_x64_exe || downloadsObj.win_exe || downloadsObj.win_x64 || downloadsObj.winX64 || downloadsObj.win || null;
  }
  return downloadsObj.linux || downloadsObj.mac_arm64 || null;
}

function getPlatformLabel() {
  if (process.platform === 'darwin') {
    return process.arch === 'arm64' ? 'macOS (Apple Silicon)' : 'macOS (Intel)';
  }
  if (process.platform === 'win32') return 'Windows (64bit 単体.exe インストーラー)';
  return `${process.platform} (${process.arch})`;
}

function buildGithubFallbackAssetUrl(version, fileName) {
  if (!version || !fileName) return '';
  const cleanVer = String(version).replace(/^v/i, '').trim();
  return `https://github.com/mementomori369/geo-sentinel/releases/download/v${encodeURIComponent(cleanVer)}/${encodeURIComponent(fileName)}`;
}

function validateDownloadedInstaller(filePath, fileName, receivedBytes) {
  const lower = String(fileName || filePath || '').toLowerCase();
  // Real Electron installers (.exe / .dmg) are always well over 5 MB; reject tiny HTML 404 or truncated payloads
  if (receivedBytes < 5 * 1024 * 1024) {
    return { ok: false, error: `ダウンロードファイルが小さすぎます (${(receivedBytes / 1024 / 1024).toFixed(2)} MB)。サーバー側のファイル配置を確認してください。` };
  }
  try {
    const fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, head, 0, 64, 0);
    fs.closeSync(fd);
    const headStr = head.slice(0, bytesRead).toString('utf-8').trim().toLowerCase();
    if (headStr.startsWith('<!doctype') || headStr.startsWith('<html') || headStr.startsWith('<?xml')) {
      return { ok: false, error: 'サーバーからインストーラー本体ではなくHTMLエラーページが返されました。' };
    }
    if (lower.endsWith('.exe')) {
      // Valid Windows PE executable must start with 'MZ' (0x4D 0x5A)
      if (bytesRead < 2 || head[0] !== 0x4D || head[1] !== 0x5A) {
        return { ok: false, error: 'ダウンロードした.exeファイルが破損しています（実行ファイルヘッダー不一致）。' };
      }
    }
  } catch (err) {
    return { ok: false, error: `ファイル検証エラー: ${err.message}` };
  }
  return { ok: true };
}

ipcMain.handle('app:get-info', async () => ({
  version: app.getVersion(),
  platform: process.platform,
  arch: process.arch,
  platformLabel: getPlatformLabel(),
  updateUrl: CONOHA_UPDATE_JSON_URL,
  monitorUrl: CONOHA_MONITOR_JSON_URL,
  releasePage: GITHUB_RELEASES_PAGE
}));

ipcMain.handle('update:check', async () => {
  const currentVersion = app.getVersion();
  const stamp = Date.now();
  let conohaErr = '';

  // 1. Primary: Check user's ConoHa server (https://arayashiki.link/apps/bareq/geo-sentinel/latest.json)
  const cRes = await httpGetTextWithRedirects(`${CONOHA_UPDATE_JSON_URL}?t=${stamp}`, 10000);
  if (cRes.ok) {
    try {
      const data = JSON.parse(cRes.text);
      const latestVersion = String(data.version || data.latestVersion || '').replace(/^v/i, '').trim();
      if (latestVersion) {
        const cmp = compareSemver(latestVersion, currentVersion);
        const dlEntry = selectPlatformDownload(data.downloads || {});
        const downloadUrl = typeof dlEntry === 'string' ? dlEntry : (dlEntry && dlEntry.url ? dlEntry.url : '');
        const sha256 = (dlEntry && typeof dlEntry === 'object' && dlEntry.sha256) ? dlEntry.sha256 : '';
        const fileName = (dlEntry && typeof dlEntry === 'object' && dlEntry.fileName)
          ? dlEntry.fileName
          : (downloadUrl ? decodeURIComponent(path.basename(new URL(downloadUrl).pathname)) : '');
        const fallbackUrl = buildGithubFallbackAssetUrl(latestVersion, fileName);
        return {
          ok: true,
          source: 'conoha',
          sourceLabel: 'ConoHa 更新サーバー (arayashiki.link)',
          currentVersion,
          latestVersion,
          hasUpdate: cmp > 0,
          isLatest: cmp <= 0,
          releaseDate: data.releaseDate || data.releasedAt || '',
          notes: Array.isArray(data.notes) ? data.notes.join('\n') : String(data.notes || data.releaseNotes || ''),
          downloadUrl,
          fallbackUrl,
          fileName,
          sha256,
          releasePage: data.releasePage || CONOHA_BASE_URL,
          platform: process.platform,
          platformLabel: getPlatformLabel()
        };
      }
      conohaErr = 'latest.json に version キーがありません';
    } catch (e) {
      conohaErr = `latest.json 解析失敗 (${e.message})`;
    }
  } else {
    conohaErr = cRes.error || 'ConoHa接続エラー';
  }

  // 2. Fallback: Check GitHub Releases API (mementomori369/geo-sentinel)
  const gRes = await httpGetTextWithRedirects(GITHUB_RELEASES_LATEST_API, 10000);
  if (gRes.ok) {
    try {
      const rel = JSON.parse(gRes.text);
      const latestVersion = String(rel.tag_name || rel.name || '').replace(/^v/i, '').trim();
      if (latestVersion) {
        const assets = Array.isArray(rel.assets) ? rel.assets : [];
        let picked = null;
        if (process.platform === 'darwin') {
          const want = process.arch === 'arm64' ? ['arm64', 'silicon'] : ['x64', 'intel'];
          picked = assets.find((a) => {
            const nm = String(a.name || '').toLowerCase();
            return nm.endsWith('.dmg') && want.some((k) => nm.includes(k));
          });
        } else if (process.platform === 'win32') {
          // Prioritize standalone .exe (NSIS installer) — zero ZIP extraction required!
          picked = assets.find((a) => {
            const nm = String(a.name || '').toLowerCase();
            return nm.endsWith('.exe') && (nm.includes('setup') || nm.includes('win') || nm.includes('x64'));
          }) || assets.find((a) => String(a.name || '').toLowerCase().endsWith('.exe'))
            || assets.find((a) => {
              const nm = String(a.name || '').toLowerCase();
              return nm.includes('win') && nm.endsWith('.zip');
            });
        }
        const cmp = compareSemver(latestVersion, currentVersion);
        return {
          ok: true,
          source: 'github',
          sourceLabel: `GitHub Releases (ConoHa未応答のため自動フォールバック: ${conohaErr})`,
          currentVersion,
          latestVersion,
          hasUpdate: cmp > 0,
          isLatest: cmp <= 0,
          releaseDate: rel.published_at ? String(rel.published_at).slice(0, 10) : '',
          notes: String(rel.body || ''),
          downloadUrl: picked ? picked.browser_download_url : '',
          fallbackUrl: '',
          fileName: picked ? picked.name : '',
          sha256: '',
          releasePage: rel.html_url || GITHUB_RELEASES_PAGE,
          platform: process.platform,
          platformLabel: getPlatformLabel()
        };
      }
    } catch (_) {}
  }

  return {
    ok: false,
    currentVersion,
    error: `更新情報を取得できませんでした（ConoHa: ${conohaErr}）`,
    updateUrl: CONOHA_UPDATE_JSON_URL,
    releasePage: GITHUB_RELEASES_PAGE,
    platform: process.platform,
    platformLabel: getPlatformLabel()
  };
});

ipcMain.handle('update:cancel', async () => {
  if (typeof activeDownloadAbort === 'function') {
    activeDownloadAbort();
    activeDownloadAbort = null;
    return { ok: true };
  }
  return { ok: false };
});

ipcMain.handle('update:download', async (_e, { url, fallbackUrl = '', fileName = '' }) => {
  const candidates = [url, fallbackUrl].filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
  if (!candidates.length) {
    return { ok: false, error: '有効なダウンロードURLがありません' };
  }
  if (typeof activeDownloadAbort === 'function') {
    activeDownloadAbort();
    activeDownloadAbort = null;
  }

  const targetDir = process.platform === 'win32'
    ? path.join(app.getPath('temp'), 'GEO-SENTINEL-Updates')
    : app.getPath('downloads');
  try { fs.mkdirSync(targetDir, { recursive: true }); } catch (_) {}

  let safeName = String(fileName || '').trim();
  if (!safeName) {
    try {
      safeName = decodeURIComponent(path.basename(new URL(candidates[0]).pathname));
    } catch (_) {
      safeName = process.platform === 'win32'
        ? `GEO-SENTINEL-update-${Date.now()}-setup.exe`
        : `GEO-SENTINEL-update-${Date.now()}.dmg`;
    }
  }
  safeName = safeName.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const destPath = path.join(targetDir, safeName);
  const partPath = `${destPath}.part`;

  const emitProgress = (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update:progress', payload);
    }
  };

  const downloadOneUrl = (initialUrl) => new Promise((resolve) => {
    let settled = false;
    let currentReq = null;
    let fileStream = null;
    const cleanupPart = () => {
      try { if (fileStream) fileStream.close(); } catch (_) {}
      try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (_) {}
    };
    const finish = (res) => {
      if (settled) return;
      settled = true;
      activeDownloadAbort = null;
      resolve(res);
    };

    activeDownloadAbort = () => {
      if (currentReq) {
        try { currentReq.destroy(); } catch (_) {}
      }
      cleanupPart();
      emitProgress({ phase: 'canceled', percent: 0, fileName: safeName });
      finish({ ok: false, canceled: true, error: 'ダウンロードをキャンセルしました' });
    };

    const startDownload = (targetUrl, hopsLeft) => {
      let parsed;
      try {
        parsed = new URL(targetUrl);
      } catch (_) {
        cleanupPart();
        return finish({ ok: false, error: `ダウンロードURL不正: ${targetUrl}` });
      }
      const isHttps = parsed.protocol === 'https:';
      const mod = isHttps ? https : http;
      const reqOpts = {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: 'GET',
        headers: {
          'User-Agent': `GEO-SENTINEL/${app.getVersion()} (Updater)`,
          'Cache-Control': 'no-cache'
        },
        timeout: 30000
      };
      if (isHttps) {
        reqOpts.checkServerIdentity = buildTlsCheckForHost(parsed.hostname);
      }

      emitProgress({ phase: 'connecting', percent: 0, receivedBytes: 0, totalBytes: 0, speedKbps: 0, fileName: safeName });

      currentReq = mod.request(reqOpts, (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && hopsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          return startDownload(nextUrl, hopsLeft - 1);
        }
        if (status < 200 || status >= 300) {
          res.resume();
          cleanupPart();
          return finish({ ok: false, status, error: `ダウンロード失敗 (HTTP ${status})` });
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10) || 0;
        let receivedBytes = 0;
        const startedAt = Date.now();
        let lastEmitAt = 0;

        try {
          fileStream = fs.createWriteStream(partPath);
        } catch (err) {
          res.resume();
          return finish({ ok: false, error: `保存ファイル作成失敗: ${err.message}` });
        }

        fileStream.on('error', (err) => {
          cleanupPart();
          finish({ ok: false, error: `書き込みエラー: ${err.message}` });
        });

        res.on('data', (chunk) => {
          receivedBytes += chunk.length;
          const now = Date.now();
          if (now - lastEmitAt >= 90) {
            lastEmitAt = now;
            const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
            const speedKbps = Math.round((receivedBytes / 1024) / elapsedSec);
            const percent = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0;
            emitProgress({ phase: 'downloading', receivedBytes, totalBytes, percent, speedKbps, fileName: safeName });
          }
        });

        res.pipe(fileStream);

        fileStream.on('finish', () => {
          if (settled) return;
          fileStream.close(() => {
            emitProgress({ phase: 'verifying', receivedBytes, totalBytes: totalBytes || receivedBytes, percent: 99, speedKbps: 0, fileName: safeName });
            const check = validateDownloadedInstaller(partPath, safeName, receivedBytes);
            if (!check.ok) {
              cleanupPart();
              return finish({ ok: false, error: check.error });
            }
            try {
              if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
              fs.renameSync(partPath, destPath);
            } catch (err) {
              cleanupPart();
              return finish({ ok: false, error: `ファイル確定エラー: ${err.message}` });
            }
            emitProgress({ phase: 'completed', receivedBytes, totalBytes: totalBytes || receivedBytes, percent: 100, speedKbps: 0, fileName: safeName, filePath: destPath });
            finish({ ok: true, filePath: destPath, fileName: safeName, sizeBytes: receivedBytes, isExe: safeName.toLowerCase().endsWith('.exe') });
          });
        });
      });

      currentReq.on('timeout', () => {
        currentReq.destroy(new Error('ダウンロードがタイムアウトしました'));
      });
      currentReq.on('error', (err) => {
        if (settled) return;
        cleanupPart();
        const msg = err && err.message ? err.message : 'ネットワークエラー';
        finish({ ok: false, error: `ダウンロードエラー: ${msg}` });
      });
      currentReq.end();
    };

    startDownload(initialUrl, 6);
  });

  let lastResult = null;
  for (let i = 0; i < candidates.length; i++) {
    lastResult = await downloadOneUrl(candidates[i]);
    if (lastResult.ok || lastResult.canceled) return lastResult;
  }
  emitProgress({ phase: 'error', error: (lastResult && lastResult.error) || 'ダウンロード失敗', fileName: safeName });
  return lastResult || { ok: false, error: 'ダウンロードに失敗しました' };
});

function isAllowedUpdateFilePath(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  const resolved = path.resolve(filePath);
  const dlDir = path.resolve(app.getPath('downloads'));
  const tmpUpdDir = path.resolve(path.join(app.getPath('temp'), 'GEO-SENTINEL-Updates'));
  return (resolved.startsWith(dlDir) || resolved.startsWith(tmpUpdDir)) && fs.existsSync(resolved);
}

ipcMain.handle('update:install-now', async (_e, filePath) => {
  try {
    if (!isAllowedUpdateFilePath(filePath)) {
      return { ok: false, error: '更新ファイルが見つかりません' };
    }
    const resolved = path.resolve(filePath);
    const lower = resolved.toLowerCase();

    if (process.platform === 'win32' && lower.endsWith('.exe')) {
      // Spawn detached PowerShell waiter (path passed via env var -> immune to Japanese chars/spaces!)
      // Waits 2s so GEO-SENTINEL fully exits and releases all DLL/ASAR file locks before NSIS overwrites
      const child = spawn(
        'powershell.exe',
        [
          '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command',
          'Start-Sleep -Seconds 2; Start-Process -FilePath $env:GEO_UPD_EXE'
        ],
        {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          env: { ...process.env, GEO_UPD_EXE: resolved }
        }
      );
      child.unref();

      setTimeout(() => {
        isQuitting = true;
        if (tray) {
          try { tray.destroy(); } catch (_) {}
          tray = null;
        }
        app.quit();
      }, 250);

      return { ok: true, quitting: true };
    }

    const errMsg = await shell.openPath(resolved);
    if (errMsg) return { ok: false, error: errMsg };
    return { ok: true, quitting: false };
  } catch (err) {
    return { ok: false, error: err.message || 'インストーラー起動失敗' };
  }
});

ipcMain.handle('update:open-file', async (_e, filePath) => {
  try {
    if (!isAllowedUpdateFilePath(filePath)) {
      return { ok: false, error: 'ダウンロードファイルが見つかりません' };
    }
    const resolved = path.resolve(filePath);
    const errMsg = await shell.openPath(resolved);
    if (errMsg) return { ok: false, error: errMsg };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message || 'ファイル起動失敗' };
  }
});

ipcMain.handle('update:reveal-file', async (_e, filePath) => {
  try {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
      return { ok: true };
    }
    shell.openPath(app.getPath('downloads'));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('monitor:fetch-feed', async () => {
  const res = await httpGetTextWithRedirects(`${CONOHA_MONITOR_JSON_URL}?t=${Date.now()}`, 6500);
  if (!res.ok) return { ok: false, error: res.error || 'feed unavailable' };
  try {
    const data = JSON.parse(res.text);
    const items = Array.isArray(data && data.items) ? data.items : [];
    return { ok: true, items, title: data.monitorTitle || 'TACTICAL SUB-MONITOR' };
  } catch (e) {
    return { ok: false, error: 'monitor.json parse error' };
  }
});

app.whenReady().then(() => {
  setupTileCorsHeaders();
  if (process.platform === 'darwin' && app.dock && !app.isPackaged) {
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
