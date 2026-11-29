// Resumo semanal (29/11/2026): histórico de semanas no servidor e placar da semana no navegador.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

// servidor: trecho do PUT /api/admin/resumo-semanal rodando com um config em memória
const server = read('src/index.js');
const ini = server.indexOf("  if (acao === 'resumo-semanal' && req.method === 'PUT') {");
const fim = server.indexOf("  if (acao === 'fechamento-modo'", ini);
const putCode = `async function put(req, env) {\n  const acao = 'resumo-semanal';\n${server.slice(ini, fim)}\n  return null;\n}`;
function servidor(config = {}) {
  const db = new Map(Object.entries(config));
  const env = { DB: { prepare: (sql) => ({ first: async () => { const k = /chave = '([^']+)'/.exec(sql)[1]; return db.has(k) ? { valor: db.get(k) } : null; } }) } };
  const ctx = vm.createContext({ json: (o, status = 200) => ({ o, status }), mesmaOrigem: () => true, salvarConfig: async (_, o) => { for (const [k, v] of Object.entries(o)) db.set(k, v); }, Date, JSON, Number, String, Array });
  vm.runInContext(putCode, ctx);
  const publicar = (body) => ctx.put(new Request('https://mercadomacro.com.br/api/admin/resumo-semanal', { method: 'PUT', body: JSON.stringify(body) }), env);
  const hist = () => JSON.parse(db.get('resumo_semanal_hist') || '[]');
  return { publicar, hist, db };
}
const sem = (n) => `**Semana ${n}**\n\nTexto da semana ${n}.`;

test('publicar uma semana nova guarda a anterior no histórico', async () => {
  const s = servidor({ resumo_semanal: JSON.stringify({ txt: sem(1), ts: 1000 }) });
  const r = await s.publicar({ txt: sem(2) });
  assert.equal(r.o.ok, true);
  assert.deepEqual(s.hist().map((x) => x.txt), [sem(1)]);
  assert.equal(JSON.parse(s.db.get('resumo_semanal')).txt, sem(2));
});

test('corrigir o texto da mesma semana não cria item novo no histórico', async () => {
  const s = servidor({ resumo_semanal: JSON.stringify({ txt: sem(1), ts: 1000 }) });
  await s.publicar({ txt: sem(1) + '\nCorreção.' });
  assert.equal(s.hist().length, 0);
});

test('sem texto salvo no site, guarda o do arquivo que o site mostrava', async () => {
  const s = servidor();
  await s.publicar({ txt: sem(2), anterior: sem(1), anteriorTs: 500 });
  assert.deepEqual(s.hist(), [{ txt: sem(1), ts: 500 }]);
});

test('o histórico fica com no máximo 12 semanas, a mais nova primeiro', async () => {
  const s = servidor({ resumo_semanal: JSON.stringify({ txt: sem(0), ts: 1 }) });
  for (let i = 1; i <= 15; i++) await s.publicar({ txt: sem(i) });
  const h = s.hist();
  assert.equal(h.length, 12);
  assert.equal(h[0].txt, sem(14));
});

// navegador: cálculo do placar a partir dos fechamentos
const extras = read('site/extras.js');
const plCode = extras.slice(extras.indexOf("  const RS_RAW ="), extras.indexOf('  const chgTxt ='));
test('placar compara o último fechamento da semana com o da semana anterior', () => {
  const ctx = vm.createContext({ getJSON: async () => ({}), plSlot() {}, Date, Math, Number, String, Object, Array, isFinite });
  vm.runInContext(plCode + '\nthis.plCalc = plCalc; this.setS = (s) => { plSeries = s; plPre = "Prefixado 2032"; };', ctx);
  ctx.setS({
    '^BVSP': [['2026-11-19', 100], ['2026-11-23', 101], ['2026-11-27', 110]],
    'BRL=X': [['2026-11-20', 6], ['2026-11-27', 5.7]],
    PRE: [['2026-11-19', 15.43], ['2026-11-27', 13.96]],
    '^GSPC': [['2026-11-27', 7000]]   // sem semana anterior: fica de fora
  });
  const r = ctx.plCalc('2026-11-27');
  const by = Object.fromEntries(r.itens.map((x) => [x.sym, x]));
  assert.equal(r.d0, '2026-11-23');
  assert.equal(r.d1, '2026-11-27');
  assert.ok(Math.abs(by['^BVSP'].chg - 10) < 1e-9);
  assert.ok(Math.abs(by['BRL=X'].chg + 5) < 1e-9);
  assert.equal(Math.round(by.PRE.chg), -147);
  assert.equal(by.PRE.nome, 'Prefixado 2032');
  assert.equal(by['^GSPC'], undefined);
});
