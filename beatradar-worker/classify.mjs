import { clean } from './lib.mjs';

// Stejná taxonomie jako src/data/genres.ts; pořadí od specifických k obecným.
export const KEYWORDS = {
  dnb: ['drum and bass', 'drum & bass', 'drum&bass', 'dnb', 'd&b', 'jungle', 'neurofunk', 'dubstep'],
  house: ['house', 'disco', 'garage house'], techno: ['techno', 'rave', 'schranz'],
  hiphop: ['hip hop', 'hip-hop', 'hiphop', 'rap', 'trap', 'drill', 'grime'],
  metal: ['metal', 'metalcore', 'deathcore', 'thrash', 'doom', 'grindcore', 'djent', 'black metal', 'death metal'],
  punk: ['punk', 'ska', 'emo', 'hardcore', 'oi!'], indie: ['indie', 'alternative', 'alternative rock', 'shoegaze', 'post-punk', 'new wave', 'dream pop'],
  rnb: ['r&b', 'rnb', 'soul', 'funk', 'gospel'], jazz: ['jazz', 'swing', 'bebop', 'big band', 'blues'],
  latin: ['latin', 'latino', 'reggaeton', 'salsa', 'bachata', 'cumbia', 'flamenco'],
  classical: ['classical', 'orchestra', 'opera', 'symphony', 'symphonic', 'philharmonic', 'filharmonie', 'orchestr', 'klasická', 'vážná hudba'],
  folk: ['folk', 'acoustic', 'singer-songwriter', 'country', 'bluegrass', 'písničkář'],
  rock: ['rock', 'grunge', 'psychedelic'], pop: ['pop', 'synthpop', 'k-pop', 'europop', '80s', '90s', 'europop'],
  electronic: ['electronic', 'electro', 'electronica', 'edm', 'synth', 'ambient', 'trance', 'synthwave', 'dance', 'dj'],
};
export const GENRE_KEYS = Object.keys(KEYWORDS);
const RE = Object.fromEntries(Object.entries(KEYWORDS).map(([k, v]) => [k, new RegExp(`(?<![\\p{L}\\d])(?:${v.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\d])`, 'iu')]));
export const genresFromText = (s) => GENRE_KEYS.filter((k) => RE[k].test(s ?? '')).slice(0, 3);

const NOT_MUSIC = /\bHC\b|hokej|florbal|oktagon|\bMMA\b|prohlídk|výstav|veletrh|festival chutí|food fest|harry potter|gladiator games|champions prague|playoffs|divadl|stand[- ]?up|bez debat|talk ?show|přednášk|besed[ay]|konferenc|workshop|\bkino\b|promítán|film\b|pohádk|loutk|basketbal|tenis\b|zápas|e-?sport|turnaj|cirk|muzikál pro děti|ples\b|taneční kurz|burza|trhy\b|\bkvíz|travesti|premiér|komedie|lední revue|galerie|pilates|comic-con|gastro|gaming|mordparta|show aneb|stříbrná neděle|klub uzavřen|veřejně nepř|děti ze stanice zoo|ani o den dýl|stromy umírají vstoje|s kůží na trh|labutí jezero|gabriel iglesias|žilková|sexsymbol|varienté|jeff dunham|comedy|beer clash|besídkov|tiki taka|^music bar\b|film/i;
const MUSIC = /koncert|concert|tour|turné|\blive\b|hudb|hudeb|kapel|zpěv|písn|album|orchestr|filharmoni|philharmonic|symphon|\bDJ\b|tribute|\bband\b|jazz|rock|metal|punk|folk/i;
/** true / false / null = nejisté */
export function isMusic(e, src) {
  if (NOT_MUSIC.test(`${e.title} ${e.category ?? ''}`)) return false;
  if (!src.mixed) return true;
  if (MUSIC.test(`${e.title} ${e.category ?? ''} ${src.strict ? '' : e.description ?? ''}`)) return true;
  if (NOT_MUSIC.test(e.description ?? '')) return false;
  return src.strict ? false : null;
}
export const isCancelled = (e) => e.cancelled || /zrušen|cancelled|canceled/i.test(`${e.title} ${e.status ?? ''} ${(e.description ?? '').slice(0, 60)}`);

/** Interpreti z názvu akce. Nejistý název se vrátí celý. */
export function artistsFromTitle(title) {
  let t = clean(title).replace(/\((?:[A-Za-z]{2,3}(?:\s*[/,+]\s*[A-Za-z]{2,3})*|křest alba|KŘEST ALBA)\)|\s\/\s*[A-Z]{2,3}(?:\s*[+/&]\s*(?:UK|US|NL|DE|CZ|SK)(?![\p{L}]))*(?![\p{L}])/gu, '');
  t = t.replace(/^.{2,40}?\bpresents\s*:\s*/i, '').replace(/^(?:(?:koncert|křest|live)\s*:|(?:nový termín|přesunuto|vyprodáno|sold out)\s*[-–:]?)\s*/i, '').replace(/,?\s*\b(?:very )?special guests?\b.*$/i, '').replace(/\s+(?:live in|in) (?:prague|praha)\b.*$/i, '');
  t = t.split(/\s[–—|-]\s|:\s|\s\/\s|\bspeciální host\b|\bsupport\b|\bhost[é]?\b:?/i)[0];
  const parts = t.split(/\s*[,+]\s*|\s+(?:vs\.?|feat\.?|ft\.?|x)\s+/i).map(clean).map((x) => x.replace(/[!“”"„]+$|^[“”"„]+/g, ''))
    .map((x) => x.replace(/\s+(?:&\s+)?live(?:\s+band)?$/i, '')).filter((x) => x.length > 1 && x.length < 60);
  return [...new Set(parts)].slice(0, 6);
}

/** MusicBrainz: jen přesná shoda jména, max. 1 dotaz za sekundu (podmínka služby). */
export const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\d]+/gu, '');
let last = 0;
export async function musicbrainz(name, cache) {
  const key = norm(name);
  if (key.length < 3) return [];
  const hit = cache[key];
  if (hit && Date.now() - hit.t < 90 * 864e5) return hit.g;
  await new Promise((r) => setTimeout(r, Math.max(0, last + 1100 - Date.now()))); last = Date.now();
  const r = await fetch(`https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(`artist:"${name.replace(/["\\]/g, '')}"`)}&limit=5&fmt=json`, { headers: { 'User-Agent': 'BeatRadarBot/1.0 (https://mudrmartinsedlacek-byte.github.io)' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`MusicBrainz ${r.status}`);
  const same = ((await r.json()).artists ?? []).filter((a) => a.score >= 90 && norm(a.name) === key);
  const a = same.find((x) => ['CZ', 'SK'].includes(x.country) && x.tags?.length) ?? same.find((x) => x.tags?.length);
  const w = new Map();
  for (const t of (a?.tags ?? []).sort((x, y) => y.count - x.count).slice(0, 8)) for (const g of genresFromText(t.name)) w.set(g, (w.get(g) ?? 0) + Math.max(1, t.count));
  const g = [...w].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k]) => k);
  cache[key] = { g, t: Date.now() };
  return g;
}

/** Wikidata (CC0): hromadně žánry interpretů. Při shodě jmen vyhrává známější. Vrací počet doplněných jmen. */
const title = (s) => s.toLowerCase().replace(/(^|[\s\-/.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
export async function wikidata(names, cache) {
  const todo = [...new Set(names)].filter((n) => norm(n).length >= 3 && !(Date.now() - (cache[norm(n)]?.t ?? 0) < 30 * 864e5));
  let found = 0;
  for (let i = 0; i < todo.length; i += 40) {
    const part = todo.slice(i, i + 40);
    const values = [...new Set(part.flatMap((n) => [n, title(n), title(n).replace(/ (?:For|To|Of|The|And|In|From|On|At|A|An|Is)(?= )/g, (x) => x.toLowerCase())]))].flatMap((n) => ['en', 'cs', 'mul'].map((l) => `${JSON.stringify(n)}@${l}`)).join(' ');
    const query = `SELECT ?n ?a ?s (GROUP_CONCAT(DISTINCT ?gl;separator="|") AS ?g) WHERE { VALUES ?n {${values}} ?a rdfs:label ?n; wdt:P136 ?x; wikibase:sitelinks ?s. ?x rdfs:label ?gl. FILTER(lang(?gl)="en") FILTER NOT EXISTS {?a wdt:P175 ?p} FILTER NOT EXISTS {?a wdt:P57 ?d} FILTER NOT EXISTS {?a wdt:P50 ?w} } GROUP BY ?n ?a ?s`;
    const r = await fetch('https://query.wikidata.org/sparql?format=json', { method: 'POST', headers: { 'User-Agent': 'BeatRadarBot/1.0 (https://mudrmartinsedlacek-byte.github.io)', 'Content-Type': 'application/x-www-form-urlencoded' }, body: `query=${encodeURIComponent(query)}`, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`Wikidata ${r.status}`);
    const best = new Map();
    for (const b of (await r.json()).results.bindings) {
      const w = new Map();
      for (const l of b.g.value.split('|')) for (const g of genresFromText(l)) w.set(g, (w.get(g) ?? 0) + 1);
      const g = [...w].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k]) => k); const k = norm(b.n.value);
      if (g.length && !(best.get(k)?.s >= +b.s.value)) best.set(k, { g, s: +b.s.value });
    }
    for (const n of part) { const b = best.get(norm(n)); cache[norm(n)] = { g: b?.g ?? [], t: Date.now() }; if (b) found++; }
    await new Promise((res) => setTimeout(res, 1500));
  }
  return found;
}
