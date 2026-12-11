# Top 10 News

Every hour the News Sync script asks Google News (which indexes thousands of newspapers) for the
day's leading stories, searches each story across all papers from the last 24 hours, and counts how
many different newspapers carried it. The app shows the 10 stories with the most newspapers, and
inside each story every newspaper's headline, time and a link to read it.

Three tabs: বাংলাদেশ (Bangla papers), Bangladesh · English, and World.

## 1. Make the News Sync script (once)

1. script.google.com → **New project** → name it **News Sync**.
2. Replace everything in Code.gs with `NewsSync.gs`. Save.
3. Pick **setup** → **Run** → allow access. It takes about a minute: it builds the news once and
   turns on the hourly update. The Execution log lists the stories it found for each tab.
4. **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**.
   Copy the URL ending in `/exec`.

The script only reads public news, so it has no private key.

## 2. Put the app on GitHub Pages

1. github.com → **New repository** → name it `news` → Public → Create.
2. **Add file → Upload files** → index.html, sw.js, manifest.webmanifest and the three icon PNGs → Commit.
   Leave NewsSync.gs out.
3. **Settings → Pages** → Deploy from a branch → `main`, `/ (root)` → Save.
4. The app is at `https://methun1.github.io/news/`.

## 3. On the iPhone

Open the address in **Safari** → Share → **Add to Home Screen** → open it → paste the script URL → Connect.

↻ asks for a fresh update (at most once every 10 minutes). Without internet the app shows the last news it loaded.
