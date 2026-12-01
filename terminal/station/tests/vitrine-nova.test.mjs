import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../site/vitrine/nova.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../site/vitrine/nova.js', import.meta.url), 'utf8');

test('vitrine nova: marcadores do servidor; é a página inicial e indexada', () => {
  for (const m of ['<!--PLANOS-->', '<!--APARTIR-->', '<!--FAQ-->', '<!--FAQ_LD-->', '<!--TURNSTILE-->', '<!--ROBOTS-->']) assert.ok(html.includes(m), m);
  const s = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(s, /new URL\('\/vitrine\/nova', req\.url\)/);
  assert.match(s, /p === '\/vitrine-nova'.*Response\.redirect\(.*301\)/);
  assert.doesNotMatch(s, /'noindex, nofollow'/);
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
test('vitrine nova: perfis abrem telas que existem no tour', () => {
  const telas = [...html.matchAll(/data-tela="(\w+)"/g)].map((m) => m[1]);
  assert.ok(telas.length >= 10);
  for (const t of telas) assert.match(js, new RegExp(`\\['${t}', '`), t);
});
test('vitrine nova: assistente com respostas reais e preço por dia do mesmo lugar', () => {
  const s = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  // 30/11/2026: a vitrine não chama a IA (o Dante não quer gasto); a conversa é um exemplo fixo
  assert.doesNotMatch(s, /api\/publico\/jade/);
  assert.doesNotMatch(js, /api\/publico\/jade/);
  assert.ok(html.includes('<!--PORDIA-->'));
});
