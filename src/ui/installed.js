import { $, el, bytes, date, plural, toast, difficultyMeter, songKey } from './dom.js';
import { api, state, emit, on } from './store.js';
import { confirmBox } from './queue.js';

const rowsBox = $('#installed-rows');
const stateBox = $('#installed-state');
const summary = $('#installed-summary');
const tabCount = $('#installed-count');
const sortSelect = $('#installed-sort');

let filter = '';

const SORTS = {
  added: (a, b) => (b.added || 0) - (a.added || 0),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }),
  size: (a, b) => b.size - a.size,
};

export async function refreshInstalled() {
  try {
    state.installed = await api.installed();
  } catch {
    state.installed = [];
  }
  state.installedKeys = new Set(state.installed.map((song) => songKey(song.name)).filter(Boolean));
  tabCount.textContent = state.installed.length ? String(state.installed.length) : '';
  render();
  emit('installed-changed');
}

async function remove(song) {
  const ok = await confirmBox(
    `Remove "${song.name}"?`,
    'The folder goes to the Recycle Bin, so you can restore it from there.',
    'Remove'
  );
  if (!ok) return;
  const result = await api.trash(song.name);
  if (result?.error) {
    toast(`Couldn't remove it: ${result.error}`, { tone: 'error' });
    return;
  }
  toast(`Moved "${song.name}" to the Recycle Bin.`);
  refreshInstalled();
}

function buildRow(song) {
  return el(
    'div',
    { class: `row row-installed${song.playable ? '' : ' is-broken'}`, role: 'listitem' },
    el(
      'span',
      { class: 'song' },
      el('span', { class: 'song-title', text: song.name }),
      song.playable ? null : el('span', { class: 'song-artist warn', text: 'No chart file inside, Paradiddle will skip this' })
    ),
    el('span', { class: 'cell-diff' }, difficultyMeter(song.difficulties)),
    el('span', { class: 'cell-num', text: bytes(song.size) }),
    el('span', { class: 'cell-num', text: date(song.added) }),
    el(
      'span',
      { class: 'cell-actions' },
      el('button', {
        type: 'button',
        class: 'text-button',
        text: 'Show',
        title: 'Show in folder',
        onclick: () => api.openFolder(song.name),
      }),
      el('button', {
        type: 'button',
        class: 'text-button danger',
        text: 'Remove',
        onclick: () => remove(song),
      })
    )
  );
}

function render() {
  const needle = songKey(filter);
  const songs = state.installed
    .filter((song) => !needle || songKey(song.name).includes(needle))
    .sort(SORTS[sortSelect.value] || SORTS.added);

  const total = state.installed.reduce((sum, song) => sum + song.size, 0);
  summary.textContent = state.installed.length
    ? `${plural(state.installed.length, 'song')}, ${bytes(total)}`
    : '';

  rowsBox.replaceChildren(...songs.map(buildRow));
  stateBox.hidden = songs.length > 0;
  if (state.installed.length === 0) {
    stateBox.replaceChildren(
      el('p', { class: 'list-state-title', text: 'No songs installed yet.' }),
      el('p', { text: `Downloaded songs appear here. They're saved to ${state.songsDir}.` })
    );
  } else if (songs.length === 0) {
    stateBox.replaceChildren(el('p', { class: 'list-state-title', text: `No installed songs match "${filter}".` }));
  }
}

export function setInstalledFilter(text) {
  filter = text.trim();
  render();
}

export function initInstalled() {
  sortSelect.addEventListener('change', render);
  $('#open-songs').addEventListener('click', async () => {
    const error = await api.openFolder();
    if (error) toast(error, { tone: 'error' });
  });
  on('library-dirty', refreshInstalled);
  api.onLibraryChanged(refreshInstalled);
  return refreshInstalled();
}
