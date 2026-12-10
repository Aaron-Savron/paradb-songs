import { $, el, plural, bytes, toast, cover } from './dom.js';
import { api, state, emit, savePrefs } from './store.js';

const list = $('#queue-list');
const empty = $('#queue-empty');
const countLabel = $('#queue-count');
const sizeLabel = $('#queue-size');
const clearButton = $('#clear-queue');
const downloadButton = $('#download');
const stopButton = $('#stop');
const replaceBox = $('#replace');
const overall = $('#overall');

const rows = new Map();
let batch = [];

// Past this many changes at once, skip the per-item animation.
const ANIMATE_UP_TO = 4;
const SETTLED = ['done', 'skipped', 'error', 'cancelled'];

const STATUS_TEXT = {
  queued: 'Waiting',
  downloading: 'Starting',
  extracting: 'Unpacking',
  done: 'Added',
  skipped: 'Already installed',
  error: 'Failed',
  cancelled: 'Stopped',
};

/* ---------- queue contents ---------- */

export function addToQueue(songs) {
  const added = [];
  for (const song of songs) {
    if (state.queuedKeys.has(song.key)) continue;
    state.queuedKeys.add(song.key);
    added.push({
      key: song.key,
      title: song.title,
      artist: song.artist,
      thumb: song.thumb || null,
      size: song.size || null,
    });
  }
  if (added.length === 0) return 0;

  state.queue.push(...added);
  const animate = added.length <= ANIMATE_UP_TO;
  const items = added.map(buildItem);
  if (animate) for (const item of items) item.classList.add('is-new');
  list.append(...items);
  if (animate) items.at(-1).scrollIntoView({ block: 'nearest', behavior: 'smooth' });

  changed(added.map((song) => song.key));
  return added.length;
}

export function removeFromQueue(keys) {
  const drop = new Set(keys.filter((key) => state.queuedKeys.has(key)));
  if (drop.size === 0) return;

  state.queue = state.queue.filter((song) => !drop.has(song.key));
  const animate = drop.size <= ANIMATE_UP_TO;
  for (const key of drop) {
    state.queuedKeys.delete(key);
    state.progress.delete(key);
    const item = rows.get(key)?.item;
    rows.delete(key);
    if (!item) continue;
    if (animate) {
      item.classList.add('is-leaving');
      setTimeout(() => item.remove(), 170);
    } else {
      item.remove();
    }
  }
  changed([...drop]);
}

export function toggleQueued(song) {
  if (state.running) {
    toast('Downloads are running. Stop them first to change the queue.');
    return;
  }
  if (state.queuedKeys.has(song.key)) removeFromQueue([song.key]);
  else addToQueue([song]);
}

function clearQueue() {
  const before = state.queue.slice();
  removeFromQueue(before.map((song) => song.key));
  toast(`Cleared ${plural(before.length, 'song')} from the queue.`, {
    action: { label: 'Undo', run: () => addToQueue(before) },
  });
}

function changed(keys) {
  savePrefs();
  renderHead();
  renderControls();
  emit('queue-changed', keys);
}

/* ---------- rendering ---------- */

function buildItem(song) {
  const status = el('span', { class: 'q-status' });
  const remove = el('button', {
    type: 'button',
    class: 'q-remove',
    'aria-label': `Remove ${song.title}`,
    title: 'Remove',
    onclick: () => !state.running && removeFromQueue([song.key]),
  });
  const item = el(
    'li',
    { class: 'q-item', dataset: { key: song.key } },
    el('span', { class: 'led', 'aria-hidden': 'true' }),
    cover(song.thumb),
    el(
      'span',
      { class: 'q-text' },
      el('span', { class: 'q-title', text: song.title }),
      el('span', { class: 'q-artist', text: song.artist || 'Unknown artist' })
    ),
    status,
    remove,
    el('span', { class: 'q-bar', 'aria-hidden': 'true' })
  );
  rows.set(song.key, { item, status, remove });
  paint(song.key);
  return item;
}

function paint(key) {
  const refs = rows.get(key);
  if (!refs) return;
  const progress = state.progress.get(key);
  const status = progress?.status || 'idle';
  refs.item.dataset.status = status;
  refs.remove.disabled = state.running;
  refs.status.title = '';

  let text = STATUS_TEXT[status] || '';
  if (status === 'downloading' && progress.total > 0) {
    const pct = Math.round((progress.received / progress.total) * 100);
    refs.item.style.setProperty('--progress', `${pct}%`);
    text = `${pct}%`;
    refs.status.title = `${bytes(progress.received)} of ${bytes(progress.total)}`;
  } else if (status === 'extracting') {
    refs.item.style.setProperty('--progress', '100%');
  } else {
    refs.item.style.removeProperty('--progress');
  }
  if (status === 'error') refs.status.title = progress.error || '';
  refs.status.textContent = text;
}

function renderHead() {
  const total = state.queue.length;
  empty.hidden = total > 0;
  list.hidden = total === 0;
  clearButton.hidden = total === 0 || state.running;

  const text = total ? String(total) : '';
  if (countLabel.textContent !== text) {
    countLabel.textContent = text;
    countLabel.classList.remove('bump');
    void countLabel.offsetWidth;
    countLabel.classList.add('bump');
  }

  // ParaDB doesn't publish file sizes, so only show a total when it's real.
  const known = total > 0 && state.queue.every((song) => song.size > 0);
  sizeLabel.hidden = !known || state.running;
  if (known) sizeLabel.textContent = `${bytes(state.queue.reduce((sum, song) => sum + song.size, 0))} to download`;
}

function renderAll() {
  rows.clear();
  list.replaceChildren(...state.queue.map(buildItem));
  renderHead();
  renderControls();
}

function pending() {
  return state.queue.filter((song) => {
    const status = state.progress.get(song.key)?.status;
    return status !== 'done' && status !== 'skipped';
  });
}

function renderControls() {
  const todo = pending().length;
  stopButton.hidden = !state.running;
  downloadButton.disabled = state.running || todo === 0;
  downloadButton.classList.toggle('is-busy', state.running);
  if (state.running) {
    const settled = batch.filter((key) => SETTLED.includes(state.progress.get(key)?.status)).length;
    downloadButton.textContent = batch.length ? `${settled} of ${batch.length} done` : 'Downloading';
  } else {
    downloadButton.textContent = todo ? `Download ${plural(todo, 'song')}` : 'Download';
  }
  replaceBox.disabled = state.running;
}

/* ---------- downloading ---------- */

async function startDownload(songs) {
  if (songs.length === 0 || state.running) return;

  if (songs.length > 40) {
    const ok = await confirmBox(
      `Download ${plural(songs.length, 'song')}?`,
      `Songs are usually 10 to 40 MB each, so this could take a while and use a few gigabytes in ${state.songsDir}.`,
      'Download'
    );
    if (!ok) return;
  }

  batch = songs.map((song) => song.key);
  for (const key of batch) state.progress.set(key, { key, status: 'queued' });
  setRunning(true);
  overall.hidden = false;
  setOverall({ fraction: 0, speed: 0 });

  try {
    await api.download({ songs: songs.map(({ key, title }) => ({ key, title })), replace: state.replace });
  } catch (error) {
    setRunning(false);
    overall.hidden = true;
    toast(`Couldn't start downloading: ${error.message}`, { tone: 'error' });
  }
}

function setRunning(running) {
  state.running = running;
  for (const key of rows.keys()) paint(key);
  renderHead();
  renderControls();
  emit('running-changed', running);
}

function setOverall({ fraction, speed }) {
  $('#overall-fill').style.width = `${Math.round(fraction * 100)}%`;
  $('#overall-label').textContent = `${Math.round(fraction * 100)}%`;
  $('#overall-speed').textContent = speed > 0 ? `${bytes(speed)}/s` : '';
}

function onProgress(item) {
  const before = state.progress.get(item.key)?.status;
  state.progress.set(item.key, item);
  paint(item.key);

  // Follow the song that just started, unless the user is reading the list.
  if (item.status === 'downloading' && before !== 'downloading' && !list.matches(':hover')) {
    rows.get(item.key)?.item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  if (SETTLED.includes(item.status)) renderControls();
}

function onDone(summary) {
  setRunning(false);
  overall.hidden = true;

  // Finished songs leave the queue; failures stay so they can be retried.
  const finished = state.queue
    .filter((song) => ['done', 'skipped'].includes(state.progress.get(song.key)?.status))
    .map((song) => song.key);
  removeFromQueue(finished);
  // Songs that never started go back to plain "queued".
  for (const song of state.queue) {
    if (state.progress.get(song.key)?.status === 'cancelled') {
      state.progress.delete(song.key);
      paint(song.key);
    }
  }
  list.scrollTop = 0;

  emit('library-dirty');

  const parts = [];
  if (summary.done) parts.push(`${plural(summary.done, 'song')} added`);
  if (summary.skipped) parts.push(`${summary.skipped} already installed`);
  if (summary.failed) parts.push(`${summary.failed} failed`);
  if (summary.cancelled) parts.push(`${summary.cancelled} not started`);
  const message = parts.length ? `${parts.join(', ')}.` : 'Nothing was downloaded.';

  if (summary.failed) {
    toast(message, { tone: 'error', action: { label: 'Retry failed', run: retryFailed } });
  } else if (summary.done && !summary.cancelled) {
    toast(`${message} Restart Paradiddle to play ${summary.done === 1 ? 'it' : 'them'}.`);
  } else {
    toast(message);
  }
}

function retryFailed() {
  const failed = state.queue.filter((song) => state.progress.get(song.key)?.status === 'error');
  startDownload(failed);
}

/* ---------- dialogs ---------- */

export function confirmBox(title, body, okLabel) {
  const dialog = $('#confirm-dialog');
  $('#confirm-title').textContent = title;
  $('#confirm-body').textContent = body;
  $('#confirm-ok').textContent = okLabel;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
  });
}

let folder = { auto: true, found: false, gameInstalled: false, candidates: [] };

function folderStatus() {
  if (!folder.auto) return 'Saving to a folder you picked';
  if (folder.found) return 'Found Paradiddle, saving to';
  if (folder.gameInstalled) return 'Paradiddle is installed but hasn’t run yet, saving to';
  return 'Couldn’t find Paradiddle, saving to';
}

function renderFolder() {
  const box = $('#folder');
  $('#folder-label').textContent = folderStatus();
  $('#folder-path').textContent = state.songsDir;
  box.title = `${state.songsDir}\nClick to change`;
  box.dataset.found = String(!folder.auto || folder.found);
}

function applyFolder(info) {
  folder = info;
  const changed = info.songsDir !== state.songsDir;
  state.songsDir = info.songsDir;
  renderFolder();
  if (changed) emit('library-dirty');
}

function renderCandidates() {
  const list = $('#folder-found');
  list.hidden = folder.candidates.length < 2;
  list.replaceChildren(
    el('p', { class: 'found-label', text: 'Paradiddle folders on this PC' }),
    ...folder.candidates.map((candidate) =>
      el(
        'button',
        {
          type: 'button',
          class: 'found-option',
          onclick: () => ($('#folder-input').value = candidate.songsDir),
        },
        el('span', { class: 'found-path', text: candidate.songsDir }),
        el('span', { class: 'found-count', text: plural(candidate.songs, 'song') })
      )
    )
  );
}

function openFolderDialog() {
  const dialog = $('#folder-dialog');
  $('#folder-input').value = state.songsDir;
  $('#folder-error').hidden = true;
  renderCandidates();
  dialog.showModal();
  $('#folder-input').select();
}

async function saveFolder() {
  const error = $('#folder-error');
  const result = await api.setFolder($('#folder-input').value).catch((e) => ({ error: e.message }));
  if (!result || result.error) {
    error.textContent = result?.error || "Can't use that folder.";
    error.hidden = false;
    return;
  }
  applyFolder(result);
  $('#folder-dialog').close();
  toast('Songs folder changed.');
}

async function findAutomatically() {
  const result = await api.autoFolder().catch(() => null);
  if (!result) return;
  applyFolder(result);
  $('#folder-dialog').close();
  toast(result.found ? 'Found your Paradiddle Songs folder.' : 'Couldn’t find Paradiddle, using your Documents folder.');
}

/* ---------- init ---------- */

export function initQueue({ folder: info, downloads }) {
  replaceBox.checked = state.replace;
  folder = info;
  state.queuedKeys = new Set(state.queue.map((song) => song.key));
  renderFolder();
  renderAll();

  // The window can be reopened (macOS) while a batch is still running.
  if (downloads?.running) {
    setRunning(true);
    overall.hidden = false;
  }

  downloadButton.addEventListener('click', () => startDownload(pending()));
  stopButton.addEventListener('click', () => {
    stopButton.disabled = true;
    api.stop().finally(() => (stopButton.disabled = false));
  });
  clearButton.addEventListener('click', clearQueue);
  replaceBox.addEventListener('change', () => {
    state.replace = replaceBox.checked;
    savePrefs();
  });

  $('#folder').addEventListener('click', openFolderDialog);
  $('#save-folder').addEventListener('click', saveFolder);
  $('#folder-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveFolder();
    }
  });
  $('#browse-folder').addEventListener('click', async () => {
    const picked = await api.pickFolder().catch(() => null);
    if (picked) $('#folder-input').value = picked;
  });
  $('#reset-folder').addEventListener('click', findAutomatically);

  api.onProgress(onProgress);
  api.onOverall(setOverall);
  api.onDone(onDone);
}
