import test from 'node:test';
import assert from 'node:assert/strict';
import { numeroPt, mascara, modeloDeMemoria, suspeita, dicaGlossario, aplicarGlossario } from '../src/traducao-ia.js';

test('números no jeito brasileiro', () => {
  assert.equal(numeroPt('49.4'), '49,4');
  assert.equal(numeroPt('1,0835'), '1,0835');
  assert.equal(numeroPt('3,731'), '3.731');
  assert.equal(numeroPt('$3,731.50'), '$3.731,50');
  assert.equal(numeroPt('0.4%'), '0,4%');
  assert.equal(numeroPt('2027'), '2027');
});
test('memória de manchetes: mesmo formato, números novos', () => {
  const en = 'Chinese NBS Manufacturing PMI Actual 49.4 (Forecast 49.4, Previous 49.3)';
  const pt = 'PMI industrial da China (NBS): 49,4 (previsão: 49,4; anterior: 49,3)';
  assert.equal(modeloDeMemoria(en, pt), null); // 49,4 aparece duas vezes: ambíguo, não guarda
  const en2 = 'PBOC sets USD/CNY reference rate at 6.7080 vs. 6.7075 previous';
  const m = modeloDeMemoria(en2, 'PBoC fixa a taxa de referência USD/CNY em 6,7080, ante 6,7075 anterior');
  assert.ok(m && m.pt.includes('{0}') && m.pt.includes('{1}'));
  const novo = mascara('PBOC sets USD/CNY reference rate at 6.7101 vs. 6.7080 previous');
  assert.equal(novo.chave, m.chave);
  assert.equal(m.pt.replace(/\{(\d+)\}/g, (x, i) => numeroPt(novo.nums[+i])), 'PBoC fixa a taxa de referência USD/CNY em 6,7101, ante 6,7080 anterior');
  assert.equal(mascara('Up 3%').chave, ''); // curta demais
});
test('sinais de tradução ruim', () => {
  assert.deepEqual(suspeita('Gold futures outlook: bulls regain momentum', 'Previsão do ouro: os ursos recuperam a força'), ['sentido']);
  assert.ok(suspeita('Australia credit adds 0.4%', 'Crédito na Austrália sobe 0,5%').includes('numero'));
  assert.ok(suspeita('Stocks rise after the data', 'Stocks rise after the data').includes('ingles'));
  assert.deepEqual(suspeita('Australia October private sector credit adds 0.4%', 'Crédito ao setor privado na Austrália sobe 0,4% em outubro'), []);
});
test('glossário entra na instrução e corrige o que sobrou em inglês', () => {
  const gl = [{ en: 'supply concerns', pt: 'preocupações com a oferta' }, { en: 'jobless claims', pt: 'pedidos de seguro-desemprego' }];
  assert.match(dicaGlossario(gl, 'Oil buoyed by supply concerns'), /supply concerns" = preocupações com a oferta/);
  assert.equal(dicaGlossario(gl, 'Gold rises'), '');
  assert.equal(aplicarGlossario(gl, 'Petróleo sobe com supply concerns', 'Oil rises on supply concerns'), 'Petróleo sobe com preocupações com a oferta');
});
