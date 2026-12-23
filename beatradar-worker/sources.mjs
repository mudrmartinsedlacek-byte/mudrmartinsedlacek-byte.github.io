import * as cheerio from 'cheerio';
import { abs, clean, ical, jsonLd, parseWhen, text } from './lib.mjs';

const V = (name, address, lat, lng, size) => ({ name, address, lat, lng, size });
const ld = (html, s) => jsonLd(html, s.url);
const each = (html, sel, fn) => { const $ = cheerio.load(html); return $(sel).toArray().map((el) => fn($(el), $)).filter(Boolean); };
const o2 = (html, s) => each(html, '.event_preview', (e) => {
  const a = e.find('h3 a'); const url = abs(a.attr('href'), s.url);
  if (!url || new URL(url).hostname !== new URL(s.url).hostname) return null; // obě haly vypisují i program té druhé
  return { title: clean(a.text()), url, ...parseWhen(e.find('.time').text()), description: clean(e.find('.perex').text()),
    image: (e.find('.eye_catcher').attr('style') ?? '').match(/url\((.*?)\)/)?.[1] };
});

/** genres = výchozí žánr klubu, použije se jen když interpreta neurčí název ani MusicBrainz. */
export const SOURCES = [
  { id: 'roxy', url: 'https://www.roxy.cz/program/', venue: V('Roxy', 'Dlouhá 33, Praha 1', 50.0899, 14.4265, 'medium'),
    parse: (h, s) => each(h, 'a.item[href*="/events/"]', (e) => ({ title: clean(e.find('.title').text()), url: abs(e.attr('href'), s.url), ...parseWhen(e.find('time').attr('datetime') ?? ''), category: (e.attr('data-hashtags') ?? '').replace(/[#|]/g, ' '), image: abs((e.find('.back').attr('style') ?? '').match(/url\((.*?)\)/)?.[1], s.url) })) },
  { id: 'lucerna', url: 'https://musicbar.cz/cs/program/', venue: V('Lucerna Music Bar', 'Vodičkova 36, Praha 1', 50.0811, 14.4253, 'medium'),
    parse: (h, s) => each(h, 'a.program-item', (e) => ({ title: clean(e.children('p').text()), url: abs(e.attr('href'), s.url), ...parseWhen(e.find('.date').text().replace(/^\D+/, ''), undefined, e.find('[data-start]').attr('data-start')), image: abs(e.find('img').attr('src'), s.url), status: clean(e.find('.button').text()) })) },
  { id: 'futurum', url: 'https://futurum.musicbar.cz/program/', venue: V('Futurum Music Bar', 'Zborovská 7, Praha 5', 50.0725, 14.4087, 'club'),
    parse: (h, s) => each(h, 'a.event-lines', (e) => ({ title: clean(e.find('.event-lines_title').text()), url: abs(e.attr('href'), s.url), ...parseWhen(e.find('.line-date').text(), undefined, e.find('.event-lines-doors').text()), image: abs(e.find('img').attr('src'), s.url) })) },
  { id: 'jazzdock', url: 'https://www.jazzdock.cz/cs/program', venue: V('Jazz Dock', 'Janáčkovo nábř. 2, Praha 5', 50.0736, 14.4070, 'club'), genres: ['jazz'],
    parse: (h, s) => each(h, '.program-item-text', (e) => { const a = e.find('h2 a'); return { title: text(a.html()), url: abs(a.attr('href'), s.url), ...parseWhen(e.find('.program-item-date').attr('content') ?? '', undefined, e.find('.program-item-date').text().match(/\d{1,2}:\d\d/)?.[0]), category: clean(e.find('.label-gender').text()), description: clean(e.children('p').first().text()).replace(/[.\s]+$/, '…') }; }) },
  { id: 'rockcafe', url: 'https://www.rockcafe.cz/cs/program/', venue: V('Rock Café', 'Národní 20, Praha 1', 50.0822, 14.4189, 'club'),
    parse: (h, s) => each(h, 'a.list-item', (e) => clean(e.find('.type').text()) !== 'hudba' ? null : ({ title: clean(e.find('h2').text()), url: abs(e.attr('href'), s.url), ...parseWhen(e.find('.date').text()), image: abs(e.find('img').attr('src'), s.url) })) },
  { id: 'forumkarlin', url: 'https://www.forumkarlin.cz/program/', venue: V('Forum Karlín', 'Pernerova 51, Praha 8', 50.0924, 14.4512, 'big'), mixed: true,
    parse: (h, s) => each(h, '.event', (e) => { const a = e.find('h3 a'); return { title: clean(a.text()), url: abs(a.attr('href'), s.url), ...parseWhen(e.find('.date').text()), image: abs(e.find('img').attr('src'), s.url), description: clean(e.find('p').text()), cancelled: e.hasClass('cancel') }; }) },
  { id: 'o2arena', url: 'https://www.o2arena.cz/events/', venue: V('O2 arena', 'Českomoravská 2345, Praha 9', 50.1046, 14.4934, 'big'), mixed: true, parse: o2 },
  { id: 'o2universum', url: 'https://www.o2universum.cz/events/', venue: V('O2 universum', 'Českomoravská 2345, Praha 9', 50.1053, 14.4953, 'big'), mixed: true, parse: o2 },
  { id: 'klub007', url: 'https://klub007strahov.cz/program/', venue: V('Klub 007 Strahov', 'Chaloupeckého 7, Praha 6', 50.0800, 14.3925, 'club'), genres: ['punk'], noImages: true, parse: ld },
  { id: 'modravopice', url: 'https://www.modravopice.cz/', venue: V('Modrá Vopice', 'Spojovací, Praha 9', 50.0989, 14.4899, 'club'), genres: ['metal', 'rock'], parse: ld },
  { id: 'meetfactory', url: 'https://www.meetfactory.cz/cs/program', venue: V('MeetFactory', 'Ke Sklárně 15, Praha 5', 50.0606, 14.4072, 'medium'), mixed: true, strict: true, parse: ld },
  { id: 'epic', url: 'https://www.epicprague.com/', venue: V('Epic Prague', 'Revoluční 1, Praha 1', 50.0896, 14.4287, 'medium'), genres: ['electronic'],
    parse: (h, s) => each(h, '.program__item', (e) => ({ title: clean(e.find('h2').text()), url: abs(e.find('h2 a').attr('href'), s.url), ...parseWhen(e.find('time').attr('datetime') ?? '') })) },
  { id: 'serikovka', url: 'https://www.serikovka.cz/', venue: V('Šeříkovka', 'Pobřežní 10, Plzeň', 49.7519, 13.3797, 'medium'),
    parse: (h, s) => each(h, 'article.mod-articles-item', (e) => { const a = e.find('h4 a'); const m = clean(a.text()).match(/^(\d{1,2}\.\s*\d{1,2}\.)\s*\/?\s*(\d{4})[\s/]*(.+)$/); return /\/koncerty\//.test(a.attr('href') ?? '') && m ? { title: m[3], url: abs(a.attr('href'), s.url), ...parseWhen(m[1] + m[2]), image: abs((e.find('img').attr('src') ?? '').split('#')[0], s.url) } : null; }) },
  { id: 'mladaboleslav', url: 'https://www.kulturamb.cz/', venue: V('Dům kultury Mladá Boleslav', 'Mladá Boleslav', 50.4144, 14.9114, 'medium'),
    parse: (h, s) => each(h, '.event-card', (e) => clean(e.find('.tag').text()) !== 'Koncert' || / - /.test(e.find('.date').text()) || !/kultury/i.test(e.find('.venue').text()) ? null : ({ title: clean(e.find('.event-name').text()), url: abs(e.find('a').attr('href'), s.url), ...parseWhen(e.find('.date').text().replace(/\b00:00\b/, '')), image: abs(e.find('img').attr('src'), s.url) })) },
  { id: 'teplice', url: 'https://www.dkteplice.cz/akce/?ical=1', venue: V('Dům kultury Teplice', 'Mírové nám. 2950, Teplice', 50.6430, 13.8265, 'medium'), mixed: true, strict: true, parse: (h) => ical(h) },
  { id: 'barrak', url: 'https://www.barrak-club.cz/cz', venue: V('Barrák', 'Fügnerova 595/1, Ostrava', 49.8290, 18.2820, 'club'), genres: ['rock'], parse: ld },

  // Stránky bez jednotné struktury: čte je jen AI (běží, pokud je nastavený AI_API_KEY).
  { id: 'crossclub', ai: true, url: 'https://www.crossclub.cz/cs/program/', venue: V('Cross Club', 'Plynární 23, Praha 7', 50.1087, 14.4428, 'club') },
  { id: 'fuchs2', ai: true, url: 'https://www.fuchs2.cz/', venue: V('Fuchs2', 'Ostrov Štvanice, Praha 7', 50.0958, 14.4383, 'club') },
  { id: 'archa', ai: true, url: 'https://archaplus.cz/', venue: V('Archa+', 'Na Poříčí 26, Praha 1', 50.0899, 14.4330, 'medium') },
  { id: 'reduta', ai: true, url: 'https://www.redutajazzclub.cz/program-cs', venue: V('Reduta Jazz Club', 'Národní 20, Praha 1', 50.0817, 14.4183, 'club') },
  { id: 'agharta', ai: true, url: 'https://www.agharta.cz/', venue: V('AghaRTA', 'Železná 16, Praha 1', 50.0863, 14.4228, 'club') },
  { id: 'cafevlese', ai: true, url: 'https://cafevlese.cz/', venue: V('Café V lese', 'Krymská 12, Praha 10', 50.0712, 14.4503, 'club') },
];
