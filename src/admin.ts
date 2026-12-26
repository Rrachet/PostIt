// For whoever runs PostIt:  npm run admin -- stats | pause | resume | reset-password <mobile number>
import { randomInt } from "node:crypto";
import * as d from "./db.ts";
import { cleanPhone } from "./text.ts";
const [what, arg] = process.argv.slice(2);
if (what === "stats") console.log(d.stats());
else if (what === "pause" || what === "resume") { d.setSetting("paused", what === "pause" ? "1" : "0"); console.log(what === "pause" ? "New reels are paused." : "New reels are on again."); }
else if (what === "reset-password") {
  const phone = cleanPhone(arg ?? ""), pw = Array.from({ length: 10 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)]).join("");
  if (phone && d.setPassword(phone, pw)) console.log(`New password for ${phone}: ${pw}\nThey have been logged out everywhere. Check that you are talking to the real owner before sharing it.`);
  else { console.error("No login has that number."); process.exitCode = 1; }
} else { console.error("Use: stats | pause | resume | reset-password <mobile number>"); process.exitCode = 1; }
