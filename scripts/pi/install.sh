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
sudo apt-get install -y -qq git curl ca-certificates >/dev/null

node_ok() {
	command -v node >/dev/null 2>&1 || return 1
	# MagicMirror needs Node 22.22.2 or newer in the 22 line, or 24+
	node -e '
		const [a, b, c] = process.versions.node.split(".").map(Number);
		const ok = a >= 24 || (a === 22 && (b > 22 || (b === 22 && c >= 2)));
		process.exit(ok ? 0 : 1);
	'
}

if node_ok; then
	note "Node.js $(node -v) is already installed."
else
	step "Installing Node.js 22"
	curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - >/dev/null
	sudo apt-get install -y -qq nodejs >/dev/null
	node_ok || {
		echo "Node.js $(node -v 2>/dev/null || echo '(none)') is too old. Remove other Node versions (e.g. 'sudo snap remove node') and run this again." >&2
		exit 1
	}
	note "Node.js $(node -v) installed."
fi

# --- 2. The app ------------------------------------------------------------------------------
if [ -d "$DIR/.git" ]; then
	step "Updating the app in $DIR"
	git -C "$DIR" checkout -- package-lock.json 2>/dev/null || true # npm rewrites it; take GitHub's
	git -C "$DIR" pull --ff-only
else
	if [ -e "$DIR" ]; then
		echo "$DIR already exists and isn't this app. Move it aside, or use --dir to pick another folder." >&2
		exit 1
	fi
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

# Desktop sessions that don't read ~/.config/autostart (Raspberry Pi OS labwc reads its own file)
if [ -d /etc/xdg/labwc ] || [ -d "$HOME/.config/labwc" ]; then
	mkdir -p "$HOME/.config/labwc"
	touch "$HOME/.config/labwc/autostart"
	grep -q "scripts/pi/start.sh" "$HOME/.config/labwc/autostart" || echo "/bin/bash $DIR/scripts/pi/start.sh &" >>"$HOME/.config/labwc/autostart"
	note "Added the screen to ~/.config/labwc/autostart"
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
