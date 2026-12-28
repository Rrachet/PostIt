#!/bin/bash
# Prepares a fresh Ubuntu machine with Node. Run "system <user>" as root, then "app" as that user.
set -euo pipefail
umask 022
# Downloads sometimes drop halfway, so each one gets three chances.
again() { for i in 1 2 3; do "$@" && return 0; echo "Try $i failed: $*"; sleep 5; done; return 1; }
if [ "$1" = system ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends ffmpeg ca-certificates unzip libnss3 libnspr4 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libxkbcommon0 \
    libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2t64 libpango-1.0-0 libcairo2 libatspi2.0-0t64 libdbus-1-3 libx11-xcb1 libxext6 >/dev/null
  install -d -m 755 -o "$2" /opt/postit
else
  # The renderer only runs from folders that no other account can change.
  tar xzf /tmp/postit.tgz -C /opt/postit --no-same-permissions; cd /opt/postit; chmod -R go-w .
  export HOME=/opt/postit/home DATA_DIR=/opt/postit/data HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1; mkdir -p "$HOME" "$DATA_DIR"
  again npm ci --omit=dev --no-audit --no-fund
  again node src/doctor.ts
  node scripts/template4u.mjs
  again node src/cutout.ts   # downloads the background remover
  again node src/transcribe.ts   # downloads the speech recognisers
  again node src/person.ts   # downloads the face finder and the person cut-out
  again node src/voice.ts   # downloads the voice cleaner
  # One real reel, so a machine that can't make them never goes live.
  node scripts/test-box.mjs
  rm -rf "$DATA_DIR/job" "$HOME/.npm" /tmp/postit.tgz
fi
