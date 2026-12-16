import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { revisarTexto } from '../src/jornal.js';
import { dadosParaManha } from '../src/assistente.js';

test('jornal: acentos que faltaram na matéria do petróleo (16/12/2026)', () => {
  assert.equal(revisarTexto('Brent avanca com tensoes geopoliticas no Golfo Persico e reducao de estoques'), 'Brent avança com tensões geopolíticas no Golfo Pérsico e redução de estoques');
  assert.equal(revisarTexto('O governo publica o decreto'), 'O governo publica o decreto');
});

test('jornal: abertura separa o fechamento do dólar da cotação da manhã', () => {
  const t = dadosParaManha({ data: '2026-12-16', cards: { dolar: { nome: 'Dólar', v: 5.7897, ch: 0.1678, dia: '2026-12-16' } } });
  assert.match(t, /FECHOU o último pregão a R\$ 5,780/);
  assert.match(t, /Agora.*R\$ 5,790/);
  const velho = dadosParaManha({ data: '2026-12-16', cards: { dolar: { nome: 'Dólar', v: 5.782, ch: 0.2, dia: '2026-12-15' } } });
  assert.match(velho, /FECHOU o último pregão \(2026-12-15\) a R\$ 5,782/);
});

test('jornal: pedido da abertura usa o dia da semana do último pregão e recusa "R,78"', () => {
  const src = readFileSync(new URL('../src/jornal.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /fechou a sexta \(ou o último pregão\)/);
  assert.match(src, /ultimoPregao/);
  assert.match(src, /\\bR\[,\.\]\\d/);
});
