'use strict';

const { getJson, htmlToText } = require('./http');

const BASE = 'https://paracommsdb.fencil.xyz';
const DIFFICULTIES = ['Easy', 'Medium', 'Hard', 'Expert'];

function toSong(chart) {
  return {
    key: `paracomms:${chart.id}`,
    source: 'paracomms',
    id: String(chart.id),
    title: String(chart.title ?? '').trim() || `Chart ${chart.id}`,
    artist: String(chart.artist ?? '').trim(),
    charter: chart.creator || chart.uploader || null,
    album: chart.album || null,
    year: chart.year || null,
    genres: Array.isArray(chart.genres) ? chart.genres.filter(Boolean) : [],
    difficulties: Array.isArray(chart.difficulties) ? chart.difficulties : [],
    length: Number.isFinite(chart.length_seconds) ? chart.length_seconds : null,
    downloads: chart.downloads ?? 0,
    favorites: null,
    rating: chart.votes > 0 ? chart.rating : null,
    size: chart.size_bytes ?? null,
    cover: chart.cover_url || null,
    thumb: chart.thumb_url || chart.cover_url || null,
    preview: chart.preview_url || null,
    page: chart.page_url || `${BASE}/chart/${chart.id}/`,
    added: chart.created || null,
    description: chart.description_html ? htmlToText(chart.description_html) : '',
  };
}

// The API pages by page number, the app by offset. Offsets always land on a
// page boundary because the app asks for the same page size every time.
async function list({ query = '', offset = 0, limit = 50, sort = 'newest', difficulty, signal } = {}) {
  const perPage = Math.min(100, Math.max(1, limit));
  const url = new URL(`${BASE}/api/charts/`);
  url.searchParams.set('page', String(Math.floor(offset / perPage) + 1));
  url.searchParams.set('per_page', String(perPage));
  if (query) url.searchParams.set('q', String(query).slice(0, 200));
  if (sort && sort !== 'newest') url.searchParams.set('sort', sort);
  if (DIFFICULTIES.includes(difficulty)) url.searchParams.set('difficulty', difficulty);

  const body = await getJson(url, { site: 'Paracomms', signal });
  return { songs: (body?.results || []).map(toSong), total: body?.count ?? 0 };
}

async function details(id, { signal } = {}) {
  const chart = await getJson(`${BASE}/api/charts/${encodeURIComponent(id)}/`, {
    site: 'Paracomms',
    signal,
  });
  return toSong(chart);
}

function downloadUrl(id) {
  return `${BASE}/api/charts/${encodeURIComponent(id)}/download/`;
}

module.exports = {
  id: 'paracomms',
  name: 'Paracomms',
  site: 'paracommsdb.fencil.xyz',
  pageSize: 50,
  maxPageSize: 100,
  sorts: [
    { id: 'newest', label: 'Newest' },
    { id: 'downloads', label: 'Most downloaded' },
    { id: 'updated', label: 'Recently updated' },
    { id: 'oldest', label: 'Oldest' },
  ],
  filters: [{ id: 'difficulty', label: 'Difficulty', options: DIFFICULTIES }],
  list,
  details,
  downloadUrl,
};
