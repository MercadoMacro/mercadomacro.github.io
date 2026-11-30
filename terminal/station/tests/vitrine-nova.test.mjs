import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../site/vitrine/nova.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../site/vitrine/nova.js', import.meta.url), 'utf8');

test('vitrine nova: marcadores do servidor e fora do Google na prévia', () => {
  for (const m of ['<!--PLANOS-->', '<!--APARTIR-->', '<!--FAQ-->', '<!--FAQ_LD-->', '<!--TURNSTILE-->', '<!--ROBOTS-->']) assert.ok(html.includes(m), m);
  const s = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(s, /p === '\/vitrine-nova'/);
  assert.match(s, /nova \? 'noindex, nofollow'/);
});
test('vitrine nova: todo id que o script usa existe na página', () => {
  const ids = new Set([...js.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]));
  ids.delete('c-ts'); // a proteção do cadastro entra pelo servidor (<!--TURNSTILE-->)
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), id);
});
test('vitrine nova: sem script dentro da página e sem traço de cotação indisponível', () => {
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>/);
  assert.doesNotMatch(html + js, /onclick=|indisponíveis no momento|em preparação/);
});
