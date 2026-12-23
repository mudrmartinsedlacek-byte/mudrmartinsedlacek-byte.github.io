import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';

export const UA = 'BeatRadarBot/1.0 (+https://mudrmartinsedlacek-byte.github.io)';
export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
export const text = (html) => clean(cheerio.load(`<div>${String(html ?? '').replace(/<(br|\/p|\/li)\b/gi, ' <$1')}</div>`)('div').first().text());
export const abs = (href, base) => { try { const u = new URL(href, base); return /^https?:$/.test(u.protocol) ? u.href : undefined; } catch { return undefined; } };
const p2 = (n) => String(n).padStart(2, '0');

/** Posun Prahy vůči UTC pro daný místní čas (řeší letní čas). */
export function pragueIso(y, m, d, h = 20, min = 0) {
  const asUtc = Date.UTC(y, m - 1, d, h, min);
  if (Number.isNaN(asUtc)) return null;
  const chk = new Date(asUtc);
  if (chk.getUTCMonth() !== m - 1 || chk.getUTCDate() !== d) return null;
  const offset = (ms) => {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Prague', timeZoneName: 'longOffset' }).formatToParts(ms).find((x) => x.type === 'timeZoneName').value;
    const k = part.match(/([+-])(\d\d):(\d\d)/);
    return k ? (k[1] === '-' ? -1 : 1) * (Number(k[2]) * 60 + Number(k[3])) : 0;
  };
  const off = offset(asUtc - offset(asUtc) * 60000);
  return `${y}-${p2(m)}-${p2(d)}T${p2(h)}:${p2(min)}:00+${p2(Math.floor(off / 60))}:${p2(off % 60)}`;
}

/** Vyčte první datum (a čas) z textu. Chybějící rok = nejbližší budoucí výskyt. */
export function parseWhen(raw, now = new Date(), time) {
  const s = clean(raw);
  let y, m, d;
  let k = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (k) [y, m, d] = [+k[1], +k[2], +k[3]];
  else {
    k = s.match(/(\d{1,2})\s*[./]\s*(\d{1,2})\s*(?:[./]\s*\/?\s*(\d{4})?)?/);
    if (!k) return null;
    [d, m, y] = [+k[1], +k[2], k[3] ? +k[3] : undefined];
  }
  if (!y) {
    y = now.getFullYear();
    if (Date.UTC(y, m - 1, d) < now.getTime() - 60 * 864e5) y++;
  }
  const rest = time ?? s.slice(k.index + k[0].length);
  const t = rest.match(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)/);
  const start = pragueIso(y, m, d, t ? +t[1] : 20, t ? +t[2] : 0);
  return start && { start, timeKnown: !!t };
}

export const eventId = (url, start) => 'br-' + createHash('sha1').update(`${url}|${start.slice(0, 10)}`).digest('hex').slice(0, 14);

// ── síť: jeden požadavek naráz na server, respektuje robots.txt ──
const robots = new Map();
export function robotsAllows(txt, path, agent = 'beatradarbot') {
  const groups = []; let cur = null; let inAgents = false;
  for (const line of txt.split(/\r?\n/)) {
    const m = line.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (!inAgents) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(m[2].toLowerCase()); inAgents = true;
    } else {
      inAgents = false;
      if (cur && (key === 'allow' || key === 'disallow') && m[2]) cur.rules.push({ allow: key === 'allow', path: m[2] });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  let best = null;
  for (const r of rules) {
    const end = r.path.endsWith('$');
    const re = new RegExp('^' + r.path.replace(/\$$/, '').split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : ''));
    if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best ? best.allow : true;
}
async function raw(url) {
  return fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'cs' }, signal: AbortSignal.timeout(25000) });
}
export async function get(url) {
  const u = new URL(url);
  if (!robots.has(u.origin)) {
    const r = await raw(u.origin + '/robots.txt');
    if (r.status >= 500) throw new Error(`robots.txt HTTP ${r.status}`);
    robots.set(u.origin, r.ok ? await r.text() : '');
  }
  if (!robotsAllows(robots.get(u.origin), u.pathname + u.search)) throw new Error('zakázáno v robots.txt');
  const r = await raw(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

/** Akce ve formátu schema.org (JSON-LD). */
export function jsonLd(html, base) {
  const $ = cheerio.load(html); const out = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    let j; const src = $(el).text();
    try { j = JSON.parse(src); } catch { try { j = JSON.parse(src.replace(/[\u0000-\u001f]+/g, ' ')); } catch { return; } }
    const walk = (n) => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (!n || typeof n !== 'object') return;
      if (/Event$|Festival$/.test([n['@type']].flat().join(' ')) && n.startDate) out.push(n);
      else Object.values(n).forEach(walk);
    };
    walk(j);
  });
  return out.map((e) => {
    const offer = [e.offers].flat()[0] ?? {};
    const price = parseFloat(offer.price ?? offer.lowPrice);
    return {
      title: text(e.name), url: abs(e.url, base), ...parseWhen(e.startDate),
      image: abs([e.image].flat()[0]?.url ?? [e.image].flat()[0], base), description: text(e.description),
      priceFrom: Number.isFinite(price) ? price : undefined,
      cancelled: /cancel|postpon/i.test(String(e.eventStatus)),
    };
  });
}

/** Akce z kalendáře iCal. */
export function ical(src) {
  const un = src.replace(/\r?\n[ \t]/g, '');
  return un.split('BEGIN:VEVENT').slice(1).map((b) => {
    const f = (k) => (b.match(new RegExp(`^${k}[^:\\r\\n]*:(.*)$`, 'm'))?.[1] ?? '').trim().replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
    const m = f('DTSTART').match(/(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d))?/);
    return { title: text(f('SUMMARY')), url: f('URL') || undefined, category: f('CATEGORIES'), description: text(f('DESCRIPTION')), image: b.match(/^ATTACH[^:]*:(http.*)$/m)?.[1]?.trim(),
      ...(m ? { start: pragueIso(+m[1], +m[2], +m[3], +(m[4] ?? 20), +(m[5] ?? 0)), timeKnown: !!m[4] } : {}) };
  });
}
