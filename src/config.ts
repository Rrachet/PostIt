import { resolve } from "node:path";
import { existsSync } from "node:fs";

// Settings come from the environment or an optional .env file. None are required.
if (existsSync(".env")) process.loadEnvFile(".env");

const num = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) ? n : fallback;
};

export const config = {
  port: num("PORT", 3000),
  /** Behind a host's proxy: the header it puts the visitor's address in, such as x-forwarded-for. Leave unset when there is no proxy, or visitors could fake it. */
  ipHeader: process.env.CLIENT_IP_HEADER ?? "",
  dataDir: resolve(process.env.DATA_DIR ?? ".data"),
  reelsPerDay: num("REELS_PER_DAY", 3),
  uploadsPerDay: num("UPLOADS_PER_DAY", 10),
  totalPerDay: num("TOTAL_REELS_PER_DAY", 100),
  paused: process.env.PAUSED === "1",
  photoMax: 15 * 1024 * 1024,
  videoMax: 100 * 1024 * 1024,
  minVideo: 8,
  maxVideo: 20,
  uploadDays: 7,
  reelDays: 30,
  // Used only when Anthropic credentials are present; otherwise the on-device model runs.
  aiModel: process.env.AI_MODEL ?? "claude-opus-5-6",
  aiMode: (process.env.AI_MODE ?? "auto") as "auto" | "claude" | "local" | "off",
};
