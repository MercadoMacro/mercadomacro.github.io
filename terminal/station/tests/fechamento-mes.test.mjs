import test from 'node:test';
import assert from 'node:assert/strict';
import { corpoMes, resumoMes, nomeMes } from '../src/fechamento-publico.js';
import { tabelaRendimento, proximosCopom } from '../src/paginas-hoje.js';

const reg = (dia, ibov, ch, a, dolar, dch, da) => ({ dia, cards: { ibov: { v: ibov, ch, a }, dolar: { v: dolar, ch: dch, a: da }, sp: { v: 7000, ch: 0.5, a: 6965 } } });
const regs = [reg('2026-11-03', 101000, 1, 100000, 5.5, -1, 5.55), reg('2026-11-04', 99990, -1, 101000, 5.6, 1.8, 5.5), reg('2026-11-05', 102000, 2.01, 99990, 5.4, -3.57, 5.6)];

test('resumo do mês: variação contra o fechamento anterior ao primeiro pregão', () => {
  const r = resumoMes(regs);
  assert.equal(r.n, 3);
  assert.ok(Math.abs(r.ibov - 2) < 1e-9);
  assert.equal(r.melhor.dia, '2026-11-05');
  assert.equal(r.pior.dia, '2026-11-04');
  assert.equal(r.altas, 2); assert.equal(r.quedas, 1);
  assert.equal(r.maxi.dia, '2026-11-05'); assert.equal(r.mini.dia, '2026-11-04');
});

test('página do mês: texto, tabela com link para cada dia e navegação', () => {
  const { html, frases } = corpoMes('2026-11', regs, { anterior: '2026-10', proximo: '2026-12' });
  assert.match(frases[0], /Em novembro de 2026, o Ibovespa acumulou alta de 2,00%/);
  for (const r of regs) assert.ok(html.includes(`href="/fechamento-do-mercado/${r.dia}"`));
  assert.ok(html.includes('href="/fechamento-do-mercado/2026-10"') && html.includes('href="/fechamento-do-mercado/2026-12"'));
  assert.equal(nomeMes('2026-10'), 'outubro de 2026');
});

test('mês que começou no meio (out/2026) avisa o período', () => {
  const { frases } = corpoMes('2026-10', [reg('2026-10-14', 101000, 1, 100000, 5.5, 0, 5.5)]);
  assert.match(frases[0], /\(de 14\/10 a 14\/10\)/);
});

test('Selic e CDI: tabela de rendimento e próximos Copom', () => {
  const h = tabelaRendimento(12, 12.1);
  assert.match(h, /R\$ 10\.000,00/);
  assert.match(h, /R\$ 1\.200,00/); // 1 ano bruto de R$ 10 mil a 12%
  assert.match(h, /R\$ 990,00/); // líquido com 17,5% de IR
  assert.match(h, /Poupança em 1 ano/);
  assert.equal(tabelaRendimento(null, 12), '');
  assert.match(proximosCopom('2026-12-18'), /27 de janeiro de 2027/);
});
