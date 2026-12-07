'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

function defaultSongsDir() {
  return path.join(app.getPath('documents'), 'Paradiddle', 'Songs');
}

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  const fallback = { songsDir: defaultSongsDir() };
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    if (raw && typeof raw.songsDir === 'string' && raw.songsDir.trim()) {
      return { songsDir: raw.songsDir };
    }
  } catch {
    // First run or unreadable settings: fall back to the default folder.
  }
  return fallback;
}

function saveSettings(settings) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
}

module.exports = { loadSettings, saveSettings, defaultSongsDir };
