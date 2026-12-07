'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { searchMaps, fetchAllMatching } = require('./paradb');
const { DownloadQueue } = require('./downloader');
const { loadSettings, saveSettings, defaultSongsDir } = require('./settings');

let mainWindow = null;
let settings = null;
let queue = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 940,
    minHeight: 620,
    backgroundColor: '#0c0a10',
    title: 'ParaDB Songs',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc() {
  ipcMain.handle('settings:get', () => ({
    songsDir: settings.songsDir,
    defaultSongsDir: defaultSongsDir(),
    platform: process.platform,
  }));

  ipcMain.handle('settings:choose-songs-dir', async () => {
    if (!mainWindow) return null;
    mainWindow.focus();
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose your Paradiddle Songs folder',
      defaultPath: settings.songsDir,
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Use this folder',
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    settings.songsDir = result.filePaths[0];
    saveSettings(settings);
    return settings.songsDir;
  });

  ipcMain.handle('settings:set-songs-dir', async (_event, value) => {
    const input = typeof value === 'string' ? value.trim() : '';
    if (!input) return { error: 'Enter a folder path.' };

    const target = path.resolve(input);
    try {
      await fs.promises.mkdir(target, { recursive: true });
    } catch (error) {
      return { error: `Could not use that folder: ${error.message}` };
    }

    settings.songsDir = target;
    saveSettings(settings);
    return { songsDir: target };
  });

  ipcMain.handle('settings:open-songs-dir', async () => {
    try {
      await fs.promises.mkdir(settings.songsDir, { recursive: true });
    } catch {
      // openPath reports the failure below.
    }
    const error = await shell.openPath(settings.songsDir);
    return error || null;
  });

  ipcMain.handle('maps:search', (_event, args) => searchMaps(args || {}));

  ipcMain.handle('maps:all', (_event, args) => fetchAllMatching(args || {}));

  ipcMain.handle('downloads:start', (_event, args) => {
    const maps = Array.isArray(args?.maps)
      ? args.maps
          .filter((m) => m && typeof m.id === 'string')
          .map((m) => ({ id: m.id.slice(0, 64), title: String(m.title || m.id).slice(0, 300) }))
      : [];
    queue.start(maps, {
      songsDir: settings.songsDir,
      overwrite: Boolean(args?.overwrite),
    });
    return queue.snapshot();
  });

  ipcMain.handle('downloads:cancel', () => queue.cancel());
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.aaronsavron.paradbsongs');
    }

    settings = loadSettings();
    queue = new DownloadQueue();
    queue.on('progress', (item) => {
      if (mainWindow) mainWindow.webContents.send('downloads:progress', item);
    });
    queue.on('done', (summary) => {
      if (mainWindow) mainWindow.webContents.send('downloads:done', summary);
    });

    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
