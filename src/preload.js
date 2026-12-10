'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function on(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('songs', {
  getState: () => ipcRenderer.invoke('app:state'),
  savePrefs: (prefs) => ipcRenderer.invoke('prefs:save', prefs),

  pickFolder: () => ipcRenderer.invoke('folder:pick'),
  setFolder: (dir) => ipcRenderer.invoke('folder:set', dir),
  autoFolder: () => ipcRenderer.invoke('folder:auto'),
  openFolder: (name) => ipcRenderer.invoke('folder:open', name),

  search: (args) => ipcRenderer.invoke('songs:search', args),
  searchAll: (args) => ipcRenderer.invoke('songs:search-all', args),
  cancelSearchAll: () => ipcRenderer.invoke('songs:search-all-cancel'),
  details: (key) => ipcRenderer.invoke('songs:details', key),
  openPage: (url) => ipcRenderer.invoke('songs:open-page', url),

  installed: () => ipcRenderer.invoke('library:list'),
  trash: (name) => ipcRenderer.invoke('library:trash', name),

  download: (args) => ipcRenderer.invoke('downloads:start', args),
  stop: () => ipcRenderer.invoke('downloads:stop'),

  onProgress: (callback) => on('downloads:progress', callback),
  onOverall: (callback) => on('downloads:overall', callback),
  onDone: (callback) => on('downloads:done', callback),
  onLibraryChanged: (callback) => on('library:changed', callback),
});
