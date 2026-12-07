'use strict';

const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const unzipper = require('unzipper');

const DOWNLOAD_URL = 'https://paradb.net/api/maps';
const CONCURRENCY = 3;
const USER_AGENT = 'paradb-songs/1.0 (+https://github.com/Aaron-Savron/paradb-songs)';

function sanitizeFolderName(name) {
  return String(name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 120);
}

async function extractZip(zipPath, destination) {
  const archive = await unzipper.Open.file(zipPath);
  const root = path.resolve(destination);

  for (const entry of archive.files) {
    if (entry.path.startsWith('__MACOSX/')) continue;
    const target = path.resolve(root, entry.path);
    const relative = path.relative(root, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('The map archive contains an unsafe path');
    }

    if (entry.type === 'Directory') {
      await fs.promises.mkdir(target, { recursive: true });
      continue;
    }

    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await pipeline(entry.stream(), fs.createWriteStream(target));
  }
}

async function pathExists(target) {
  try {
    await fs.promises.access(target);
    return true;
  } catch {
    return false;
  }
}

async function moveInto(source, destination) {
  try {
    await fs.promises.rename(source, destination);
  } catch {
    // Different volume (or a locked file): copy and remove instead.
    await fs.promises.cp(source, destination, { recursive: true, force: true });
    await fs.promises.rm(source, { recursive: true, force: true });
  }
}

class DownloadQueue extends EventEmitter {
  constructor() {
    super();
    this.active = false;
    this.cancelled = false;
    this.controller = null;
    this.stats = this.emptyStats();
  }

  emptyStats() {
    return { total: 0, done: 0, skipped: 0, failed: 0, cancelled: 0 };
  }

  snapshot() {
    return {
      active: this.active,
      cancelled: this.cancelled,
      ...this.stats,
    };
  }

  cancel() {
    if (!this.active) return this.snapshot();
    this.cancelled = true;
    this.controller?.abort();
    return this.snapshot();
  }

  start(maps, { songsDir, overwrite = false } = {}) {
    if (this.active) return this.snapshot();

    const seen = new Set();
    const tasks = [];
    for (const map of maps || []) {
      const id = String(map?.id || '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      tasks.push({ id, title: String(map.title || id) });
    }
    if (tasks.length === 0 || !songsDir) return this.snapshot();

    this.active = true;
    this.cancelled = false;
    this.controller = new AbortController();
    this.stats = { ...this.emptyStats(), total: tasks.length };

    for (const task of tasks) {
      this.emit('progress', { id: task.id, status: 'queued', received: 0, total: 0 });
    }

    this.run(tasks, songsDir, overwrite, this.controller.signal).catch((error) => {
      console.error('Download queue crashed:', error);
      this.active = false;
      this.emit('done', this.snapshot());
    });

    return this.snapshot();
  }

  async run(tasks, songsDir, overwrite, signal) {
    const tmpRoot = path.join(os.tmpdir(), 'paradb-songs');
    await fs.promises.mkdir(tmpRoot, { recursive: true });
    await fs.promises.mkdir(songsDir, { recursive: true });

    let cursor = 0;
    const worker = async () => {
      while (true) {
        const index = cursor++;
        if (index >= tasks.length) return;
        const task = tasks[index];

        if (signal.aborted) {
          this.stats.cancelled++;
          this.emit('progress', { id: task.id, status: 'cancelled', received: 0, total: 0 });
          continue;
        }

        try {
          const result = await this.downloadOne(task, {
            songsDir,
            tmpRoot,
            overwrite,
            signal,
          });
          if (result.status === 'skipped') {
            this.stats.skipped++;
          } else {
            this.stats.done++;
          }
          this.emit('progress', {
            id: task.id,
            status: result.status,
            folder: result.folder,
            received: 1,
            total: 1,
          });
        } catch (error) {
          if (signal.aborted) {
            this.stats.cancelled++;
            this.emit('progress', { id: task.id, status: 'cancelled', received: 0, total: 0 });
          } else {
            this.stats.failed++;
            this.emit('progress', {
              id: task.id,
              status: 'error',
              received: 0,
              total: 0,
              error: error?.message || 'Download failed',
            });
          }
        }
      }
    };

    try {
      const workers = Array.from(
        { length: Math.min(CONCURRENCY, tasks.length) },
        () => worker()
      );
      await Promise.all(workers);
    } finally {
      this.active = false;
      const summary = this.snapshot();
      this.emit('done', summary);
      // Leave no half-written temp files behind.
      fs.promises.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
    }
  }

  async downloadOne({ id, title }, { songsDir, tmpRoot, overwrite, signal }) {
    const zipPath = path.join(tmpRoot, `${sanitizeFolderName(id)}.zip`);
    const extractDir = await fs.promises.mkdtemp(path.join(tmpRoot, 'extract-'));

    try {
      this.emit('progress', { id, status: 'downloading', received: 0, total: 0 });

      const response = await fetch(`${DOWNLOAD_URL}/${encodeURIComponent(id)}/download`, {
        headers: { accept: 'application/zip', 'user-agent': USER_AGENT },
        redirect: 'follow',
        signal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`Download failed (HTTP ${response.status})`);
      }

      const total = Number(response.headers.get('content-length')) || 0;
      let received = 0;
      let lastEmit = 0;
      const queue = this;
      const counter = new Transform({
        transform(chunk, _encoding, callback) {
          received += chunk.length;
          const now = Date.now();
          if (now - lastEmit > 200) {
            lastEmit = now;
            queue.emit('progress', { id, status: 'downloading', received, total });
          }
          callback(null, chunk);
        },
      });

      await pipeline(Readable.fromWeb(response.body), counter, fs.createWriteStream(zipPath));

      this.emit('progress', { id, status: 'extracting', received, total: total || received });
      await extractZip(zipPath, extractDir);

      const entries = await fs.promises.readdir(extractDir, { withFileTypes: true });
      if (entries.length === 0) {
        throw new Error('The map archive was empty');
      }

      const directories = entries.filter((entry) => entry.isDirectory());
      let folderName;
      if (directories.length === 1) {
        folderName = directories[0].name;
      } else {
        // Flat archive: Paradiddle still needs a folder named after the map.
        folderName = sanitizeFolderName(title) || sanitizeFolderName(id);
        if (!folderName) throw new Error('Could not work out a song folder name');
        const wrapped = path.join(extractDir, folderName);
        await fs.promises.mkdir(wrapped, { recursive: true });
        for (const entry of entries) {
          await fs.promises.rename(path.join(extractDir, entry.name), path.join(wrapped, entry.name));
        }
      }

      const destination = path.join(songsDir, folderName);
      const exists = await pathExists(destination);
      if (exists && !overwrite) {
        return { status: 'skipped', folder: folderName };
      }
      if (exists) {
        await fs.promises.rm(destination, { recursive: true, force: true });
      }

      await moveInto(path.join(extractDir, folderName), destination);
      return { status: 'done', folder: folderName };
    } finally {
      await fs.promises.rm(zipPath, { force: true }).catch(() => {});
      await fs.promises.rm(extractDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

module.exports = { DownloadQueue, sanitizeFolderName };
