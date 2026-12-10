'use strict';

const paradb = require('./paradb');
const paracomms = require('./paracomms');

const sources = new Map([paradb, paracomms].map((source) => [source.id, source]));

// Anything that walks every page stops here, so a stray click on a huge
// search can't queue the whole internet.
const MAX_BULK = 5000;

function getSource(id) {
  const source = sources.get(id);
  if (!source) throw new Error(`Unknown song source "${id}"`);
  return source;
}

function describeSources() {
  return [...sources.values()].map(({ id, name, site, sorts, filters }) => ({
    id,
    name,
    site,
    sorts,
    filters,
  }));
}

function splitKey(key) {
  const text = String(key || '');
  const colon = text.indexOf(':');
  if (colon <= 0) throw new Error(`Bad song key "${text}"`);
  return { source: getSource(text.slice(0, colon)), id: text.slice(colon + 1) };
}

async function search(args = {}) {
  const source = getSource(args.source);
  const limit = source.pageSize;
  return source.list({ ...args, limit });
}

async function searchAll(args = {}, signal) {
  const source = getSource(args.source);
  const limit = source.maxPageSize;
  const songs = [];
  let total = 0;

  for (let offset = 0; offset < MAX_BULK; offset += limit) {
    const page = await source.list({ ...args, offset, limit, signal });
    total = page.total;
    songs.push(...page.songs);
    if (page.songs.length < limit || songs.length >= total) break;
  }

  return { songs: songs.slice(0, MAX_BULK), total, truncated: total > songs.length };
}

async function details(key) {
  const { source, id } = splitKey(key);
  return source.details ? source.details(id) : null;
}

function downloadUrl(key) {
  const { source, id } = splitKey(key);
  return source.downloadUrl(id);
}

module.exports = { describeSources, search, searchAll, details, downloadUrl, splitKey };
