'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const SOURCES = ['paradb', 'paracomms'];

function defaultSongsDir() {
  return path.join(app.getPath('documents'), 'Paradiddle', 'Songs');
}

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function defaults() {
  return {
    songsDir: defaultSongsDir(),
    // false means the app finds the folder itself on every launch.
    songsDirPicked: false,
    source: 'paradb',
    sorts: {},
    hideInstalled: false,
    replace: false,
    queue: [],
  };
}

// Settings are hand-editable JSON, so every field is checked on the way in
// rather than trusted.
function clean(raw) {
  const base = defaults();
  if (!raw || typeof raw !== 'object') return base;

  const queue = Array.isArray(raw.queue)
    ? raw.queue
        .filter((song) => song && typeof song.key === 'string' && song.key.includes(':'))
        .slice(0, 5000)
        .map((song) => ({
          key: song.key.slice(0, 80),
          title: String(song.title || '').slice(0, 300),
          artist: String(song.artist || '').slice(0, 300),
          thumb: typeof song.thumb === 'string' ? song.thumb.slice(0, 500) : null,
          size: Number.isFinite(song.size) ? song.size : null,
        }))
    : [];

  const songsDir = typeof raw.songsDir === 'string' && raw.songsDir.trim() ? raw.songsDir : base.songsDir;
  // Settings from before auto-detection have no flag. Keep a folder the user
  // clearly chose, and let the default one be found automatically instead.
  const picked =
    typeof raw.songsDirPicked === 'boolean' ? raw.songsDirPicked : songsDir !== base.songsDir;

  return {
    songsDir,
    songsDirPicked: picked,
    source: SOURCES.includes(raw.source) ? raw.source : base.source,
    sorts: raw.sorts && typeof raw.sorts === 'object' ? { ...raw.sorts } : {},
    hideInstalled: Boolean(raw.hideInstalled),
    replace: Boolean(raw.replace),
    queue,
  };
}

function loadSettings() {
  try {
    return clean(JSON.parse(fs.readFileSync(settingsFile(), 'utf8')));
  } catch {
    return defaults();
  }
}

function saveSettings(settings) {
  const file = settingsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Write then rename, so a crash mid-save can't leave half a file behind.
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(settings, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

module.exports = { loadSettings, saveSettings, defaultSongsDir, clean };
