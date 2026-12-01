import test from 'node:test';
import assert from 'node:assert/strict';
import { limparExplicacao, SEM_RELEVANCIA, lerExtra } from '../src/grupos-ia.js';
import { escolherExplicadas } from '../src/index.js';

test('explicação: fato sem relação com o mercado fica sem frase', () => {
  assert.equal(limparExplicacao({ relevante: false }, ['x']).texto, SEM_RELEVANCIA);
});
test('explicação: lista numerada e frase curta são recusadas', () => {
  assert.equal(limparExplicacao({ porque: '1. A queda do Bitcoin afeta a volatilidade dos investimentos em cripto.' }, ['x']), null);
  assert.equal(limparExplicacao({ porque: 'Curta demais' }, ['x']), null);
});
test('explicação: só ativos da lista ou ação de empresa citada, com direção', () => {
  const r = limparExplicacao({ porque: 'Estoques menores sustentam o petróleo e ajudam as petroleiras de maior peso no Ibovespa', tema: 'Commodities',
    efeitos: [{ ativo: 'Petróleo', direcao: 'alta' }, { ativo: 'PETR4', direcao: 'alta' }, { ativo: 'VALE3', direcao: 'queda' }, { ativo: 'Juros futuros (DI)', direcao: 'queda' }, { ativo: 'Dólar', direcao: 'neutro' }] },
    ['Estoques de petróleo caem e Petrobras sobe']);
  assert.deepEqual(r.efeitos, [{ a: 'Petróleo', d: 1 }, { a: 'PETR4', d: 1 }, { a: 'DI', d: -1 }]);
  assert.equal(r.tema, 'Commodities');
  assert.match(r.texto, /\.$/);
});
test('lerExtra aguenta vazio e lixo', () => {
  assert.deepEqual(lerExtra(null), { efeitos: [], tema: '' });
  assert.deepEqual(lerExtra('{x'), { efeitos: [], tema: '' });
});
test('vitrine: escolhe um cartão por assunto, só com o porquê e em português', () => {
  const agora = Date.parse('2026-11-30T20:00:00Z');
  const lista = [
    { id: 'a', grupo: 'g1', fonte: 'InfoMoney', titulo: 'Ibovespa sobe 1%', data: agora - 6e5, nivel: 'ALTO', porque: 'p1', efeitos: [{ a: 'Ibovespa', d: 1 }], link: 'https://x/a' },
    { id: 'b', grupo: 'g1', fonte: 'Valor Econômico', titulo: 'Bolsa avança', data: agora - 3e5, nivel: 'ALTO', porque: 'p1', link: 'https://x/b' },
    { id: 'c', grupo: 'g2', fonte: 'Reuters', titulo: 'Fed holds', tituloPt: 'Fed mantém juros', data: agora - 9e5, nivel: 'CRITICO', porque: 'p2', tema: 'Fed / EUA', link: 'https://x/c' },
    { id: 'd', grupo: 'g3', fonte: 'Reuters', titulo: 'Sem tradução', data: agora, nivel: 'CRITICO', porque: 'p3' },
    { id: 'e', grupo: 'g4', fonte: 'InfoMoney', titulo: 'Sem porquê', data: agora, nivel: 'CRITICO' },
    { id: 'f', grupo: 'g5', fonte: 'InfoMoney', titulo: 'Velha', data: agora - 13 * 3600e3, nivel: 'CRITICO', porque: 'p5' },
  ];
  const r = escolherExplicadas(lista, agora);
  assert.equal(r.length, 2);
  assert.deepEqual(r.map((x) => x.titulo).sort(), ['Bolsa avança', 'Fed mantém juros']);
  const fed = r.find((x) => x.titulo === 'Fed mantém juros');
  assert.equal(fed.traduzido, true); assert.equal(fed.nivel, 'critico'); assert.equal(fed.tema, 'Fed / EUA');
  const ib = r.find((x) => x.titulo === 'Bolsa avança');
  assert.deepEqual(ib.efeitos, [{ a: 'Ibovespa', d: 1 }]); assert.equal(ib.fontes, 2);
});
test('vitrine nova: seção de notícias explicadas sem chamar a IA', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../site/vitrine/nova.js', import.meta.url), 'utf8');
  const idx = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /\/api\/publico\/explicadas/);
  const html = readFileSync(new URL('../site/vitrine/nova.html', import.meta.url), 'utf8');
  assert.equal((html.match(/class="nv-exp-c"/g) || []).length, 3);
  assert.match(html, /não são notícias reais/);
  assert.equal((html.match(/· Exemplo</g) || []).length, 3);
  const f = idx.slice(idx.indexOf('async function explicadasVitrine'), idx.indexOf('// destino do ?volta='));
  assert.doesNotMatch(f, /env\.AI|noticiasCache|aplicarGrupos/);
});
test('manchete de mercado é reconhecida para não ficar sem explicação', async () => {
  const { MERCADO_RE } = await import('../src/grupos-ia.js');
  for (const t of ['Ibovespa tem alta de 1,01%', 'Geração de empregos formais no Brasil tem pior outubro desde 2020', 'Trabuco conversa com líder do PT em meio a críticas a ajuste fiscal']) assert.match(t, MERCADO_RE, t);
  assert.doesNotMatch('Bolsonaro tem evolução clínica satisfatória, diz boletim médico', MERCADO_RE);
});
