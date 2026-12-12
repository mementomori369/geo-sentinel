const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sentinelAPI', {
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  hide: () => ipcRenderer.send('window:hide'),
  quit: () => ipcRenderer.send('window:quit'),
  setOpacity: (val) => ipcRenderer.send('window:set-opacity', val),
  toggleCompact: (forceState) => ipcRenderer.send('window:toggle-compact', forceState),
  quakeAlertPopup: () => ipcRenderer.send('quake:alert-popup'),
  notify: (payload) => ipcRenderer.send('notify:send', payload),
  fetchJson: (opts) => ipcRenderer.invoke('api:fetch-json', opts),
  loadBases: () => ipcRenderer.invoke('bases:load'),
  saveBases: (payload) => ipcRenderer.invoke('bases:save', payload),
  getLocation: () => ipcRenderer.invoke('geo:get-location'),
  openLocationSettings: () => ipcRenderer.invoke('geo:open-settings'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  importCsv: () => ipcRenderer.invoke('csv:import'),
  exportPdf: (payload) => ipcRenderer.invoke('pdf:export-checksheet', payload),
  aiDiagnose: (payload) => ipcRenderer.invoke('ai:diagnose', payload),
  ollamaListModels: (baseUrl) => ipcRenderer.invoke('ai:ollama-models', baseUrl),
  onCompactChanged: (cb) => ipcRenderer.on('ui:compact-changed', (_e, state) => cb(state))
});
