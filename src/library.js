'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DIFFICULTY_ORDER = ['Easy', 'Medium', 'Hard', 'Expert'];

// Paradiddle names chart files "<Song>_<Difficulty>.rlrr", which is the only
// cheap way to tell what an installed song contains without parsing it.
function difficultiesFrom(files) {
  const found = new Set();
  for (const file of files) {
    const match = /_([A-Za-z]+)\.rlrr$/i.exec(file);
    if (match) found.add(match[1][0].toUpperCase() + match[1].slice(1).toLowerCase());
  }
  return [...found].sort((a, b) => {
    const ia = DIFFICULTY_ORDER.indexOf(a);
    const ib = DIFFICULTY_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

async function describeFolder(songsDir, name) {
  const folder = path.join(songsDir, name);
  let files = [];
  let size = 0;
  try {
    const entries = await fs.promises.readdir(folder, { withFileTypes: true });
    files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    const stats = await Promise.all(
      files.map((file) => fs.promises.stat(path.join(folder, file)).catch(() => null))
    );
    size = stats.reduce((sum, stat) => sum + (stat?.size || 0), 0);
  } catch {
    // Unreadable folder: still list it, the user may want to remove it.
  }

  const stat = await fs.promises.stat(folder).catch(() => null);
  const charts = files.filter((file) => file.toLowerCase().endsWith('.rlrr'));
  return {
    name,
    size,
    added: stat ? (stat.birthtimeMs || stat.mtimeMs) : null,
    difficulties: difficultiesFrom(charts),
    playable: charts.length > 0,
  };
}

async function listInstalled(songsDir) {
  let entries;
  try {
    entries = await fs.promises.readdir(songsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  return Promise.all(names.map((name) => describeFolder(songsDir, name)));
}

// Only ever resolve to a direct child of the Songs folder, whatever the
// renderer sends.
function songFolder(songsDir, name) {
  const root = path.resolve(songsDir);
  const target = path.resolve(root, String(name));
  if (path.dirname(target) !== root || !name || name === '.' || name === '..') {
    throw new Error('That is not a song folder');
  }
  return target;
}

class FolderWatcher {
  constructor(onChange) {
    this.onChange = onChange;
    this.watcher = null;
    this.timer = null;
  }

  watch(dir) {
    this.close();
    try {
      this.watcher = fs.watch(dir, () => {
        clearTimeout(this.timer);
        this.timer = setTimeout(this.onChange, 600);
      });
      this.watcher.on('error', () => this.close());
    } catch {
      // The folder may not exist yet. Downloads create it, and the app
      // refreshes after every batch anyway.
    }
  }

  close() {
    clearTimeout(this.timer);
    this.watcher?.close();
    this.watcher = null;
  }
}

module.exports = { listInstalled, songFolder, FolderWatcher };
