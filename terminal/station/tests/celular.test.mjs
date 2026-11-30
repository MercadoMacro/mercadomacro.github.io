import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarCelular } from '../src/assinatura.js';

test('celular do Brasil e de fora', () => {
  assert.equal(normalizarCelular('(11) 91234-5678'), '5511912345678');
  assert.equal(normalizarCelular('+55 11 91234-5678'), '5511912345678');
  assert.equal(normalizarCelular('+1 (407) 738-6470'), '14077386470');
  assert.equal(normalizarCelular('0044 20 7946 0958'), '442079460958');
  assert.equal(normalizarCelular('(407) 738-6470'), null); // DDD 40 não existe: pede o +1
  assert.equal(normalizarCelular('(11) 81234-5678'), null); // 11 dígitos sem o 9
  assert.equal(normalizarCelular(''), '');
});
