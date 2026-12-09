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

test('notícias de esporte saem da lista; manchetes de mercado com palavras parecidas ficam', async () => {
  const { ehEsporte } = await import('../src/traducao-ia.js');
  const sim = ['NBA roundup: Clippers take down Suns to end 7-game skid', 'Cayden Boozer’s career game propels No. 13 Duke past No. 3 Florida',
    'Frankfurt crush Dortmund 5-2 in German Cup thanks to Ebnoutalib hat-trick', 'Kenneth Walker III’s 4th-quarter TD propels Chiefs past Rams',
    'Pistons grind out win over Grizzlies, keep hot stretch going', 'Pacers G Quenton Jackson (foot) to miss 10-12 weeks', 'Aston Villa vs Crystal Palace: Second Half Winner',
    'India 206-8 in reply to New Zealand\'s 356 at lunch on day three of second test', 'Probably my best year in F1, says Norris despite losing number one'];
  const nao = ['Dow Jones Industrial Average snaps win streak on AI encryption scare', 'Gold Holds Gain as AI-Driven Crypto Rout Revives Haven demand',
    'WTI Price Forecast: Bulls have the upper hand above $85.00 confluence resistance break', 'Mexico: Banxico to hold in December – TD Securities',
    'Modi Wins Key Vote on Parliament Expansion', 'Yen’s Weakness Past 160 Fuels Intervention, Rate-Hike Bets', 'Auto & Transport Roundup: Market Talk',
    'China to showcase stealth jets, robot soldiers at its biggest air show', 'Japanese Yen weakens against US Dollar as latter rallies further ahead of NFP release'];
  for (const t of sim) assert.ok(ehEsporte(t), t);
  for (const t of nao) assert.ok(!ehEsporte(t), t);
});

test('teto de 20.000 por dia e hífen especial do GPT-OSS vira hífen normal', async () => {
  const { LIMITE_DIA, COTA_GRATIS, paraBrasil } = await import('../src/traducao-ia.js');
  assert.ok(LIMITE_DIA >= 20000 && LIMITE_DIA <= 45000); assert.equal(COTA_GRATIS, 10000);
  assert.equal(paraBrasil('ex‑primeiro‑ministro publica vídeo', 'Outgoing PM posts video', true).includes('‑'), false);
});
