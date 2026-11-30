import test from 'node:test';
import assert from 'node:assert/strict';
import { textoDaResposta, paraBrasil, MODELOS, MODELOS_TESTE, traduzir } from '../src/traducao-ia.js';

test('lê a resposta em qualquer formato', () => {
  assert.equal(textoDaResposta({ response: '1. a' }), '1. a');
  assert.equal(textoDaResposta({ choices: [{ message: { content: '1. b' } }] }), '1. b');
  assert.equal(textoDaResposta({ output: [{ type: 'reasoning', content: [{ text: 'x' }] }, { type: 'message', content: [{ type: 'output_text', text: '1. c' }] }] }), '1. c');
  assert.equal(textoDaResposta(null), '');
});
test('correções depois da tradução', () => {
  assert.equal(paraBrasil('Incerteza sobre a regulamentação do AI nos EUA'), 'Incerteza sobre a regulamentação da IA nos EUA');
  assert.equal(paraBrasil('O Libra britânico cai'), 'A libra esterlina cai');
  assert.equal(paraBrasil('França entra em recesseção técnica'), 'França entra em recessão técnica');
  assert.equal(paraBrasil('Core Scientific sobe'), 'Core Scientific sobe');
  assert.equal(paraBrasil('Lucro da Airbus'), 'Lucro da Airbus');
});
test('todos os modelos do teste existem e têm preço', () => {
  for (const m of MODELOS_TESTE) assert.ok(MODELOS[m] && MODELOS[m].ent > 0 && MODELOS[m].sai > 0, m);
});
test('usa o gasto informado pela IA e casa as linhas', async () => {
  const env = { AI: { run: async (id, p) => ({ choices: [{ message: { content: '1. Ouro sobe\n2. Trecho' } }], usage: { prompt_tokens: 1000, completion_tokens: 1000 } }) } };
  const r = await traduzir(env, ['Gold rises', 'Snippet.'], 'gemma4');
  assert.deepEqual(r.textos, ['Ouro sobe', 'Trecho']);
  assert.equal(Math.round(r.neuronios * 1000), Math.round((1000 * 9091 + 1000 * 27273) / 1e6 * 1000));
});
