import { test } from 'node:test';
import assert from 'node:assert/strict';
import { semManchete, inventou } from '../src/traducao-ia.js';

test('item sem manchete de verdade sai da lista', () => {
  for (const t of ['- Reuters', 'Reuters', 'ロイター', ' — ', 'FinancialJuice: ', 'Bloomberg News']) assert.ok(semManchete(t), t);
  for (const t of ['MOC Imbalance', 'Fed holds rates', 'Reuters poll: dollar to weaken']) assert.ok(!semManchete(t), t);
});

test('casos reais de manchete inventada são barrados', () => {
  assert.ok(inventou('Reuters', 'Fed mantém taxa de juros em 5,50% após ata de reunião'));
  assert.ok(inventou('- Reuters', 'O dólar americano caiu 0,2% ante o euro, enquanto a libra britânica subiu 0,3% ante a moeda europeia'));
  assert.ok(inventou('Fed holds rates steady', 'Fed mantém juros em 4,25%'));
});

test('traduções normais passam', () => {
  const ok = [
    ['US military disables commercial tanker in Gulf of Oman, Dec. 6: Centcom', 'Forças armadas dos EUA desativam petroleiro comercial no Golfo de Omã, 6 de dezembro: Centcom'],
    ['Centcom: U.S. air force F-16 pilot performed emergency ejection on Dec. 4', 'Centcom: piloto de F-16 da força aérea dos EUA se ejetou em emergência em 4 de dezembro'],
    ['Euro zone inflation rises to 2.5% in November', 'Inflação da zona do euro sobe a 2,5% em novembro'],
    ['Apple shares fall 0.2%; $1.5 trillion buyback', 'Ações da Apple caem 0,2%; recompra de US$ 1,5 trilhão'],
    ['Treasury yields hit 5.50%', 'Rendimentos dos Treasuries chegam a 5,5%'],
    ['Payrolls rise by 2,000 in November', 'Payroll sobe 2.000 vagas em novembro'],
    ['Dec. 6: oil steady', '6 de dezembro de 2026: petróleo estável'],
    ['Houthis attack power plant; no casualties reported', 'Houthis atacam usina; não há relatos de vítimas'],
  ];
  for (const [en, pt] of ok) assert.ok(!inventou(en, pt), pt);
});
