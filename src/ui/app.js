import { $ } from './dom.js';
import { api, state } from './store.js';
import { initBrowse, setQuery, focusFirstRow } from './browse.js';
import { initQueue } from './queue.js';
import { initInstalled, setInstalledFilter } from './installed.js';
import { stopPreview } from './player.js';

const search = $('#search');
const queries = { browse: '', installed: '' };

function setView(name) {
  if (name === state.view) return;
  queries[state.view] = search.value;
  state.view = name;

  for (const tab of document.querySelectorAll('.view-tab')) {
    if (tab.dataset.view === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  $('#browse').hidden = name !== 'browse';
  $('#installed').hidden = name !== 'installed';

  search.value = queries[name];
  renderSearchClear();
  search.placeholder = name === 'browse' ? 'Search songs, artists or charters' : 'Filter installed songs';
  if (name !== 'browse') stopPreview();
}

function renderSearchClear() {
  const has = search.value !== '';
  $('#search-clear').hidden = !has;
  $('#search-hint').hidden = has;
}

function onSearchInput() {
  renderSearchClear();
  if (state.view === 'browse') setQuery(search.value);
  else setInstalledFilter(search.value);
}

function bindGlobalKeys() {
  document.addEventListener('keydown', (event) => {
    const typing = event.target.closest('input, select, textarea, dialog');
    if (event.key === '/' && !typing) {
      event.preventDefault();
      search.focus();
      search.select();
    } else if (event.ctrlKey && (event.key === '1' || event.key === '2')) {
      event.preventDefault();
      setView(event.key === '1' ? 'browse' : 'installed');
    }
  });

  $('#search-clear').addEventListener('click', () => {
    search.value = '';
    onSearchInput();
    search.focus();
  });

  // Clicking the dimmed area around a dialog closes it, like pressing Esc.
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('mousedown', (event) => {
      if (event.target === dialog) dialog.close('cancel');
    });
  }

  search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && search.value) {
      event.preventDefault();
      search.value = '';
      onSearchInput();
    } else if (event.key === 'ArrowDown' && state.view === 'browse') {
      event.preventDefault();
      focusFirstRow();
    }
  });
}

async function boot() {
  const app = await api.getState();
  Object.assign(state, {
    sources: app.sources,
    songsDir: app.songsDir,
    source: app.prefs.source,
    sorts: app.prefs.sorts || {},
    hideInstalled: app.prefs.hideInstalled,
    replace: app.prefs.replace,
    queue: app.prefs.queue || [],
  });

  for (const tab of document.querySelectorAll('.view-tab')) {
    tab.addEventListener('click', () => setView(tab.dataset.view));
  }
  search.addEventListener('input', onSearchInput);
  bindGlobalKeys();

  initQueue({ folder: app.folder, downloads: app.downloads });
  await initInstalled();
  await initBrowse();
}

boot();
