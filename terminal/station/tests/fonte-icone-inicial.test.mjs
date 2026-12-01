import test from 'node:test';
import assert from 'node:assert/strict';
import { iconeInicial } from '../src/fonte-icone.js';
test('ícone de fonte sem favicon vira a inicial', () => {
  assert.match(iconeInicial('financialjuice.com'), />F<\/text>/);
  assert.match(iconeInicial('br.advfn.com'), />A<\/text>/);
  assert.match(iconeInicial('financialjuice.com'), /^<svg /);
});
