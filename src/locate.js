'use strict';

// Finds the folder Paradiddle reads custom songs from.
//
// The game always uses "<Documents>/Paradiddle/Songs", but "Documents" is
// slippery: OneDrive can redirect it, people move it to another drive, and on
// Linux the game runs under Proton with its own fake Windows home. So collect
// every place it could be, and prefer the one the game has actually used.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const STEAM_APP_ID = '685240';
// Folders the game creates the first time it runs.
const GAME_FOLDERS = ['Songs', 'Mods', 'DrumLayouts', 'Recordings', 'AudioFiles', 'PDFs'];

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function readRegistry(key, value) {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/v', value], { windowsHide: true, timeout: 3000 }, (error, stdout) => {
      if (error) return resolve(null);
      const match = new RegExp(`${value}\\s+REG_\\w+\\s+(.+)`).exec(stdout);
      resolve(match ? match[1].trim() : null);
    });
  });
}

async function steamRoots() {
  const roots = [];
  if (process.platform === 'win32') {
    const fromRegistry = await readRegistry('HKCU\\Software\\Valve\\Steam', 'SteamPath');
    if (fromRegistry) roots.push(path.normalize(fromRegistry));
    roots.push('C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam');
  } else if (process.platform === 'linux') {
    const home = os.homedir();
    roots.push(
      path.join(home, '.steam', 'steam'),
      path.join(home, '.local', 'share', 'Steam'),
      path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam')
    );
  } else if (process.platform === 'darwin') {
    roots.push(path.join(os.homedir(), 'Library', 'Application Support', 'Steam'));
  }
  return [...new Set(roots)].filter(isDir);
}

// libraryfolders.vdf lists every drive Steam installs games on.
function steamLibraries(root) {
  const libraries = [root];
  try {
    const vdf = fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8');
    for (const match of vdf.matchAll(/"path"\s+"([^"]+)"/g)) {
      libraries.push(path.normalize(match[1].replace(/\\\\/g, '\\')));
    }
  } catch {
    // Older Steam installs only have the main library.
  }
  return libraries;
}

async function findSteamInstall() {
  const libraries = [];
  for (const root of await steamRoots()) libraries.push(...steamLibraries(root));
  const unique = [...new Set(libraries)].filter(isDir);

  let installDir = null;
  for (const library of unique) {
    if (fs.existsSync(path.join(library, 'steamapps', `appmanifest_${STEAM_APP_ID}.acf`))) {
      installDir = path.join(library, 'steamapps', 'common', 'Paradiddle');
      break;
    }
  }
  return { libraries: unique, installDir };
}

function documentsCandidates(documentsDir, libraries) {
  const home = os.homedir();
  const dirs = [documentsDir, path.join(home, 'Documents')];

  if (process.platform === 'win32') {
    for (const variable of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
      if (process.env[variable]) dirs.push(path.join(process.env[variable], 'Documents'));
    }
    dirs.push(path.join(home, 'OneDrive', 'Documents'));
  }

  if (process.platform === 'linux') {
    // Proton keeps a separate Windows home per game.
    for (const library of libraries) {
      dirs.push(
        path.join(library, 'steamapps', 'compatdata', STEAM_APP_ID, 'pfx', 'drive_c', 'users', 'steamuser', 'Documents')
      );
    }
  }

  const seen = new Set();
  return dirs
    .filter(Boolean)
    .map((dir) => path.join(path.normalize(dir), 'Paradiddle'))
    .filter((dir) => {
      const key = process.platform === 'win32' ? dir.toLowerCase() : dir;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function inspect(paradiddleDir) {
  const songsDir = path.join(paradiddleDir, 'Songs');
  if (!isDir(paradiddleDir)) return { songsDir, used: false, score: 0, songs: 0 };

  const markers = GAME_FOLDERS.filter((name) => isDir(path.join(paradiddleDir, name))).length;
  let songs = 0;
  try {
    songs = fs.readdirSync(songsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).length;
  } catch {
    // No Songs folder yet.
  }
  // Any game-made folder means the game ran here. Songs break ties, so a
  // folder full of charts beats an empty leftover.
  return { songsDir, used: markers > 0, score: markers * 1000 + songs, songs };
}

/**
 * Returns the best guess plus everything else that looked plausible, so the
 * folder dialog can offer them.
 */
async function locateParadiddle(documentsDir) {
  const steam = await findSteamInstall().catch(() => ({ libraries: [], installDir: null }));
  const candidates = documentsCandidates(documentsDir, steam.libraries).map(inspect);

  const used = candidates.filter((candidate) => candidate.used).sort((a, b) => b.score - a.score);
  const best = used[0] || candidates[0];

  return {
    songsDir: best.songsDir,
    found: used.length > 0,
    installDir: steam.installDir,
    candidates: used.map(({ songsDir, songs }) => ({ songsDir, songs })),
  };
}

module.exports = { locateParadiddle };
