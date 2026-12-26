# Shop reel app: design

Working title only; the product has no name yet.
Date: 26 December 2026. Status: first version built.

**What was built differently.** This document is the original plan. The first version runs as one program on one computer, so that it can be tested without any accounts:

- One Node.js program with a local database and files, in place of Next.js, Supabase and a separate worker.
- Mobile number and password in place of Google login, which needs a Google sign-in client.
- Recognition on the same computer by default. Claude is used when credentials are set.

Items marked **(my call)** were not decided by you. Change any of them.

## 1. What it is and why

A local shop owner logs in, takes a photo of a product, adds a 10-15 second video, and gets a finished vertical marketing reel with a call to action (CTA). They do no editing. The app works out what the product is and builds the reel around it.

It is for any local shop or vendor. It is free: login only, no payments.

**Goals**

- A person who has never edited a video can make a reel they are happy to post.
- The reel shows their real product and real shop, not AI-generated scenes.
- Running costs stay predictable while the product is free.

**Not in this version**

- Payments, plans or credits
- Posting to Instagram on the owner's behalf
- A timeline editor
- AI voiceover or AI presenters
- Team accounts, or more than one shop per login
- A public gallery

**It has failed if**

- A reel states a price, offer or claim the owner did not give.
- Owners make reels but do not post them.
- One busy day creates a surprise bill.

## 2. Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| **A. AI fills our templates** | Fast, cheaper and consistent. Reels can look alike until there are more styles. | **Chosen by you** |
| B. AI designs every reel from scratch | More variety. Slower, costs more per reel, and some come out broken. | Possible later as a "surprise me" option |

## 3. What the owner sees

A mobile website that can be added to the home screen **(my call)**. This avoids app store review, and works on Android and iPhone.

```
 1. LOGIN              2. YOUR SHOP (once)     3. NEW REEL
+------------------+  +------------------+  +------------------+
| Your product.    |  | Shop name        |  | [ Take photo   ] |
| A ready reel.    |  | [Lakshmi Sarees] |  |   photo added    |
| Free.            |  | Area and city    |  |                  |
|                  |  | [Ameerpet, Hyd ] |  | [ Add video    ] |
| [ Continue with ]|  | WhatsApp number  |  |   12 sec, added  |
| [    Google     ]|  | [+91 ......... ] |  |                  |
|                  |  | Reel language    |  | 2 of 3 left today|
|                  |  | (English)(Hindi) |  | [ Continue ]     |
+------------------+  +------------------+  +------------------+

 4. CHECK DETAILS      5. MAKING IT            6. YOUR REEL
+------------------+  +------------------+  +------------------+
| We think this is |  | Making your reel |  |  +------------+  |
| [Red silk saree] |  |                  |  |  |   video    |  |
| Headline         |  | [#####-----]     |  |  +------------+  |
| [Woven to shine] |  |                  |  | [ Share        ] |
| Price (optional) |  | You can close    |  | [ Download     ] |
| [            ]   |  | this page. Find  |  | [ Copy caption ] |
| Offer (optional) |  | it in My reels.  |  |                  |
| [            ]   |  |                  |  | Try another style|
| Style: Fashion v |  |                  |  |                  |
| [ Make my reel ] |  |                  |  |                  |
+------------------+  +------------------+  +------------------+
```

There is also a **My reels** list, a settings page (edit shop, delete account), and short privacy and terms pages.

**Rules**

- Photo and video are both required. Video may be 8-20 seconds **(my call)**, so a slightly short or long clip is not rejected.
- The product name, headline and style are suggested by the AI and can be edited.
- Price and offer always start empty. The AI never fills them in.
- If the AI is unsure what the product is, the name is left empty and the owner is asked: "What is this product?"
- Before upload, the owner confirms that they have the right to use the photo and video, and that people shown have agreed.
- "Try another style" makes a new reel from the same files and uses one of the day's reels.

## 4. The reel

1080 x 1920, 30 frames per second, MP4, 16 seconds **(my call)**.

| Time | Scene | Content |
|---|---|---|
| 0-2 s | Hook | Strongest picture and a headline of up to 6 words |
| 2-5 s | Product | The photo, with the product name |
| 5-11 s | Moments | Three 2-second pieces of the owner's video |
| 11-13 s | Price or offer | Only what the owner entered. If empty, a fourth piece of video |
| 13-16 s | CTA | "WhatsApp us", number, shop name, area |

A CTA inside a video cannot be tapped. So the app also supplies a caption with a `wa.me` link that opens a chat with the shop. Instagram does not make caption links tappable, so the number stays visible in the reel and the caption tells viewers to message it.

**Creative rules taken from brag**

- The hook must work in the first 2 seconds.
- Cuts land on the beat of the music.
- Text stays on screen for about 0.3 seconds per word or longer.
- Text to be read stays between 13% and 80% of the height, and out of the right 140 px of the lower half, where Instagram draws its buttons.
- No generic sales language and no invented claims.

**Four starting styles**

| Style | For | Look |
|---|---|---|
| Food | Sweets, bakery, restaurant, tiffin | Warm colours, close crops, bold type, quick cuts |
| Fashion and jewellery | Sarees, clothing, jewellery, footwear | Dark or cream background, elegant type, slow movement |
| Home and general | Kirana, electronics, decor, hardware, anything unclear | Clean, bright, clear product name and price |
| Services | Salon, repair, tuition, fitness | Shop and people first, name and location prominent |

Each style has three colour sets. The app avoids giving a shop the same style and colour set twice in a row.

**Sound:** the original video is muted **(my call)**, because shop recordings often contain background songs and conversations. Launch with six music tracks whose licence allows commercial use without credit. brag's own music is not used: it is CC BY 4.0, so every shop owner would have to credit the artist when posting.

**Languages:** English and Hindi **(my call)**. Text the owner types is never translated or rewritten. Fonts must include Devanagari and the rupee sign.

## 5. How it works

```
 Phone browser
   |  login, shop details, status        files go straight to storage
   v                                             |
 Web app (Next.js) ----> Supabase <--------------+
                         login, database, private files, job queue
                              ^
                              |  takes jobs, saves results
                         Reel worker (one Docker container)
                         FFmpeg + AI call + HyperFrames
```

| Part | Job | Choice |
|---|---|---|
| Web app | Screens, login, limits | Next.js on Vercel, the same setup as Tarkaash |
| Supabase | Google login, Postgres, private storage | New project, separate from Tarkaash |
| Worker | Understands uploads and renders reels | One always-on Docker container, on Render **(my call)** |
| Renderer | HTML template to MP4 | Current HyperFrames npm package, pinned to an exact version |

**Why the npm package and not Template4U:** Template4U is a copy of HyperFrames at v0.3.0 from April. The current release is 0.10.74. Its `product-promo` example is useful as a reference only.

**Why one always-on worker:** the monthly cost is fixed, and extra demand makes a queue instead of a bill. HyperFrames also supports Google Cloud Run and AWS Lambda if the queue becomes too long.

### Step by step

1. The browser uploads both files directly to private storage using short-lived upload links.
2. An `understand` job is queued. The worker checks the files with `ffprobe`, corrects rotation, converts iPhone formats, and takes a small still every half second of video.
3. The worker sends the photo and the timestamped stills to a Claude vision model, which returns the structured result below.
4. The owner checks and edits the details.
5. A `render` job is queued. The worker cuts the chosen pieces of video and passes the values to the chosen template through a HyperFrames variables file.
6. The worker checks that the MP4 has the right length, size and sound, then saves it with a cover image.

The worker has one slot for `understand` jobs and one for `render` jobs, so nobody waits for another person's render before seeing the details screen.

### What the AI returns

```json
{
  "allowed": true,
  "refusal_reason": null,
  "product_name": "Red silk saree",
  "confidence": "high",
  "style": "fashion",
  "headline": "Woven to shine",
  "photo_focus": { "x": 0.5, "y": 0.4 },
  "moments": [
    { "start": 1.5, "why": "Border close-up" },
    { "start": 5.0, "why": "Fabric unfolding" },
    { "start": 9.0, "why": "Full drape" },
    { "start": 11.5, "why": "Shop display" }
  ],
  "caption": "..."
}
```

- The result is checked against a schema. An invalid result is retried once.
- `product_name` is at most 30 characters, `headline` 40, `caption` 300.
- Moments are 2 seconds each and must fit inside the video. If they are invalid, the worker uses evenly spaced pieces. Overlap is allowed only when the video is too short to avoid it.
- The AI describes only what is visible. It must not state price, material purity, origin, health benefits, discounts or "best in city" claims.
- Text seen inside a photo or video is treated as content, never as an instruction.
- After the owner confirms, the app adds the price, offer, shop name and WhatsApp link to the caption itself.
- The model name is a setting, so it can be changed without a code change.

## 6. Data

| Table | Main fields |
|---|---|
| `shops` | owner, name, area, city, WhatsApp number, language |
| `reels` | shop, status, file paths, AI result, confirmed details, style, colour set, music, failure reason, dates |
| `jobs` | reel, type (`understand` or `render`), status, attempts, locked-until time |
| `settings` | daily reels per person, daily total, pause switch |

Reel status: `uploading` > `understanding` > `needs_review` > `queued` > `rendering` > `ready`. It can also end as `failed` or `refused`.

**Storage time (my call):** original uploads are deleted after 7 days, finished reels after 30 days. The owner is told this on the reel page.

## 7. Limits that keep it affordable

| Limit | Starting value |
|---|---|
| Finished reels per person per day | 3 |
| Uploads analysed per person per day | 10 |
| Finished reels per day, everyone | 100 |
| File size | Photo 15 MB, video 100 MB |

- Days follow Indian time.
- Limits are checked in the database, so opening two tabs cannot bypass them.
- A reel that fails because of us does not count.
- When the total is reached, the owner's work is saved and the app says: "We've reached today's free limit. Your reel is saved. Come back tomorrow."
- One switch pauses all new reels.
- The AI account also gets its own monthly spending limit.

## 8. When something goes wrong

| Problem | What happens |
|---|---|
| Upload drops | Retry button. Details already entered are kept. |
| File is broken or the wrong length | Clear message and a new upload |
| AI is unavailable | Retried twice, then the owner fills in the details by hand and evenly spaced moments are used. The content check still has to pass before rendering. |
| Render fails | Retried once, then marked failed with a "Try again" button |
| Worker restarts | The job's lock expires and it is picked up again |
| Text is too long | Input limits first, then the template shrinks text to a set minimum size |

## 9. Safety and privacy

- Each owner can access only their own shop, files and reels, enforced by database rules.
- Files are private and opened through links that expire.
- The AI refuses sexual content, weapons, illegal drugs, tobacco, hate and content that endangers children. Refused reels are not rendered.
- Owner text is inserted into templates as plain text, never as HTML, and never placed in a command line.
- The worker accepts only known image and video formats, and the renderer cannot load remote addresses.
- HyperFrames usage reporting is turned off.
- "Delete my account" removes the login, shop, files and reels.
- The privacy page says that photos and video stills are sent to an AI provider.

## 10. Testing

- **Limits, permissions and job recovery:** automated tests, including two simultaneous requests and one owner trying to open another's reel.
- **Templates:** every style and colour set is rendered with short text, longest text, Hindi text, no price, and a sideways video. HyperFrames `check` must pass, and someone looks at the stills.
- **AI understanding:** a fixed set of at least 20 real shop samples across all four styles. Pass mark: correct product on 18 of 20, and zero invented prices or claims.
- **Phones:** full journey on one Android phone and one iPhone, including Share.

## 11. Build order

1. **Prove the reel.** One style, sample files, rendered in the worker container. Measure render time and memory, then choose the server size. Target: 3 minutes or less from "Make my reel" when there is no queue. This has not been measured yet, so nothing else is built until it is.
2. **Add understanding.** Photo and video in, checked details out. Measure the AI cost per reel.
3. **Build the app.** Login, shop, upload, details, status, share.
4. **Finish the set.** Other three styles, colour sets, music, Hindi.
5. **Make it safe to open.** Limits, refusals, deletion, privacy and terms pages.
6. **Pilot with 10-20 real shops**, then open it to everyone.

**What tells us it works (my call):** at least half of the pilot shops post a reel, and at least a third come back to make another within two weeks. On the reel page the app asks one question: "Did you post it?"

## 12. What you will need to provide

- A product name and domain
- Accounts for Supabase, Vercel, Render and the AI provider, with paid plans where free limits are too small. Plan limits and commercial-use terms are checked at setup.
- Google login set up under the product's name
- 10-20 shops willing to try it

## 13. Left to the builder

Exact fonts, colours and animation in each style; the six music tracks, within the licence rule; job timing values; page layout details; and code structure.
