'use strict';

const api = window.paradb;

const PAGE_SIZE = 60;

const state = {
  songsDir: '',
  query: '',
  sort: 'downloadCount',
  sortDirection: 'desc',
  maps: [],
  totalCount: 0,
  selected: new Set(),
  titles: new Map(),
  statuses: new Map(),
  rowRefs: new Map(),
  queueRefs: new Map(),
  loading: false,
  exhausted: false,
  requestToken: 0,
  queueActive: false,
  bulkLoading: false,
};

const $ = (id) => document.getElementById(id);

const listEl = $('list');
const rowsEl = $('rows');
const skeletonsEl = $('skeletons');
const emptyEl = $('empty');
const sentinelEl = $('sentinel');
const searchEl = $('search');
const sortEl = $('sort');
const resultCountEl = $('result-count');
const selectPageEl = $('select-page');
const selectAllEl = $('select-all');
const clearSelectionEl = $('clear-selection');
const downloadEl = $('download');
const stopEl = $('stop');
const overwriteEl = $('overwrite');
const queueListEl = $('queue-list');
const queueSummaryEl = $('queue-summary');
const queueTotalEl = $('queue-total');
const songsDirEl = $('songs-dir');
const toastEl = $('toast');
const folderDialog = $('folder-dialog');
const folderInput = $('folder-input');
const folderError = $('folder-error');

/* ---------------- formatting ---------------- */

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat();

function plural(count, one, many) {
  return `${full.format(count)} ${count === 1 ? one : many}`;
}

/* ---------------- DOM helpers ---------------- */

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

let toastTimer = null;
function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 4200);
}

/* ---------------- catalog ---------------- */

function renderSkeletons() {
  skeletonsEl.innerHTML = '';
  const template = $('skeleton-template').content;
  for (let i = 0; i < 8; i++) {
    skeletonsEl.appendChild(template.cloneNode(true));
  }
  skeletonsEl.hidden = false;
}

function showEmpty(title, body) {
  emptyEl.hidden = false;
  $('empty-title').textContent = title;
  $('empty-body').textContent = body;
}

function hideEmpty() {
  emptyEl.hidden = true;
}

function difficultyChip(name) {
  const chip = element('span', 'chip', name);
  if (/expert/i.test(name)) chip.classList.add('expert');
  return chip;
}

function makeCover(map) {
  if (!map.albumArt) return element('div', 'cover-fallback', '♪');
  const img = element('img', 'cover');
  img.alt = '';
  img.loading = 'lazy';
  img.src = map.albumArt;
  img.addEventListener('error', () => {
    img.replaceWith(element('div', 'cover-fallback', '♪'));
  });
  return img;
}

function createRow(map) {
  const row = element('label', 'row');
  row.dataset.id = map.id;

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = state.selected.has(map.id);

  const main = element('div', 'row-main');
  main.appendChild(element('div', 'row-title', map.title));

  const parts = [map.artist || 'Unknown artist'];
  if (map.author) parts.push(`chart by ${map.author}`);
  main.appendChild(element('div', 'row-sub', parts.join(' · ')));

  if (map.difficulties.length > 0) {
    const chips = element('div', 'chips');
    for (const name of map.difficulties.slice(0, 5)) chips.appendChild(difficultyChip(name));
    main.appendChild(chips);
  }

  const side = element('div', 'row-side');
  const downloads = element('span', 'downloads', `↓ ${compact.format(map.downloadCount)}`);
  downloads.title = `${full.format(map.downloadCount)} downloads`;
  const badge = element('span', 'state');
  badge.hidden = true;
  side.append(downloads, badge);

  row.append(checkbox, makeCover(map), main, side);

  checkbox.addEventListener('change', () => {
    if (checkbox.checked) {
      state.selected.add(map.id);
      state.titles.set(map.id, map.title);
    } else {
      state.selected.delete(map.id);
    }
    row.classList.toggle('selected', checkbox.checked);
    renderSelection();
  });

  state.rowRefs.set(map.id, { row, checkbox, badge });
  applyStatusToRow(map.id);
  return row;
}

function appendMaps(maps) {
  if (maps.length === 0) return;
  const fragment = document.createDocumentFragment();
  for (const map of maps) {
    state.maps.push(map);
    if (!state.titles.has(map.id)) state.titles.set(map.id, map.title);
    fragment.appendChild(createRow(map));
  }
  rowsEl.appendChild(fragment);
}

function renderResultCount() {
  if (state.maps.length === 0) {
    resultCountEl.textContent = state.totalCount ? `${full.format(state.totalCount)} songs` : '';
    return;
  }
  if (state.maps.length >= state.totalCount) {
    resultCountEl.textContent = plural(state.totalCount, 'song', 'songs');
  } else {
    resultCountEl.textContent = `Showing ${full.format(state.maps.length)} of ${full.format(
      state.totalCount
    )} songs`;
  }
}

async function load({ reset = false } = {}) {
  if (state.loading && !reset) return;
  if (!reset && state.exhausted) return;

  if (reset) {
    state.requestToken += 1;
    state.maps = [];
    state.rowRefs.clear();
    rowsEl.innerHTML = '';
    state.totalCount = 0;
    state.exhausted = false;
    hideEmpty();
    renderSkeletons();
    renderResultCount();
  }

  const token = state.requestToken;
  state.loading = true;

  try {
    const result = await api.searchMaps({
      query: state.query,
      offset: reset ? 0 : state.maps.length,
      limit: PAGE_SIZE,
      sort: state.sort,
      sortDirection: state.sortDirection,
    });
    if (token !== state.requestToken) return;

    state.totalCount = result.totalCount;
    appendMaps(result.maps);
    state.exhausted =
      result.maps.length === 0 || state.maps.length >= result.totalCount;
    renderResultCount();

    if (state.maps.length === 0) {
      showEmpty(
        state.query ? 'No songs match that search' : 'ParaDB returned no songs',
        state.query ? 'Try a shorter query or a different spelling.' : 'Try again in a moment.'
      );
    }
  } catch (error) {
    if (token !== state.requestToken) return;
    showEmpty('Could not reach ParaDB', error?.message || 'Check your internet connection.');
    resultCountEl.textContent = '';
  } finally {
    if (token === state.requestToken) {
      state.loading = false;
      skeletonsEl.hidden = true;
    }
  }
}

/* ---------------- selection ---------------- */

function renderSelection() {
  const count = state.selected.size;
  downloadEl.textContent = count > 0 ? `Download ${plural(count, 'song', 'songs')}` : 'Download 0 songs';
  downloadEl.disabled = count === 0 || state.queueActive;
  clearSelectionEl.hidden = count === 0;

  const allLoadedSelected =
    state.maps.length > 0 && state.maps.every((map) => state.selected.has(map.id));
  selectPageEl.checked = allLoadedSelected;
  selectPageEl.indeterminate = !allLoadedSelected && state.maps.some((map) => state.selected.has(map.id));
}

function setSelection(ids, selected) {
  for (const id of ids) {
    if (selected) {
      state.selected.add(id);
    } else {
      state.selected.delete(id);
    }
    const refs = state.rowRefs.get(id);
    if (refs) {
      refs.checkbox.checked = selected;
      refs.row.classList.toggle('selected', selected);
    }
  }
  renderSelection();
}

function clearSelection() {
  state.selected.clear();
  for (const refs of state.rowRefs.values()) {
    refs.checkbox.checked = false;
    refs.row.classList.remove('selected');
  }
  renderSelection();
}

async function selectAllResults() {
  if (state.bulkLoading) return;
  state.bulkLoading = true;
  selectAllEl.disabled = true;
  const previous = selectAllEl.textContent;
  selectAllEl.textContent = 'Loading…';
  try {
    const result = await api.fetchAllMatching({
      query: state.query,
      sort: state.sort,
      sortDirection: state.sortDirection,
    });
    for (const map of result.maps) {
      state.selected.add(map.id);
      state.titles.set(map.id, map.title);
    }
    for (const map of state.maps) {
      const refs = state.rowRefs.get(map.id);
      if (!refs) continue;
      refs.checkbox.checked = state.selected.has(map.id);
      refs.row.classList.toggle('selected', refs.checkbox.checked);
    }
    renderSelection();
    if (result.truncated) {
      toast(`Selected the first ${full.format(result.maps.length)} of ${full.format(result.totalCount)} results.`);
    } else {
      toast(`Selected ${plural(result.maps.length, 'song', 'songs')}.`);
    }
  } catch (error) {
    toast(error?.message || 'Could not load the full result list.');
  } finally {
    state.bulkLoading = false;
    selectAllEl.disabled = false;
    selectAllEl.textContent = previous;
  }
}

/* ---------------- statuses ---------------- */

function statusLabel(status) {
  switch (status.status) {
    case 'queued':
      return 'Queued';
    case 'downloading':
      return status.total ? `Downloading ${Math.round((status.received / status.total) * 100)}%` : 'Downloading';
    case 'extracting':
      return 'Extracting';
    case 'done':
      return 'Installed';
    case 'skipped':
      return 'Already installed';
    case 'cancelled':
      return 'Cancelled';
    case 'error':
      return 'Failed';
    default:
      return status.status;
  }
}

function applyStatusToRow(id) {
  const refs = state.rowRefs.get(id);
  if (!refs) return;
  const status = state.statuses.get(id);
  if (!status) {
    refs.badge.hidden = true;
    refs.badge.className = 'state';
    return;
  }
  refs.badge.hidden = false;
  refs.badge.className = `state ${status.status}`;
  refs.badge.textContent = statusLabel(status);
  refs.badge.title = status.error || '';
}

function ensureQueueItem(id) {
  let refs = state.queueRefs.get(id);
  if (refs) return refs;

  const item = element('div', 'q-item');
  const top = element('div', 'q-top');
  const title = element('span', 'q-title', state.titles.get(id) || id);
  const status = element('span', 'q-status', 'Queued');
  top.append(title, status);

  const bar = element('div', 'q-bar');
  const fill = document.createElement('i');
  bar.appendChild(fill);

  item.append(top, bar);
  queueListEl.appendChild(item);
  refs = { item, status, bar, fill, title, id };
  state.queueRefs.set(id, refs);
  return refs;
}

function renderQueueItem(id) {
  const status = state.statuses.get(id);
  if (!status) return;
  const refs = ensureQueueItem(id);
  refs.status.className = `q-status ${status.status}`;
  refs.status.textContent = statusLabel(status);
  refs.status.title = status.error || '';
  refs.title.textContent = state.titles.get(id) || refs.title.textContent || id;

  if (status.status === 'downloading') {
    if (status.total > 0) {
      refs.bar.classList.remove('indeterminate');
      refs.fill.style.width = `${Math.min(100, (status.received / status.total) * 100)}%`;
    } else {
      refs.bar.classList.add('indeterminate');
    }
    refs.bar.hidden = false;
    return;
  }

  if (status.status === 'extracting') {
    refs.bar.classList.add('indeterminate');
    refs.bar.hidden = false;
    return;
  }

  if (status.status === 'done') {
    refs.bar.classList.remove('indeterminate');
    refs.fill.style.width = '100%';
    refs.bar.hidden = false;
    return;
  }

  refs.bar.hidden = true;
}

function countBy(status) {
  let count = 0;
  for (const value of state.statuses.values()) {
    if (value.status === status) count += 1;
  }
  return count;
}

function renderQueueSummary() {
  const total = state.statuses.size;
  queueTotalEl.textContent = String(total);
  queueSummaryEl.innerHTML = '';

  if (total === 0) {
    queueSummaryEl.textContent =
      'Tick songs on the left and download them straight into your Paradiddle Songs folder.';
    return;
  }

  const done = countBy('done');
  const skipped = countBy('skipped');
  const failed = countBy('error');
  const cancelled = countBy('cancelled');
  const finished = done + skipped + failed + cancelled;
  const active = total - finished;

  queueSummaryEl.appendChild(
    document.createTextNode(
      active > 0
        ? `Working on ${active} of ${total} — ${done} installed`
        : `${done} installed · ${skipped} already there · ${failed} failed`
    )
  );

  if (failed > 0) {
    const retry = element('button', 'link-btn', 'Retry failed');
    retry.style.marginLeft = '10px';
    retry.addEventListener('click', retryFailed);
    queueSummaryEl.appendChild(retry);
  }
}

async function retryFailed() {
  const failedIds = [...state.statuses.entries()]
    .filter(([, value]) => value.status === 'error')
    .map(([id]) => id);
  if (failedIds.length === 0) return;
  await startDownloads(failedIds, { resetQueue: false });
}

/* ---------------- downloads ---------------- */

async function startDownloads(ids, { resetQueue = true } = {}) {
  const maps = ids.map((id) => ({ id, title: state.titles.get(id) || id }));
  if (maps.length === 0) return;

  if (maps.length > 25) {
    const proceed = window.confirm(
      `Download ${plural(maps.length, 'song', 'songs')} into:\n${state.songsDir}\n\n` +
        'Each song can be tens of megabytes, so this can take a while. Continue?'
    );
    if (!proceed) return;
  }

  if (resetQueue) {
    state.statuses.clear();
    state.queueRefs.clear();
    queueListEl.innerHTML = '';
  }

  state.queueActive = true;
  stopEl.hidden = false;
  downloadEl.disabled = true;
  renderQueueSummary();

  try {
    await api.startDownloads({ maps, overwrite: overwriteEl.checked });
    for (const map of maps) {
      if (!state.statuses.has(map.id)) {
        state.statuses.set(map.id, { status: 'queued' });
        renderQueueItem(map.id);
      }
    }
    renderQueueSummary();
  } catch (error) {
    state.queueActive = false;
    stopEl.hidden = true;
    toast(error?.message || 'Could not start the download.');
  } finally {
    renderSelection();
  }
}

function handleProgress(progress) {
  state.statuses.set(progress.id, progress);
  if (!state.queueActive) state.queueActive = true;
  ensureQueueItem(progress.id);
  renderQueueItem(progress.id);
  applyStatusToRow(progress.id);
  renderQueueSummary();
}

function handleDone(summary) {
  state.queueActive = false;
  stopEl.hidden = true;
  renderSelection();
  renderQueueSummary();

  const failed = summary?.failed || 0;
  const done = summary?.done || 0;
  const skipped = summary?.skipped || 0;
  const parts = [`${done} installed`];
  if (skipped) parts.push(`${skipped} already there`);
  if (failed) parts.push(`${failed} failed`);
  toast(`Finished — ${parts.join(', ')}.`);
}

async function stopDownloads() {
  stopEl.disabled = true;
  try {
    await api.cancelDownloads();
    toast('Stopping after the current files…');
  } finally {
    stopEl.disabled = false;
  }
}

/* ---------------- settings ---------------- */

function renderFolder() {
  songsDirEl.textContent = state.songsDir;
  songsDirEl.title = state.songsDir;
}

function showFolderError(message) {
  folderError.textContent = message;
  folderError.hidden = false;
}

function openFolderDialog() {
  folderInput.value = state.songsDir;
  folderError.hidden = true;
  folderDialog.showModal();
  folderInput.focus();
  folderInput.select();
}

async function browseFolder() {
  folderError.hidden = true;
  try {
    const folder = await api.chooseSongsDir();
    if (!folder) return;
    folderInput.value = folder;
    folderInput.focus();
  } catch (error) {
    showFolderError(
      error?.message || 'The folder picker could not open. Type the path above instead.'
    );
  }
}

async function saveFolder() {
  const value = folderInput.value.trim();
  if (!value) {
    showFolderError('Enter a folder path.');
    return;
  }

  try {
    const result = await api.setSongsDir(value);
    if (!result || result.error) {
      showFolderError(result?.error || 'Could not use that folder.');
      return;
    }
    state.songsDir = result.songsDir;
    renderFolder();
    folderDialog.close();
    toast('Songs folder updated.');
  } catch (error) {
    showFolderError(error?.message || 'Could not use that folder.');
  }
}

async function openFolder() {
  const error = await api.openSongsDir();
  if (error) toast(error);
}

/* ---------------- events ---------------- */

let searchTimer = null;

function bindEvents() {
  searchEl.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = searchEl.value.trim();
      load({ reset: true });
    }, 350);
  });

  sortEl.addEventListener('change', () => {
    const [sort, direction] = sortEl.value.split(':');
    state.sort = sort;
    state.sortDirection = direction;
    load({ reset: true });
  });

  selectPageEl.addEventListener('change', () => {
    setSelection(
      state.maps.map((map) => map.id),
      selectPageEl.checked
    );
  });

  selectAllEl.addEventListener('click', selectAllResults);
  clearSelectionEl.addEventListener('click', clearSelection);

  downloadEl.addEventListener('click', () => {
    if (state.selected.size === 0) return;
    const ids = [...state.selected];
    clearSelection();
    startDownloads(ids);
  });

  stopEl.addEventListener('click', stopDownloads);
  $('change-folder').addEventListener('click', openFolderDialog);
  $('browse-folder').addEventListener('click', browseFolder);
  $('cancel-folder').addEventListener('click', () => folderDialog.close());
  $('save-folder').addEventListener('click', saveFolder);
  folderInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveFolder();
    }
  });
  $('open-folder').addEventListener('click', openFolder);

  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && document.activeElement !== searchEl) {
      event.preventDefault();
      searchEl.focus();
    }
  });

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load();
    },
    { root: listEl, rootMargin: '400px' }
  );
  observer.observe(sentinelEl);

  api.onProgress(handleProgress);
  api.onDone(handleDone);
}

/* ---------------- boot ---------------- */

async function init() {
  bindEvents();
  renderSkeletons();
  try {
    const settings = await api.getSettings();
    state.songsDir = settings.songsDir;
    renderFolder();
  } catch {
    songsDirEl.textContent = 'Unavailable';
  }
  renderSelection();
  await load({ reset: true });
}

init();
