#!/usr/bin/env bash
# Double-click or run ./PLAY_LINUX.sh to launch VALIDATOR LIFE!
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "=========================================================="
  echo "  Node.js 20+ is required. Install from https://nodejs.org"
  echo "  Then run ./PLAY_LINUX.sh again!"
  echo "=========================================================="
  echo ""
  read -r -p "Press Enter to close..."
  exit 1
fi

node scripts/play.mjs
