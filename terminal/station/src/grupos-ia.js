/* Assuntos do dia (16/11/2026, pedido do Dante): a mesma notícia contada por várias fontes vira um assunto só,
   e os assuntos mais noticiados ganham uma linha "Por que importa".
   1) Cada manchete vira uma "impressão digital" de sentido (embedding, modelo bge-m3, que entende inglês e português
      juntos). É calculada uma vez por notícia e guardada (tabela noticia_grupo, 3 dias).
   2) Notícia nova com sentido muito parecido com outra das últimas 12 horas entra no mesmo grupo.
   3) Grupo com 2 fontes ou mais ganha uma frase curta da IA explicando por que importa (tabela grupo_porque),
      uma vez por grupo, e todo assinante recebe pronta.
   Tudo dentro do mesmo limite diário de neurônios da tradução (src/traducao-ia.js). Custo típico: < 100 neurônios/dia. */
import { usoHoje, somarUso, LIMITE_DIA, MODELOS, FONTES_BR, textoDaResposta } from './traducao-ia.js';

const MODELO_VET = '@cf/baai/bge-m3';
const NEUR_VET = 1075; // neurônios por milhão de pedaços de texto
export const LIMIAR_PADRAO = 0.8; // parecido a partir daqui = mesmo assunto (ajustável em config: grupo_limiar)
const JANELA = 12 * 3600 * 1000;
const MIN_FONTES = 2; // 17/11/2026: era 3, e quase nenhum assunto ganhava a frase
const POR_DIA = 80; // no máximo 80 frases "por que importa" por dia
const pedacos = (t) => Math.ceil(String(t || '').length / 4);
let trabalhando = false;

export async function tabelasGrupos(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS noticia_grupo (id TEXT PRIMARY KEY, grupo TEXT NOT NULL, data INTEGER NOT NULL, fonte TEXT, titulo TEXT, v BLOB NOT NULL, ts INTEGER NOT NULL)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS noticia_grupo_data ON noticia_grupo (data)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS grupo_porque (grupo TEXT PRIMARY KEY, texto TEXT NOT NULL, ts INTEGER NOT NULL)'),
  ]);  // 30/11/2026: efeitos (ativos e direção) e tema curto, para os cartões das notícias explicadas
  if (!colunasExtra) { await env.DB.prepare('ALTER TABLE grupo_porque ADD COLUMN extra TEXT').run().catch(() => {}); colunasExtra = true; }
}
let colunasExtra = false;

// vetor normalizado guardado em 1 byte por número (-127..127): 1 KB por notícia em vez de 4 KB
const paraBytes = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round((x / s) * 127)))); };
const deBytes = (b) => new Int8Array(b instanceof ArrayBuffer ? b : new Uint8Array(b).buffer);
function similar(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s / (127 * 127); }

async function limiar(env) {
  const r = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'grupo_limiar'").first().catch(() => null);
  const x = Number(r && r.valor);
  return x > 0.5 && x < 0.99 ? x : LIMIAR_PADRAO;
}
const textoDe = (n) => String(n.tituloPt || n.titulo || '').replace(/^FinancialJuice:\s*/i, '').trim().slice(0, 300);

// põe grupo e "por que importa" na lista; o que falta é calculado em segundo plano
export async function aplicarGrupos(env, ctx, lista) {
  if (!env?.DB || !Array.isArray(lista)) return;
  const itens = lista.filter((n) => n && n.id && n.titulo);
  if (!itens.length) return;
  try {
    await tabelasGrupos(env);
    const ids = [...new Set(itens.map((n) => n.id))], grupo = new Map();
    for (let i = 0; i < ids.length; i += 90) {
      const parte = ids.slice(i, i + 90);
      const r = await env.DB.prepare(`SELECT id, grupo FROM noticia_grupo WHERE id IN (${parte.map(() => '?').join(',')})`).bind(...parte).all();
      (r.results || []).forEach((x) => grupo.set(x.id, x.grupo));
    }
    const faltam = [];
    for (const n of itens) { const g = grupo.get(n.id); if (g) n.grupo = g; else faltam.push(n); }
    // frases prontas dos grupos presentes
    const gs = [...new Set(itens.map((n) => n.grupo).filter(Boolean))], porque = new Map();
    for (let i = 0; i < gs.length; i += 90) {
      const parte = gs.slice(i, i + 90);
      const r = await env.DB.prepare(`SELECT grupo, texto, extra FROM grupo_porque WHERE grupo IN (${parte.map(() => '?').join(',')})`).bind(...parte).all();
      (r.results || []).forEach((x) => porque.set(x.grupo, x));
    }
    for (const n of itens) {
      const x = n.grupo && porque.get(n.grupo);
      if (!x || !x.texto || x.texto === SEM_RELEVANCIA) continue;
      n.porque = x.texto;
      const e = lerExtra(x.extra);
      if (e.efeitos.length) n.efeitos = e.efeitos;
      if (e.tema) n.tema = e.tema;
    }
    if (env.AI && !trabalhando) {
      trabalhando = true;
      const job = trabalhar(env, faltam, itens, porque).catch((e) => console.error('grupos:', e.message)).finally(() => { trabalhando = false; });
      if (ctx?.waitUntil) ctx.waitUntil(job); else await job;
    }
  } catch (e) { /* sem grupos do servidor: o aparelho agrupa pelas palavras, como antes */ }
}

async function trabalhar(env, faltam, itens, porqueFeito) {
  if ((await usoHoje(env)).neuronios >= LIMITE_DIA) return;
  if (faltam.length) await agrupar(env, faltam.sort((a, b) => (a.data || 0) - (b.data || 0)).slice(-90));
  await explicar(env, itens, porqueFeito);
}

async function agrupar(env, novos) {
  const textos = novos.map(textoDe);
  const vets = [];
  for (let i = 0; i < textos.length; i += 30) {
    const r = await env.AI.run(MODELO_VET, { text: textos.slice(i, i + 30) });
    (r && r.data || []).forEach((v) => vets.push(paraBytes(v)));
  }
  if (vets.length !== novos.length) throw new Error('vetores desalinhados');
  await somarUso(env, textos.reduce((s, t) => s + pedacos(t), 0) * NEUR_VET / 1e6, 0);
  const lim = await limiar(env);
  const desde = Math.min(...novos.map((n) => n.data || Date.now())) - JANELA;
  const r = await env.DB.prepare('SELECT id, grupo, data, v FROM noticia_grupo WHERE data >= ? ORDER BY data DESC LIMIT 1500').bind(desde).all();
  const base = (r.results || []).map((x) => ({ id: x.id, grupo: x.grupo, data: x.data, v: deBytes(x.v) }));
  const agora = Date.now(), st = [];
  novos.forEach((n, k) => {
    const v = vets[k], d = n.data || agora;
    let melhor = null, ms = lim;
    for (const b of base) {
      if (Math.abs(b.data - d) > JANELA) continue;
      const s = similar(v, b.v);
      if (s >= ms) { ms = s; melhor = b; }
    }
    const g = melhor ? melhor.grupo : n.id;
    n.grupo = g;
    base.push({ id: n.id, grupo: g, data: d, v });
    st.push(env.DB.prepare('INSERT OR REPLACE INTO noticia_grupo (id, grupo, data, fonte, titulo, v, ts) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(n.id, g, d, String(n.fonte || '').slice(0, 60), textos[k].slice(0, 160), new Uint8Array(v.buffer), agora));
  });
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
}

// 30/11/2026 (pedido do Dante: "nesse nível explicativo"): a frase passa a explicar o mecanismo (o que acontece com
// juros, dólar, bolsa ou setores e por quê), vem com os ativos que tendem a sentir e um tema curto, e o fato sem
// relação com o mercado fica sem frase. Modelo maior (Mistral Small 24B), ~20 neurônios por assunto.
export const SEM_RELEVANCIA = '-';
export const MERCADO_RE = /\b(ibovespa|bolsa|b3\b|d[oó]lar|c[aâ]mbio|juros|selic|copom|infla[çc]|ipca|igp-|caged|emprego|desemprego|pib\b|fiscal|d[ií]vida|arrecada|tesouro|fazenda|haddad|banco central|fed\b|fomc|treasur|petr[oó]leo|brent|min[eé]rio|lucro|balan[çc]o|dividend|a[çc][oõ]es|stocks?\b|wall st|s&p|nasdaq|payroll|cpi\b|pce\b|gdp\b|yields?\b)/i;
export const ATIVOS_EFEITO = ['Dólar', 'DI', 'Ibovespa', 'S&P 500', 'Nasdaq', 'Treasuries', 'Petróleo', 'Minério', 'Ouro', 'Bitcoin', 'IFIX'];
// empresas que, citadas nas manchetes, podem aparecer com o código da ação
export const EMPRESAS_EFEITO = [
  [/petrobras/i, 'PETR4'], [/\bvale\b/i, 'VALE3'], [/ita[uú]/i, 'ITUB4'], [/bradesco/i, 'BBDC4'], [/banco do brasil/i, 'BBAS3'],
  [/embraer/i, 'EMBR3'], [/ra[ií]zen/i, 'RAIZ4'], [/suzano/i, 'SUZB3'], [/ambev/i, 'ABEV3'], [/\bweg\b/i, 'WEGE3'],
  [/magazine luiza|magalu/i, 'MGLU3'], [/localiza/i, 'RENT3'], [/eletrobras|axia/i, 'ELET3'], [/sabesp/i, 'SBSP3'], [/\bb3\b/i, 'B3SA3'],
  [/gerdau/i, 'GGBR4'], [/\bazul\b/i, 'AZUL4'], [/\bprio\b|petrorio/i, 'PRIO3'], [/rede d.or/i, 'RDOR3'], [/santander/i, 'SANB11'],
  [/btg/i, 'BPAC11'], [/nubank/i, 'ROXO34'], [/usiminas/i, 'USIM5'], [/csn\b/i, 'CSNA3'], [/klabin/i, 'KLBN11'], [/jbs/i, 'JBSS3'],
  [/brf\b|marfrig|mbrf/i, 'MBRF3'], [/cosan/i, 'CSAN3'], [/vibra/i, 'VBBR3'], [/natura/i, 'NATU3'], [/hapvida/i, 'HAPV3'],
];
export function lerExtra(x) {
  try { const j = JSON.parse(x || '{}'); return { efeitos: Array.isArray(j.efeitos) ? j.efeitos : [], tema: typeof j.tema === 'string' ? j.tema : '' }; }
  catch (e) { return { efeitos: [], tema: '' }; }
}
// confere a resposta da IA: frase limpa, só ativos da lista (ou ação de empresa citada), direção alta/queda, até 3
export function limparExplicacao(j, manchetes) {
  if (!j || typeof j !== 'object') return null;
  if (j.relevante === false) return { texto: SEM_RELEVANCIA, efeitos: [], tema: '' };
  let texto = String(j.porque || '').replace(/\s+/g, ' ').trim().replace(/^["'“]|["'”]$/g, '');
  if (/^\d+[.)]\s/.test(texto) || texto.length < 30) return null;
  if (texto.length > 260) texto = texto.slice(0, 257).replace(/\s+\S*$/, '') + '…';
  if (!/[.…!?]$/.test(texto)) texto += '.';
  const todas = manchetes.join(' \n ');
  const acoes = new Set(EMPRESAS_EFEITO.filter(([re]) => re.test(todas)).map(([, t]) => t));
  const vistos = new Set();
  const efeitos = (Array.isArray(j.efeitos) ? j.efeitos : []).map((e) => {
    let a = String(e && (e.ativo || e.a) || '').trim();
    const d = String(e && (e.direcao || e.dir || e.d) || '').toLowerCase();
    if (/^di\b|juros futuros/i.test(a)) a = 'DI';
    a = ATIVOS_EFEITO.find((x) => x.toLowerCase() === a.toLowerCase()) || (acoes.has(a.toUpperCase()) ? a.toUpperCase() : '');
    const dir = /^(alta|sobe|↑|up)/.test(d) ? 1 : /^(queda|cai|desce|↓|down|baixa)/.test(d) ? -1 : 0;
    if (!a || !dir || vistos.has(a)) return null;
    vistos.add(a);
    return { a, d: dir };
  }).filter(Boolean).slice(0, 3);
  const tema = String(j.tema || '').replace(/[^\p{L}\p{N} &/.-]/gu, '').trim().slice(0, 24);
  return { texto, efeitos, tema };
}
export const SISTEMA_EXPLICA = 'Você é o analista de um terminal de mercado brasileiro e explica notícias para investidores pessoa física. '
  + 'Recebe manchetes sobre o MESMO fato. Responda só com JSON, sem texto fora dele:\n'
  + '{"relevante":true,"tema":"Fed / EUA","porque":"...","efeitos":[{"ativo":"Dólar","direcao":"alta"}]}\n'
  + 'Regras:\n'
  + '- "relevante": quase toda notícia de economia e mercado é true: bolsa, dólar, juros, Selic, inflação, emprego, PIB, contas públicas, ministros e decisões da área econômica, '
  + 'empresas, bancos, commodities, bancos centrais e dados dos EUA, China e Europa. Só é false para crime comum, saúde de político, política sem efeito econômico, esporte e celebridade; nesse caso mande só {"relevante":false}.\n'
  + '- "porque": UMA frase de 18 a 32 palavras explicando o MECANISMO: o que o fato muda (juros, dólar, risco fiscal, demanda, custo, lucro) e quem sente no Brasil. '
  + 'Seja concreto e afirmativo, como um analista experiente. Proibido: "pode influenciar", "pode afetar", "impactar a confiança", repetir a manchete, inventar números, listas numeradas.\n'
  + '- "efeitos": de 1 a 3 itens com o efeito mais provável. "ativo" só desta lista: ' + ATIVOS_EFEITO.join(', ')
  + ', ou o código da ação (ex.: PETR4) de uma empresa brasileira citada nas manchetes. "direcao": "alta" ou "queda". Sem efeito claro, mande [].\n'
  + '- "tema": 1 a 3 palavras (ex.: "Fed / EUA", "Fiscal BR", "Commodities", "Empresas", "Juros BR", "Câmbio", "Cripto", "Geopolítica").\n'
  + 'Exemplos de "porque" no nível esperado:\n'
  + '- Juros americanos altos por mais tempo fortalecem o dólar globalmente e pressionam a ponta longa dos DIs no Brasil, reduzindo o espaço do Copom.\n'
  + '- Surpresa positiva de receita diminui a percepção de risco fiscal no curto prazo e favorece varejo, bancos e fundos imobiliários.\n'
  + '- Estoques menores sustentam o petróleo, o que ajuda as petroleiras de maior peso no Ibovespa e equilibra o índice em dias de cautela externa.';

// grupos com 2 fontes ou mais, sem frase ainda: até 6 por vez, no máximo POR_DIA por dia
async function explicar(env, itens, feito) {
  const porGrupo = new Map();
  for (const n of itens) if (n.grupo) { if (!porGrupo.has(n.grupo)) porGrupo.set(n.grupo, []); porGrupo.get(n.grupo).push(n); }
  const candidatos = [...porGrupo.entries()]
    .filter(([g, ns]) => !feito.has(g) && new Set(ns.map((n) => n.fonte)).size >= MIN_FONTES)
    .sort((a, b) => b[1].length - a[1].length).slice(0, 6);
  if (!candidatos.length) return;
  const hoje = Date.now() - 864e5;
  const r = await env.DB.prepare('SELECT COUNT(*) n FROM grupo_porque WHERE ts > ?').bind(hoje).first();
  let resta = POR_DIA - (r ? r.n : 0);
  for (const [g, ns] of candidatos) {
    if (resta-- <= 0) return;
    if ((await usoHoje(env)).neuronios >= LIMITE_DIA) return;
    // manchetes em português primeiro (as do Brasil e as já traduzidas)
    const tit = ns.slice().sort((a, b) => (FONTES_BR.has(b.fonte) ? 1 : 0) - (FONTES_BR.has(a.fonte) ? 1 : 0)).map(textoDe).filter(Boolean).slice(0, 6);
    const usuario = tit.map((t, i) => `${i + 1}. ${t}`).join('\n');
    let res = null;
    for (const m of ['mistral', 'llama']) {
      const M = MODELOS[m];
      try {
        const out = await env.AI.run(M.id, { messages: [{ role: 'system', content: SISTEMA_EXPLICA }, { role: 'user', content: usuario }], max_tokens: 260, temperature: 0.2 });
        const txt = textoDaResposta(out), u = out && out.usage;
        await somarUso(env, ((u?.prompt_tokens ?? pedacos(SISTEMA_EXPLICA + usuario)) * M.ent + (u?.completion_tokens ?? pedacos(txt)) * M.sai) / 1e6, 0);
        res = limparExplicacao(JSON.parse((txt.match(/\{[\s\S]*\}/) || ['{}'])[0]), tit);
        // marcou como irrelevante uma manchete claramente de mercado: tenta o outro modelo
        if (res && res.texto === SEM_RELEVANCIA && m === 'mistral' && MERCADO_RE.test(tit.join(' '))) { res = null; continue; }
        if (res) break;
      } catch (e) { /* tenta o próximo modelo */ }
    }
    if (!res) continue;
    await env.DB.prepare('INSERT OR REPLACE INTO grupo_porque (grupo, texto, ts, extra) VALUES (?, ?, ?, ?)')
      .bind(g, res.texto, Date.now(), JSON.stringify({ efeitos: res.efeitos, tema: res.tema })).run();
    if (res.texto !== SEM_RELEVANCIA) ns.forEach((n) => { n.porque = res.texto; if (res.efeitos.length) n.efeitos = res.efeitos; if (res.tema) n.tema = res.tema; });
  }
}

export async function limparGrupos(env) {
  await tabelasGrupos(env);
  await env.DB.prepare('DELETE FROM noticia_grupo WHERE ts < ?').bind(Date.now() - 3 * 864e5).run();
  await env.DB.prepare('DELETE FROM grupo_porque WHERE ts < ?').bind(Date.now() - 3 * 864e5).run();
}

// admin: como os assuntos das últimas N horas ficariam com outro limiar (não grava nada)
export async function testeGrupos(env, lim = LIMIAR_PADRAO, horas = 12) {
  await tabelasGrupos(env);
  const r = await env.DB.prepare('SELECT id, data, fonte, titulo, v FROM noticia_grupo WHERE data >= ? ORDER BY data').bind(Date.now() - horas * 3600e3).all().catch(() => ({ results: [] }));
  const itens = (r.results || []).map((x) => ({ ...x, v: deBytes(x.v) }));
  const grupos = [];
  for (const n of itens) {
    let melhor = null, ms = lim;
    for (const g of grupos) for (const m of g) { if (Math.abs(m.data - n.data) > JANELA) continue; const s = similar(n.v, m.v); if (s >= ms) { ms = s; melhor = g; } }
    if (melhor) melhor.push({ ...n, s: ms }); else grupos.push([{ ...n, s: 1 }]);
  }
  const multi = grupos.filter((g) => g.length > 1).sort((a, b) => b.length - a.length);
  return { limiar: lim, noticias: itens.length, assuntos: grupos.length, juntados: multi.length,
    exemplos: multi.slice(0, 25).map((g) => g.map((n) => `${n.fonte} (${n.s.toFixed(2)}): ${String(n.titulo || n.id).slice(0, 100)}`)) };
}
