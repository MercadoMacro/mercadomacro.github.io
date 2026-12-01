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
