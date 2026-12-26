FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg chromium ca-certificates tini && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production DATA_DIR=/data HYPERFRAMES_BROWSER_PATH=/usr/bin/chromium
VOLUME /data
EXPOSE 3000
ENTRYPOINT ["tini", "-g", "--"]
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.ts"]
