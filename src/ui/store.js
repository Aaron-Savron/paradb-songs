import { songKey } from './dom.js';

export const api = window.songs;

export const state = {
  sources: [],
  songsDir: '',
  view: 'browse',

  // Browse
  source: 'paradb',
  sorts: {},
  filters: {},
  query: '',
  hideInstalled: false,

  // Installed songs on disk, plus a lookup of normalized names.
  installed: [],
  installedKeys: new Set(),

  // Queue, in the order songs were added.
  queue: [],
  queuedKeys: new Set(),
  progress: new Map(),
  running: false,
  replace: false,
};

const listeners = new Map();

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
}

export function emit(event, payload) {
  for (const fn of listeners.get(event) || []) fn(payload);
}

export function currentSource() {
  return state.sources.find((source) => source.id === state.source) || state.sources[0];
}

export function isInstalled(song) {
  const key = songKey(song.title);
  return key !== '' && state.installedKeys.has(key);
}

export function isQueued(key) {
  return state.queuedKeys.has(key);
}

let saveTimer = 0;
export function savePrefs() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    api
      .savePrefs({
        source: state.source,
        sorts: state.sorts,
        hideInstalled: state.hideInstalled,
        replace: state.replace,
        queue: state.queue.map(({ key, title, artist, thumb, size }) => ({ key, title, artist, thumb, size })),
      })
      .catch(() => {});
  }, 300);
}
