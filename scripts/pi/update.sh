#!/usr/bin/env bash
# Gets the newest version of the app from GitHub and restarts the screen.
# Your config.js, calendars, messages, lists, looks and photos are kept.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$DIR"
# shellcheck source=node-env.sh
source "$DIR/scripts/pi/node-env.sh"
use_supported_node || echo "No supported Node.js found. Run the installer again." >&2
echo "Getting the newest version..."
git checkout -- package-lock.json 2>/dev/null || true # npm rewrites it; take GitHub's
git pull --ff-only
echo "Installing its parts..."
npm run install-mm --silent
node scripts/pi/add-new-cards.js || true
[ -e node_modules/electron/dist/electron ] || node node_modules/electron/install.js
chmod +x scripts/pi/*.sh
"$DIR/scripts/pi/restart.sh"
