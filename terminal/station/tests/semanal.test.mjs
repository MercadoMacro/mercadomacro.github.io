import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nomeSemana, mesmaSemana, blocosDoResumo, barras, linhas, montarRelatorio } from '../src/semanal.js';

test('nome da semana', () => {
  assert.equal(nomeSemana('2026-11-23', '2026-11-27'), '23 a 27 de novembro');
  assert.equal(nomeSemana('2026-11-30', '2026-12-04'), '30 de novembro a 4 de dezembro');
});
test('resumo é da mesma semana pelo título', () => {
  assert.ok(mesmaSemana('Semana de 23 a 27 de novembro de 2026: Trabuco', '2026-11-23', '2026-11-27'));
  assert.ok(!mesmaSemana('Semana de 16 a 20 de novembro de 2026', '2026-11-23', '2026-11-27'));
  assert.ok(!mesmaSemana('Resumo da semana', '2026-11-23', '2026-11-27'));
});
test('blocos do resumo', () => {
  const b = blocosDoResumo('**Semana de 23 a 27 de novembro de 2026**\n\nIntro.\n\n🟢 **Ibovespa**\nSubiu.\n\n**O que esperar**\nPIB.');
  assert.equal(b.titulo, 'Semana de 23 a 27 de novembro de 2026');
  assert.deepEqual(b.intro, ['Intro.']);
  assert.deepEqual(b.blocos.map((x) => x.h), ['Ibovespa', 'O que esperar']);
});
test('gráficos sem dados não quebram', () => {
  assert.match(barras([]), /Sem dados/);
  assert.match(linhas([{ nome: 'x', cor: '#000', pts: [] }]), /Sem dados/);
  assert.match(barras([['A', 2], ['B', -1]]), /<svg/);
});
test('relatório com campos faltando não quebra e escapa texto', () => {
  const o = montarRelatorio({ semana: ['2026-11-23', '2026-11-27'], dias: ['2026-11-27'], ibov: { v: 1, sem: 1 }, acoes: { melhores: [['<x>', 1]], piores: [] }, faltou: ['fluxo'] }, null);
  assert.match(o.corpo, /&lt;x&gt;/);
  assert.match(o.corpo, /1 pregão/);
  assert.match(o.corpo, /faltaram dados de: fluxo/);
});
test('rota, passe do robô e horário ligados', () => {
  const s = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(s, /'semanal\.yml'\]/);
  assert.match(s, /\['semanal\.yml', '5'/);
  assert.match(s, /paginaSemana\(req, env, p\)/);
  assert.match(s, /semana: \[JS_SEMANA, 'todos'\]/);
});
test('agenda em português', async () => {
  const { eventoPt } = await import('../src/semanal.js');
  assert.equal(eventoPt('GDP Growth Rate QoQ'), 'PIB (no trimestre)');
  assert.equal(eventoPt('Non Farm Payrolls'), 'Payroll (vagas fora do setor agrícola)');
  assert.equal(eventoPt('Algo novo'), 'Algo novo');
});
test('o que esperar só da semana seguinte', async () => {
  const { proximaNoTitulo } = await import('../src/semanal.js');
  assert.ok(proximaNoTitulo('O que esperar (30 de novembro a 4 de dezembro)', '2026-11-30'));
  assert.ok(!proximaNoTitulo('O que esperar', '2026-11-30'));
});

test('semanal: resumo escrito no meio da semana não vai para a capa', async () => {
  const { resumoFinal } = await import('../src/semanal.js');
  const fim = '2026-11-27';
  assert.equal(resumoFinal({ txt: 'Semana de 23 a 27 de novembro de 2026\nAté quarta-feira, o Ibovespa subia', ts: Date.parse('2026-11-28T12:00:00Z') }, fim), false);
  assert.equal(resumoFinal({ txt: 'Semana de 23 a 27 de novembro de 2026\nO Ibovespa subiu 6,1%', ts: Date.parse('2026-11-26T12:00:00Z') }, fim), false);
  assert.equal(resumoFinal({ txt: 'Semana de 23 a 27 de novembro de 2026\nO Ibovespa subiu 6,1%', ts: Date.parse('2026-11-27T22:00:00Z') }, fim), true);
});
test('semanal: tabela de mercados com grupos, pb nos juros e cores', async () => {
  const { tabelaMercados } = await import('../src/semanal.js');
  const h = tabelaMercados([['Ibovespa', 'bolsa', 176573, 6.13, 8.2, 40.1], ['Treasury 10 anos (%)', 'juros', 4.02, -12, null, 30]], '2026-11-27');
  assert.match(h, /Em novembro/); assert.match(h, /Bolsas/); assert.match(h, /Juros dos EUA/);
  assert.match(h, /class="dn">-12 pb|class="up">-12 pb/);
  assert.match(h, /class="up">-12 pb/); assert.match(h, /class="dn">\+30 pb/); assert.match(h, /<td>—<\/td>/);
  assert.equal(tabelaMercados([], '2026-11-27'), '');
});
test('semanal: tópicos com os números finais', async () => {
  const { topicosDosNumeros } = await import('../src/semanal.js');
  const t = topicosDosNumeros({ ibov: { v: 176573, sem: 6.13, usd: 12.8 }, dolar: { v: 5.5582, sem: -5.91 }, mundo: [['Ibovespa (Brasil)', 12.8, 6.1], ['S&P 500 (EUA)', 5.6, 5.6]],
    curva: { atual: { pre: [['2032-01-01', 13.96]] }, semana: { pre: [['2032-01-01', 15.43]] } }, mercados: [['S&P 500', 'bolsa', 7344, 5.6, 1, 20]] });
  assert.match(t[0], /176\.573 pontos/); assert.match(t[0], /melhor desempenho/);
  assert.match(t[1], /147 pb/); assert.match(t[2], /S&P 500 \+5,6%/);
});
test('semanal: agenda em português com meses, períodos e valores arrumados', async () => {
  const { eventoPt, valorPt, AGENDA_FORA } = await import('../src/semanal.js');
  assert.equal(eventoPt('Produção Industrial (Mensal) (Oct)'), 'Produção Industrial (no mês) (out)');
  assert.equal(eventoPt('PIB do Brasil (Trimestral) (Q3)'), 'PIB (no trimestre) (3º tri)');
  assert.equal(eventoPt('PMI de do Setor de Serviços S&P Global (Nov)'), 'PMI do Setor de Serviços S&P Global (nov)');
  assert.equal(valorPt('-55,000B'), '−55 bi'); assert.equal(valorPt('77,50K'), '77,5 mil'); assert.equal(valorPt('7,490M'), '7,49 mi'); assert.equal(valorPt('0,4%'), '0,4%');
  assert.match('BRL – Posições líquidas de especuladores no relatório da CFTC', AGENDA_FORA);
  assert.equal(eventoPt('Non Farm Payrolls'), 'Payroll (vagas fora do setor agrícola)');
});
test('semanal: manchete das ações pelo código ou pelo nome da empresa', async () => {
  const { manchetesDasAcoes } = await import('../src/semanal.js');
  const linhas = [
    { titulo: 'Ibovespa: os destaques da semana com Braskem', fonte: 'X', data: 3 },
    { titulo: 'Braskem desaba com recuperação extrajudicial', fonte: 'InfoMoney', data: 2 },
    { titulo: 'Bom humor leva Vamos (VAMO3) a disparar 33%', fonte: 'Google News', veiculo: 'Money Times', data: 1 },
  ];
  const env = { DB: { prepare: () => ({ bind: (de, ate, a, b) => ({ all: async () => ({ results: linhas.filter((l) => [a, b].some((p) => l.titulo.includes(p.replace(/%/g, '')))) }) }) }) } };
  const r = { semana: ['2026-11-23', '2026-11-27'], acoes: { melhores: [['VAMO3', 33.3]], piores: [['BRKM5', -21.9]] } };
  const m = await manchetesDasAcoes(env, r);
  assert.equal(m.BRKM5.t, 'Braskem desaba com recuperação extrajudicial');
  assert.equal(m.VAMO3.f, 'Money Times');
});
