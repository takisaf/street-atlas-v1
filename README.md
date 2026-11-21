# Street Atlas

Street interventions worldwide, pinned to the street they changed. Next.js + Mapbox, hosted on Vercel.
The data lives in a Google Sheet, photos in Google Drive, and published photos in Vercel Blob.

## How the flow works

1. **Street Scout (daily, Claude)** adds candidate rows to the Sheet with `review = pending`.
2. **Photo fetch (09:00 UTC, Vercel cron)** makes a Drive folder per project, saves the source page's preview image and a `credit.txt` into it, and sets `photo_status`.
3. **You review in the Sheet.** Set `review` to `approved` or `rejected`. To replace the photo, drop an image named `cover.jpg` (or `cover.png`) into the project's folder. PDF sources never have a preview image, so add those photos by hand.
4. **Publish (18:00 UTC, Vercel cron, or the "Publish now" button)** copies the photo of every approved project to Vercel Blob at web size, writes `photo_url` back to the Sheet and refreshes the site.

**Photo rule:** on the live site a project appears only when it is approved **and** has a photo. An approved project with an empty folder gets `photo_status = missing_photo` and stays hidden. Locally and on preview deployments everything shows, with a "photo pending" placeholder.

The Sheet has one row per record. Rows with the same `id` are one place, so a street page builds a timeline over time.

## Setup (about 30 minutes, once)

### 1. Sheet and Drive
- In Google Drive, make a folder `Street Atlas`, and inside it a folder `projects`. Copy the id of `projects` from its URL → `DRIVE_ROOT_FOLDER_ID`.
- Create a Google Sheet "Street Atlas register", rename the first tab to `Register`, then **File → Import → Upload** `street-atlas-register.csv` (replace current sheet). Its 58 rows are the Street Scout finds so far, all `pending`. Copy the Sheet id from its URL → `GOOGLE_SHEET_ID`.

### 2. Google access
- In Google Cloud Console: create a project, enable **Google Sheets API** and **Google Drive API**.
- OAuth consent screen: External, add yourself as a test user, then set publishing status to **In production**. In "Testing" mode the token expires after 7 days. You will see an "unverified app" warning when you sign in; that's expected for your own app.
- Credentials → Create OAuth client ID → **Web application**, authorised redirect URI `http://localhost:5173` → copy the ID and secret.
- On your computer: `npm install`, then `GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run google-token`, sign in, copy the printed `GOOGLE_REFRESH_TOKEN`.

### 3. Mapbox
- Create a public token at account.mapbox.com → `NEXT_PUBLIC_MAPBOX_TOKEN`. Under URL restrictions, add your Vercel domain once you have it.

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

## Sheet columns

| Column | Filled by | Notes |
|---|---|---|
| id | Street Scout | Lowercase slug, e.g. `bologna-trento-trieste`. Same id = same place. |
| place, city, country, scope | Street Scout | `city` may carry a borough: `London (Hackney)` |
| lat, lon | Street Scout | Approximate; correct them before approving |
| layer | Street Scout | school · calming · curb · plaza · superblock · furniture |
| status | Street Scout | pilot · permanent · program · proposed · contested · reversed |
| evidence | Street Scout | measured · survey · outputs · none |
| type, serves, result, source_url, date_found | Street Scout | One record |
| review | **You** | pending · approved · rejected |
| photo_status, drive_folder_id, photo_url, photo_credit, photo_drive_file | Automation | Don't edit by hand |
| notes | You | Free text |

## Limits to know
- Vercel Hobby is for non-commercial use only. Move to Pro when the site goes public. Hobby allows one run per day per cron job, which this setup fits.
- Mapbox: 50,000 free map loads a month.
- Each cron run handles 20 to 25 projects; any extra are processed on the next run.

## Local development
`cp .env.example .env.local`, fill in at least the Mapbox token, then `npm run dev`. Without Sheet credentials the app reads `data/seed.json`.
