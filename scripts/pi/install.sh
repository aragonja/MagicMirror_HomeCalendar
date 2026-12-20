#!/usr/bin/env bash
# Home Calendar Screen installer for a Raspberry Pi running Ubuntu Desktop
# (also works on Raspberry Pi OS with the desktop).
#
# Run it on the Pi, in a terminal, as your normal user (not root):
#   curl -fsSL https://raw.githubusercontent.com/aragonja/MagicMirror_HomeCalendar/master/scripts/pi/install.sh | bash
#
# It installs Node.js and the app, then makes the screen start by itself when the Pi turns on.
# Running it again is safe: it updates what's there and keeps your settings.
#
# Options (put them after "bash -s --" when piping, e.g. "| bash -s -- --tailscale"):
#   --tailscale       also set up Tailscale, so the phone app works away from home
#   --no-autologin    don't turn on automatic login (you'll log in yourself, then the screen starts)
#   --dir PATH        install somewhere other than ~/MagicMirror
set -euo pipefail

REPO="${HOME_SCREEN_REPO:-https://github.com/aragonja/MagicMirror_HomeCalendar.git}"
BRANCH="${HOME_SCREEN_BRANCH:-master}"
DIR="${HOME_SCREEN_DIR:-$HOME/MagicMirror}"
TAILSCALE=0
AUTOLOGIN=1

while [ $# -gt 0 ]; do
	case "$1" in
		--tailscale) TAILSCALE=1 ;;
		--no-autologin) AUTOLOGIN=0 ;;
		--dir)
			DIR="$2"
			shift
			;;
		*)
			echo "Unknown option: $1" >&2
			exit 1
			;;
	esac
	shift
done

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$1"; }
note() { printf '    %s\n' "$1"; }

if [ "$(id -u)" -eq 0 ]; then
	echo "Run this as your normal user, not with sudo. It asks for your password when it needs it." >&2
	exit 1
fi

# --- 1. System packages and Node.js ---------------------------------------------------------
step "Installing system packages (asks for your password)"
sudo apt-get update -qq
sudo apt-get install -y -qq git curl ca-certificates fonts-noto-color-emoji >/dev/null # emoji font, so 🍕 in messages shows on the screen

# Same as scripts/pi/node-env.sh (this file runs before the app is downloaded)
node_supported() {
	"$1" -e '
		const [a, b, c] = process.versions.node.split(".").map(Number);
		process.exit(a >= 24 || (a === 22 && (b > 22 || (b === 22 && c >= 2))) ? 0 : 1);
	' 2>/dev/null
}

use_supported_node() {
	local candidate
	for candidate in "$(command -v node 2>/dev/null)" /usr/bin/node /usr/local/bin/node; do
		[ -n "$candidate" ] && [ -x "$candidate" ] || continue
		if node_supported "$candidate"; then
			PATH="$(dirname "$candidate"):$PATH"
			export PATH
			hash -r
			return 0
		fi
	done
	return 1
}

if use_supported_node; then
	note "Node.js $(node -v) is ready."
else
	if command -v node >/dev/null 2>&1; then
		note "Node.js $(node -v) isn't one MagicMirror supports (it needs 22.22 or newer in the 22 line, or 24+)."
	fi
	step "Installing Node.js 24"
	curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - >/dev/null
	sudo apt-get install -y -qq nodejs >/dev/null
	use_supported_node || {
		echo "Couldn't set up a supported Node.js (found $(node -v 2>/dev/null || echo 'none')). Send a photo of this screen for help." >&2
		exit 1
	}
	note "Node.js $(node -v) installed."
fi

# --- 2. The app ------------------------------------------------------------------------------
# An older MagicMirror from somewhere else (e.g. the original project) gets moved aside, not updated
if [ -e "$DIR" ]; then
	origin="$(git -C "$DIR" remote get-url origin 2>/dev/null || true)"
	case "$(printf '%s' "$origin" | tr '[:upper:]' '[:lower:]')" in
		*magicmirror_homecalendar*) ours=1 ;;
		*) ours=0 ;;
	esac
	if [ "$ours" -eq 0 ]; then
		OLD="$DIR-old-$(date +%Y%m%d-%H%M)"
		step "Moving the MagicMirror that was already in $DIR to $OLD"
		note "It came from ${origin:-an unknown place}, not this project. Nothing in it is deleted."
		if command -v pm2 >/dev/null 2>&1 && [ -n "$(pm2 jlist 2>/dev/null | grep -o '"name"' || true)" ]; then
			note "Stopping the old copy's pm2 auto start, so the two don't both start:"
			# shellcheck disable=SC2016 # JavaScript, not shell
			pm2 jlist 2>/dev/null | node -e '
				let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
					for (const p of JSON.parse(s || "[]")) {
						const where = `${p.pm2_env?.pm_cwd || ""} ${p.pm2_env?.pm_exec_path || ""}`;
						if (/magicmirror|mm\.sh/i.test(`${p.name} ${where}`)) console.log(p.name);
					}
				});' | while read -r name; do
				note "  pm2 delete $name"
				pm2 delete "$name" >/dev/null || true
			done
			pm2 save --force >/dev/null 2>&1 || true
		fi
		mv "$DIR" "$OLD"
	fi
fi

if [ -d "$DIR/.git" ]; then
	step "Updating the app in $DIR"
	git -C "$DIR" checkout -- package-lock.json 2>/dev/null || true # npm rewrites it; take GitHub's
	git -C "$DIR" pull --ff-only
else
	step "Downloading the app to $DIR"
	git clone --branch "$BRANCH" "$REPO" "$DIR"
fi

step "Installing the app's parts (takes a few minutes on a Pi)"
(cd "$DIR" && npm run install-mm --silent)
# npm treats Electron (the screen's window) as optional and carries on if its download fails
if [ ! -e "$DIR/node_modules/electron/dist/electron" ]; then
	note "Downloading the screen's window program (Electron)..."
	(cd "$DIR" && node node_modules/electron/install.js) || true
fi
if [ ! -e "$DIR/node_modules/electron/dist/electron" ]; then
	echo "Couldn't download Electron. Check the Pi's internet connection and run this again." >&2
	exit 1
fi

if [ ! -f "$DIR/config/config.js" ]; then
	cp "$DIR/config/home.config.js.sample" "$DIR/config/config.js"
	note "Made config/config.js from the home sample."
else
	note "Kept your config/config.js."
fi
[ -f "$DIR/config/custom.css" ] || cp "$DIR/config/custom.css.sample" "$DIR/config/custom.css"
# The scripts may come from Windows without the "run me" bit: set it, and tell git not to mind
git -C "$DIR" config core.fileMode false
chmod +x "$DIR"/scripts/pi/*.sh

# --- 3. Start with the desktop ---------------------------------------------------------------
step "Starting the screen when you log in"
mkdir -p "$HOME/.config/autostart"
cat >"$HOME/.config/autostart/home-screen.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Home Screen
Comment=Starts the home calendar screen
Exec=/bin/bash $DIR/scripts/pi/start.sh
X-GNOME-Autostart-enabled=true
X-GNOME-Autostart-Delay=5
NoDisplay=true
EOF
note "Added ~/.config/autostart/home-screen.desktop"

# Raspberry Pi OS with labwc: its system autostart already runs the ~/.config/autostart entries
# (lxsession-xdg-autostart). labwc runs both the system and the personal autostart files, so only
# add a personal line when the system file doesn't do that.
LABWC_USER="$HOME/.config/labwc/autostart"
if [ -f "$LABWC_USER" ] && [ -f /etc/xdg/labwc/autostart ]; then
	# Undo an earlier version of this installer that copied the whole system file (it doubled the panel)
	if diff -q <(grep -v "scripts/pi/start.sh" "$LABWC_USER") /etc/xdg/labwc/autostart >/dev/null 2>&1; then
		rm -f "$LABWC_USER"
		note "Removed a copy of the desktop's startup list that made the panel show twice."
	fi
fi
if [ -f /etc/xdg/labwc/autostart ] && ! grep -q "xdg-autostart" /etc/xdg/labwc/autostart; then
	mkdir -p "$HOME/.config/labwc"
	touch "$LABWC_USER"
	grep -q "scripts/pi/start.sh" "$LABWC_USER" || echo "/bin/bash $DIR/scripts/pi/start.sh &" >>"$LABWC_USER"
	note "Added the screen to ~/.config/labwc/autostart"
elif [ -f "$LABWC_USER" ] && grep -q "scripts/pi/start.sh" "$LABWC_USER"; then
	sed -i "\#scripts/pi/start.sh#d" "$LABWC_USER"
fi

if [ "$AUTOLOGIN" -eq 1 ]; then
	step "Turning on automatic login for $USER"
	if [ -f /etc/gdm3/custom.conf ]; then
		[ -f /etc/gdm3/custom.conf.before-home-screen ] || sudo cp /etc/gdm3/custom.conf /etc/gdm3/custom.conf.before-home-screen
		sudo python3 "$DIR/scripts/pi/gdm_autologin.py" /etc/gdm3/custom.conf "$USER"
		note "GDM will log in $USER by itself (backup: /etc/gdm3/custom.conf.before-home-screen)."
	elif command -v raspi-config >/dev/null 2>&1; then
		sudo raspi-config nonint do_boot_behaviour B4 || note "Turn on desktop auto login in raspi-config > System > Boot / Auto Login."
		note "Raspberry Pi OS will start the desktop and log in by itself."
	elif [ -d /etc/lightdm ]; then
		printf '[Seat:*]\nautologin-user=%s\n' "$USER" | sudo tee /etc/lightdm/lightdm.conf.d/50-home-screen.conf >/dev/null
		note "LightDM will log in $USER by itself."
	else
		note "Couldn't find the login manager. Turn on automatic login in Settings > Users."
	fi
fi

if command -v raspi-config >/dev/null 2>&1; then
	sudo raspi-config nonint do_blanking 1 || true
fi

# Pis with 1 GB of memory or less (like the Pi 3) run the screen far better on the older X11 desktop
MEM_KB="$(awk '/MemTotal/ {print $2}' /proc/meminfo)"
if [ "${MEM_KB:-0}" -lt 1500000 ] && command -v raspi-config >/dev/null 2>&1; then
	step "This Pi has $((MEM_KB / 1024)) MB of memory: switching the desktop to X11, which is lighter"
	sudo raspi-config nonint do_wayland W1 ||
		note "Couldn't switch it. Do it by hand: sudo raspi-config > Advanced Options > Wayland > X11, then reboot."
	note "The screen also turns on its light mode by itself (no blur, no photo zoom)."
	if ! command -v chromium-browser >/dev/null 2>&1 && ! command -v chromium >/dev/null 2>&1; then
		sudo apt-get install -y -qq chromium-browser >/dev/null 2>&1 || sudo apt-get install -y -qq chromium >/dev/null
	fi
	note "On this Pi the screen is shown in Chromium, which is lighter and more dependable than MagicMirror's own window."
fi
if command -v vcgencmd >/dev/null 2>&1; then
	THROTTLED="$(vcgencmd get_throttled 2>/dev/null | cut -d= -f2)"
	if [ -n "$THROTTLED" ] && [ $((THROTTLED & 0x50005)) -ne 0 ]; then
		note "Warning: this Pi isn't getting enough power (undervoltage). Use the official Raspberry Pi power supply,"
		note "or the screen can freeze or restart."
	fi
fi

# --- 4. Tailscale (optional) -----------------------------------------------------------------
if [ "$TAILSCALE" -eq 1 ]; then
	step "Setting up Tailscale"
	command -v tailscale >/dev/null 2>&1 || curl -fsSL https://tailscale.com/install.sh | sh
	note "If a link appears, open it on your phone or computer to add this Pi to your Tailscale."
	sudo tailscale up
	sudo tailscale serve --bg 8080
	note "Use the https address above, followed by /control, in the phone app."
	note "Then set appUrl in config/config.js to it, so the TV's QR code shows it too."
fi

# --- Done ------------------------------------------------------------------------------------
IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
step "All set"
note "Reboot the Pi (sudo reboot) and the screen starts by itself."
note "Or start it now: $DIR/scripts/pi/start.sh &"
note ""
note "Phone app:   http://${IP:-<pi-address>}:8080/control"
note "Update:      $DIR/scripts/pi/update.sh"
note "Restart:     $DIR/scripts/pi/restart.sh"
note "Problems?    see ~/.home-screen.log"
