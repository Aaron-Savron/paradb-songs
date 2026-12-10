'use strict';

const { getJson, SourceError } = require('./http');

const BASE = 'https://paradb.net';

const SORTS = {
  downloads: { sort: 'downloadCount', sortDirection: 'desc' },
  newest: { sort: 'submissionDate', sortDirection: 'desc' },
  favorites: { sort: 'favorites', sortDirection: 'desc' },
  title: { sort: 'title', sortDirection: 'asc' },
  artist: { sort: 'artist', sortDirection: 'asc' },
};

function coverUrl(map) {
  if (!map.albumArt) return null;
  const file = String(map.albumArt).split('/').map(encodeURIComponent).join('/');
  return `${BASE}/covers/${encodeURIComponent(map.id)}/${file}`;
}

const DIFFICULTY_ORDER = ['Easy', 'Medium', 'Hard', 'Expert'];

// ParaDB returns difficulties alphabetically; players read them easiest first.
function byDifficulty(a, b) {
  const ia = DIFFICULTY_ORDER.indexOf(a);
  const ib = DIFFICULTY_ORDER.indexOf(b);
  return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
}

function toSong(map) {
  const cover = coverUrl(map);
  const author = String(map.author ?? '').trim();
  const artist = String(map.artist ?? '').trim();
  return {
    key: `paradb:${map.id}`,
    source: 'paradb',
    id: String(map.id),
    title: String(map.title ?? '').trim() || String(map.id),
    artist,
    // ParaDB's "author" field is often just the artist repeated.
    charter: author && author !== artist ? author : null,
    album: null,
    year: null,
    genres: [],
    difficulties: (map.difficulties || [])
      .map((d) => d.difficultyName || (d.difficulty != null ? String(d.difficulty) : null))
      .filter(Boolean)
      .sort(byDifficulty),
    length: null,
    downloads: map.downloadCount ?? 0,
    favorites: map.favorites ?? 0,
    rating: null,
    size: null,
    cover,
    thumb: cover,
    preview: null,
    page: `${BASE}/map/${encodeURIComponent(map.id)}`,
    added: map.submissionDate || null,
    description: map.description ? String(map.description).trim() : '',
  };
}

async function list({ query = '', offset = 0, limit = 50, sort = 'downloads', signal } = {}) {
  const url = new URL(`${BASE}/api/maps`);
  const order = SORTS[sort] || SORTS.downloads;
  url.searchParams.set('query', String(query).slice(0, 200));
  url.searchParams.set('offset', String(Math.max(0, offset)));
  url.searchParams.set('limit', String(Math.min(100, Math.max(1, limit))));
  url.searchParams.set('sort', order.sort);
  url.searchParams.set('sortDirection', order.sortDirection);

  const body = await getJson(url, { site: 'ParaDB', signal });
  if (body?.success !== true) {
    throw new SourceError(body?.errorMessage || 'ParaDB sent back an unexpected response.');
  }
  return { songs: (body.maps || []).map(toSong), total: body.totalCount ?? 0 };
}

function downloadUrl(id) {
  return `${BASE}/api/maps/${encodeURIComponent(id)}/download`;
}

module.exports = {
  id: 'paradb',
  name: 'ParaDB',
  site: 'paradb.net',
  pageSize: 60,
  maxPageSize: 100,
  sorts: [
    { id: 'downloads', label: 'Most downloaded' },
    { id: 'newest', label: 'Newest' },
    { id: 'favorites', label: 'Most favorited' },
    { id: 'title', label: 'Title' },
    { id: 'artist', label: 'Artist' },
  ],
  filters: [],
  list,
  details: null,
  downloadUrl,
};
