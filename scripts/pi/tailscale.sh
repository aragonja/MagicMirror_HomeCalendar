#!/usr/bin/env bash
# Lets the phone app open anywhere, e.g. at the store, through Tailscale (free).
# Run it once on the Pi:   bash ~/MagicMirror/scripts/pi/tailscale.sh
# Safe to run again. It:
#   1. installs Tailscale and adds this Pi to your Tailscale account (scan the QR),
#   2. gives the app a private https:// address (only your own devices can open it),
#   3. puts that address in config.js, so the TV's QR code shows it.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$DIR"
# shellcheck source=node-env.sh
source "$DIR/scripts/pi/node-env.sh"
use_supported_node || true
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }

if ! command -v tailscale >/dev/null 2>&1; then
	say "Installing Tailscale..."
	curl -fsSL https://tailscale.com/install.sh | sh
fi

if ! tailscale status >/dev/null 2>&1; then
	say "Scan this code with your phone and sign in to Tailscale to add this Pi."
	echo "(Use the same account you'll use in the Tailscale app on your phone.)"
	sudo tailscale up --qr
fi

NAME="$(tailscale status --json | node scripts/pi/tailscale-helper.js name)"
if [ -z "$NAME" ]; then
	say "Tailscale's https addresses are off for your account."
	echo "Scan this code with your phone, then turn on MagicDNS (if it's off) and tap Enable HTTPS."
	node scripts/pi/tailscale-helper.js qr "https://login.tailscale.com/admin/dns"
	echo "Waiting for that..."
	until NAME="$(tailscale status --json | node scripts/pi/tailscale-helper.js name)" && [ -n "$NAME" ]; do sleep 5; done
fi

say "Turning on the https address (the first time can take a minute)..."
sudo tailscale serve --bg --yes 8080 >/dev/null
URL="https://$NAME/control"
node scripts/pi/tailscale-helper.js address "$URL"
bash scripts/pi/restart.sh

say "Done. The app's new address is:"
echo "  $URL"
echo
echo "On your phone:"
echo "  1. Install the Tailscale app and sign in with the same account."
echo "  2. Scan the QR code on the TV (or the one below), open it in Safari,"
echo "     then Share > Add to Home Screen. Delete the old Home icon."
node scripts/pi/tailscale-helper.js qr "$URL"
