#!/bin/bash
# MASSAR launcher for macOS / Linux — double-click in Finder, or run ./run.command
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Download it from https://nodejs.org (version 22.13 or newer)."
  read -r -p "Press Enter to close…"; exit 1
fi
node scripts/launch.js "$@"
