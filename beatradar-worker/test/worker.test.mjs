import test from 'node:test';
import assert from 'node:assert/strict';
import { ical, jsonLd, parseWhen, pragueIso, robotsAllows } from '../lib.mjs';
import { artistsFromTitle, genresFromText, isCancelled, isMusic } from '../classify.mjs';
import { verifyExtracted } from '../ai.mjs';
const now = new Date('2026-12-23T12:00:00Z');

test('česká data, letní čas a chybějící rok', () => {
  assert.equal(parseWhen('27.12.2026 20:00', now).start, '2026-12-27T20:00:00+01:00');
  assert.equal(parseWhen('8. 6. 2027', now).start, '2027-06-08T20:00:00+02:00');
  assert.equal(parseWhen('8. 6. 2027', now).timeKnown, false);
  assert.equal(parseWhen('5/1', now, '21:30').start, '2027-01-05T21:30:00+01:00');
  assert.equal(parseWhen('2027-1-5T19:00+1:00', now).start, '2027-01-05T19:00:00+01:00');
  assert.equal(pragueIso(2027, 2, 31), null);
});
test('schema.org a zrušené akce', () => {
  const h = '<script type="application/ld+json">{"@type":"Event","name":"A<br>B","url":"/x","startDate":"2027-01-05T19:00","eventStatus":"https://schema.org/EventCancelled"}</script>';
  const [e] = jsonLd(h, 'https://k.cz/p'); assert.equal(e.url, 'https://k.cz/x'); assert.equal(e.title, 'A B'); assert.ok(isCancelled(e));
});
test('iCal', () => {
  const [e] = ical('BEGIN:VEVENT\r\nDTSTART;TZID=Europe/Prague:20270120T190000\r\nSUMMARY:Koncert\\, druhý\r\nURL:https://a.cz/1\r\nEND:VEVENT');
  assert.equal(e.title, 'Koncert, druhý'); assert.equal(e.start, '2027-01-20T19:00:00+01:00');
});
test('hudba versus sport a divadlo', () => {
  const s = { mixed: true };
  assert.equal(isMusic({ title: 'HC Sparta Praha – HC Olomouc' }, s), false);
  assert.equal(isMusic({ title: 'SABATON – The Legendary Tour' }, s), true);
  assert.equal(isMusic({ title: 'Grinch', description: 'hudba' }, { mixed: true, strict: true }), false);
});
test('interpreti a žánry', () => {
  assert.deepEqual(artistsFromTitle('DRACONIAN / SE + SATURNUS / DK + ANN MY GUARD / HU'), ['DRACONIAN', 'SATURNUS', 'ANN MY GUARD']);
  assert.deepEqual(artistsFromTitle('SABATON – The Legendary Tour'), ['SABATON']);
  assert.deepEqual(genresFromText('Rapid therapy'), []);
  assert.deepEqual(genresFromText('drum&bass'), ['dnb']);
});
test('robots.txt', () => {
  assert.equal(robotsAllows('User-agent: *\nDisallow: /admin/', '/program'), true);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /', '/program'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /\nAllow: /program$', '/program'), true);
});
test('AI nesmí přidat akci, která na stránce není', () => {
  const src = { url: 'https://k.cz/', venue: {} };
  const rows = [{ title: 'Skutečná kapela', date: '2027-01-05', url: 'https://zlo.cz' }, { title: 'Vymyšlená', date: '2027-01-05' }, { title: 'Skutečná kapela', date: '2027-02-09' }];
  const out = verifyExtracted(rows, 'Skutečná kapela 5. 1. 20:00', new Set(['https://k.cz/']), src, now);
  assert.equal(out.length, 1); assert.equal(out[0].url, 'https://k.cz/');
});

test('jména bez dovětků pořadatele', () => {
  assert.deepEqual(artistsFromTitle('Spite / US + Emmure / US, special guests: Mauled + Distant'), ['Spite', 'Emmure']);
  assert.deepEqual(artistsFromTitle('André Rieu in Prague 2027 – WITH ORCHESTRA'), ['André Rieu']);
  assert.deepEqual(artistsFromTitle('Modeselektor LIVE'), ['Modeselektor']);
  assert.deepEqual(artistsFromTitle('Obscure presents: Lansdowne (USA), Joe'), ['Lansdowne', 'Joe']);
});
