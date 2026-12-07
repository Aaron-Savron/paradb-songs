'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('paradb', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  chooseSongsDir: () => ipcRenderer.invoke('settings:choose-songs-dir'),
  setSongsDir: (value) => ipcRenderer.invoke('settings:set-songs-dir', value),
  openSongsDir: () => ipcRenderer.invoke('settings:open-songs-dir'),
  searchMaps: (args) => ipcRenderer.invoke('maps:search', args),
  fetchAllMatching: (args) => ipcRenderer.invoke('maps:all', args),
  startDownloads: (args) => ipcRenderer.invoke('downloads:start', args),
  cancelDownloads: () => ipcRenderer.invoke('downloads:cancel'),
  onProgress: (callback) => subscribe('downloads:progress', callback),
  onDone: (callback) => subscribe('downloads:done', callback),
});
