# ParaDB Songs

A desktop app for finding and installing custom songs for [Paradiddle](https://paradiddleapp.com/).

Browse two community chart databases, [ParaDB](https://paradb.net) and
[Paracomms](https://paracommsdb.fencil.xyz), queue as many songs as you like, and download them
straight into your `Documents/Paradiddle/Songs` folder, already unzipped and named the way the game
expects.

![ParaDB Songs](build/icon.png)

## Features

- **Two sources.** Switch between ParaDB and Paracomms. Search by song, artist or charter, and sort
  by downloads, date, favorites, title or artist (whatever each site supports).
- **Previews.** Hover a Paracomms cover and press play to hear the song before downloading it.
- **Song details.** Click a song to see its album, year, genre, charter, length, size, rating and
  the charter's notes.
- **Difficulty at a glance.** Each song shows four small segments for Easy, Medium, Hard and Expert.
  Paracomms can also be filtered to one difficulty.
- **Knows what you have.** Songs already in your folder are marked as installed, and
  "Hide installed" filters them out.
- **A real queue.** Add one song, a page, or every result of a search. The queue is saved between
  launches. Downloads run three at a time, with per-song and overall progress, speed, and a
  taskbar progress bar. Failed songs stay in the queue with a Retry button.
- **Installed view.** See every song in your folder with its difficulties, size and date added.
  Show it in Explorer, or move it to the Recycle Bin.
- **Live folder watching.** Songs you add or delete outside the app show up right away.
- **Quest support.** Point the app at a Quest connected over USB
  (`Quest/Internal shared storage/Paradiddle/Songs`) and it downloads there directly.

## Install

Download the installer for your platform from the [Releases](../../releases) page:

- **Windows**: `.exe` installer
- **macOS**: `.dmg` (unsigned, so right-click the app and choose Open the first time)
- **Linux**: `.AppImage`

Or run it from source (Node.js 20 or newer):

```bash
git clone https://github.com/Aaron-Savron/paradb-songs.git
cd paradb-songs
npm install
npm start
```

## Using it

1. Check the **Saving to** box in the queue. It starts on `Documents/Paradiddle/Songs`; click it to
   choose a different folder.
2. Search, then press a song's key to queue it. **Add page** queues everything loaded, and
   **Add all results** queues the whole search.
3. Press **Download**. **Stop** cancels whatever hasn't finished yet.
4. Restart Paradiddle to see the new songs.

Keyboard: `/` jumps to search, arrow keys move through results, `Space` queues the focused song and
`Enter` opens its details.

## How it works

The app only uses the same public endpoints as the websites:

| Source    | Listing                                  | Download                                 |
| --------- | ---------------------------------------- | ---------------------------------------- |
| ParaDB    | `GET paradb.net/api/maps`                | `GET paradb.net/api/maps/<id>/download`  |
| Paracomms | `GET paracommsdb.fencil.xyz/api/charts/` | `GET …/api/charts/<id>/download/`        |

Each download is a zip holding one folder named after the song. The app extracts it to a temp
folder, checks that nothing in it points outside that folder, then moves it into your Songs folder.
Existing folders are left alone unless you turn on **Replace songs I already have**.

Network requests and file access happen in Electron's main process. The window runs sandboxed with
a strict Content Security Policy and no Node access, and the main process only downloads from
those two sites, whatever the page asks for.

### Code layout

```
src/
  main.js          window, menu, IPC
  sources/         one module per song site, plus a shared fetch helper
  downloader.js    the download queue: fetch, unzip, move into place
  library.js       reads and watches the Songs folder
  settings.js      settings.json in the app's data folder
  ui/              the window: browse, queue, installed view, audio preview
```

Adding another chart site means writing one module in `src/sources/` that exports `list()` and
`downloadUrl()`, and registering it in `src/sources/index.js`.

## Build installers

```bash
npm run dist
```

Installers land in `release/`. Pushing a `v*` tag runs the GitHub Actions workflow, which builds for
Windows, macOS and Linux and attaches the installers to a GitHub release.

## Notes

- This is an unofficial tool. It isn't affiliated with Paradiddle, ParaDB or Paracomms.
- Charts and audio belong to their authors and rights holders. Downloads through the app count as
  downloads on each site.
- The app downloads three songs at a time to stay gentle on both sites.

## License

MIT
