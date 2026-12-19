# Home Calendar Screen

A wall display for the house, built on MagicMirror². On top of the usual clock and weather it adds:

- **Calendars from Google and iCloud**, side by side, each with its own color.
- **A big month calendar** in the middle of the screen (`modules/MMM-CalendarView`).
- **A message board** (`modules/MMM-HomeMessages`): anyone at home opens a page on their phone and sends a kind note to the screen.
- **Photo art mode** (`modules/MMM-PhotoArt`): one tap turns the screen into a full-screen, slowly fading photo slideshow, and it can switch on by itself on a schedule.

## 1. Set up the Raspberry Pi

Use a Raspberry Pi 4 or 5 with Raspberry Pi OS (64-bit, with desktop).

```bash
# Node.js 22 or newer
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs git

# Get this project
cd ~
git clone https://github.com/aragonja/MagicMirror_HomeCalendar.git MagicMirror
cd MagicMirror
npm run install-mm

# Start from the home config
cp config/home.config.js.sample config/config.js
cp config/custom.css.sample config/custom.css
```

Then start it with `npm run start` and add your calendars from the control app (below). The optional settings are marked `TODO` in `config/config.js`.
To check the config for mistakes: `npm run config:check`.

## 2. The control app

Everything day to day is done from the **Home Screen app** on your phone (or any computer on your home Wi-Fi). Find the Pi's address with `hostname -I` (for example `192.168.1.42`), then open:

```text
http://192.168.1.42:8080/control
```

On the computer running the screen itself, it's `http://localhost:8080/control`.

Add it to your phone's home screen so it opens like an app: on iPhone tap **Share**, then **Add to Home Screen**; on Android tap **⋮**, then **Add to Home screen**.

The app has four tabs:

- **Messages:** write a note, add an emoji, choose who it's for and who it's from, and how long it stays (2 hours up to a week, or until removed). You can remove messages too.
- **Calendars:** add or remove Google and iCloud calendars (steps for each are shown in the app). New calendars appear on the screen within a few seconds, without a restart.
- **Look:** change how the screen looks. Pick a style (Glass Night, Aurora, Ember, Forest, Rosé, Deep Sea or Graphite), or choose your own highlight and second color. For the background, pick **Glow** (soft light in your colors), **Solid**, or **Picture** to upload a photo from your phone and choose how much to darken it. You can also set how strong the glass panels are, the text size and the font. A small preview at the top shows your changes, and the screen changes within a second.
- **Screen:** switch between **Calendar** and **Photo art**, or refresh the screen.

### Getting calendar links

**Google Calendar:** on a computer, open Google Calendar, then **Settings**. Under **Settings for my calendars**, click the calendar, then **Integrate calendar**, and copy **Secret address in iCal format**. Keep this link private: anyone who has it can read that calendar.

**iCloud Calendar:** on your iPhone, open **Calendar**, tap **Calendars**, then the ⓘ next to the calendar. Turn on **Public Calendar**, tap **Share Link** and copy it. "Public" means anyone with the link can view it; the link is long and not listed anywhere.

Calendars added in the app are saved in `modules/MMM-HomeMessages/data/calendars.json` on the Pi, the look in `data/theme.json`, and uploaded background pictures in `data/backgrounds/`. You can also list calendars in `config.js` under the `calendar` module, as the holidays one is.

### App settings

In `config.js`, under `MMM-HomeMessages`:

| Option         | What it does                                                           | Default |
| -------------- | ---------------------------------------------------------------------- | ------- |
| `pin`          | A PIN the app asks for once. Empty = no PIN                            | `""`    |
| `people`       | Names offered in the "For" box                                         | `[]`    |
| `maxShown`     | Messages on screen at once                                             | `3`     |
| `maxMessages`  | Messages kept                                                          | `20`    |
| `defaultHours` | How long a message stays when not chosen                               | `24`    |
| `theme`        | Use the look from the Look tab. `false` keeps MagicMirror's plain look | `true`  |

Only devices allowed by `ipWhitelist` in `config.js` can open the app. The sample allows `192.168.x.x`, which covers most home routers. If your phone's address starts with `10.`, change it to `"::ffff:10.0.0.0/8"`.

## 3. The big calendar

`MMM-CalendarView` shows a month grid in the middle of the screen with every calendar's events in its own color. Today is circled, and busy days show "+2 more". It uses the same calendars as the "Coming up" list, so anything you add in the app shows up in both.

The screen arranges itself around the calendar: clock and "Coming up" on the left, weather on the right, messages underneath. Everything is sized from the screen's width and height, so it fits a 1080p TV, a 4K screen or a screen mounted tall (portrait) without overlapping. Days only list as many events as fit, then show "+2 more".

Settings under `MMM-CalendarView`:

| Option            | What it does                                                        | Default     |
| ----------------- | ------------------------------------------------------------------- | ----------- |
| `view`            | `"month"`, or `"weeks"` for the next few weeks in bigger boxes      | `"month"`   |
| `weeks`           | How many weeks when `view` is `"weeks"`                             | `2`         |
| `firstDayOfWeek`  | `0` starts weeks on Sunday, `1` on Monday                           | `0`         |
| `maxEventsPerDay` | Most events listed in a day                                         | `6`         |
| `showWeekends`    | Show Saturday and Sunday columns                                    | `true`      |
| `layout`          | `"columns"` lays out the whole screen; `"none"` keeps MagicMirror's | `"columns"` |
| `width`           | Grid width, only used when `layout` is `"none"`                     | `"960px"`   |

To make everything bigger or smaller, add this to `config/custom.css` and change the number (1.05 is the normal size):

```css
html.home-layout {
  font-size: min(1.2vw, 2.1vh);
}
```

## 4. Weather

The sample is set up for Rohnert Park, CA in °F. To change the place, set `lat`, `lon` and `header` on both `weather` modules (look up coordinates at [latlong.net](https://www.latlong.net)).

## 5. Music: now playing

A card under the weather shows the song that's playing, with album art. It hides itself when nothing is playing. It can read from two places; set up either or both. With `source: "auto"` it uses Spotify when that's connected, and Last.fm otherwise.

### Option A: Last.fm (free, works with Spotify Free and YouTube Music)

1. Make a free account at [last.fm](https://www.last.fm/join).
2. Send your plays to Last.fm:
   - **Spotify:** on [Last.fm's applications page](https://www.last.fm/settings/applications), connect **Spotify scrobbling**.
   - **YouTube Music on Android:** install a scrobbler app such as Pano Scrobbler and sign it in to Last.fm.
   - **YouTube Music on iPhone:** iPhones don't let other apps see what YouTube Music is playing, so this one won't work there.
3. Get an API key at [last.fm/api/account/create](https://www.last.fm/api/account/create). Any app name and description will do; leave the callback empty. Copy the **API key**.
4. In `config/config.js`, under `MMM-NowPlaying`, fill in `lastfmUser` (your Last.fm user name) and `lastfmApiKey`, then restart.

Last.fm doesn't say how far into a song you are, so this shows no progress bar.

### Option B: Spotify (needs Spotify Premium)

Spotify only lets Premium accounts use its developer tools.

1. Go to the [Spotify developer dashboard](https://developer.spotify.com/dashboard), sign in, and click **Create app**.
2. Give it any name and description. Under **Redirect URIs** add exactly `http://127.0.0.1:8080/MMM-NowPlaying/callback`, and tick **Web API**. Save.
3. Copy the app's **Client ID** into `clientId` in `config/config.js`, then restart.
4. Open the Home Screen app, go to **Screen**, then **Music**, and tap **Connect Spotify**, then **Agree**.
   - On the computer running the screen, that's all.
   - On a phone, Spotify then opens a page that won't load. Copy that page's whole address, go back to the app, paste it in the box and tap **Finish connecting**.

If Spotify says your account isn't allowed, add your Spotify email under **User Management** in the app's settings on the dashboard.

## 6. Photo art mode

### Photos from an iCloud shared album

1. On your iPhone, open **Photos** and go to a shared album (or make one: **Albums**, then **+**, then **New Shared Album**).
2. Tap the **people icon** at the top, turn on **Public Website**, then tap **Share Link** and **Copy**.
3. In the Home Screen app, go to **Screen**, then **Photo art**, paste the link and tap **Add album**.

The screen keeps its own copy of the photos (in `modules/MMM-PhotoArt/data/icloud`) and checks the album every 30 minutes, so photos you add or delete in the album follow along. Videos are skipped. "Public Website" means anyone with the long link can view the album; it isn't listed anywhere.

### Photos from a folder

Put photos (`.jpg`, `.png`, `.webp`, `.gif`, `.avif`) in `modules/MMM-PhotoArt/photos/`, or set `photoDir` to another folder, such as `/home/pi/Pictures/art`. Subfolders are included, and new photos are picked up every 30 minutes.

To copy photos from a Windows PC: `scp -r C:\path\to\photos pi@192.168.1.42:~/MagicMirror/modules/MMM-PhotoArt/photos/`

Settings under `MMM-PhotoArt`:

| Option        | What it does                                                               | Default                |
| ------------- | -------------------------------------------------------------------------- | ---------------------- |
| `photoDir`    | Folder with the photos                                                     | the module's `photos`  |
| `interval`    | Seconds per photo                                                          | `60`                   |
| `fade`        | Seconds of crossfade                                                       | `3`                    |
| `fit`         | `"cover"` fills the screen, `"contain"` shows the whole photo              | `"cover"`              |
| `slowZoom`    | Gentle slow zoom on each photo                                             | `true`                 |
| `shuffle`     | Random order                                                               | `true`                 |
| `keepVisible` | Modules that stay on top of the art                                        | `["MMM-HomeMessages"]` |
| `schedule`    | Times art mode turns on by itself, e.g. `[{ from: "21:00", to: "23:30" }]` | `[]`                   |

Keep the module at `position: "fullscreen_below"` so messages still show on top of the photos.

## 7. Start on boot

```bash
sudo npm install -g pm2
cd ~/MagicMirror
pm2 start npm --name magicmirror -- run start
pm2 save
pm2 startup   # then run the command it prints
```

To restart after changing the config: `pm2 restart magicmirror`.

**Turn the screen off at night** (Raspberry Pi OS with Wayland). Run `crontab -e` and add:

```text
0 23 * * * WAYLAND_DISPLAY=wayland-1 XDG_RUNTIME_DIR=/run/user/1000 wlr-randr --output HDMI-A-1 --off
0 6  * * * WAYLAND_DISPLAY=wayland-1 XDG_RUNTIME_DIR=/run/user/1000 wlr-randr --output HDMI-A-1 --on
```

Run `wlr-randr` once to see your screen's output name if it isn't `HDMI-A-1`.

## Keeping up with MagicMirror

The new features live in their own module folders, so updates from MagicMirror rarely clash:

```bash
git remote add upstream https://github.com/MagicMirrorOrg/MagicMirror.git   # once
git pull upstream master
npm run install-mm
```
