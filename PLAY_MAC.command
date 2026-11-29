#!/bin/bash
# Double-click this file on macOS to launch VALIDATOR LIFE!
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "=========================================================="
  echo "  Node.js is not installed yet on this Mac."
  echo "  1. Download the free LTS installer from: https://nodejs.org"
  echo "  2. Install it, then double-click PLAY_MAC.command again!"
  echo "=========================================================="
  echo ""
  read -r -p "Press Enter to close..."
  exit 1
fi

node scripts/play.mjs
STATUS=$?
if [ $STATUS -ne 0 ]; then
  echo ""
  read -r -p "Press Enter to close..."
fi
