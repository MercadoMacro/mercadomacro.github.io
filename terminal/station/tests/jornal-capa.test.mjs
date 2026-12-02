import test from 'node:test';
import assert from 'node:assert/strict';
import { horaCapa, blocoAgenda } from '../src/jornal.js';
import { corrigirComOficial } from '../src/fechamento-publico.js';

test('jornal: horário curto na capa', () => {
  const agora = Date.parse('2026-12-01T22:00:00Z');
  assert.equal(horaCapa(Date.parse('2026-12-01T21:46:00Z'), agora), '18h46');
  assert.equal(horaCapa(Date.parse('2026-11-30T21:46:00Z'), agora), '30/11, 18h46');
});
test('jornal: agenda do próximo pregão', () => {
  const h = blocoAgenda({ dia: '2026-12-02', eventos: [{ hora: '09:00', pais: 'Brasil', titulo: 'PIB (no trimestre)' }] });
  assert.match(h, /Agenda de quarta \(02\/12\)/); assert.match(h, /09h00/); assert.match(h, /Brasil · PIB/);
  assert.equal(blocoAgenda({ dia: '2026-12-02', eventos: [] }), '');
});
test('fechamento: troca o número das 18h pelo oficial do dia', () => {
  const dados = { pregaoDia: '2026-12-01', cards: { ibov: { nome: 'Ibovespa', v: 175071, ch: -1.84, a: 178348.23, dia: '2026-12-01' }, dolar: { v: 5.588, ch: 0.35, dia: '2026-12-01' } } };
  const of = { '^BVSP': [['2026-11-30', 178348.23], ['2026-12-01', 174631.19]], 'BRL=X': [['2026-11-30', 5.5697], ['2026-12-01', 5.5885]] };
  const n = corrigirComOficial(dados, '2026-12-01', of);
  assert.equal(n.cards.ibov.v, 174631.19);
  assert.equal(n.cards.ibov.ch.toFixed(2), '-2.08');
  assert.equal(n.cards.dolar.v, 5.588);
  assert.equal(corrigirComOficial(dados, '2026-12-02', of), null);
});
test('capa nova: 3 pontos e gráfico do pregão', async () => {
  const { tresPontos, graficoPregao } = await import('../src/jornal.js');
  const p = tresPontos({ corpo: ['O Ibovespa fechou em queda de 2,08%, aos 174.631,19 pontos. Mais texto aqui.', '[[grafico:0]]', 'O dólar subiu 0,4%, a R$ 5,59, com o exterior. Outra frase.', 'Os juros futuros avançaram na ponta longa da curva. E mais.'] });
  assert.equal(p.length, 3);
  assert.equal(p[0], 'O Ibovespa fechou em queda de 2,08%, aos 174.631,19 pontos.');
  assert.deepEqual(tresPontos({ pontos: ['a', 'b', 'c', 'd'] }), ['a', 'b', 'c']);
  const t = Array.from({ length: 40 }, (_, i) => 1796216400 + i * 300), c = t.map((_, i) => 178000 - i * 80);
  const g = graficoPregao({ t, c, ant: 178348 });
  assert.match(g, /<svg/); assert.match(g, /▼/); assert.match(g, /fechamento anterior/);
  assert.equal(graficoPregao({ t: [1], c: [1] }), '');
});
test('jornal: revisão de acentos e erros comuns', async () => {
  const { revisarTexto } = await import('../src/jornal.js');
  assert.equal(revisarTexto('Divida publica sobe a 83,7% do PIB'), 'Dívida pública sobe a 83,7% do PIB');
  assert.equal(revisarTexto('com anote de 10 anos superando 5%'), 'com a nota de 10 anos superando 5%');
  assert.equal(revisarTexto('A politica monetaria e a inflacao nao mudaram'), 'A política monetária e a inflação não mudaram');
  assert.equal(revisarTexto('O governo publica o decreto'), 'O governo publica o decreto');
});
test('jornal: pontos só com números que estão no texto', async () => {
  const { pontosConferidos } = await import('../src/jornal.js');
  const texto = 'O Ibovespa caiu 2,08%, a 174.631 pontos. O Treasury de 10 anos passou de 5%.';
  assert.deepEqual(pontosConferidos(['Ibovespa cai 2,08%, a 174.631 pontos.', 'Treasury de 10 anos passa de 5% e pesa.', 'Bancos seguraram parte da queda do índice.'], texto).length, 3);
  assert.equal(pontosConferidos(['Ibovespa cai 3,5% no dia de hoje.', 'Treasury de 10 anos passa de 5% e pesa.', 'Bancos seguraram parte da queda do índice.'], texto), null);
});
test('jornal: mesmo assunto pela empresa ou pelas fontes', async () => {
  const { mesmoAssunto } = await import('../src/jornal.js');
  assert.equal(mesmoAssunto({ titulo: 'Vale projeta estabilidade na produção', fontes: [] }, { titulo: 'Vale revê metas de produção', fontes: [] }), true);
  assert.equal(mesmoAssunto({ titulo: 'Petrobras eleva preço do diesel', fontes: [] }, { titulo: 'Vale revê metas', fontes: [] }), false);
  assert.equal(mesmoAssunto({ titulo: 'Juros futuros sobem', fontes: [{ link: 'a' }, { link: 'b' }] }, { titulo: 'Curva de juros', fontes: [{ link: 'a' }, { link: 'b' }] }), true);
  assert.equal(mesmoAssunto({ titulo: 'Valorização do real', fontes: [] }, { titulo: 'Vale revê metas', fontes: [] }), false);
});
