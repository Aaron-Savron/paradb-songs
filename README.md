# ParaDB Songs

ok so I play a LOT of Paradiddle. like an embarrassing amount. and the one thing that always killed the vibe was getting new songs into the game. open the site, download a zip, unzip it, find the Songs folder, drag it in, do it again 40 more times. by the time I was done I didn't even wanna drum anymore lol

so I built this. you pick songs, hit download, and they just show up in Paradiddle. thats it. no zips, no hunting for folders, nothing

![ParaDB Songs](build/icon.png)

## what it does

- **pulls from both big chart sites.** [ParaDB](https://paradb.net) and [Paracomms](https://paracommsdb.fencil.xyz), switch between them with one click. search by song, artist or whoever charted it
- **finds Paradiddle for you.** it figures out where the game keeps its songs on its own, even if your Documents folder got eaten by OneDrive or lives on another drive (mine did, thats literally why I added this). you shouldnt have to think about folders at all
- **preview before you download.** Paracomms songs have a little play button on the cover so you can hear it first
- **song info.** click any song to see album, year, genre, who charted it, length, size, rating and the charter's notes. some charters put important stuff in there like "use my kit for this one" so def read those
- **difficulty bars.** every song has 4 little bars for Easy, Medium, Hard and Expert so you can see whats charted without clicking in. you can also filter Paracomms by difficulty
- **knows what you already have.** songs you already own get marked installed, and you can hide them so you only see new stuff
- **a real queue.** queue one song, a whole page, or every result of a search. it remembers your queue if you close the app. downloads 3 at a time with progress and speed, and if something fails you can just hit retry
- **installed tab.** see everything in your Songs folder with size and difficulties, open it in Explorer, or yeet it to the Recycle Bin
- **updates live.** if you add or delete songs outside the app it notices right away

## getting it

grab the installer from the [Releases](../../releases) page:

- **Windows**: the `.exe`
- **Mac**: the `.dmg`. its unsigned so the first time right click it and hit Open
- **Linux**: the `.AppImage`. if you run Paradiddle through Proton it finds the Songs folder inside the Proton prefix too

or run it from source if thats your thing (needs Node 20 or newer):

```bash
git clone https://github.com/Aaron-Savron/paradb-songs.git
cd paradb-songs
npm install
npm start
```

## how to use it

1. open the app. the box at the top of the queue should say **Found Paradiddle**. if it says it couldnt find it, launch Paradiddle once so it makes its folders, then come back
2. search for stuff and hit the little key on the right of a song to queue it. it lights up red when its queued
3. hit **Download**
4. restart Paradiddle and drum

shortcuts if youre lazy like me: `/` jumps to search, arrow keys move through songs, `Space` queues one and `Enter` opens its info

## the nerdy part

the app only uses the same public stuff the websites use:

| site      | list songs                               | download                                 |
| --------- | ---------------------------------------- | ---------------------------------------- |
| ParaDB    | `GET paradb.net/api/maps`                | `GET paradb.net/api/maps/<id>/download`  |
| Paracomms | `GET paracommsdb.fencil.xyz/api/charts/` | `GET .../api/charts/<id>/download/`      |

every download is a zip with one folder in it named after the song. the app unzips it somewhere temporary, makes sure nothing in the zip is trying to write outside that folder, then moves it into your Songs folder. if you already have that song it leaves yours alone unless you turn on **Replace songs I already have**

to find the game it checks your real Documents folder, OneDrive, every Steam library on your PC and the Proton prefix on Linux, then picks the one Paradiddle has actually been using. if you set a folder yourself it sticks with yours

all the downloading and file stuff happens in Electron's main process. the window itself is sandboxed with no Node access and a strict content security policy, and it can only ever download from those two sites

```
src/
  main.js          window, menu, talking to the UI
  locate.js        finds Paradiddle's Songs folder
  sources/         one file per chart site
  downloader.js    the queue: download, unzip, move into place
  library.js       reads and watches your Songs folder
  settings.js      saves your settings
  ui/              everything you see
```

if another chart site pops up, adding it is basically one file in `src/sources/`. PRs welcome fr

## building installers

```bash
npm run dist
```

they end up in `release/`. pushing a `v*` tag builds Windows, Mac and Linux on GitHub Actions and puts them on the Releases page

## stuff to know

- this is a fan project, not affiliated with Paradiddle, ParaDB or Paracomms. just a guy who wanted more songs faster
- charts and audio belong to the charters and artists. downloads through the app still count on each site so the charters get their numbers
- it only downloads 3 songs at a time so it doesnt hammer the sites. be nice to the people hosting this stuff for free
- huge shoutout to everyone charting songs. none of this matters without yall

## license

MIT, do whatever
