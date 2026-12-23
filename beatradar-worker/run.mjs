import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { eventId, get } from './lib.mjs';
import { SOURCES } from './sources.mjs';
import { artistsFromTitle, genresFromText, isCancelled, isMusic, musicbrainz, norm, wikidata } from './classify.mjs';
import { aiEnabled, aiEvaluate, aiExtract } from './ai.mjs';

const OUT = process.env.OUT ?? 'out/events.json';
const CACHE = join(dirname(OUT), 'events-cache.json');
const load = (p, d) => { try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d; } catch { return d; } };
const now = Date.now();
const prev = load(OUT, { events: [], sources: [] });
const cache = { mb: {}, wd: {}, ai: {}, ...load(CACHE, {}) };
const useAi = aiEnabled();

const collected = []; const report = [];
await Promise.all(SOURCES.filter((s) => !s.ai || useAi).map(async (s) => {
  try {
    const html = await get(s.url);
    const rows = s.ai ? await aiExtract(html, s) : s.parse(html, s);
    if (!rows.length) throw new Error('žádné akce – stránka možná změnila strukturu');
    const list = rows.filter((e) => e.title && e.url && e.start && +new Date(e.start) > now - 6 * 36e5 && +new Date(e.start) < now + 550 * 864e5 && !isCancelled(e))
      .map((e) => ({ ...e, id: eventId(e.url === s.url ? `${e.url}#${e.title}` : e.url, e.start), src: s, venue: s.venue.name, music: isMusic(e, s) })).filter((e) => e.music !== false);
    collected.push(...list); report.push({ id: s.id, name: s.venue.name, ok: true, count: list.length, checkedAt: new Date().toISOString() });
  } catch (err) {
    // Výpadek jednoho webu nesmí smazat jeho akce; staré držíme nejvýš 5 dní.
    const before = prev.sources?.find((x) => x.id === s.id);
    const fresh = before?.checkedAt && now - +new Date(before.checkedAt) < 5 * 864e5;
    report.push({ id: s.id, name: s.venue.name, ok: false, count: 0, error: String(err.message).slice(0, 120), checkedAt: before?.checkedAt, kept: !!fresh });
  }
}));

if (useAi) {
  const todo = collected.filter((e) => !cache.ai[e.id]).slice(0, 400);
  for (let i = 0; i < todo.length; i += 25) {
    try { for (const [id, v] of await aiEvaluate(todo.slice(i, i + 25))) cache.ai[id] = { ...v, t: now }; }
    catch (err) { console.error('AI hodnocení:', err.message); if (/40[13]|429/.test(err.message)) break; }
  }
}

const artistsOf = (e) => (cache.ai[e.id]?.artists?.length ? cache.ai[e.id].artists : artistsFromTitle(e.title));
try { await wikidata(collected.flatMap(artistsOf), cache.wd); } catch (err) { console.error('Wikidata:', err.message); }

const events = []; let mbFails = 0;
for (const e of collected) {
  const ai = cache.ai[e.id];
  if (ai && !ai.music) continue;
  const artists = artistsOf(e);
  let genres = ai?.genres ?? [];
  if (!genres.length) genres = genresFromText(e.category);
  if (!genres.length) genres = [...new Set(artists.slice(0, 3).flatMap((a) => cache.wd[norm(a)]?.g ?? []))].slice(0, 3);
  if (!genres.length) for (const a of artists.slice(0, 2)) {
    if (genres.length || mbFails > 4) break;
    try { genres = await musicbrainz(a, cache.mb); } catch (err) { mbFails++; console.error('MusicBrainz:', err.message, err.cause?.code ?? ''); await new Promise((r) => setTimeout(r, 3000)); }
  }
  if (!genres.length) genres = genresFromText(`${e.title} ${e.src.mixed ? '' : e.description ?? ''}`);
  if (!genres.length) genres = e.src.genres ?? [];
  const v = e.src.venue; const desc = ai?.summary || e.description || '';
  events.push({ id: e.id, title: e.title, artists, venue: v.name, address: v.address, lat: v.lat, lng: v.lng, start: e.start, timeKnown: !!e.timeKnown, genres,
    size: /festival/i.test(e.title) ? 'festival' : v.size, priceFrom: e.priceFrom, currency: e.priceFrom != null ? 'Kč' : undefined, url: e.url, image: e.src.noImages ? undefined : e.image,
    description: desc.length > 180 ? desc.slice(0, 177).replace(/\s+\S*$/, '') + '…' : desc || undefined, provider: 'worker', source: e.src.id });
}
for (const r of report.filter((x) => x.kept)) {
  const old = prev.events.filter((e) => e.source === r.id && +new Date(e.start) > now - 6 * 36e5);
  r.count = old.length; events.push(...old);
}
const uniq = [...new Map(events.map((e) => [e.id, e])).values()].sort((a, b) => +new Date(a.start) - +new Date(b.start));
const okCount = report.filter((r) => r.ok).length;
report.sort((a, b) => a.id.localeCompare(b.id));
for (const r of report) console.log(r.ok ? 'OK ' : 'ERR', r.id.padEnd(14), r.count, r.error ?? '');
if (!okCount || !uniq.length) { console.error('Žádný zdroj neodpověděl, výstup ponechávám beze změny.'); process.exit(1); }
for (const k of Object.keys(cache.ai)) if (now - cache.ai[k].t > 550 * 864e5) delete cache.ai[k];
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), ai: useAi, sources: report, events: uniq }));
writeFileSync(CACHE, JSON.stringify(cache));
console.log(`${uniq.length} akcí, bez žánru ${uniq.filter((e) => !e.genres.length).length}, AI ${useAi ? 'zapnutá' : 'vypnutá'}`);
