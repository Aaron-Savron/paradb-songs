'use strict';

const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const unzipper = require('unzipper');
const { USER_AGENT } = require('./sources/http');

// Three at a time keeps both sites happy and still saturates most connections.
const CONCURRENCY = 3;
const PROGRESS_INTERVAL_MS = 150;

function safeFolderName(name) {
  return String(name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 120);
}

async function exists(target) {
  try {
    await fs.promises.access(target);
    return true;
  } catch {
    return false;
  }
}

async function extractZip(zipPath, destination) {
  const archive = await unzipper.Open.file(zipPath);
  const root = path.resolve(destination);

  for (const entry of archive.files) {
    if (entry.path.startsWith('__MACOSX/')) continue;

    const target = path.resolve(root, entry.path);
    const relative = path.relative(root, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('The archive tried to write outside its folder');
    }

    if (entry.type === 'Directory') {
      await fs.promises.mkdir(target, { recursive: true });
    } else {
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await pipeline(entry.stream(), fs.createWriteStream(target));
    }
  }
}

async function move(source, destination) {
  try {
    await fs.promises.rename(source, destination);
  } catch {
    // rename can't cross drives (temp on C:, songs on a Quest or D:).
    await fs.promises.cp(source, destination, { recursive: true, force: true });
    await fs.promises.rm(source, { recursive: true, force: true });
  }
}

class DownloadQueue extends EventEmitter {
  constructor({ resolveUrl }) {
    super();
    this.resolveUrl = resolveUrl;
    this.running = false;
    this.controller = null;
    this.items = new Map();
    this.counts = { total: 0, done: 0, skipped: 0, failed: 0, cancelled: 0 };
    this.bytes = 0;
    this.startedAt = 0;
  }

  snapshot() {
    return { running: this.running, ...this.counts, ...this.overall() };
  }

  // Overall progress counts each song equally, so one 90 MB pack doesn't make
  // a batch of small songs look stuck.
  overall() {
    const total = this.counts.total || 0;
    if (total === 0) return { fraction: 0, speed: 0 };
    let partial = 0;
    for (const item of this.items.values()) {
      if (['done', 'skipped', 'error', 'cancelled'].includes(item.status)) partial += 1;
      else if (item.status === 'extracting') partial += 0.95;
      else if (item.total > 0) partial += (item.received / item.total) * 0.9;
    }
    const seconds = (Date.now() - this.startedAt) / 1000;
    return {
      fraction: Math.min(1, partial / total),
      speed: seconds > 0.5 ? this.bytes / seconds : 0,
    };
  }

  update(key, patch) {
    const item = { ...this.items.get(key), ...patch, key };
    this.items.set(key, item);
    this.emit('progress', item);
  }

  cancel() {
    if (this.running) this.controller?.abort();
    return this.snapshot();
  }

  start(songs, { songsDir, replace = false }) {
    if (this.running) return this.snapshot();

    const unique = new Map();
    for (const song of songs) {
      if (song?.key && !unique.has(song.key)) unique.set(song.key, song);
    }
    const tasks = [...unique.values()];
    if (tasks.length === 0 || !songsDir) return this.snapshot();

    this.running = true;
    this.controller = new AbortController();
    this.items.clear();
    this.counts = { total: tasks.length, done: 0, skipped: 0, failed: 0, cancelled: 0 };
    this.bytes = 0;
    this.startedAt = Date.now();

    for (const task of tasks) this.update(task.key, { status: 'queued', received: 0, total: 0 });

    this.run(tasks, { songsDir, replace, signal: this.controller.signal })
      .catch((error) => console.error('Download queue failed:', error))
      .finally(() => {
        this.running = false;
        this.emit('done', this.snapshot());
      });

    return this.snapshot();
  }

  async run(tasks, { songsDir, replace, signal }) {
    const tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'paradb-songs-'));

    try {
      await fs.promises.mkdir(songsDir, { recursive: true });
    } catch (error) {
      for (const task of tasks) {
        this.counts.failed += 1;
        this.update(task.key, { status: 'error', error: `Can't write to the Songs folder: ${error.message}` });
      }
      await fs.promises.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
      return;
    }

    let next = 0;
    const worker = async () => {
      while (next < tasks.length) {
        const task = tasks[next++];
        if (signal.aborted) {
          this.counts.cancelled += 1;
          this.update(task.key, { status: 'cancelled' });
          continue;
        }

        try {
          const { status, folder } = await this.fetchSong(task, { songsDir, tempRoot, replace, signal });
          this.counts[status === 'skipped' ? 'skipped' : 'done'] += 1;
          this.update(task.key, { status, folder });
        } catch (error) {
          if (signal.aborted) {
            this.counts.cancelled += 1;
            this.update(task.key, { status: 'cancelled' });
          } else {
            this.counts.failed += 1;
            this.update(task.key, { status: 'error', error: error.message || 'Download failed' });
          }
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tasks.length) }, worker));
    } finally {
      await fs.promises.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
    }
  }

  async fetchSong({ key, title }, { songsDir, tempRoot, replace, signal }) {
    const work = await fs.promises.mkdtemp(path.join(tempRoot, 'song-'));
    const zipPath = path.join(work, 'song.zip');
    const unpacked = path.join(work, 'unpacked');

    try {
      this.update(key, { status: 'downloading', received: 0, total: 0 });

      const response = await fetch(this.resolveUrl(key), {
        headers: { accept: 'application/zip', 'user-agent': USER_AGENT },
        redirect: 'follow',
        signal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`The server answered HTTP ${response.status}`);
      }

      const total = Number(response.headers.get('content-length')) || 0;
      let received = 0;
      let lastReport = 0;
      const meter = new Transform({
        transform: (chunk, _encoding, callback) => {
          received += chunk.length;
          this.bytes += chunk.length;
          const now = Date.now();
          if (now - lastReport > PROGRESS_INTERVAL_MS) {
            lastReport = now;
            this.update(key, { status: 'downloading', received, total });
          }
          callback(null, chunk);
        },
      });

      await pipeline(Readable.fromWeb(response.body), meter, fs.createWriteStream(zipPath));

      this.update(key, { status: 'extracting', received, total: total || received });
      await fs.promises.mkdir(unpacked);
      await extractZip(zipPath, unpacked);

      const entries = await fs.promises.readdir(unpacked, { withFileTypes: true });
      if (entries.length === 0) throw new Error('The download was an empty archive');

      // Most charts zip a single folder named after the song. Loose files get
      // wrapped in one, because Paradiddle only looks one folder deep.
      let folder;
      const dirs = entries.filter((entry) => entry.isDirectory());
      if (dirs.length === 1) {
        folder = dirs[0].name;
      } else {
        folder = safeFolderName(title) || safeFolderName(key.replace(':', '-'));
        const wrapper = path.join(work, 'wrapped', folder);
        await fs.promises.mkdir(path.dirname(wrapper), { recursive: true });
        await fs.promises.rename(unpacked, wrapper);
        await fs.promises.mkdir(unpacked);
        await fs.promises.rename(wrapper, path.join(unpacked, folder));
      }

      const destination = path.join(songsDir, folder);
      if (await exists(destination)) {
        if (!replace) return { status: 'skipped', folder };
        await fs.promises.rm(destination, { recursive: true, force: true });
      }

      await move(path.join(unpacked, folder), destination);
      return { status: 'done', folder };
    } finally {
      await fs.promises.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  }
}

module.exports = { DownloadQueue, safeFolderName };
