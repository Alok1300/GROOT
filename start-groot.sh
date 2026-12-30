#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 20+ is required. Install from https://nodejs.org"
  exit 1
fi
echo "Starting GROOT v1.0 at http://127.0.0.1:8765 ..."
node server.mjs
