// Lets the page switch its machine off early. Names are random, so only the page that started a machine knows its name.
import { Sandbox } from "@vercel/sandbox";
export async function POST(req) {
  const name = (await req.text()).slice(0, 60);
  if (!/^reel-[0-9a-f-]{36}$/.test(name)) return new Response(null, { status: 400 });
  try { await (await Sandbox.get({ name })).stop(); } catch (e) { console.error("[stop]", e.message); }
  return new Response(null, { status: 204 });
}
