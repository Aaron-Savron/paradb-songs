'use strict';

const BASE_URL = 'https://paradb.net';
const PAGE_LIMIT = 60;
const MAX_BULK_MAPS = 5000;

class ParaDbError extends Error {}

function absoluteCoverUrl(map) {
  if (!map.albumArt) return null;
  const file = String(map.albumArt)
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return `${BASE_URL}/covers/${encodeURIComponent(map.id)}/${file}`;
}

function normalizeMap(map) {
  return {
    id: map.id,
    title: map.title,
    artist: map.artist,
    author: map.author || null,
    uploader: map.uploader || null,
    description: map.description || null,
    complexity: map.complexity ?? null,
    downloadCount: map.downloadCount ?? 0,
    favorites: map.favorites ?? 0,
    submissionDate: map.submissionDate,
    albumArt: absoluteCoverUrl(map),
    difficulties: (map.difficulties || [])
      .map((d) => d.difficultyName || (d.difficulty != null ? String(d.difficulty) : null))
      .filter(Boolean),
  };
}

async function requestMaps({ query = '', offset = 0, limit = PAGE_LIMIT, sort, sortDirection } = {}) {
  const url = new URL(`${BASE_URL}/api/maps`);
  url.searchParams.set('query', String(query).slice(0, 200));
  url.searchParams.set('offset', String(Math.max(0, offset)));
  url.searchParams.set('limit', String(Math.min(100, Math.max(1, limit))));
  if (sort) url.searchParams.set('sort', sort);
  if (sortDirection) url.searchParams.set('sortDirection', sortDirection);

  let response;
  try {
    response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    throw new ParaDbError(`Could not reach ParaDB: ${error.message}`);
  }

  if (!response.ok) {
    throw new ParaDbError(`ParaDB answered HTTP ${response.status}. Try again in a moment.`);
  }

  const body = await response.json();
  if (!body || body.success !== true) {
    throw new ParaDbError(body?.errorMessage || 'ParaDB returned an unexpected response.');
  }

  return {
    maps: (body.maps || []).map(normalizeMap),
    totalCount: body.totalCount ?? 0,
    offset,
    limit,
  };
}

async function searchMaps(args) {
  const offset = Number.isFinite(args.offset) ? args.offset : 0;
  const limit = Number.isFinite(args.limit) ? args.limit : PAGE_LIMIT;
  const result = await requestMaps({ ...args, offset, limit });
  return { ...result, page: Math.floor(offset / Math.max(1, limit)) };
}

/**
 * Walks every page of the current query so "select all" can cover the whole result set.
 * ParaDB caps total result counts; 5000 maps is a safety ceiling for accidental clicks.
 */
async function fetchAllMatching({ query = '', sort, sortDirection } = {}) {
  const collected = [];
  let offset = 0;
  let totalCount = 0;

  while (offset < MAX_BULK_MAPS) {
    const batch = await requestMaps({
      query,
      sort,
      sortDirection,
      offset,
      limit: 100,
    });
    totalCount = batch.totalCount;
    for (const map of batch.maps) {
      collected.push({ id: map.id, title: map.title });
    }
    offset += batch.maps.length;
    if (batch.maps.length === 0) break;
    if (offset >= batch.totalCount) break;
  }

  return { maps: collected, totalCount, truncated: totalCount > collected.length };
}

module.exports = { ParaDbError, searchMaps, fetchAllMatching, BASE_URL, PAGE_LIMIT };
