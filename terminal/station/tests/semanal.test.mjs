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
