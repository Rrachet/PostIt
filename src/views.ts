import { html, raw } from "hono/html";
import { config } from "./config.ts";
import type { Reel, Shop } from "./db.ts";
import type { Style } from "./render.ts";
import { caption, showPhone } from "./text.ts";

type H = ReturnType<typeof html>;
const LOOKS: Record<Style, [name: string, hint: string]> = {
  food: ["Bold", "Sweets, snacks, meals"], fashion: ["Elegant", "Clothes, jewellery, shoes"],
  home: ["Clean", "Kirana, electronics, decor"], services: ["Signboard", "Salon, repair, classes"],
};

/** The painted board across the top. Once a shop exists, it carries the shop's own name. */
const board = (title: string, sub?: string) => html`<header class="board"><p class="board-name">${title}</p>${sub ? html`<p class="board-sub">${sub}</p>` : ""}</header>`;
const shopBoard = (s: Shop) => board(s.name, [s.area, s.city].filter(Boolean).join(", "));

export function page(title: string, body: H, opts: { shop?: Shop; nav?: "new" | "reels" | "shop"; script?: string } = {}): H {
  return html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title} | PostIt</title><meta name="theme-color" content="#16389c"><link rel="manifest" href="/static/manifest.json"><link rel="icon" href="/static/icon.svg"><link rel="apple-touch-icon" href="/static/icon-192.png"><link rel="stylesheet" href="/static/app.css"></head>
<body>${opts.shop ? shopBoard(opts.shop) : ""}<main>${body}</main>
${opts.shop ? html`<nav aria-label="Main"><a href="/new" ${opts.nav === "new" ? raw('aria-current="page"') : ""}>New reel</a><a href="/reels" ${opts.nav === "reels" ? raw('aria-current="page"') : ""}>My reels</a><a href="/shop" ${opts.nav === "shop" ? raw('aria-current="page"') : ""}>My shop</a></nav>` : ""}
${opts.script ? html`<script type="module" src="/static/${opts.script}"></script>` : ""}</body></html>` as H;
}
const errorBox = (e?: string | null) => html`<p class="error" role="alert" id="error" ${e ? "" : raw("hidden")}>${e ?? ""}</p>`;

export const login = (mode: "in" | "up", error?: string, phone = "") => page(mode === "in" ? "Log in" : "Create your login", html`
  ${board("Your product. A ready reel.", "Free for every local shop")}
  <p class="lead">Add one photo and a short video of what you sell. PostIt turns them into a reel with your shop name and WhatsApp number.</p>
  <form method="post" action="/${mode === "in" ? "login" : "signup"}" class="stack">
    ${errorBox(error)}
    <label>Mobile number<input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" required maxlength="16" value="${phone}" placeholder="98765 43210"></label>
    <label>Password<input name="password" type="password" autocomplete="${mode === "in" ? "current-password" : "new-password"}" required minlength="${mode === "in" ? 1 : 8}" maxlength="100">
      ${mode === "up" ? html`<small>At least 8 characters. Write it down, because there is no SMS reset yet.</small>` : ""}</label>
    <button class="main">${mode === "in" ? "Log in" : "Create my login"}</button>
  </form>
  <p class="switch">${mode === "in" ? html`New here? <a href="/signup">Create your login</a>` : html`Already have a login? <a href="/login">Log in</a>`}</p>
  <p class="fine"><a href="/privacy">Privacy</a> <a href="/terms">Terms</a></p>`);

export const shopForm = (s: Partial<Shop>, first: boolean, error?: string) => page("My shop", html`
  <h1>${first ? "Set up your shop" : "My shop"}</h1>
  <form method="post" action="/shop" class="stack" id="shop">
    ${errorBox(error)}
    <label>Shop name<input name="name" required maxlength="40" value="${s.name ?? ""}" placeholder="Lakshmi Sarees" autocomplete="organization"></label>
    <div class="two"><label>Area<input name="area" required maxlength="30" value="${s.area ?? ""}" placeholder="Ameerpet"></label>
    <label>City<input name="city" required maxlength="30" value="${s.city ?? ""}" placeholder="Hyderabad"></label></div>
    <label>WhatsApp number<input name="whatsapp" type="tel" inputmode="numeric" required maxlength="16" value="${s.whatsapp ? showPhone(s.whatsapp) : ""}"><small>Shown in every reel, so customers can message you.</small></label>
    <fieldset><legend>Language in your reels</legend><div class="choices"><label><input type="radio" name="lang" value="en" ${s.lang !== "hi" ? raw("checked") : ""}><span>English</span></label><label><input type="radio" name="lang" value="hi" ${s.lang === "hi" ? raw("checked") : ""}><span lang="hi">हिन्दी</span></label></div></fieldset>
    <button class="main">Save my shop</button>
  </form>
  ${first ? "" : html`<form method="post" action="/logout"><button class="plain">Log out</button></form>
  <details><summary>Delete my account</summary><p>This removes your login, shop, uploads and every reel straight away. It can't be undone.</p>
  <form method="post" action="/delete-account"><button class="danger">Delete my account</button></form></details>
  <p class="fine"><a href="/privacy">Privacy</a> <a href="/terms">Terms</a></p>`}`,
  { shop: { name: s.name || "Your shop name", area: s.area || "Area", city: s.city || "City" } as Shop, nav: "shop", script: "shop.js" });

export const newReel = (s: Shop, left: number, paused: boolean) => page("New reel", html`
  <h1>New reel</h1>
  ${paused ? html`<p class="note">New reels are paused for a little while. Your finished reels are still in My reels.</p>` : html`
  <form id="new" class="stack" data-min="${config.minVideo}" data-max="${config.maxVideo}">
    ${errorBox()}
    <label class="pick" id="photo-pick"><input type="file" name="photo" accept="image/jpeg,image/png,image/webp"><span class="pick-view"></span><span class="pick-text"><b>Add a photo</b><small>One product, close up, in good light</small></span></label>
    <label class="pick" id="video-pick"><input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,video/*"><span class="pick-view"></span><span class="pick-text"><b>Add a video</b><small>10 to 15 seconds. Hold the phone upright and move slowly around the product.</small></span></label>
    <label class="check"><input type="checkbox" name="consent"><span>I took these or may use them, and anyone shown has agreed.</span></label>
    <button class="main" type="submit">Continue</button>
    <div class="progress" hidden><progress max="100" value="0"></progress><p aria-live="polite">Uploading</p></div>
    <p class="fine">${left === 0 ? html`You've made all ${config.reelsPerDay} of today's reels. You can still add this one now and make it tomorrow.` : html`${left} of ${config.reelsPerDay} reels left today`}</p>
  </form>`}`, { shop: s, nav: "new", script: "new.js" });

const LABEL: Record<string, string> = { understanding: "Looking at it", needs_review: "Check the details", queued: "Waiting its turn", rendering: "Being made", ready: "Ready", failed: "Didn't work", refused: "Not accepted" };
export const reels = (s: Shop, list: Reel[]) => page("My reels", html`<h1>My reels</h1>
  ${list.length ? html`<ul class="reels">${list.map((r) => html`<li><a href="/reels/${r.id}"><span class="thumb">${r.status === "ready" ? html`<img src="/reels/${r.id}/cover.jpg" alt="" loading="lazy">` : ""}</span><span><b>${r.product || "New reel"}</b><small>${LABEL[r.status]}</small></span></a></li>`)}</ul>`
  : html`<p class="lead">Nothing here yet. Your first reel takes a photo, a short video and a couple of minutes.</p><a class="main" href="/new">Make a reel</a>`}`, { shop: s, nav: "reels" });

export const waiting = (s: Shop, r: Reel, ahead: number) => page("Making your reel", html`
  <div id="wait" data-id="${r.id}" data-status="${r.status}">
  <h1>${r.status === "understanding" ? "Looking at your product" : "Making your reel"}</h1>
  <progress max="100" ${r.status === "understanding" ? "" : raw(`value="${Math.max(3, r.progress)}"`)}></progress>
  <p class="lead" aria-live="polite" id="wait-text">${r.status === "understanding" ? "This usually takes under half a minute." : r.status === "queued" && ahead > 0 ? `${ahead} ${ahead === 1 ? "reel is" : "reels are"} ahead of yours.` : "This usually takes a minute or two."}</p>
  ${r.status === "understanding" ? "" : html`<p>You can close this page. Your reel will be in <a href="/reels">My reels</a>.</p>`}</div>`, { shop: s, script: "wait.js" });

export const review = (s: Shop, r: Reel, guess: string, error?: string) => page("Check the details", html`
  <h1>${guess ? "Is this right?" : "What is this product?"}</h1>
  <div class="preview"><img src="/reels/${r.id}/photo.jpg" alt="Your product photo"><p>${guess ? html`We think this is <b>${guess}</b>. Change it if we got it wrong.` : "We couldn't tell from the photo. Type its name and we'll do the rest."}</p></div>
  <form method="post" action="/reels/${r.id}/make" class="stack once">
    ${errorBox(error)}
    <label>Product name<input name="product" required maxlength="30" value="${r.product}"></label>
    <label>First line of the reel<input name="headline" required maxlength="40" value="${r.headline}"><small>Up to 6 words work best.</small></label>
    <div class="two"><label><span>Price <i>(optional)</i></span><input name="price" maxlength="20" value="${r.price}" placeholder="₹120"></label>
    <label><span>Offer <i>(optional)</i></span><input name="offer" maxlength="40" value="${r.offer}" placeholder="Open till 10 pm"></label></div>
    <fieldset><legend>Look</legend><div class="looks">${Object.entries(LOOKS).map(([k, [name, hint]]) => html`<label><input type="radio" name="style" value="${k}" ${k === r.style ? raw("checked") : ""}><span class="look look-${k}"><b>${name}</b><small>${hint}</small></span></label>`)}</div></fieldset>
    <button class="main">Make my reel</button>
  </form>
  <form method="post" action="/reels/${r.id}/delete"><button class="plain">Discard this reel</button></form>`, { shop: s, script: "once.js" });

export const ready = (s: Shop, r: Reel) => page(r.product, html`
  <h1>${r.product}</h1>
  <video class="reel" src="/reels/${r.id}/reel.mp4" poster="/reels/${r.id}/cover.jpg" controls playsinline preload="metadata"></video>
  <div class="stack" id="ready" data-src="/reels/${r.id}/reel.mp4">
    <button class="main" id="share" hidden>Share</button>
    <a class="main" id="download" href="/reels/${r.id}/reel.mp4?download=1">Download</a>
    <label>Caption for your post<textarea id="caption" rows="9" readonly>${caption(r, s)}</textarea></label>
    <button class="second" id="copy">Copy caption</button>
  </div>
  <section class="ask" id="asked">${r.posted ? html`<p>${r.posted === "yes" ? "Good. Thanks for telling us." : "Thanks for telling us."}</p>` : html`<form method="post" action="/reels/${r.id}/posted"><p>Did you post it?</p><button class="second" name="v" value="yes">Yes</button><button class="second" name="v" value="no">No</button></form>`}</section>
  ${r.info ? html`<form method="post" action="/reels/${r.id}/another" class="once"><button class="second wide">Try another style</button></form>` : ""}
  <p class="fine">Save it to your phone. We keep reels for ${config.reelDays} days and your uploads for ${config.uploadDays}.</p>
  <form method="post" action="/reels/${r.id}/delete"><button class="plain">Delete this reel</button></form>`, { shop: s, script: "ready.js" });

export const problem = (s: Shop, r: Reel) => page("Reel problem", html`
  <h1>${r.status === "refused" ? "We can't make this one" : "That didn't work"}</h1><p class="lead">${r.error}</p>
  ${r.status === "failed" && r.info && r.product ? html`<form method="post" action="/reels/${r.id}/retry" class="once"><button class="main">Try again</button></form>` : html`<a class="main" href="/new">Start a new reel</a>`}
  <form method="post" action="/reels/${r.id}/delete"><button class="plain">Delete this</button></form>`, { shop: s, script: "once.js" });

export const message = (title: string, text: string) => page(title, html`${board("PostIt")}<h1>${title}</h1><p class="lead">${text}</p><a class="main" href="/">Go to PostIt</a>`);

export const privacy = (ai: string) => page("Privacy", html`${board("PostIt")}<h1>Privacy</h1>
  <p>We store your mobile number, a scrambled form of your password, your shop details, the photos and videos you add, and the reels made from them.</p>
  <h2>What we use them for</h2><p>Only to make and show you your reels. Only you can open them here. We don't sell them or show them to anyone else.</p>
  <h2>Understanding your product</h2><p>${ai === "claude" ? "Your photo and small stills from your video are sent to Anthropic, an AI company, which works out what the product is. Your phone number and shop details are not sent." : "Your photo and video are looked at by a program on our own computer. They are not sent to another company."}</p>
  <h2>How long we keep things</h2><p>Uploads are deleted after ${config.uploadDays} days and reels after ${config.reelDays} days. Location data inside photos is removed when we prepare them.</p>
  <h2>Deleting everything</h2><p>Open My shop and choose Delete my account. Your login, shop, uploads and reels are removed straight away.</p><p><a href="/">Back</a></p>`);
export const terms = () => page("Terms", html`${board("PostIt")}<h1>Terms</h1>
  <p>PostIt is free. You can use the reels you make for your shop anywhere, including paid adverts. The music was made for PostIt, so you don't need to credit anyone.</p>
  <h2>What you're responsible for</h2><p>Use only photos and videos you may use, and make sure people shown have agreed. Prices, offers and claims in a reel are yours, so check them before posting.</p>
  <h2>What we don't make reels for</h2><p>Adult content, weapons, illegal drugs, tobacco, hateful content, or anything unsafe for children.</p>
  <h2>Limits</h2><p>There is a daily limit on reels so that PostIt can stay free. The service may be paused or changed, so download the reels you want to keep.</p><p><a href="/">Back</a></p>`);
