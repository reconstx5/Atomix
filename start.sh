#!/bin/sh
# Atomix launcher for macOS / Linux.
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Node.js is not installed — get the LTS from https://nodejs.org"; exit 1; }
command -v ffmpeg >/dev/null 2>&1 || echo "[warning] ffmpeg not found — install it (brew install ffmpeg / sudo apt install ffmpeg) for MKV/HEVC playback."
# In a terminal, R restarts Atomix: it exits with 75 and starts again here (also after a git pull).
# Without one (a service), node runs in this script's place, so a stop signal reaches it directly.
[ -t 0 ] || exec node --disable-warning=ExperimentalWarning server.js
export ATOMIX_RESTARTABLE=1
while :; do
  node --disable-warning=ExperimentalWarning server.js
  code=$?
  [ "$code" -eq 75 ] || exit "$code"
  echo
done
