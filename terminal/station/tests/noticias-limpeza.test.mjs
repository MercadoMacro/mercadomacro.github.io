import test from 'node:test';
import assert from 'node:assert/strict';
import { GN_LIXO_RE, LINK_FORA_RE, AVISO_ASSINANTE_RE } from '../src/noticias.js';

test('Google News: páginas de cotação e proventos saem, notícia fica', () => {
  for (const t of ['1 USDT para BCAT - Tether para Bitcoin Cat Cotação em tempo real - Investing.com',
    'Predict.fun Histórico de preços: Baixar Dados PREDICT Históricos - Investing.com',
    'National Oil Fund (NOF) - R$ 0,01125 - Status Invest',
    'Três cooperativas de Tomelloso avançam para uma fusão - Vinetur']) assert.ok(GN_LIXO_RE.test(t), t);
  for (const t of ['PIB de 2027 deve ser o mais fraco de Lula - InfoMoney',
    'Bitcoin volta a atingir US$ 47 mil: Scaramucci prevê US$ 30 mil - Investing.com',
    'Dólar fecha a R$ 5,56 com exterior - Valor Econômico']) assert.ok(!GN_LIXO_RE.test(t), t);
});
test('vídeos da Bloomberg saem', () => {
  assert.ok(LINK_FORA_RE.test('https://www.bloomberg.com/news/videos/2026-12-12/trump-xi-video'));
  assert.ok(!LINK_FORA_RE.test('https://www.bloomberg.com/news/articles/2026-12-12/x'));
});
test('aviso de assinante do Valor sai do texto', () => {
  const p = 'Trump sancionou a medida, informou a Casa Branca. Matéria exclusiva para assinantes. Para ter acesso completo, acesse o link da matéria e faça o seu cadastro.';
  assert.equal(p.replace(AVISO_ASSINANTE_RE, ''), 'Trump sancionou a medida, informou a Casa Branca.');
});
import { decodeEntities } from '../src/noticias.js';
test('acentos em código HTML viram letras', () => {
  assert.equal(decodeEntities('Os mineradores est&atilde;o; a&ccedil;&otilde;es e t&iacute;tulos; &Eacute; &agrave; 1&ordf;'), 'Os mineradores estão; ações e títulos; É à 1ª');
});
import { FEEDS_RAPIDOS, sondarFj } from '../src/noticias.js';
test('Reuters fora da leitura de 15 s; sonda do FJ existe', () => {
  assert.ok(!FEEDS_RAPIDOS.includes('Reuters'));
  assert.equal(typeof sondarFj, 'function');
});
