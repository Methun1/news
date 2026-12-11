/**
 * News Sync — finds the stories carried by the most newspapers, for the News home-screen app.
 *
 * How it works, every hour:
 *  1. Takes today's leading stories from Google News (which indexes thousands of newspapers).
 *  2. Searches Google News again for each story (last 24 hours) and keeps the articles that are
 *     really about it, then counts how many different newspapers carried it.
 *  3. Joins duplicates, ranks the stories by number of newspapers, and keeps the top 10,
 *     with every newspaper's headline, time and link.
 * Three editions: Bangladesh (Bangla), Bangladesh (English) and World.
 *
 * Setup (once):
 *  1. script.google.com → New project → name it "News Sync" → paste this file as Code.gs.
 *  2. Run  setup  → allow access. It builds the news once (about a minute) and turns on the
 *     hourly refresh. The Execution log lists the top stories it found.
 *  3. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone → copy the /exec URL.
 *  4. Open the News app → paste the URL → Connect.
 *
 * No private data is involved (only public news), so there is no key.
 */

const EDITIONS = {
  bd: {
    name: 'বাংলাদেশ',
    lang: 'bn',
    seeds: ['https://news.google.com/rss?hl=bn&gl=BD&ceid=BD:bn'],
    search: q => 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:1d') + '&hl=bn&gl=BD&ceid=BD:bn'
  },
  bden: {
    name: 'Bangladesh (English)',
    lang: 'en',
    seeds: ['https://news.google.com/rss/search?q=' + encodeURIComponent('Bangladesh when:1d') + '&hl=en-US&gl=US&ceid=US:en',
            'https://news.google.com/rss/search?q=' + encodeURIComponent('Dhaka when:1d') + '&hl=en-US&gl=US&ceid=US:en'],
    search: q => 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:1d') + '&hl=en-US&gl=US&ceid=US:en'
  },
  world: {
    name: 'World',
    lang: 'en',
    seeds: ['https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en',
            'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en'],
    search: q => 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:1d') + '&hl=en-US&gl=US&ceid=US:en'
  }
};
const TOP = 10;            // stories kept per edition
const SEEDS = 36;          // candidate stories checked per edition
const PER_STORY = 60;      // newspapers kept per story


/* ════════════════════════════════════════════════════════════
   Setup, hourly refresh, web app
   ════════════════════════════════════════════════════════════ */

function setup() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'refreshAll').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('refreshAll').timeBased().everyHours(1).create();
  refreshAll();
  Object.keys(EDITIONS).forEach(ed => {
    const d = read_(ed);
    Logger.log('── ' + EDITIONS[ed].name + ': ' + (d ? d.topics.length + ' stories' : 'nothing (see errors above)'));
    if (d) d.topics.forEach((t, i) => Logger.log((i + 1) + '. [' + t.papers + ' papers] ' + t.title));
  });
}

function refreshAll() {
  Object.keys(EDITIONS).forEach(ed => {
    try { write_(ed, build_(ed)); }
    catch (e) { Logger.log(ed + ': ' + e.message); }
  });
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet(e) {
  const p = (e && e.parameter) || {};
  const ed = EDITIONS[p.ed] ? p.ed : 'bd';
  try {
    let d = read_(ed);
    const old = !d || Date.now() - d.built > 3 * 3600000;
    // "refresh" rebuilds at most once every 10 minutes, so the button cannot overload anything.
    if (old || (p.refresh && Date.now() - d.built > 600000)) { d = build_(ed); write_(ed, d); }
    return out_(d);
  } catch (err) {
    const d = read_(ed);
    if (d) { d.warning = 'Showing the last update: ' + err.message; return out_(d); }
    return out_({ error: err.message });
  }
}

// The result is stored in the script cache in pieces (each piece must stay under 100 KB),
// with a copy in Script Properties in case the cache has been cleared.
function write_(ed, d) {
  const s = JSON.stringify(d), size = 90000, n = Math.ceil(s.length / size), c = CacheService.getScriptCache(), map = {};
  for (let i = 0; i < n; i++) map['news_' + ed + '_' + i] = s.slice(i * size, (i + 1) * size);
  map['news_' + ed + '_n'] = String(n);
  c.putAll(map, 21600);
}
function read_(ed) {
  const c = CacheService.getScriptCache(), n = Number(c.get('news_' + ed + '_n'));
  if (!n) return null;
  const keys = []; for (let i = 0; i < n; i++) keys.push('news_' + ed + '_' + i);
  const got = c.getAll(keys);
  if (keys.some(k => got[k] == null)) return null;
  try { return JSON.parse(keys.map(k => got[k]).join('')); } catch (e) { return null; }
}


/* ════════════════════════════════════════════════════════════
   Building one edition
   ════════════════════════════════════════════════════════════ */

function build_(ed) {
  const E = EDITIONS[ed];
  // 1. candidate stories
  const seedLists = fetchAll_(E.seeds);
  let seeds = [];
  seedLists.forEach(list => seeds = seeds.concat(list));
  if (!seeds.length) throw new Error('Google News returned nothing for ' + E.name);
  // one candidate per story: drop near-duplicate headlines
  const cand = [];
  seeds.forEach(s => {
    s.kw = keywords_(s.title, E.lang);
    if (s.kw.length < 2) return;
    if (cand.some(c => overlap_(c.kw, s.kw) >= Math.min(3, Math.ceil(Math.min(c.kw.length, s.kw.length) * 0.6)))) return;
    cand.push(s);
  });
  const pick = cand.slice(0, SEEDS);

  // 2. search each story and keep the articles that match it
  const urls = pick.map(s => E.search(s.kw.slice(0, 5).join(' ')));
  const results = fetchAll_(urls);
  let stories = pick.map((s, i) => {
    const need = Math.min(3, Math.max(2, Math.ceil(s.kw.length * 0.4)));
    const arts = [s].concat((results[i] || []).filter(a => overlap_(s.kw, keywords_(a.title, E.lang)) >= need));
    return { seed: s, arts: dedupe_(arts) };
  });

  // 3. join stories that share many articles
  stories.sort((a, b) => papers_(b.arts) - papers_(a.arts));
  const merged = [];
  stories.forEach(st => {
    const links = new Set(st.arts.map(a => a.key));
    const same = merged.find(m => {
      const common = m.arts.filter(a => links.has(a.key)).length;
      return common >= Math.max(2, Math.min(m.arts.length, st.arts.length) * 0.3);
    });
    if (same) same.arts = dedupe_(same.arts.concat(st.arts));
    else merged.push(st);
  });

  const topics = merged.map(st => {
    // one article per newspaper (the latest), newest first
    const byPaper = {};
    st.arts.forEach(a => { if (!byPaper[a.source] || a.time > byPaper[a.source].time) byPaper[a.source] = a; });
    const list = Object.keys(byPaper).map(k => byPaper[k]).sort((a, b) => b.time - a.time);
    const times = list.map(a => a.time).filter(Boolean);
    return {
      title: st.seed.title,
      papers: list.length,
      first: times.length ? Math.min.apply(null, times) : 0,
      latest: times.length ? Math.max.apply(null, times) : 0,
      articles: list.slice(0, PER_STORY).map(a => ({ title: a.title, source: a.source, site: a.site, time: a.time, link: a.link }))
    };
  }).filter(t => t.papers > 1)
    .sort((a, b) => b.papers - a.papers || b.latest - a.latest)
    .slice(0, TOP);

  return { edition: ed, name: E.name, built: Date.now(), checked: pick.length, topics: topics };
}

const papers_ = arts => new Set(arts.map(a => a.source)).size;
function dedupe_(arts) {
  const seen = {};
  return arts.filter(a => { if (seen[a.key]) return false; seen[a.key] = 1; return true; });
}


/* ════════════════════════════════════════════════════════════
   Google News RSS
   ════════════════════════════════════════════════════════════ */

function fetchAll_(urls) {
  if (!urls.length) return [];
  const out = [];
  // a few at a time, so Google does not refuse a burst
  for (let i = 0; i < urls.length; i += 12) {
    const part = urls.slice(i, i + 12);
    let resp;
    try { resp = UrlFetchApp.fetchAll(part.map(u => ({ url: u, muteHttpExceptions: true, followRedirects: true }))); }
    catch (e) { resp = part.map(() => null); }
    resp.forEach(r => out.push(r && r.getResponseCode() === 200 ? parseRss_(r.getContentText()) : []));
    if (i + 12 < urls.length) Utilities.sleep(400);
  }
  return out;
}

function parseRss_(xml) {
  let doc;
  try { doc = XmlService.parse(xml); } catch (e) { return []; }
  const ch = doc.getRootElement().getChild('channel');
  if (!ch) return [];
  return ch.getChildren('item').map(it => {
    const src = it.getChild('source');
    let title = (it.getChildText('title') || '').trim();
    let source = src ? String(src.getText() || '').trim() : '';
    // titles look like "Headline - Newspaper": drop the newspaper part
    const cut = title.lastIndexOf(' - ');
    if (cut > 0) { if (!source) source = title.slice(cut + 3).trim(); title = title.slice(0, cut).trim(); }
    const link = (it.getChildText('link') || '').trim();
    const t = Date.parse(it.getChildText('pubDate') || '');
    let site = '';
    if (src && src.getAttribute('url')) site = src.getAttribute('url').getValue().replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');
    return { title: title, source: source || site || 'Unknown', site: site, link: link, time: isNaN(t) ? 0 : t,
             key: (source + '|' + title).toLowerCase() };
  }).filter(a => a.title && a.link);
}


/* ════════════════════════════════════════════════════════════
   Matching headlines
   ════════════════════════════════════════════════════════════ */

const STOP_EN = new Set(('a an the and or but of in on at to for from by with as is are was were be been being it its this that these those ' +
  'he she they we you i his her their our your has have had will would can could may might must shall should not no yes do does did ' +
  'after before over under about into than then there here what which who whom whose when where why how all any some more most new ' +
  'says said say amid near up down out off again also just still s us vs live latest update updates news video watch today report').split(' '));
const STOP_BN = new Set(('ও এ এর এবং না যে থেকে করে করা হয় হয়ে হয়েছে হবে হচ্ছে জন্য সঙ্গে সাথে নিয়ে বলে বললেন বলেছেন আর কি কী এক এই সেই ' +
  'তার তাদের তিনি তারা দিয়ে দিয়ে পর মধ্যে বিরুদ্ধে প্রতি আরও আরো শুরু কাছে চায় চান নেই নয় কেন কীভাবে কিভাবে কোন কোনো ' +
  'হলো হল হলে গেল গেছে দেওয়া দেয়া নিয়ে পারে পারবে এখন আজ আবার ভিডিও লাইভ খবর সংবাদ বিস্তারিত').split(' '));

// Words that carry the meaning of a headline. Bangla vowel signs are "marks", so they are kept with \p{M}.
function keywords_(title, lang) {
  const words = String(title).toLowerCase().replace(/[’']s\b/g, '').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const out = [];
  words.forEach(w => {
    if (w.length < 2 || STOP_EN.has(w) || STOP_BN.has(w) || /^\d{1,2}$/.test(w)) return;
    if (out.indexOf(w) < 0) out.push(w);
  });
  return out.slice(0, 8);
}

// Shared words between two keyword lists. Word endings vary ("ঢাকায়" / "ঢাকা", "elections" / "election"),
// so two words match when one starts with the other and the shorter has 3+ letters.
function overlap_(a, b) {
  let n = 0;
  a.forEach(x => {
    if (b.some(y => x === y || (Math.min(x.length, y.length) >= 3 && (x.indexOf(y) === 0 || y.indexOf(x) === 0)))) n++;
  });
  return n;
}
