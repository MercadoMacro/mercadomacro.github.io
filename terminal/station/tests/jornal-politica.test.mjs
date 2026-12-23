// Jornal Mercado Macro: matéria de Política (23/12/2026, pedido do Dante). Sai às 17h em Brasília, com as fontes de
// política do site, e nasce rascunho como as outras.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ligarJornal, gerarMateria, apiAdminJornal, paginaJornal, slotDoJornal, rodadaJornal, manchetesPolitica, INSTRUCOES_JORNAL } from '../src/jornal.js';
import { ligarAssistente, manchetesParaResumo } from '../src/assistente.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  const prep = (sql) => { let a = []; const o = {
    bind: (...x) => { a = x; return o; },
    first: async () => db.prepare(sql).get(...a) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...a) }),
    run: async () => { const r = db.prepare(sql).run(...a); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
  }; return o; };
  return { db, DB: { prepare: prep } };
}
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
const { db, DB } = d1();
db.exec(`CREATE TABLE config (chave TEXT PRIMARY KEY, valor TEXT); INSERT INTO config VALUES ('gemini_key', 'k'); INSERT INTO config VALUES ('jornal_ligado', '1');`);
const env = { DB };
const config = async () => Object.fromEntries(db.prepare('SELECT chave, valor FROM config').all().map((x) => [x.chave, x.valor]));
ligarAssistente({ json, mesmaOrigem: () => true, config, salvarConfig: async () => {}, dentroDoLimite: async () => true });
const agora = Date.parse('2026-12-23T20:00:00Z');
const pol = ['Poder360', 'G1 Política', 'Agência Brasil', 'O Antagonista'];
const manchetes = [
  ...Array.from({ length: 8 }, (_, i) => ({ titulo: `Câmara vota projeto ${i + 1} da pauta econômica nesta semana`, fonte: pol[i % 4], data: agora - (i + 1) * 900000, link: `https://exemplo.com/p${i + 1}` })),
  { titulo: 'Senado aprova texto da LDO e envia à sanção', fonte: 'Valor Econômico', data: agora - 1800000, link: 'https://exemplo.com/v1' },
  { titulo: 'Dólar recua com dados dos EUA', fonte: 'InfoMoney', data: agora - 1200000, link: 'https://exemplo.com/v2' },
  { titulo: 'Câmara antiga de ontem cedo', fonte: 'Poder360', data: agora - 13 * 3600000, link: 'https://exemplo.com/velha' },
];
const enviados = [];
ligarJornal({ listaNoticias: async () => manchetes, dadosAbertura: async () => ({ cards: {} }), dadosFechamento: async () => ({ semDados: true }), avisar: async () => {} });

const paragrafo = 'A Câmara dos Deputados deve votar nesta semana um projeto da pauta econômica, segundo o Poder360, enquanto líderes do governo e da oposição discutem mudanças no texto e o calendário de votações no plenário.';
const resposta = (extra = {}) => JSON.stringify({ secao: 'Mercados', titulo: 'Câmara prepara votação de projeto da pauta econômica nesta semana', linha_fina: 'Governo e oposição negociam mudanças no texto antes da votação no plenário, segundo veículos de Brasília.', pontos: [], paragrafos: [paragrafo, paragrafo, paragrafo, paragrafo, paragrafo], fontes: [1, 2, 3], impacto: { bolsa: 'alta' }, ...extra });
function gemini(texto) {
  globalThis.fetch = async (url, op) => { enviados.push(JSON.parse(op.body)); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: texto }] } }] }), { status: 200 }); };
}

test('horário da Política: 17h em Brasília, só em dia útil, e a retentativa da tarde não se confunde', () => {
  assert.equal(slotDoJornal(new Date('2026-12-23T20:00:00Z'), true), 'politica');
  assert.equal(slotDoJornal(new Date('2026-12-23T20:00:00Z'), false), null);
  assert.equal(slotDoJornal(new Date('2026-12-23T18:30:00Z'), true), 'tema');
  assert.equal(slotDoJornal(new Date('2026-12-23T21:45:00Z'), true), 'fechamento');
});

test('manchetes de política: fontes de política e só as outras que falam de Congresso ou governo', () => {
  const ms = manchetesPolitica(manchetes, agora);
  assert.ok(ms.some((m) => m.fonte === 'Valor Econômico')); // LDO no Senado
  assert.ok(!ms.some((m) => m.titulo.startsWith('Dólar recua')));
  assert.ok(!ms.some((m) => m.link.includes('velha')));
  // as fontes de política continuam fora das outras matérias
  assert.ok(!manchetesParaResumo(manchetes, agora, 10 * 3600000, 60).some((m) => pol.includes(m.fonte)));
});

test('matéria de Política nasce rascunho, na seção Política, sem selo de impacto e com as regras de neutralidade', async () => {
  gemini(resposta());
  const r = await rodadaJornal(env, new Date(agora), true);
  assert.ok(r.ok, JSON.stringify(r));
  const row = db.prepare('SELECT * FROM jornal WHERE id = ?').get(r.id);
  assert.equal(row.status, 'rascunho');
  assert.equal(row.tipo, 'politica');
  assert.equal(row.secao, 'Política');
  assert.equal(row.impacto, null);
  const pedido = enviados.at(-1).contents.at(-1).parts[0].text;
  assert.match(pedido, /Tipo de matéria: POLÍTICA/);
  assert.match(pedido, /sem tomar partido/);
  assert.match(INSTRUCOES_JORNAL, /Fora da matéria do tipo POLÍTICA, deixe de fora também política partidária/);
  // não vai ao ar sem o Aprovar; depois aparece na editoria Política
  assert.equal((await paginaJornal(new Request('https://x/jornal/' + r.slug), env, '/jornal/' + r.slug)).status, 404);
  const post = (b) => apiAdminJornal(new Request('https://x/api/admin/jornal', { method: 'POST', body: JSON.stringify(b) }), env, json);
  await post({ acao: 'aprovar', id: r.id });
  const capa = await (await paginaJornal(new Request('https://x/jornal?secao=Pol%C3%ADtica'), env, '/jornal')).text();
  assert.match(capa, /Câmara prepara votação/);
  const pg = await (await paginaJornal(new Request('https://x/jornal/' + r.slug), env, '/jornal/' + r.slug)).text();
  assert.match(pg, /class="kick">Política</);
});

test('Política repetida no mesmo dia não vira rascunho', async () => {
  gemini(resposta());
  const r = await gerarMateria(env, 'politica', { agora: agora + 3600000, avisar: false, chave: 'teste-pol-2' });
  assert.ok(r.erro && /mesmo assunto/.test(r.erro), JSON.stringify(r));
});
