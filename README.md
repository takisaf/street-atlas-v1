# Street Atlas

Street interventions worldwide, pinned to the street they changed. Next.js + Mapbox, hosted on Vercel.
The data lives in a Google Sheet, photos in Google Drive, and published photos in Vercel Blob.

## How the flow works

1. **Street Scout (daily, Claude)** adds candidate rows to the Sheet with `review = pending`.
2. **You review in the Sheet.** Set `review` to `approved` or `rejected`. Only approved streets get a photo.
3. **You pick the photo.** Paste the link of the photo you want in `photo_pick`: a Wikimedia Commons file page, a Flickr photo page, a Mapillary link, a Google Drive file, or any image or web page. For Commons, Flickr (when `FLICKR_API_KEY` is set) and Mapillary, the author and licence are read from the source, and a licence that doesn't allow reuse here (non-commercial, no-derivatives) is refused. For any other link, type who took the photo and its licence in `photo_pick_credit`, or the photo is held; a credit there always replaces the one read from the source. Your pick counts as your approval of the photo.
4. **Photo run (09:00 UTC, Vercel cron, or the "Fetch photos now" button)** downloads each new or changed pick and frames it on street level: anything taller than 16:9 is cut to a 16:9 frame that sits low in the picture, so the street shows rather than the sky, and its credit then says `cropped`, as the licences ask. It saves `pick.jpg` and `pick.txt` (link and credit) in the street's Drive folder (replaced, never copied) and writes `ready` or `held` with the reason in `photo_status`. Nothing is searched for. To use a photo file of your own instead, leave `photo_pick` empty and drop an image named `cover.jpg` (or `cover.png`) into the folder, with its credit in `cover-credit.txt`.
5. **Publish (18:00 UTC, Vercel cron, or the "Publish now" button)** copies the picked photo (or cover) of every approved street to Vercel Blob at web size, writes `photo_url` and `photo_credit` back to the Sheet and refreshes the site. A photo made from an older link is never published, and a held pick leaves the live photo as it is. Clearing `photo_pick` also leaves the live photo as it is.

**Photo rule:** on the live site a project appears only when it is approved **and** has a published photo. Locally and on preview deployments everything shows, with a "photo pending" placeholder.

The `photo_pick` and `photo_pick_credit` columns are added to the Register tab by the first photo run, if they are missing. The older `photo_candidate` and `photo_review` columns are no longer used and can be deleted.

The Sheet has one row per record. Rows with the same `id` are one street, so a street page builds a timeline over time.

## Setup (about 30 minutes, once)

### 1. Sheet and Drive (already done)
- Drive folder `Street Atlas`, with `projects` inside: `DRIVE_ROOT_FOLDER_ID=1sKS2rq4Gn0v2l52EQPnwI2mdRuCw3Ovv`
- Sheet "Street Atlas register", with 58 records, all `pending`: `GOOGLE_SHEET_ID=1a3XcXkrghhudSneCZAG7iX4z1UsNhIYuZhRhY5rFejE`
- Tab **Register**: one row per record. Dropdowns on `layer`, `status`, `evidence` and `review`.
- Tab **Categories**: the names, definitions and colours of every category. The site uses "Your name" when it is filled, otherwise "Current name". Never change a key in column B on its own: the register and the code use it.

### 2. Google access
- In Google Cloud Console: create a project, enable **Google Sheets API** and **Google Drive API**.
- OAuth consent screen: External, add yourself as a test user, then set publishing status to **In production**. In "Testing" mode the token expires after 7 days. You will see an "unverified app" warning when you sign in; that's expected for your own app.
- Credentials → Create OAuth client ID → **Web application**, authorised redirect URI `http://localhost:5173` → copy the ID and secret.
- On your computer: `npm install`, then `GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run google-token`, sign in, copy the printed `GOOGLE_REFRESH_TOKEN`.

### 3. Mapbox
- Your default public token is already in `.env.local` (not committed to git), so `npm run dev` shows the map straight away.
- For the live site, create a second public token at account.mapbox.com with your Vercel domain under URL restrictions, and put that one in Vercel as `NEXT_PUBLIC_MAPBOX_TOKEN`. Anyone can copy a public token from the page source, and usage bills to your account, so the restriction matters.

### 4. GitHub and Vercel
- Push this folder to a new GitHub repo, then import it in Vercel.
- Vercel project → **Storage → Create → Blob**. This adds `BLOB_READ_WRITE_TOKEN`.
- Vercel project → Settings → Environment Variables: add everything in `.env.example`. `CRON_SECRET` is any long random string.
- Deploy. The two cron jobs in `vercel.json` start automatically.
- Optional while you fill it: Settings → Deployment Protection, to keep the site private.

### 5. "Publish now" button in the Sheet (optional)
Extensions → Apps Script, paste and save, then reload the Sheet:

```js
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Street Atlas')
    .addItem('Fetch photos now', 'fetchPhotos')
    .addItem('Publish now', 'publish')
    .addToUi();
}
const SITE = 'https://YOUR-SITE.vercel.app';
const KEY = 'YOUR_CRON_SECRET';
function fetchPhotos() { SpreadsheetApp.getUi().alert(UrlFetchApp.fetch(SITE + '/api/cron/fetch-photos?key=' + KEY).getContentText()); }
function publish() { SpreadsheetApp.getUi().alert(UrlFetchApp.fetch(SITE + '/api/cron/publish?key=' + KEY).getContentText()); }
```

## Urban fabric (pilot cities)

From city zoom (about 8.5) the map draws the urban fabric of each pilot city as quiet background under the street pins. There is no switch for it on screen. What is drawn is set in `FABRIC_SHOW` in `lib/fabric.ts`.

| Layer | Default | What it shows | Source |
|---|---|---|---|
| Edges (barriers) | On | Rail, canals and rivers, motorways and trunk roads, and from zoom 14 the crossings (bridges, underpasses) where main streets pass them | `public/fabric/<city>.json`; motorways live from Mapbox Streets |
| Clusters | On | Areas cut apart by rail, water and large open land (parks, forest, airfields, big industrial sites), with working names | `public/fabric/<city>.json` |
| Rail and tram stops | Off | Rail, metro, light rail and tram stops (no buses). Not part of edges | Mapbox Streets `transit_stop_label` |

The site is light by default; the header switch turns on dark mode and remembers the choice in that browser. On phones the layer card (school streets, traffic calming and so on) is hidden.

Click a cluster to see its name, size and the atlas streets inside it. Street pages in a pilot city show their cluster and the other streets in it.

**Berlin** is built by `scripts/fabric/build_berlin.py` (Python 3, `pip install shapely numpy`):

```
python3 scripts/fabric/build_berlin.py
```

It downloads the BBBike data set (github.com/eserte/bbbike), cuts the city into clusters, merges pieces under 0.35 km² into a neighbour, extends rail lines that stop at tunnel portals until they meet the next barrier, and names each cluster after the districts (Ortsteile) it covers. Tuning values sit at the top of the script.

Known gaps in this first build:
- BBBike has no motorways, so the A100, A111, A113, A114 and A115 are drawn but don't cut clusters. The outer clusters (Rudow, Blankenfelde, Reinickendorf) are too big until an OpenStreetMap build adds them.
- BBBike data is GPL-2, so `public/fabric/berlin.json` is GPL-2 too. An OpenStreetMap build would be ODbL instead.
- Cluster names are working names for the Friday review.

To add a city, write its build script, put the output in `public/fabric/`, and add it to `FABRIC_CITIES` in `lib/fabric.ts` (and to `lib/fabric-server.ts` for street pages).

## Policy context (pilot cities)

Policy never draws on the map. It shows as tags on street pages ("Policy context", each linking to its source) and in cluster popups (rules that cover at least a quarter of the cluster, or run 300 m or more through it).

First build covers two types: **speed limits and slow zones**, and **neighbourhood schemes** (Kiezblocks, slow zones, living streets, school streets).

`python3 scripts/policy/build.py berlin` (or `new-york`) reads downloaded files from `scripts/policy/input/<city>/` (not committed) and writes `public/policy/<city>.json`. Missing inputs are skipped, so a city can be built in parts. It also writes `public/policy/<city>.clusters.json`, a small summary the map reads for cluster popups; the full file is only read on the server.

| City | File | What it is | Where from |
|---|---|---|---|
| New York | `speed_limits.geojson` | Street segments with their speed limit; only below 25 mph is kept | NYC DOT VZV Speed Limits (NYC Open Data) |
| New York | `slow_zones.geojson` | Neighborhood Slow Zone areas, tagged as a neighbourhood scheme with zone name and year | NYC DOT VZV Neighborhood Slow Zones |
| Berlin | `osm_speed.geojson` | Streets tagged maxspeed 30 or lower | OpenStreetMap (Overpass) |
| Berlin | `osm_living_streets.geojson` | Living streets (Spielstraßen) | OpenStreetMap (Overpass) |
| Both | `schemes.geojson` | Hand-drawn scheme areas, each with `label`, `status`, `source`, `source_url` | District and city decisions |

Policy data stays out of the Sheet and the weekly review: it is rebuilt when a city's sources change.

## Results, street facts and the agent layer

Two more Sheet tabs feed each street page, one row per figure:

- **Evidence**: `id, metric, unit, before, after, change, period, method, measured_by, grade, source_url, verified_date, notes`
- **Spec**: `id, field, before, after, unit, grade, source_url, verified_date, notes` (fields such as `lane_width`, `parking_spaces_removed`, `cost`, `legal_instrument`; labels in `lib/record.ts`)

- **Section**: `id, stage, order, band, label, before, value, unit, grade, source_url, verified_date, notes, checked` draws the **Street proportions** block (see below)

`grade` is one of **Measured**, **City data**, **Observed**, **Estimated**, **Not found**. A missing figure is a row graded Not found, never a guess.

### Street proportions (Section tab)

Each street page can show a before-and-after cross-section, drawn to scale, with a few headline numbers above it.

- `stage` **before** or **after**: one row per band, left to right by `order`. `value` in `m` draws widths across the street; `value` in `m²` draws shares of the street's area instead (use one unit per street).
- `band`: `sidewalk`, `plaza`, `waiting`, `seating`, `shared`, `green`, `bike`, `transit`, `traffic`, `roadway`, `parking`, `loading`, `car`, `median`. The band sets the colour and whether it counts as space where people come first (walking, staying, shared, planting, cycling). `label` is the name shown.
- `stage` **key**: a headline number (`band` such as `length`, `area`, `people_area`, `green_share`), with an optional `before`.
- `checked`: write **yes** once you've checked a row. The live site shows only checked rows. Preview deployments don't read the Sheet (its keys are set for Production only), so they show the starter copy in `data/seed.json`, which can carry a `section` list for the same purpose; unchecked figures there are hatched and marked.

Every street record is published three ways from `lib/record.ts`: the page, JSON-LD in the page head, and Markdown at `/street/<id>.md`. Also served: `/llms.txt`, `/sitemap.xml`, `/robots.txt` (AI crawlers allowed), and list pages `/layers/<layer>` and `/cities/<city>`. Set `SITE_URL` in Vercel when the custom domain is connected.

Licence: records CC BY 4.0, except OpenStreetMap fields (ODbL) and photos, which keep their own licences.

## Sheet columns

`hook`: one short line per street, saying what they did, with no outcome or figures (for example "Dumbo turned a parking lane into a public plaza."). Shown in the map popup and above the street record. Only the first filled row of a street is used. Empty: the page shows no lead line and the popup falls back to the latest result.


| Column | Filled by | Notes |
|---|---|---|
| id | Street Scout | Lowercase slug, e.g. `bologna-trento-trieste`. Same id = same street. |
| street, city, country, scope | Street Scout | `city` may carry a borough: `London (Hackney)` |
| lat, lon | Street Scout | Approximate; correct them before approving |
| layer | Street Scout | school · calming · parklet · superblock · furniture · curb · placemaking |
| status | Street Scout | planned · trial · permanent · removed. **removed** streets stay in the register (say why in `result`) but are hidden on the site. Older values still work: proposed → planned, pilot → trial, program → permanent, reversed → removed, contested → trial |
| status_checked | **You** | Date you last confirmed the status (YYYY-MM-DD). Shown as "Status as of" on the street page; empty uses the newest `date_found` |
| evidence | Street Scout | measured · survey · outputs · none |
| type, serves, result, source_url, date_found | Street Scout | One record |
| review | **You** | pending · approved · rejected |
| photo_status, drive_folder_id, photo_url, photo_credit, photo_drive_file | Automation | Don't edit by hand |
| photo_pick | **You** | Link of the photo you chose for an approved street |
| photo_pick_credit | **You** | Who took it and its licence. Needed for links other than Commons, Flickr and Mapillary |
| notes | You | Free text |

## Limits to know
- Vercel Hobby is for non-commercial use only. Move to Pro when the site goes public. Hobby allows one run per day per cron job, which this setup fits.
- Mapbox: 50,000 free map loads a month.
- The photo run handles up to 8 new picks a run and publish up to 25; any extra are processed on the next run.

## Local development
`cp .env.example .env.local`, fill in at least the Mapbox token, then `npm run dev`. Without Sheet credentials the app reads `data/seed.json`.
