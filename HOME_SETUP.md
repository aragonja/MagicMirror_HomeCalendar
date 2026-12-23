# Home Calendar Screen

A wall display for the house, built on MagicMirror². On top of the usual clock and weather it adds:

- **A phone app** to run it all: install it from a QR code on the screen, and use it at home or, with Tailscale, from anywhere (section 2).
- **A big month calendar** in the middle, with Google and iCloud calendars side by side, each in its own color (section 3).
- **A message board**: anyone at home sends a note to the screen from their phone.
- **Looks you choose** from the app: color styles, glow, solid or picture backgrounds, glass strength, text size and font.
- **Music now playing** from Spotify or Last.fm (section 5).
- **Photo art**: a full-screen photo slideshow from an iCloud shared album or a folder, on a schedule or when nobody's around (section 6).
- **Night mode, a grocery list, birthdays and morning drive times** (section 7).

The added modules live in `modules/MMM-CalendarView`, `MMM-HomeMessages` (the app, messages and looks), `MMM-HomeExtras`, `MMM-NowPlaying`, `MMM-PhotoArt` and `MMM-WeatherOutlook`.

## 1. Set up the Raspberry Pi

Use a Raspberry Pi 4 or 5 (a Pi 3 works too, more slowly) with a 64-bit desktop system: **Ubuntu Desktop** or **Raspberry Pi OS (with desktop)**. Connect it to the TV or monitor and to your home Wi-Fi, then open a **Terminal** on the Pi and paste this one line:

```bash
curl -fsSL https://raw.githubusercontent.com/aragonja/MagicMirror_HomeCalendar/master/scripts/pi/install.sh | bash
```

It asks for your password once, then takes 5 to 10 minutes. It:

- installs Node.js 22 if the Pi doesn't have it,
- downloads this project to `~/MagicMirror` and installs its parts,
- makes `config/config.js` from the home sample (an existing one is kept),
- starts the screen whenever the Pi turns on: it turns on automatic login and adds the screen to the desktop's startup apps,
- keeps the screen from going to sleep or locking.

When it's done, run `sudo reboot`. The Pi comes back straight to the home screen, with a QR code for the phone app in the corner for 3 minutes.

To also set up the phone app for use away from home, add `--tailscale` (see "Use the app away from home" below):

```bash
curl -fsSL https://raw.githubusercontent.com/aragonja/MagicMirror_HomeCalendar/master/scripts/pi/install.sh | bash -s -- --tailscale
```

### Raspberry Pi 3 and other small Pis

On a Pi with 1 GB of memory, like the Pi 3, the installer switches the desktop to X11, which is lighter. The screen is then shown in Chromium, full screen, instead of MagicMirror's own window, which can stay black on a Pi 3. It also turns on a light mode by itself (no blur behind panels, no slow photo zoom). To pick yourself, write `browser` or `electron` into `~/.home-screen-mode` and reboot. If the Pi's graphics chip fails, the screen notices and draws without it from then on. Use the official Raspberry Pi power supply: an "Undervoltage detected" message means the Pi isn't getting enough power, and it will freeze or restart.

### Everyday commands

| To...                                  | Run on the Pi                                                    |
| -------------------------------------- | ---------------------------------------------------------------- |
| Get the newest version from GitHub     | `~/MagicMirror/scripts/pi/update.sh`                             |
| Restart the screen after a config edit | `~/MagicMirror/scripts/pi/restart.sh`                            |
| See what went wrong                    | `tail -50 ~/.home-screen.log`                                    |
| Check the config for mistakes          | `cd ~/MagicMirror && npm run config:check`                       |
| Close the screen to use the desktop    | `~/MagicMirror/scripts/pi/stop.sh` (`restart.sh` brings it back) |

Your calendars, messages, lists, looks and photos are saved on the Pi in each module's `data` folder, and updates keep them. To move what you set up on another computer, copy its `modules/MMM-HomeMessages/data`, `modules/MMM-HomeExtras/data` and `modules/MMM-PhotoArt/data` folders into the same places on the Pi.

### Setting it up by hand

If you'd rather not use the installer:

```bash
git clone https://github.com/aragonja/MagicMirror_HomeCalendar.git ~/MagicMirror
cd ~/MagicMirror
npm run install-mm
cp config/home.config.js.sample config/config.js
cp config/custom.css.sample config/custom.css
npm run start
```

To start it at login, add `~/MagicMirror/scripts/pi/start.sh` to your desktop's startup apps.

## 2. The control app

Everything day to day is done from the **Home Screen app** on your phone (or any computer on your home Wi-Fi). Find the Pi's address with `hostname -I` (for example `192.168.1.42`), then open:

```text
http://192.168.1.42:8080/control
```

On the computer running the screen itself, it's `http://localhost:8080/control`.

The easy way to open it: for the first 3 minutes after the screen starts, it shows a QR code in the corner. Point your phone's camera at it. You can show the code again any time from the app (**Screen** tab, **Show the code on the TV**), and that card also has a QR code to share with someone else's phone.

### Install it as an app

The control page is an installable app: it gets its own icon, opens full screen without the browser bars, and has shortcuts (press and hold the icon for Messages, Lists or Look).

- **iPhone:** open the link in **Safari**, tap **Share** (the square with the arrow), then **Add to Home Screen**, then **Add**.
- **Android:** open the link in **Chrome**, tap **⋮**, then **Add to Home screen** (or **Install app**).

At home, over plain `http://`, the app needs the Pi to be on, and it shows "Can't reach the screen" when you're out of the house. To use it from anywhere, with a proper `https://` address that also lets the app keep working while it loads, set up Tailscale below.

**Your grocery list away from home.** The phone keeps a copy of the lists each time it loads them. When the Pi can't be reached, the app opens on the Lists tab and shows that copy, read-only, with the time it was saved. Phones only let an app open with no connection from an `https://` address, so this needs the Tailscale address below. Over plain `http://`, tap **Share the list** on the Lists tab before you leave to text yourself a copy.

### Use the app away from home (Tailscale, free)

[Tailscale](https://tailscale.com) makes a private network between your phone and the Pi. Nothing is opened on your router and nobody else can reach the screen.

1. Make a free Tailscale account at [tailscale.com](https://tailscale.com) (on your phone is fine), and install the **Tailscale** app on your phone, signed in.
2. On the Pi, run:

   ```bash
   bash ~/MagicMirror/scripts/pi/tailscale.sh
   ```

   It installs Tailscale and shows a QR code: scan it with your phone and sign in with the same account. If Tailscale's https addresses are off for your account, it shows a second code: scan it, turn on **MagicDNS** if it's off, and tap **Enable HTTPS**. It then gives the app an address such as `https://homepi.tail1234.ts.net/control`, puts it in `config.js` as `appUrl` so the TV's QR code shows it, and restarts the screen. Safe to run again.

3. On your phone, scan the TV's QR code, open it in Safari and add it to your home screen as above (delete the old icon). It works at home and away, as long as the Tailscale app is on.

Requests through `tailscale serve` reach MagicMirror from the Pi itself, which `ipWhitelist` already allows, so nothing else needs changing. To turn it off: `sudo tailscale serve --https=443 off`.

The app has five tabs:

- **Messages:** write a note, add an emoji, choose who it's for and who it's from, and how long it stays (2 hours up to a week, or until removed). You can remove messages too.
- **Calendars:** add or remove Google and iCloud calendars (steps for each are shown in the app). New calendars appear on the screen within a few seconds, without a restart.
- **Lists:** the shared grocery list (add from any phone, tap to check off, then **Clear checked items**) and birthdays (name, date, and an optional message for the day).
- **Look:** change how the screen looks. Pick a style (Glass Night, Aurora, Ember, Forest, Rosé, Deep Sea or Graphite), or choose your own highlight and second color. For the background, pick **Glow** (soft light in your colors), **Solid**, or **Picture** to upload a photo from your phone and choose how much to darken it. You can also set how strong the glass panels are, the text size and the font. A small preview at the top shows your changes, and the screen changes within a second.
- **Screen:** switch between **Calendar** and **Photo art**, refresh the screen, and set up **Night mode** and **Morning drive times**.

### Getting calendar links

**Google Calendar:** on a computer, open Google Calendar, then **Settings**. Under **Settings for my calendars**, click the calendar, then **Integrate calendar**, and copy **Secret address in iCal format**. Keep this link private: anyone who has it can read that calendar.

**iCloud Calendar:** on your iPhone, open **Calendar**, tap **Calendars**, then the ⓘ next to the calendar. Turn on **Public Calendar**, tap **Share Link** and copy it. "Public" means anyone with the link can view it; the link is long and not listed anywhere.

Calendars added in the app are saved in `modules/MMM-HomeMessages/data/calendars.json` on the Pi, the look in `data/theme.json`, and uploaded background pictures in `data/backgrounds/`. You can also list calendars in `config.js` under the `calendar` module, as the holidays one is.

### App settings

In `config.js`, under `MMM-HomeMessages`:

| Option         | What it does                                                                              | Default  |
| -------------- | ----------------------------------------------------------------------------------------- | -------- |
| `pin`          | A PIN the app asks for once. Empty = no PIN                                               | `""`     |
| `people`       | Names offered in the "For" box                                                            | `[]`     |
| `maxShown`     | Messages on screen at once                                                                | `3`      |
| `maxMessages`  | Messages kept                                                                             | `20`     |
| `defaultHours` | How long a message stays when not chosen                                                  | `24`     |
| `theme`        | Use the look from the Look tab. `false` keeps MagicMirror's plain look                    | `true`   |
| `pairOnStart`  | Minutes the "control this screen" QR code shows at start. `0` = never                     | `3`      |
| `appUrl`       | The address in the QR code. Empty = the Pi's home Wi-Fi address                           | `""`     |
| `lite`         | Turn off blur and photo zoom: `true`, `false`, or `"auto"` (on for Pis with 1 GB or less) | `"auto"` |

Only devices allowed by `ipWhitelist` in `config.js` can open the app. The sample allows every home network (`192.168.x.x`, `10.x.x.x` and `172.16–31.x.x`, whatever your router uses) plus your Tailscale devices, and nothing from the internet. `address` must be `"0.0.0.0"` so phones can reach the Pi at all.

If your phone shows **"This device is not allowed to access your mirror"**, your `config.js` has an older list. Replace the `ipWhitelist` line with the one from `config/home.config.js.sample`:

```text
ipWhitelist: ["127.0.0.1", "::1", "192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12", "100.64.0.0/10", "fc00::/7", "fe80::/10"],
```

Then restart the screen with `~/MagicMirror/scripts/pi/restart.sh`. Write the ranges plainly, as above: this version of MagicMirror doesn't match ranges written as `"::ffff:192.168.0.0/16"`, so that form blocks every phone. `ipWhitelist: []` also works, but it lets in any device that can reach the Pi.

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

Under the current weather, a "Next few hours" card says in plain words whether it's going to be sunny, cloudy, windy or rainy (or snowy, or stormy), and when, such as "Rain likely this afternoon, 70% chance around 3 pm". A row of four small icons shows the next 12 hours, three at a time. It comes from the `MMM-WeatherOutlook` module and uses the same free Open-Meteo forecast and the same place as the `weather` module, so there's nothing to sign up for.

`scripts/pi/update.sh` adds this card to your `config.js` by itself (it saves the old one as `config.js.before-update`). To add it by hand instead, put it between the two `weather` modules:

```text
		{
			module: "MMM-WeatherOutlook",
			position: "top_right",
			header: "Next few hours"
		},
```

Options (all optional): `hours` (how far ahead, default 12), `rainChance` (the % chance at which rain counts, default 40), `windyGust` and `windySpeed` (mph at which it counts as windy, default 25 and 18), `showBlocks: false` to hide the row of icons, and `lat`/`lon` to use a different place from the weather module.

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

| Option        | What it does                                                                                              | Default                |
| ------------- | --------------------------------------------------------------------------------------------------------- | ---------------------- |
| `photoDir`    | Folder with the photos                                                                                    | the module's `photos`  |
| `interval`    | Seconds per photo                                                                                         | `60`                   |
| `fade`        | Seconds of crossfade                                                                                      | `3`                    |
| `fit`         | `"cover"` fills the screen, `"contain"` shows the whole photo                                             | `"cover"`              |
| `slowZoom`    | Gentle slow zoom on each photo                                                                            | `true`                 |
| `shuffle`     | Random order                                                                                              | `true`                 |
| `keepVisible` | Modules that stay on top of the art                                                                       | `["MMM-HomeMessages"]` |
| `schedule`    | Times art mode turns on by itself, e.g. `[{ from: "21:00", to: "23:30" }]`. Easier: Photo time in the app | `[]`                   |

Keep the module at `position: "fullscreen_below"` so messages still show on top of the photos.

### Photo time: when photos come on by themselves

In the app, go to **Screen**, then **Photo time**:

- **Add a photo time**: pick the days and the hours, for example weekdays 9:00 to 3:00 while everyone's at work and school. A time past midnight (10 PM to 2 AM) belongs to the day it starts on. You can add up to 10.
- **Show photos when nobody's around**: with a motion sensor, photos come on after 5 to 60 minutes with no motion.
- **Motion brings the calendar back**: when someone walks by during photo time, the calendar shows for a few minutes, then the photos return.

The card says what the screen is doing now and why. Tapping **Calendar** or **Photo art** in the app still switches right away; the next photo time starting or ending takes over again. Times set in `config.js` (`schedule`) still work too.

### Adding motion sensors later

The screen already listens for motion in two ways, so a sensor only has to report it:

1. **Over the network** (ESPHome, Home Assistant, a Shelly motion sensor, an ESP32…): call this address when the sensor sees someone. `sensor` is any name you like, and `state=clear` is optional.

   ```
   http://<pi-address>:8080/MMM-PhotoArt/api/motion?sensor=hallway
   ```

   It works as a GET or a POST. In Home Assistant, for example:

   ```yaml
   rest_command:
     screen_motion:
       url: "http://192.168.1.42:8080/MMM-PhotoArt/api/motion?sensor=hallway"
       method: post
   ```

   Then call `rest_command.screen_motion` from an automation when the motion sensor turns on. The sensor's device needs to be allowed by `ipWhitelist`, like your phone.

2. **A PIR sensor wired to the Pi**: install a PIR module that sends `USER_PRESENCE`, such as [MMM-PIR-Sensor](https://github.com/Patrick-Remy/MMM-PIR-Sensor), and photo art picks it up. Turn off that module's own screen-off option if you'd rather have photos than a black screen.

Once a sensor reports in, the app shows when it last saw motion.

## 7. Night mode, groceries, birthdays and drive times

These come from the `MMM-HomeExtras` module. The sample config shows it three times, one card each: `show: "birthdays"` (left), `show: "commute"` and `show: "groceries"` (right). A card hides itself when it has nothing to show.

**Night mode** (Screen tab): pick the hours, then what happens at night. **Dim** darkens the whole screen (you choose how much), **Photos** switches to photo art, and **Clock only** shows a dim clock on black that moves slowly so it doesn't burn in. In the morning the screen goes back to what it showed before.

**Groceries** (Lists tab): anyone on the home Wi-Fi can add items. The screen shows what's left to buy, up to `maxItems` (8), then "+3 more".

**Birthdays** (Lists tab): they show on the left two weeks ahead (`birthdayDays`), and on the big calendar with a 🎂. On the day, the screen shows a "Happy birthday" card with confetti and your message. Leave **Show their age** on to show "Sam turns 9".

**Morning drive times** (Screen tab): type your home address and up to three places (work, school…), the hours to show them (for example 6:00 to 9:30) and weekdays or every day. The card shows how many minutes each drive takes and when you'd arrive, and updates every 10 minutes while it's showing.

- Addresses are looked up once, when you save, with OpenStreetMap's free address search. They're saved only on the Pi (`modules/MMM-HomeExtras/data/extras.json`).
- Without a key, times come from the free OSRM route service: a normal drive time, **without live traffic**.
- **For live traffic (free):** make a free account at [developer.tomtom.com](https://developer.tomtom.com), copy your API key, and put it in `config.js` as `tomtomKey` on the commute card. The free plan allows 2,500 requests a day, and the screen uses about 25 per place each morning. Times then show "+6 min traffic" and turn yellow or red when traffic is bad.

## 8. Start on boot

The installer in section 1 already does this. If you set things up by hand, add `~/MagicMirror/scripts/pi/start.sh` to your desktop's startup apps (on Ubuntu: **Startup Applications**), and turn on automatic login (on Ubuntu: **Settings > System > Users > Automatic Login**). `start.sh` keeps the screen awake and restarts it if it ever stops.

**Turn the screen off at night:** use **Night mode** in the app's Screen tab. "Clock only" shows a dim clock; the screen stays on, so check your TV's own sleep timer if you want it fully off.

## Keeping up with MagicMirror

The new features live in their own module folders, so updates from MagicMirror rarely clash:

```bash
git remote add upstream https://github.com/MagicMirrorOrg/MagicMirror.git   # once
git pull upstream master
npm run install-mm
```
