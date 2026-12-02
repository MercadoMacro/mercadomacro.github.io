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
