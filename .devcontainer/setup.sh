#!/usr/bin/env bash
# FFmpeg for the video work, and the system libraries headless Chrome needs.
set -e
sudo apt-get update
sudo apt-get install -y --no-install-recommends ffmpeg libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libpango-1.0-0 libcairo2 libatspi2.0-0
npm install
npm run doctor || true
