import test from 'node:test';
import assert from 'node:assert/strict';
import { aberturaFalaDoPregao, panoramaHtml, quadroDosDados } from '../src/jornal.js';

test('abertura que diz que a bolsa abriu é pega', () => {
  assert.ok(aberturaFalaDoPregao({ titulo: 'Ibovespa abre em baixa e exterior avança de olho no Boletim Focus', linha_fina: '', paragrafos: [] }));
  assert.ok(aberturaFalaDoPregao({ titulo: 'Bolsas sobem lá fora', linha_fina: '', paragrafos: ['O Ibovespa opera em queda nesta manhã.'] }));
  assert.ok(!aberturaFalaDoPregao({ titulo: 'Bolsas sobem no exterior antes do Focus', linha_fina: 'x', paragrafos: ['O Ibovespa fechou a sexta em leve baixa de 0,13%, aos 176.573 pontos, enquanto o dólar opera estável.'] }));
});
test('panorama por região com a agenda', () => {
  const d = { cards: { ibov: { nome: 'Ibovespa', v: 176573, ch: -0.13, dia: '2026-11-27' }, spf: { nome: 'S&P 500 futuro', v: 7340, ch: 0.54 }, nikkei: { nome: 'Nikkei (Japão)', v: 52000, ch: 2.32 }, brent: { nome: 'Petróleo Brent', v: 88.76, ch: 0.81 } },
    agendaCanal: [{ hora: '08:25', pais: 'BR', titulo: 'Boletim Focus', proj: '' }] };
  const q = quadroDosDados(d, 'Panorama antes da abertura', true);
  const h = panoramaHtml(JSON.parse(JSON.stringify(q)));
  assert.match(h, /Ibovespa \(fech\. 27\/11\)/);
  assert.match(h, /Estados Unidos/); assert.match(h, /Ásia/); assert.match(h, /Commodities e cripto/);
  assert.match(h, /08:25<\/b> BR: Boletim Focus/);
  assert.doesNotMatch(h, /Europa/); // sem dados da Europa, o grupo some
  assert.equal(panoramaHtml(quadroDosDados(d, 'x')), ''); // quadro comum não vira panorama
});

test('abertura: "Ibovespa futuro cai" antes das 9h também é barrado (03/12/2026)', async () => {
  const { aberturaFalaDoPregao: f, impactoDe } = await import('../src/jornal.js');
  const m = (titulo, pars = []) => ({ titulo, linha_fina: '', paragrafos: pars });
  assert.ok(f(m('Ibovespa futuro cai e bolsas mistas na Europa refletem cautela antes de dados')));
  assert.ok(f(m('Exterior em cautela', ['O índice futuro recua 0,5% nesta manhã.'])));
  assert.ok(f(m('Exterior em cautela', ['O minicontrato WINZ26 sobe nas primeiras negociações.'])));
  assert.ok(!f(m('Futuros de Nova York caem e Europa fica mista antes de dados nos EUA', ['O Ibovespa fechou o último pregão em baixa de 1,15%, aos 172.625,31 pontos.'])));
  assert.equal(impactoDe({ tipo: 'abertura', dados: { abertura: true, itens: [{ nome: 'Ibovespa', ch: -1.15 }] } }), null);
  assert.deepEqual(impactoDe({ tipo: 'fechamento', dados: { itens: [{ nome: 'Ibovespa', ch: -1.15 }] } }), { bolsa: 'queda' });
});
