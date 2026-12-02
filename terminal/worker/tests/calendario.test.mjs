import test from 'node:test';
import assert from 'node:assert/strict';
import { validadeCalendario } from '../shrill-meadow-89c1.js';

test('agenda: 2 min enquanto um dado recente ainda não tem resultado (PIB 02/12/2026)', () => {
  const nove = Date.parse('2026-12-02T12:00:00Z');
  const pib = { date: '2026-12-02T12:00:00Z', actual: '' };
  assert.equal(validadeCalendario([pib], nove + 10 * 60000), 120);
  assert.equal(validadeCalendario([{ ...pib, actual: '-0,4%' }], nove + 10 * 60000), 1800);
  // antes da divulgação: expira 1 min depois do horário
  assert.equal(validadeCalendario([pib], nove - 10 * 60000), 660);
  // longe de tudo e evento de dia inteiro: 30 min
  assert.equal(validadeCalendario([pib], nove - 5 * 3600000), 1800);
  assert.equal(validadeCalendario([{ date: '2026-12-02T00:00:00-03:00', actual: '' }], nove), 1800);
});
