import { $, el, compact, count, duration, bytes, date, plural, toast, difficultyMeter, cover } from './dom.js';
import { api, state, on, currentSource, isInstalled, isQueued, savePrefs } from './store.js';
import { togglePreview, adoptButton, stopPreview } from './player.js';
import { addToQueue, toggleQueued, confirmBox } from './queue.js';

const rowsBox = $('#results-rows');
const stateBox = $('#results-state');
const results = $('#results');
const sortSelect = $('#sort');
const resultCount = $('#result-count');
const addPage = $('#add-page');
const addAll = $('#add-all');
const hideInstalled = $('#hide-installed');
const moreNote = $('#results-more');

const SKELETON_ROWS = 9;

const view = {
  songs: [],
  byKey: new Map(),
  rows: new Map(),
  total: 0,
  loading: false,
  done: false,
  token: 0,
  bulk: false,
  open: null,
  openButton: null,
};

/* ---------- toolbar ---------- */

function renderSourceSwitch() {
  const box = $('#source-switch');
  box.replaceChildren(
    ...state.sources.map((source) =>
      el('button', {
        type: 'button',
        role: 'radio',
        class: 'switch-option',
        'aria-checked': String(source.id === state.source),
        title: source.site,
        text: source.name,
        onclick: () => setSource(source.id),
      })
    )
  );
}

function renderSort() {
  const source = currentSource();
  const selected = state.sorts[source.id] || source.sorts[0].id;
  sortSelect.replaceChildren(
    ...source.sorts.map((sort) => el('option', { value: sort.id, text: sort.label, selected: sort.id === selected }))
  );
}

function renderFilters() {
  const filter = currentSource().filters.find((f) => f.id === 'difficulty');
  const field = $('#difficulty-field');
  field.hidden = !filter;
  if (!filter) return;

  const select = $('#difficulty');
  select.replaceChildren(
    el('option', { value: '', text: 'Any difficulty' }),
    ...filter.options.map((name) => el('option', { value: name, text: name }))
  );
  select.value = state.filters.difficulty || '';
}

function setSource(id) {
  if (id === state.source || view.bulk) return;
  state.source = id;
  state.filters = {};
  savePrefs();
  renderSourceSwitch();
  renderSort();
  renderFilters();
  renderColumns();
  reload();
}

// ParaDB has no song lengths, so that column shows favorites there instead.
function showsLength() {
  return state.source !== 'paradb';
}

function renderColumns() {
  $('#col-extra').textContent = showsLength() ? 'Length' : 'Favorites';
}

function renderCount() {
  if (view.bulk) {
    resultCount.textContent = 'Collecting every result';
  } else if (view.loading && view.songs.length === 0) {
    resultCount.textContent = 'Loading';
  } else if (view.total === 0) {
    resultCount.textContent = 'Song';
  } else {
    resultCount.textContent = plural(view.total, 'song');
  }
}

function renderBulkButtons() {
  addAll.textContent = view.bulk ? 'Cancel' : view.total ? `Add all ${count(view.total)}` : 'Add all';
  addAll.disabled = state.running || (view.total === 0 && !view.bulk);
  addPage.disabled = state.running || view.bulk || view.songs.length === 0;
  addPage.title = `Queue the ${plural(view.songs.length, 'song')} loaded so far`;
}

/* ---------- rows ---------- */

function keyButton(song) {
  return el('button', {
    type: 'button',
    class: 'step',
    'aria-label': `Queue ${song.title}`,
    title: 'Add to queue',
    onclick: (event) => {
      event.stopPropagation();
      queueFromRow(song);
    },
  });
}

function queueFromRow(song) {
  if (isInstalled(song)) toast(`You already have "${song.title}".`);
  else toggleQueued(song);
}

function buildRow(song) {
  const row = el('div', {
    class: 'row',
    role: 'listitem',
    tabindex: '0',
    dataset: { key: song.key },
  });

  const art = cover(song.thumb, { playable: Boolean(song.preview) });
  if (song.preview) {
    const play = el('button', {
      type: 'button',
      class: 'play',
      'aria-label': 'Play preview',
      title: 'Play preview',
      onclick: (event) => {
        event.stopPropagation();
        togglePreview(song, play);
      },
    });
    art.append(play);
    adoptButton(song.key, play);
  }

  const name = el(
    'span',
    { class: 'song' },
    el('span', { class: 'song-title', text: song.title }),
    el('span', { class: 'song-artist', text: song.artist || 'Unknown artist' })
  );

  row.append(
    art,
    name,
    el('span', { class: 'cell-charter', text: song.charter || '' }),
    el('span', { class: 'cell-diff' }, difficultyMeter(song.difficulties)),
    el('span', {
      class: 'cell-num cell-len',
      text: showsLength() ? duration(song.length) : song.favorites ? compact(song.favorites) : '',
    }),
    el('span', { class: 'cell-num cell-dl', title: `${count(song.downloads)} downloads`, text: compact(song.downloads) }),
    el('span', { class: 'cell-key' }, keyButton(song), el('span', { class: 'installed-mark', text: 'Installed' }))
  );

  row.addEventListener('click', () => toggleDetails(song));
  let hoverTimer = 0;
  row.addEventListener('pointerenter', () => {
    hoverTimer = setTimeout(() => fetchDescription(song), 180);
  });
  row.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
  row.addEventListener('keydown', (event) => {
    if (event.target !== row) return;
    if (event.key === ' ') {
      event.preventDefault();
      queueFromRow(song);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      toggleDetails(song);
    }
  });

  view.rows.set(song.key, row);
  syncRow(song);
  return row;
}

export function syncRow(song) {
  const row = view.rows.get(song.key);
  if (!row) return;
  const installed = isInstalled(song);
  const queued = isQueued(song.key);
  row.classList.toggle('is-installed', installed);
  row.classList.toggle('is-queued', queued);
  row.hidden = installed && state.hideInstalled;
  const step = row.querySelector('.step');
  step.setAttribute('aria-pressed', String(queued));
  step.title = queued ? 'Remove from queue' : 'Add to queue';
  step.hidden = installed;
}

function syncAllRows() {
  for (const song of view.songs) syncRow(song);
  refreshOpenDetails();
  maybeEmpty();
}

// A song can become installed (or get deleted) while its panel is open.
function refreshOpenDetails() {
  const song = view.open && view.byKey.get(view.open);
  const panel = view.rows.get(view.open)?.nextElementSibling;
  if (!song || !panel?.classList.contains('details')) return;
  const fresh = renderDetails(song);
  fresh.classList.add('is-open');
  panel.replaceWith(fresh);
}

/* ---------- details ---------- */

const detailRequests = new Map();

// Paracomms only sends the charter's notes on the per-chart endpoint. Start
// that request on hover so the panel usually has it by the time it opens.
function fetchDescription(song) {
  if (song.source !== 'paracomms' || song.description) return Promise.resolve(song.description);
  if (!detailRequests.has(song.key)) {
    detailRequests.set(
      song.key,
      api
        .details(song.key)
        .then((full) => (song.description = full?.description || ''))
        .catch(() => {
          detailRequests.delete(song.key);
          return '';
        })
    );
  }
  return detailRequests.get(song.key);
}

function closeDetails() {
  if (!view.open) return;
  const row = view.rows.get(view.open);
  row?.classList.remove('is-open');
  const panel = row?.nextElementSibling;
  if (panel?.classList.contains('details')) closePanel(panel);
  view.open = null;
  view.openButton = null;
  return row;
}

function closePanel(panel) {
  panel.classList.remove('is-open');
  panel.addEventListener('transitionend', () => panel.remove(), { once: true });
  // Reduced motion means no transition, so no transitionend either.
  setTimeout(() => panel.remove(), 260);
}

function toggleDetails(song) {
  const row = view.rows.get(song.key);
  if (!row) return;

  const wasOpen = view.open === song.key;
  closeDetails();
  if (wasOpen) return;

  view.open = song.key;
  row.classList.add('is-open');
  const panel = renderDetails(song);
  row.after(panel);

  // Next frame, so the browser sees the collapsed state before animating.
  requestAnimationFrame(() => {
    panel.classList.add('is-open');
    setTimeout(() => panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 200);
  });
}

function descriptionBlock(text) {
  const body = el('p', { class: 'details-text', text });
  const block = el('div', { class: 'details-notes' }, body);
  requestAnimationFrame(() => {
    if (body.scrollHeight <= body.clientHeight + 2) return;
    const more = el('button', {
      type: 'button',
      class: 'text-button',
      text: 'Show more',
      onclick: (event) => {
        event.stopPropagation();
        const expanded = block.classList.toggle('is-expanded');
        more.textContent = expanded ? 'Show less' : 'Show more';
      },
    });
    block.append(more);
  });
  return block;
}

function renderDetails(song) {
  const facts = [
    ['Album', song.album],
    ['Year', song.year],
    ['Genre', song.genres.join(', ')],
    ['Charted by', song.charter],
    ['Difficulties', song.difficulties.join(', ')],
    ['Length', duration(song.length)],
    ['Size', bytes(song.size)],
    ['Rating', song.rating != null ? `${song.rating.toFixed(1)} / 5` : ''],
    ['Favorites', song.favorites ? count(song.favorites) : ''],
    ['Uploaded', date(song.added)],
  ].filter(([, value]) => value !== '' && value != null);

  const installed = isInstalled(song);
  const queueButton = el('button', {
    type: 'button',
    class: 'button button-primary',
    text: isQueued(song.key) ? 'Remove from queue' : 'Add to queue',
    onclick: () => toggleQueued(song),
  });
  view.openButton = installed ? null : queueButton;

  // The row thumbnail is already cached, so show it at once and let the
  // full-size cover fade in over it.
  const art = cover(song.thumb, { size: 'large' });
  if (song.cover && song.cover !== song.thumb) {
    const big = el('img', { src: song.cover, alt: '', decoding: 'async', draggable: 'false', class: 'cover-full' });
    big.addEventListener('load', () => big.classList.add('is-loaded'), { once: true });
    big.addEventListener('error', () => big.remove(), { once: true });
    art.append(big);
  }

  const notes = el('div', { class: 'details-notes-slot' });
  if (song.description) {
    notes.append(descriptionBlock(song.description));
  } else if (song.source === 'paracomms') {
    fetchDescription(song).then((text) => {
      if (text && notes.isConnected) {
        notes.append(descriptionBlock(text));
        notes.classList.add('is-filled');
      }
    });
  }

  return el(
    'div',
    { class: 'details', onclick: (event) => event.stopPropagation() },
    el(
      'div',
      { class: 'details-inner' },
      el(
        'div',
        { class: 'details-card' },
        art,
        el(
          'div',
          { class: 'details-body' },
          el(
            'div',
            { class: 'details-head' },
            el(
              'div',
              { class: 'details-name' },
              el('h3', { text: song.title }),
              el('p', { class: 'details-artist', text: song.artist || 'Unknown artist' })
            ),
            el(
              'div',
              { class: 'details-actions' },
              el('button', {
                type: 'button',
                class: 'button',
                text: `Open on ${song.source === 'paradb' ? 'ParaDB' : 'Paracomms'}`,
                onclick: () => api.openPage(song.page),
              }),
              installed ? el('span', { class: 'installed-mark', text: 'Already installed' }) : queueButton
            )
          ),
          el(
            'dl',
            { class: 'facts' },
            facts.map(([label, value]) =>
              el(
                'div',
                { class: String(value).length > 16 ? 'fact fact-wide' : 'fact' },
                el('dt', { text: label }),
                el('dd', { text: String(value), title: String(value) })
              )
            )
          ),
          notes
        )
      )
    )
  );
}

/* ---------- loading ---------- */

function showState(title, body, retry) {
  stateBox.hidden = false;
  stateBox.replaceChildren(
    ...[
      el('p', { class: 'list-state-title', text: title }),
      body && el('p', { text: body }),
      retry && el('button', { type: 'button', class: 'button', text: 'Try again', onclick: reload }),
    ].filter(Boolean)
  );
}

function maybeEmpty() {
  if (view.loading) return;
  const visible = view.songs.some((song) => !(state.hideInstalled && isInstalled(song)));
  if (view.songs.length === 0) {
    showState(
      state.query ? `No songs match "${state.query}".` : 'This source has no songs right now.',
      state.query ? 'Check the spelling, or try just the artist.' : null,
      false
    );
  } else if (!visible && view.done) {
    showState('You already have every song here.', 'Turn off "Hide installed" to see them.', false);
  } else {
    stateBox.hidden = true;
  }
}

function skeletonRow() {
  return el(
    'div',
    { class: 'row skeleton', 'aria-hidden': 'true' },
    el('span', { class: 'cover' }),
    el('span', { class: 'song' }, el('span', { class: 'bone bone-title' }), el('span', { class: 'bone bone-artist' })),
    el('span', { class: 'bone bone-cell cell-charter' })
  );
}

function renderMore() {
  const loadingMore = view.loading && view.songs.length > 0;
  const reachedEnd = view.done && !view.loading && view.songs.length > 25;
  moreNote.hidden = !loadingMore && !reachedEnd;
  moreNote.classList.toggle('is-loading', loadingMore);
  moreNote.textContent = loadingMore ? 'Loading more' : reachedEnd ? `That's all ${count(view.songs.length)}.` : '';
}

export async function reload() {
  view.token += 1;
  view.songs = [];
  view.byKey.clear();
  view.openButton = null;
  view.rows.clear();
  view.total = 0;
  view.done = false;
  view.open = null;
  view.loading = false;
  rowsBox.replaceChildren();
  results.scrollTop = 0;
  stopPreview();
  await loadMore();
}

async function loadMore() {
  if (view.loading || view.done) return;
  const token = view.token;
  view.loading = true;
  if (view.songs.length === 0) {
    stateBox.hidden = true;
    stateBox.replaceChildren();
    rowsBox.replaceChildren(...Array.from({ length: SKELETON_ROWS }, skeletonRow));
  }
  renderCount();
  renderMore();

  try {
    const page = await api.search({
      source: state.source,
      query: state.query,
      sort: state.sorts[state.source],
      difficulty: state.filters.difficulty || undefined,
      offset: view.songs.length,
    });
    if (token !== view.token) return;

    const fresh = page.songs.filter((song) => !view.byKey.has(song.key));
    if (view.songs.length === 0) rowsBox.replaceChildren();
    for (const song of fresh) view.byKey.set(song.key, song);
    view.songs.push(...fresh);
    view.total = page.total;
    view.done = page.songs.length === 0 || view.songs.length >= page.total;
    rowsBox.append(...fresh.map(buildRow));
  } catch (error) {
    if (token !== view.token) return;
    view.done = true;
    if (view.songs.length === 0) {
      rowsBox.replaceChildren();
      showState(`Couldn't load songs from ${currentSource().name}.`, cleanError(error), true);
    } else {
      toast(cleanError(error), { tone: 'error' });
    }
  } finally {
    if (token === view.token) {
      view.loading = false;
      renderCount();
      renderMore();
      renderBulkButtons();
      if (stateBox.querySelector('.button') == null) maybeEmpty();
      fillViewport();
    }
  }
}

// With "Hide installed" on, a page can come back with nothing visible.
// Keep pulling until the list overflows or the source runs out.
function fillViewport() {
  requestAnimationFrame(() => {
    if (!view.done && !view.loading && results.scrollHeight <= results.clientHeight + 200) loadMore();
  });
}

export function cleanError(error) {
  return String(error?.message || error || 'Something went wrong.').replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
}

/* ---------- bulk add ---------- */

function addVisiblePage() {
  const songs = view.songs.filter((song) => !isInstalled(song) && !isQueued(song.key));
  if (songs.length === 0) {
    toast('Everything loaded here is already queued or installed.');
    return;
  }
  addToQueue(songs);
  toast(`Added ${plural(songs.length, 'song')} to the queue.`);
}

async function addEveryResult() {
  if (view.bulk) {
    view.bulk = false;
    api.cancelSearchAll();
    renderBulkButtons();
    return;
  }

  if (view.total > 200) {
    const ok = await confirmBox(
      `Add all ${count(view.total)} songs?`,
      `That's every song${state.query ? ` matching "${state.query}"` : ` on ${currentSource().name}`}. Songs you already have are left out.`,
      'Add them'
    );
    if (!ok) return;
  }

  view.bulk = true;
  renderBulkButtons();
  renderCount();

  try {
    const result = await api.searchAll({
      source: state.source,
      query: state.query,
      sort: state.sorts[state.source],
      difficulty: state.filters.difficulty || undefined,
    });
    if (!view.bulk) return;
    const songs = result.songs.filter((song) => !isInstalled(song) && !isQueued(song.key));
    addToQueue(songs);
    const note = result.truncated ? ` (stopped at the first ${count(result.songs.length)})` : '';
    toast(songs.length ? `Added ${plural(songs.length, 'song')} to the queue${note}.` : 'You already have all of them.');
  } catch (error) {
    if (view.bulk) toast(cleanError(error), { tone: 'error' });
  } finally {
    view.bulk = false;
    renderCount();
    renderBulkButtons();
  }
}

/* ---------- wiring ---------- */

let searchTimer = 0;

export function setQuery(text) {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const next = text.trim();
    if (next === state.query) return;
    state.query = next;
    reload();
  }, 280);
}

export function focusFirstRow() {
  const first = [...rowsBox.children].find((node) => node.classList.contains('row') && !node.hidden);
  first?.focus();
}

export function initBrowse() {
  renderSourceSwitch();
  renderSort();
  renderFilters();
  renderColumns();
  hideInstalled.checked = state.hideInstalled;

  sortSelect.addEventListener('change', () => {
    state.sorts = { ...state.sorts, [state.source]: sortSelect.value };
    savePrefs();
    reload();
  });

  $('#difficulty').addEventListener('change', (event) => {
    state.filters.difficulty = event.target.value;
    reload();
  });

  hideInstalled.addEventListener('change', () => {
    state.hideInstalled = hideInstalled.checked;
    savePrefs();
    syncAllRows();
    fillViewport();
  });

  addPage.addEventListener('click', addVisiblePage);
  addAll.addEventListener('click', addEveryResult);

  results.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && view.open) {
      closeDetails()?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (event.target.closest('.details')) return;
    const rows = [...rowsBox.querySelectorAll('.row:not([hidden])')];
    const index = rows.indexOf(document.activeElement);
    const next = rows[index + (event.key === 'ArrowDown' ? 1 : -1)] || (index === -1 ? rows[0] : null);
    if (next) {
      event.preventDefault();
      next.focus();
    }
  });

  new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMore(), {
    root: results,
    rootMargin: '400px',
  }).observe($('#sentinel'));

  on('queue-changed', (keys) => {
    for (const key of keys) {
      const song = view.byKey.get(key);
      if (song) syncRow(song);
    }
    if (view.openButton && view.open) {
      view.openButton.textContent = isQueued(view.open) ? 'Remove from queue' : 'Add to queue';
    }
    renderBulkButtons();
  });
  on('installed-changed', syncAllRows);
  on('running-changed', renderBulkButtons);

  return reload();
}
