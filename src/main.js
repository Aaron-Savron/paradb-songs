'use strict';

const path = require('node:path');
const fs = require('node:fs');
const {
  app,
  BrowserWindow,
  Menu,
  Notification,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
} = require('electron');
const sources = require('./sources');
const { DownloadQueue } = require('./downloader');
const { listInstalled, songFolder, FolderWatcher } = require('./library');
const { loadSettings, saveSettings, clean } = require('./settings');
const { locateParadiddle } = require('./locate');

const PAGE_HOSTS = new Set(['paradb.net', 'paracommsdb.fencil.xyz']);

let win = null;
let settings = null;
let queue = null;
let watcher = null;
let bulkSearch = null;
let located = null;

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// A window launched from a hidden shell on Windows can inherit "minimized".
function reveal() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#2b2926',
    title: 'ParaDB Songs',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  let showingError = false;
  win.loadFile(path.join(__dirname, 'index.html')).catch(() => {});
  win.once('ready-to-show', reveal);
  win.webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3 || showingError) return;
    showingError = true;
    win
      .loadFile(path.join(__dirname, 'load-error.html'), { query: { code: String(code), description } })
      .catch(() => {});
    reveal();
  });

  // Links never open inside the app window.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  win.on('closed', () => {
    win = null;
  });
}

// No reload shortcut on purpose: a stray Ctrl+R mid-download would orphan the batch.
function buildMenu() {
  const mac = process.platform === 'darwin';
  return Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [mac ? { role: 'close' } : { role: 'quit' }] },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]);
}

function persist(patch) {
  settings = clean({ ...settings, ...patch });
  saveSettings(settings);
}

function setSongsDir(dir, { picked }) {
  persist({ songsDir: dir, songsDirPicked: picked });
  watcher?.watch(dir);
}

async function detectSongsDir() {
  located = await locateParadiddle(app.getPath('documents')).catch(() => null);
  if (located && !settings.songsDirPicked && located.songsDir !== settings.songsDir) {
    setSongsDir(located.songsDir, { picked: false });
  }
  return located;
}

function folderInfo() {
  return {
    songsDir: settings.songsDir,
    auto: !settings.songsDirPicked,
    found: Boolean(located?.found),
    gameInstalled: Boolean(located?.installDir),
    candidates: located?.candidates || [],
  };
}

function onBatchDone(summary) {
  send('downloads:done', summary);
  if (win) win.setProgressBar(-1);

  const added = summary.done;
  const failed = summary.failed;
  if ((added || failed) && Notification.isSupported() && win && !win.isFocused()) {
    const parts = [];
    if (added) parts.push(`${added} ${added === 1 ? 'song' : 'songs'} added`);
    if (summary.skipped) parts.push(`${summary.skipped} already installed`);
    if (failed) parts.push(`${failed} failed`);
    const note = new Notification({ title: 'Downloads finished', body: parts.join(', ') });
    note.on('click', reveal);
    note.show();
  }
}

function registerIpc() {
  ipcMain.handle('app:state', () => ({
    songsDir: settings.songsDir,
    folder: folderInfo(),
    platform: process.platform,
    version: app.getVersion(),
    sources: sources.describeSources(),
    prefs: {
      source: settings.source,
      sorts: settings.sorts,
      hideInstalled: settings.hideInstalled,
      replace: settings.replace,
      queue: settings.queue,
    },
    downloads: queue.snapshot(),
  }));

  ipcMain.handle('prefs:save', (_event, prefs) => {
    if (!prefs || typeof prefs !== 'object') return false;
    const allowed = ['source', 'sorts', 'hideInstalled', 'replace', 'queue'];
    const patch = Object.fromEntries(allowed.filter((key) => key in prefs).map((key) => [key, prefs[key]]));
    persist(patch);
    return true;
  });

  ipcMain.handle('folder:pick', async () => {
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose your Paradiddle Songs folder',
      defaultPath: settings.songsDir,
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Use this folder',
    });
    return result.canceled ? null : result.filePaths[0] || null;
  });

  ipcMain.handle('folder:set', async (_event, value) => {
    const input = typeof value === 'string' ? value.trim() : '';
    if (!input) return { error: 'Enter a folder path.' };
    const target = path.resolve(input);
    try {
      await fs.promises.mkdir(target, { recursive: true });
    } catch (error) {
      return { error: `Can't use that folder: ${error.message}` };
    }
    setSongsDir(target, { picked: true });
    return folderInfo();
  });

  ipcMain.handle('folder:auto', async () => {
    settings.songsDirPicked = false;
    await detectSongsDir();
    persist({ songsDirPicked: false });
    return folderInfo();
  });

  ipcMain.handle('folder:open', async (_event, name) => {
    try {
      if (name) {
        shell.showItemInFolder(songFolder(settings.songsDir, name));
        return null;
      }
      await fs.promises.mkdir(settings.songsDir, { recursive: true });
      return (await shell.openPath(settings.songsDir)) || null;
    } catch (error) {
      return error.message;
    }
  });

  ipcMain.handle('songs:search', (_event, args) => sources.search(args || {}));

  ipcMain.handle('songs:search-all', async (_event, args) => {
    bulkSearch?.abort();
    const controller = new AbortController();
    bulkSearch = controller;
    try {
      return await sources.searchAll(args || {}, controller.signal);
    } finally {
      if (bulkSearch === controller) bulkSearch = null;
    }
  });

  ipcMain.handle('songs:search-all-cancel', () => {
    bulkSearch?.abort();
    bulkSearch = null;
  });

  ipcMain.handle('songs:details', (_event, key) => sources.details(key));

  ipcMain.handle('songs:open-page', (_event, url) => {
    let parsed;
    try {
      parsed = new URL(String(url));
    } catch {
      return false;
    }
    if (parsed.protocol !== 'https:' || !PAGE_HOSTS.has(parsed.hostname)) return false;
    shell.openExternal(parsed.href);
    return true;
  });

  ipcMain.handle('library:list', () => listInstalled(settings.songsDir));

  ipcMain.handle('library:trash', async (_event, name) => {
    try {
      await shell.trashItem(songFolder(settings.songsDir, name));
      return { ok: true };
    } catch (error) {
      return { error: error.message };
    }
  });

  ipcMain.handle('downloads:start', (_event, args) => {
    const songs = Array.isArray(args?.songs)
      ? args.songs
          .filter((song) => song && typeof song.key === 'string')
          .map((song) => ({ key: song.key.slice(0, 80), title: String(song.title || '').slice(0, 300) }))
      : [];
    return queue.start(songs, { songsDir: settings.songsDir, replace: Boolean(args?.replace) });
  });

  ipcMain.handle('downloads:stop', () => queue.cancel());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', reveal);

  app.whenReady().then(async () => {
    if (process.platform === 'win32') app.setAppUserModelId('com.aaronsavron.paradbsongs');
    nativeTheme.themeSource = 'dark';

    settings = loadSettings();
    await detectSongsDir();
    watcher = new FolderWatcher(() => send('library:changed'));
    watcher.watch(settings.songsDir);

    queue = new DownloadQueue({ resolveUrl: sources.downloadUrl });
    let lastOverall = 0;
    queue.on('progress', (item) => {
      send('downloads:progress', item);
      const now = Date.now();
      if (now - lastOverall > 250) {
        lastOverall = now;
        const overall = queue.snapshot();
        send('downloads:overall', overall);
        if (win) win.setProgressBar(overall.fraction);
      }
    });
    queue.on('done', onBatchDone);

    Menu.setApplicationMenu(buildMenu());
    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    watcher?.close();
    if (process.platform !== 'darwin') app.quit();
  });
}
