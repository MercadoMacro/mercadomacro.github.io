import test from 'node:test';
import assert from 'node:assert/strict';
import { foraDaHoraDoFechamento } from '../src/index.js';

test('fechamento do dia não entra no canal antes das 17h50 (02/12/2026, 13h31)', () => {
  const t = (h) => Date.parse('2026-12-02T' + h + ':00-03:00');
  assert.equal(foraDaHoraDoFechamento('fechamento-2026-12-02', t('13:31')), true);
  assert.equal(foraDaHoraDoFechamento('fechamento-2026-12-02', t('18:00')), false);
  assert.equal(foraDaHoraDoFechamento('fechamento-2026-12-01', t('08:00')), false); // repescagem do dia anterior
  assert.equal(foraDaHoraDoFechamento('abertura-2026-12-02', t('08:00')), false);
});

import { foraDaHoraDaAbertura } from '../src/index.js';
test('abertura só entra no canal das 7h30 às 10h30 (Brasília)', () => {
  const t = (h, m) => Date.UTC(2026, 11, 10, h + 3, m);
  assert.equal(foraDaHoraDaAbertura('abertura-2026-12-10', t(0, 21)), true);
  assert.equal(foraDaHoraDaAbertura('abertura-2026-12-10', t(7, 29)), true);
  assert.equal(foraDaHoraDaAbertura('abertura-2026-12-10', t(8, 0)), false);
  assert.equal(foraDaHoraDaAbertura('abertura-2026-12-10', t(10, 30)), false);
  assert.equal(foraDaHoraDaAbertura('abertura-2026-12-10', t(12, 5)), true);
  assert.equal(foraDaHoraDaAbertura('fechamento-2026-12-10', t(0, 21)), false);
});
