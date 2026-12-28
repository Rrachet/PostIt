// Lets the page switch its machine off early, or say which step failed. Names are random, so only the page that started a machine knows its name.
import { Sandbox } from "@vercel/sandbox";
export async function POST(req) {
  const [, name, fault] = /^(reel-[0-9a-f-]{36})(?: ([\w-]{1,60}))?$/.exec((await req.text()).slice(0, 120)) ?? [];
  if (!name) return new Response(null, { status: 400 });
  if (fault) { console.error("[reel failed]", fault); return new Response(null, { status: 204 }); }
  try { await (await Sandbox.get({ name })).stop(); } catch (e) { console.error("[stop]", e.message); }
  return new Response(null, { status: 204 });
}
