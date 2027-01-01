# PostIt

A free app for local shops. The owner adds one product photo and a 10 to 15 second video. PostIt works out what the product is and makes a vertical reel that keeps their voice.

## The website (Vercel)

One page. The owner adds a photo and a video. `src/box.ts` studies them and writes a prompt in English, Hindi and Telugu (`web/words.js`). The owner picks a language, changes any highlighted words and taps **Generate**. Only once both files are in does `api/start.js` start a machine ([Vercel Sandbox](https://vercel.com/docs/sandbox)) just for that reel. The page sends the files straight to it, and the machine is wiped within 15 minutes. Nothing runs when nobody is using it. There is no login and nothing is stored, so the owner has to download the reel.

To deploy, import this repository in Vercel and press Deploy. Change no settings: `vercel.json` has them. Each deployment sets up one machine, makes a test reel on it and saves a copy that every submission starts from (`api/_prepare.js`). If the test reel fails, the deployment fails and the live site stays as it was.

Limits: 5 reels a day per phone, 20 per internet address (`api/start.js`), plus the Sandbox allowance of the Vercel plan. One reel takes three to four minutes on a 4-processor machine.

### How a reel is edited

`template/looks.json` holds four saved edits: Spotlight, Kinetic, Studio and Sticker. Each one says which scenes, zooms, transitions and sounds it uses, and `template/reel.html` draws them. The kind of product picks the edit (`src/reel.ts`). `src/plan.ts` fits it to the video: the product and the words appear as they are said, and the strongest fact, such as a price, gets a scene of its own. The voice is cleaned (`src/voice.ts`), the picture is steadied and graded (`src/studio.ts`), and the speaker is cut out so that words can stand behind them (`src/person.ts`).

The rest of this file is about the full app with logins and saved reels, which runs on one computer or server.

Every edit also follows a few rules that hold for short selling videos:

- **The owner's best line opens the reel.** An offer, something free, or how it is made. The price is kept for its own scene later.
- **Long pauses are taken out.** The voice detector and the recognised words both have to agree that it is quiet, so no word is cut. The picture changes size at each join.
- **Close-ups come before the price.** Up to two details are taken from the product photo. Photos that are too small, too plain, or show a face get none.
- **Key words stay clear of Instagram's buttons**: above the bottom 420 pixels, and away from the right edge low on the screen.

### Ready for Instagram

Nothing is posted yet. `src/instagram.ts` prepares what a posting tool needs, and the machine serves it once the reel is ready:

| Address | What it is |
| --- | --- |
| `reel.mp4` | H.264 and AAC, index at the front, no edit lists |
| `cover.jpg` | The opening picture, for `cover_url` |
| `status` → `reel.caption` | The owner's lines and a few tags |
| `status` → `reel.instagram.ok` | Whether the file passed the checks |

The posting tool needs a professional Instagram account (business or creator) and a Meta app with `instagram_business_content_publish` or `instagram_content_publish`. Meta allows 100 posts a day per account through its API. A cover is fetched by Meta from a public address.

The machine is thrown away after each reel, so a posting tool has to fetch these files, or upload them to Instagram, before the owner leaves the page.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.19 or newer, and FFmpeg:

- Mac: `brew install ffmpeg`
- Windows: `winget install ffmpeg`
- Ubuntu: `sudo apt install ffmpeg`

Then:

```bash
git clone https://github.com/Rrachet/PostIt.git
cd PostIt
npm install
npm run doctor
npm start
```

Open http://localhost:3000. `npm run doctor` says what is missing, and fetches the Chrome that makes the reels if you don't have it. The first start downloads the recognition model, about 200 MB, once.

**On your phone:** connect it to the same Wi-Fi and open the "On your phone" address that `npm start` prints. Download works there. The Share button needs https, so it only appears in Codespaces or once PostIt is hosted.

## Run it on GitHub

On the repository page choose **Code**, then **Codespaces**, then **Create codespace**. When setup finishes, PostIt starts by itself and opens on port 3000. To let someone else try it, open the **Ports** tab, right-click port 3000 and set its visibility to Public. It stops when the codespace goes to sleep, so this is for testing, not for real shops.

## How it works

1. The photo and video are checked, turned the right way up and stripped of location data.
2. The product is recognised, and the best moments of the video are picked.
3. The owner checks the name, first line, price, offer and look.
4. HyperFrames renders the reel from `template/index.html`, and it is checked before the owner sees it.

A reel never shows a price or offer the owner didn't type. Everything lives in `.data/`: the database, uploads and reels. Uploads go after 7 days, reels after 30.

## Recognition

By default a model on your own computer picks from the list in `src/catalogue.ts`. It is free and nothing leaves the machine. If it isn't sure, the owner types the name.

Claude can be used instead. It can recognise things that aren't on the list and write lines for the exact product, but it costs money per reel, and photos and video stills go to Anthropic. It turns on when credentials are set:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

With `ant auth login`, also set `ANTHROPIC_PROFILE` to your profile's name (usually `default`). The default model needs 30-day data retention on your account. If Claude can't be reached, the on-device model takes over.

## Settings

Put these in a `.env` file or the environment. Never commit `.env`.

| Name | Default | What it does |
|---|---|---|
| `PORT` | 3000 | Web address port |
| `DATA_DIR` | `.data` | Where everything is stored |
| `REELS_PER_DAY` | 3 | Reels per owner per day (Indian time) |
| `UPLOADS_PER_DAY` | 10 | New products per owner per day |
| `TOTAL_REELS_PER_DAY` | 100 | Reels for everyone together per day |
| `AI_MODE` | `auto` | `auto`, `claude`, `local` or `off` |
| `AI_MODEL` | see `src/config.ts` | Which Claude model |

## Looking after it

```bash
npm run admin -- stats
npm run admin -- pause
npm run admin -- resume
npm run admin -- reset-password 9876543210
npm test
```

## Put it online

Use any Linux server with Docker, 2 CPUs and 4 GB of memory. Point your domain at the server's address, then:

```bash
git clone https://github.com/Rrachet/PostIt.git && cd PostIt
SITE=your-domain.com docker compose up -d --build
```

Caddy sets up https by itself. No domain yet? For a server at 203.0.113.7, use `SITE=203-0-113-7.sslip.io`. To update, run `git pull` and the second line again. Admin commands become `docker compose exec app npm run admin -- stats`.

On a host with its own proxy, set `CLIENT_IP_HEADER` to the header that carries the visitor's address, or everyone shares one login limit.

## Before real shops use it

- **Phone numbers aren't checked by SMS**, so someone could sign up with a number that isn't theirs. Forgotten passwords need the command above.
- **Backups.** Nothing backs up `.data/` yet.
- The privacy and terms pages are plain drafts. Have someone qualified read them.

Fonts, music and libraries are credited in `template/CREDITS.md`.

## How a reel is made

1. **Understand.** `src/looker.ts` recognises the product and picks the best shots. `src/studio.ts` finds where the owner is talking. `src/transcribe.ts` writes down the words in Hindi, Telugu or English, on the same machine, with the time of each. `src/words.ts` turns prices into figures and picks out the facts: price, offer, delivery, material. The owner can correct the words before generating.
2. **Photo.** `src/cutout.ts` removes the background with BiRefNet lite. If there is no clean cut-out, the tidied photo is used in a window.
3. **Video.** FFmpeg steadies, cleans and sharpens it. Small or sideways video sits in a card, so it isn't stretched until it blurs.
4. **Sound.** The voice is cleaned and made louder, and the music drops under it. With no voice in the video, the music plays alone. Subtitles follow the voice word by word, in the caption style of each Template4U look, and the facts fill the screen as they are spoken.
5. **Reel.** `src/reel.ts` fills `template/reel.html` with the prompt and renders it with HyperFrames. The four looks (Play Mode, Warm Grain, Swiss Grid, Vignelli) and the shimmer, grain and grid wipe effects come from [Template4U](https://github.com/Rrachet/Template4U). `scripts/template4u.mjs` fetches the effects again at every deployment.

The background remover needs about 6 GB of memory for ten seconds, so each AI step runs in its own process, one after the other.
