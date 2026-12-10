'use strict';

const { version } = require('../../package.json');

const USER_AGENT = `paradb-songs/${version} (+https://github.com/Aaron-Savron/paradb-songs)`;

class SourceError extends Error {}

function withTimeout(signal, ms) {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function getJson(url, { site, signal, timeout = 20000 } = {}) {
  let response;
  try {
    response = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': USER_AGENT },
      signal: withTimeout(signal, timeout),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SourceError(`Couldn't reach ${site}. Check your connection and try again.`);
  }

  if (!response.ok) {
    throw new SourceError(`${site} returned HTTP ${response.status}. Try again in a minute.`);
  }

  try {
    return await response.json();
  } catch {
    throw new SourceError(`${site} sent back something that isn't JSON.`);
  }
}

// Chart descriptions arrive as HTML tables written for the website. The app
// only ever shows plain text, so flatten it here instead of trusting markup.
function htmlToText(html) {
  if (!html) return '';
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
  return String(html)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#?\w+);/g, (match, name) => {
      if (entities[name]) return entities[name];
      if (name.startsWith('#')) {
        const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return match;
    })
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line, i, lines) => line || (i > 0 && lines[i - 1]))
    .join('\n')
    .trim();
}

module.exports = { getJson, htmlToText, SourceError, USER_AGENT };
