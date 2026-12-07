# ParaDB Songs

A small desktop app for [Paradiddle](https://paradiddleapp.com/) players who are tired of downloading maps one at a time.

It browses [ParaDB](https://paradb.net), the community map database for Paradiddle, and downloads whole batches of songs straight into your `Documents/Paradiddle/Songs` folder — already unzipped, already named the way the game expects.

![ParaDB Songs](build/icon.png)

## What it does

- Search the whole ParaDB catalog by song, artist or creator, sorted by downloads, newest, favorites or title.
- Tick individual songs, select everything on screen, or select **every** result for a search.
- Download in parallel (3 at a time) with per-song progress.
- Extracts each archive into a folder Paradiddle can load — no manual unzipping or moving.
- Skips songs you already have, or replaces them if you ask it to.
- Downloads into any folder, so a mounted Quest also works:
  `Quest/Internal Shared Storage/Paradiddle/Songs`.

## Install

Grab the installer for your platform from the [Releases](../../releases) page:

- **Windows** — `.exe` (NSIS installer)
- **macOS** — `.dmg` (unsigned; right-click → Open the first time)
- **Linux** — `.AppImage`

Or run it from source:

```bash
git clone https://github.com/Aaron-Savron/paradb-songs.git
cd paradb-songs
npm install
npm start
```

Requires Node.js 20+.

## Use

1. Check the **Songs folder** shown in the top right. On first launch it points at
   `Documents/Paradiddle/Songs`; use **Change** to paste a path or pick one — handy for a Quest
   mount or another drive.
2. Search for something, then tick songs.
3. Press **Download**.

Finished songs appear in the folder as `<Song Name>/<Song Name>_Expert.rlrr` plus the audio and album art, which is exactly what Paradiddle expects. If a song's folder already exists it is reported as **Already installed** unless "Replace songs that already exist" is enabled.

## How it works

ParaDB exposes the same public endpoints the website uses, and the app only calls those:

- `GET https://paradb.net/api/maps?query=…&offset=…&limit=…&sort=…` — search and pagination
- `GET https://paradb.net/api/maps/<id>/download` — redirects to the map's `.zip`
- `GET https://paradb.net/covers/<id>/<art>` — album art

Each zip contains a single top-level folder named after the song, so the app extracts it to a temp directory and moves that folder into the Songs directory. Existing folders are never touched unless you enable replacing.

Website requests are made from the Electron main process, so the renderer is locked down with a strict Content Security Policy and there is no Node access in the UI.

## Build installers

```bash
npm run dist
```

Output lands in `release/`. Pushing a `v*` tag runs the GitHub Actions workflow, which builds Windows, macOS and Linux installers and attaches them to a GitHub release.

## Notes

- This is an unofficial tool and is not affiliated with ParaDB or Paradiddle.
- Charts and audio belong to their respective authors and rights holders. Downloading a map through the app still counts as a download on ParaDB.
- Be considerate: the app only runs three downloads at once and uses ParaDB's normal public API.

## License

MIT
