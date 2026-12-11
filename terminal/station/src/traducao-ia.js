/* Tradução das notícias no servidor com a IA da Cloudflare (Workers AI), 16/11/2026, pedido do Dante.
   Cada notícia em inglês é traduzida UMA vez e guardada no banco (tabela traducao_ia); todo assinante recebe a lista
   já traduzida. Limitador: no máximo LIMITE_DIA neurônios por dia (a cota grátis do plano é 10.000); passou disso, o
   servidor para de traduzir até a meia-noite UTC e o aparelho de cada pessoa traduz como antes (Google).
   O gasto é estimado pelo tamanho do texto (a IA não devolve a conta): ~4 letras por pedaço de texto em inglês. */

// 06/12/2026: teto subiu de 9.000 para 20.000 para usar o GPT-OSS 120B (melhor tradução da comparação do /admin).
// A cota grátis da Cloudflare é 10.000 por dia; o que passar é cobrado (US$ 0,011 a cada 1.000), no máximo ≈ US$ 0,17 por dia.
// 10/12/2026: com o Mistral (~15 neurônios por tradução), um dia útil cheio gasta ~19 a 22 mil; 25.000 cobre com folga (≈ US$ 2 a 3 por mês).
export const LIMITE_DIA = 25000;
export const COTA_GRATIS = 10000;
// modelos e quanto cada um gasta, em neurônios por milhão de pedaços de texto (tabela de preços da Cloudflare, 29/11/2026)
export const MODELOS = {
  m2m: { id: '@cf/meta/m2m100-1.2b', ent: 31050, sai: 31050, nome: 'M2M100 (tradutor simples)' },
  llama: { id: '@cf/meta/llama-3.1-8b-instruct-fast', ent: 4119, sai: 34868, nome: 'Llama 3.1 8B (o atual até 29/11)' },
  // 29/11/2026: candidatos maiores, comparados no admin antes de trocar
  gemma4: { id: '@cf/google/gemma-4-26b-a4b-it', ent: 9091, sai: 27273, nome: 'Gemma 4 26B (Google)', esforco: true },
  mistral: { id: '@cf/mistralai/mistral-small-3.1-24b-instruct', ent: 31876, sai: 50488, nome: 'Mistral Small 3.1 24B' },
  gptoss: { id: '@cf/openai/gpt-oss-120b', ent: 31818, sai: 68182, nome: 'GPT-OSS 120B (OpenAI)', esforco: true },
  llama70: { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', ent: 26668, sai: 204805, nome: 'Llama 3.3 70B' },
};
export const MODELO_PADRAO = 'llama';
export const MODELOS_TESTE = ['llama', 'gemma4', 'mistral', 'gptoss', 'llama70'];
const LOTE = 16; // 10/12/2026: lote de 16 com o Mistral; com o Llama 8B, 8 era o máximo seguro.
// antes: 8 notícias por chamada (cada uma com manchete e trecho); lotes maiores o modelo se perde mais
// o modelo escolhido no admin fica na config; sem escolha, o padrão
export async function modeloAtual(env) {
  try { const r = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'traducao_modelo'").first(); return r && MODELOS[r.valor] ? r.valor : MODELO_PADRAO; } catch (e) { return MODELO_PADRAO; }
}
// a resposta muda de formato conforme o modelo (Workers AI antigo, Chat Completions ou Responses)
export function textoDaResposta(r) {
  if (!r) return '';
  if (typeof r === 'string') return r;
  if (typeof r.response === 'string') return r.response;
  if (typeof r.result?.response === 'string') return r.result.response;
  const c = r.choices?.[0]?.message?.content;
  if (typeof c === 'string') return c;
  if (typeof r.output_text === 'string') return r.output_text;
  if (Array.isArray(r.output)) return r.output.filter((o) => o.type === 'message').flatMap((o) => o.content || []).map((x) => x.text || '').join('\n');
  return '';
}
const limpaTit = (t) => String(t || '').replace(/^FinancialJuice:\s*/i, '').trim();
const pedacos = (t) => Math.ceil(String(t || '').length / 4);
const hojeUTC = () => new Date().toISOString().slice(0, 10);

export async function tabelas(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS traducao_ia (id TEXT PRIMARY KEY, titulo TEXT, trecho TEXT, modelo TEXT, ts INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS ia_uso (dia TEXT PRIMARY KEY, neuronios INTEGER NOT NULL DEFAULT 0, itens INTEGER NOT NULL DEFAULT 0)'),
    // 29/11/2026: glossário que cresce sozinho (origem base, auto = aprendido na revisão, dante = posto no admin)
    env.DB.prepare('CREATE TABLE IF NOT EXISTS glossario_ia (en TEXT PRIMARY KEY, pt TEXT NOT NULL, origem TEXT NOT NULL, vezes INTEGER NOT NULL DEFAULT 1, ts INTEGER NOT NULL)'),
    // 29/11/2026: memória de manchetes repetidas, com os números trocados por marcadores
    env.DB.prepare('CREATE TABLE IF NOT EXISTS memoria_ia (chave TEXT PRIMARY KEY, pt TEXT NOT NULL, vezes INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL)'),
  ]);
  if (!colunasRev) {
    for (const c of ['orig_txt TEXT', 'suspeita TEXT', 'revisado INTEGER']) await env.DB.prepare('ALTER TABLE traducao_ia ADD COLUMN ' + c).run().catch(() => {});
    colunasRev = true;
  }
  // 19/11/2026: a manchete em inglês de onde a tradução veio (a fonte às vezes troca a manchete mantendo o mesmo link)
  if (!colunaOrig) { await env.DB.prepare('ALTER TABLE traducao_ia ADD COLUMN orig TEXT').run().catch(() => {}); colunaOrig = true; }
}
let colunaOrig = false, colunasRev = false;
const chaveOrig = (t) => String(t || '').replace(/^FinancialJuice:\s*/i, '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200);
export async function usoHoje(env) {
  const r = await env.DB.prepare('SELECT neuronios, itens FROM ia_uso WHERE dia = ?').bind(hojeUTC()).first().catch(() => null);
  return { neuronios: r ? r.neuronios : 0, itens: r ? r.itens : 0, limite: LIMITE_DIA };
}
export async function somarUso(env, neuronios, itens) {
  await env.DB.prepare('INSERT INTO ia_uso (dia, neuronios, itens) VALUES (?, ?, ?) ON CONFLICT(dia) DO UPDATE SET neuronios = neuronios + excluded.neuronios, itens = itens + excluded.itens')
    .bind(hojeUTC(), Math.ceil(neuronios), itens).run();
}
const custo = (m, ent, sai) => (ent * MODELOS[m].ent + sai * MODELOS[m].sai) / 1e6;

// traduz uma lista de textos curtos (inglês -> português do Brasil). Devolve { textos, neuronios }
export async function traduzir(env, textos, modelo = MODELO_PADRAO, dica = '') {
  const M = MODELOS[modelo];
  if (!env.AI || !M) throw new Error('IA indisponível');
  if (modelo === 'm2m') {
    const out = [];
    let n = 0;
    for (const t of textos) {
      if (!t) { out.push(''); continue; }
      const r = await env.AI.run(M.id, { text: t, source_lang: 'english', target_lang: 'portuguese' });
      const pt = String(r && r.translated_text || '').trim();
      out.push(pt);
      n += custo('m2m', pedacos(t), pedacos(pt));
    }
    return { textos: out, neuronios: n };
  }
  // modelo de conversa: uma chamada por lote, com as linhas numeradas para não embaralhar
  const linhas = textos.map((t, i) => `${i + 1}. ${String(t || '').replace(/\s+/g, ' ').trim()}`).join('\n');
  const sistema = 'Você traduz manchetes e trechos de notícias financeiras do inglês para o português do Brasil. '
    + 'Mantenha nomes de empresas, siglas, tickers e números como estão. Use o vocabulário do mercado financeiro brasileiro '
    + '(ex.: "yields" = rendimentos, "Treasuries" = títulos do Tesouro americano, "earnings" = resultados, "Fed" fica Fed). '
    + 'Glossário obrigatório: "minutes" (do Fed, do BCE, do Copom etc.) = ata; "bullish" = de alta / otimista ("bullish USD" = dólar em alta); "bearish" = de baixa / pessimista; '
    + '"rate cut" = corte de juros; "rate hike" = alta de juros; "hawkish" = mais duro (contra a inflação); "dovish" = mais brando; '
    + '"payrolls" ou "nonfarm payrolls" = payroll (vagas fora do setor agrícola); "jobless claims" = pedidos de seguro-desemprego; '
    + '"guidance" = projeção da empresa; "beats" / "misses" (estimates) = supera / fica abaixo das estimativas; "stocks" = ações; '
    + '"shares" = ações; "bonds" = títulos; "rally" = alta forte; "sell-off" = onda de vendas; "crude" = petróleo; "bps" = pontos-base; '
    + '"retail sales" = vendas no varejo; "lows" / "highs" = mínimas / máximas; "print" (de um indicador) = leitura ou dado; '
    + '"safe haven" ou "haven" = porto seguro; "hot" (inflação) = acima do esperado. '
    + '"West Bank" = Cisjordânia (não é a Faixa de Gaza); "Gaza Strip" = Faixa de Gaza; "euro zone" ou "eurozone" = zona do euro; "Iran" = Irã; '
    + '"crackdown" = endurecimento ou restrições (não repressão, quando o assunto é regra ou comércio); "amid" = em meio a; '
    + 'use a colocação do Brasil ("o ouro se consolida", não "o ouro consolida-se"; "em um" em vez de "num"); '
    + '"public debt" ou "government debt" = dívida pública; "two more rate hikes" = mais duas altas de juros; o Fed é masculino (o Fed, do Fed). '
    + 'Escreva sempre em português do Brasil, nunca de Portugal (varejo e não retalho; ações e não acções; Irã e não Irão; econômico e não económico; fato e não facto). '
    + 'Estilo de manchete: direto, sem acrescentar palavras, sem ponto final no fim; em português só a primeira palavra e os nomes próprios começam com maiúscula (não copie as maiúsculas do inglês). '
    + 'Fidelidade: traduza exatamente o que está escrito, sem acrescentar nem tirar informação, sem explicar e sem trocar um nome por outro (Tehran = Teerã, não Irã); '
    + 'mantenha "expectedly" (como esperado) e "unexpectedly" (inesperadamente). '
    + 'Mais termos: "supply concerns" = preocupações com a oferta; "mixed" (preços, bolsas) = sem direção única; "steady" = estável; "core" (inflação, CPI) = núcleo; '
    + '"fiscal year" / "fiscal 2027" = ano fiscal / ano fiscal de 2027; "labour and management" ou "unions and companies" = sindicatos e empresas; '
    + '"AI" = IA; "pound" ou "sterling" = a libra (feminino); "reverse repo" = operação compromissada reversa; "composite PMI" = PMI composto; '
    + '"manufacturing PMI" = PMI industrial; "non-manufacturing PMI" = PMI de serviços; "actual X (forecast Y, previous Z)" = X (previsão: Y; anterior: Z); '
    + '"technical recession" = recessão técnica; "rebound" = recuperação; "wage talks" = negociações salariais. '
    + 'Quando a manchete começa com "Fulano (cargo): frase" ou "Cargo Fulano: frase", traduza no formato "Fulano (cargo): frase", sem "afirma que" '
    + '(ex.: "BoJ Governor Ueda: inflation may exceed 3%" = "Ueda (BoJ): inflação pode passar de 3%"). '
    + 'Responda só com as traduções, uma por linha, com o mesmo número na frente, sem comentários.';
  const pedido = { messages: [{ role: 'system', content: sistema + (dica ? ' ' + dica : '') }, { role: 'user', content: linhas }], max_tokens: Math.min(6000, 200 + pedacos(linhas) * 2), temperature: 0.1 };
  if (M.esforco) pedido.reasoning_effort = 'low'; // modelos que pensam antes: pensar pouco (o pensamento também é cobrado)
  const r = await env.AI.run(M.id, pedido);
  const resp = textoDaResposta(r);
  const mapa = {};
  resp.split('\n').forEach((l) => { const m = l.match(/^\s*(\d+)[.)]\s*(.+)$/); if (m) mapa[+m[1]] = m[2].trim(); });
  // sem ponto final quando o original não tinha (manchete)
  const out = textos.map((t, i) => { let x = t ? mapa[i + 1] || '' : ''; if (x && !/[.!?]$/.test(String(t).trim())) x = x.replace(/\.$/, ''); return x; });
  // gasto: pelo que a IA informa (inclui o pensamento), ou estimado pelo tamanho do texto
  const u = r && r.usage, ent = u?.prompt_tokens ?? u?.input_tokens ?? (pedacos(sistema) + pedacos(linhas)), sai = u?.completion_tokens ?? u?.output_tokens ?? pedacos(resp);
  return { textos: out, neuronios: custo(modelo, ent, sai) };
}

// admin (29/11/2026): as mesmas 8 notícias recentes em inglês (manchete e trecho, como no dia a dia) traduzidas por
// cada modelo candidato, com o gasto e a projeção por dia. Não guarda nada.
export async function testeAdmin(env, fontesBR) {
  const r = await env.DB.prepare(`SELECT titulo, resumo, fonte FROM noticias_hist WHERE dia >= date('now', '-2 day') AND fonte NOT IN (${fontesBR.map(() => '?').join(',')}) ORDER BY data DESC LIMIT 40`)
    .bind(...fontesBR).all();
  // varia as fontes: no máximo 3 de cada
  const porFonte = {}, itens = [];
  for (const x of r.results || []) { porFonte[x.fonte] = (porFonte[x.fonte] || 0) + 1; if (porFonte[x.fonte] <= 3 && itens.length < LOTE) itens.push(x); }
  const textos = [];
  itens.forEach((x) => { textos.push(limpaTit(x.titulo)); textos.push(String(x.resumo || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400)); });
  const sem = await env.DB.prepare("SELECT SUM(itens) AS itens, COUNT(*) AS dias FROM ia_uso WHERE dia >= date('now', '-7 day') AND dia < date('now')").first().catch(() => null);
  const porDia = sem && sem.dias ? sem.itens / sem.dias : 1000;
  const res = {};
  for (const m of MODELOS_TESTE) {
    const t0 = Date.now();
    try {
      const t = await traduzir(env, textos, m);
      res[m] = { nome: MODELOS[m].nome, titulos: itens.map((x, k) => paraBrasil(t.textos[k * 2], x.titulo, true)), trechos: itens.map((x, k) => paraBrasil(t.textos[k * 2 + 1], x.resumo)),
        neuronios: Math.round(t.neuronios), porDia: Math.round(t.neuronios / itens.length * porDia), ms: Date.now() - t0 };
    } catch (e) { res[m] = { nome: MODELOS[m].nome, erro: String(e.message || e).slice(0, 200) }; }
  }
  return { originais: itens.map((x) => limpaTit(x.titulo)), fontes: itens.map((x) => x.fonte), porDia: Math.round(porDia), atual: await modeloAtual(env), limite: LIMITE_DIA, res };
}

/* 17/11/2026: a IA às vezes ainda escreve como em Portugal ("Irão", "zona euro", "económico", "a Fed") e trocou
   "West Bank" por "Faixa de Gaza". Esta revisão corrige depois da tradução (vale também para o que já estava guardado). */
const PT_BR = [
  ['Irão', 'Irã'], ['Teerão', 'Teerã'], ['Moscovo', 'Moscou'], ['zona euro', 'zona do euro'], ['o débito público agregado', 'a dívida pública agregada'], ['débito público agregado', 'dívida pública agregada'],
  ['do débito público', 'da dívida pública'], ['o débito público', 'a dívida pública'], ['débito público', 'dívida pública'],
  ['facto', 'fato'], ['factos', 'fatos'], ['registo', 'registro'], ['registos', 'registros'], ['equipa', 'equipe'], ['equipas', 'equipes'],
  ['accionista', 'acionista'], ['accionistas', 'acionistas'], ['acção', 'ação'], ['acções', 'ações'], ['retalho', 'varejo'],
  ['projecto', 'projeto'], ['projectos', 'projetos'], ['objectivo', 'objetivo'], ['objectivos', 'objetivos'], ['director', 'diretor'],
  ['sector', 'setor'], ['sectores', 'setores'], ['actual', 'atual'], ['actuais', 'atuais'], ['telemóvel', 'celular'], ['ecrã', 'tela'],
  ['a Fed', 'o Fed'], ['da Fed', 'do Fed'], ['na Fed', 'no Fed'], ['pela Fed', 'pelo Fed'], ['à Fed', 'ao Fed'],
  // 19/11/2026: palavras do inglês que a IA às vezes deixa sem traduzir ("acima de Lows de mais de um ano")
  ['lows', 'mínimas'], ['highs', 'máximas'],
  // 29/11/2026: termos que a IA deixava em inglês ou errava
  ['AI', 'IA'], ['do IA', 'da IA'], ['o IA', 'a IA'], ['inflação de core', 'núcleo da inflação'], ['core', 'núcleo'], ['recesseção', 'recessão'],
  ['O Libra britânico', 'A libra esterlina'], ['libra britânico', 'libra esterlina'], ['O Libra', 'A libra'], ['o libra', 'a libra'], ['do libra', 'da libra'], ['repós reversos', 'compromissadas reversas'], ['repos reversos', 'compromissadas reversas'],
];
const SO_MAIUSC = new Set(['AI', 'core']); // casa só como está escrito ("Core Scientific" é nome de empresa)
const PT_BR_RE = PT_BR.map(([de, para]) => [new RegExp(`(?<![\\p{L}])${de}(?![\\p{L}])`, SO_MAIUSC.has(de) ? 'gu' : 'giu'), para]);
const igualCaixa = (orig, novo) => (orig[0] === orig[0].toUpperCase() && orig[0] !== orig[0].toLowerCase() ? novo[0].toUpperCase() + novo.slice(1) : novo);
/* 19/11/2026: manchete em inglês vem com Todas As Palavras Maiúsculas e a IA às vezes copia ("O Ouro Pega Fôlego, Mas
   Fica Acima..."). Em português só a primeira letra e os nomes próprios. Quando a tradução está nesse formato, a palavra
   com maiúscula que não aparece na manchete em inglês (Ouro, Fôlego, Mas, Fica) vai para minúscula; as que aparecem
   iguais lá (Nvidia, Fed, China, Trump) e as siglas ficam como estão. */
// nomes próprios em português que não aparecem iguais no inglês (Estados Unidos vem de "United States")
const NOMES_PT = new Set(('estados unidos reino casa branca banco central europeu tesouro congresso senado câmara suprema corte '
  + 'japão alemanha frança índia rússia irã coreia arábia saudita europa união europeia ásia américa brasil méxico canadá suíça itália '
  + 'espanha turquia ucrânia holanda bélgica suécia noruega dinamarca polônia grécia argentina chile colômbia peru venezuela áfrica sul '
  + 'oriente médio pequim xangai londres tóquio nova york cingapura hong kong taiwan síria líbano egito catar emirados árabes '
  + 'opep otan onu fmi bce pib ibovespa natal páscoa ação de graças').split(' '));
function semCaixaAlta(t, original) {
  const pal = t.match(/[\p{L}][\p{L}'’-]*/gu) || [];
  const grandes = pal.filter((w) => w.length >= 3);
  if (grandes.length < 3 || grandes.filter((w) => /^\p{Lu}/u.test(w)).length / grandes.length < 0.6) return t;
  const doIngles = new Set((String(original).match(/[\p{L}][\p{L}'’-]*/gu) || []).map((w) => w.toLowerCase()));
  let primeira = true;
  return t.replace(/(^|[^\p{L}'’-])([\p{L}][\p{L}'’-]*)/gu, (m, antes, w) => {
    const depoisDeDoisPontos = /[:;?!]\s*$/.test(antes) || /^\s*[-–—]\s*$/.test(antes);
    if (primeira) { primeira = false; return m; }
    if (depoisDeDoisPontos) return m;
    if (!/^\p{Lu}\p{Ll}/u.test(w)) return m; // sigla (EUA, PIB) ou já minúscula
    if (doIngles.has(w.toLowerCase()) || NOMES_PT.has(w.toLowerCase())) return m; // nome próprio (igual no inglês ou da lista)
    return antes + w[0].toLowerCase() + w.slice(1);
  });
}
export function paraBrasil(pt, original = '', titulo = false) {
  let t = String(pt || '');
  if (!t) return t;
  t = t.replace(/[\u2010\u2011\u2012]/g, '-').replace(/\u00a0/g, ' '); // hífens e espaços "especiais" que o GPT-OSS usa
  for (const [re, para] of PT_BR_RE) t = t.replace(re, (m) => igualCaixa(m, para));
  if (titulo) t = semCaixaAlta(t, original);
  t = t.replace(/(?<![\p{L}])económic/giu, (m) => igualCaixa(m, 'econômic'));
  if (/west bank/i.test(original) && !/gaza/i.test(original)) t = t.replace(/Faixa de Gaza/g, 'Cisjordânia');
  return t;
}

/* ---------- uso no site: a lista de notícias sai com tituloPt e trechoPt ---------- */
export const FONTES_BR = new Set(['Valor Econômico', 'InfoMoney', 'Investing.com BR', 'ADVFN BR', 'Notícia Brasil', 'BeInCrypto BR', 'Cointelegraph BR', 'Google News', 'Money Times', 'InvestNews', 'Valor Investe', 'Bloomberg Línea', 'Suno', 'BMC News', 'Invezz', 'Notícias Agrícolas', 'Folha', 'O Antagonista', 'Poder360', 'G1 Política', 'Agência Brasil']);
let traduzindo = false;

// põe as traduções guardadas na lista e, em segundo plano, traduz as que faltam (no máximo 36 por vez)
export async function aplicarTraducoes(env, ctx, lista) {
  if (!env?.DB || !Array.isArray(lista)) return;
  for (let i = lista.length - 1; i >= 0; i--) if (lista[i] && (semManchete(lista[i].titulo) || (!FONTES_BR.has(lista[i].fonte) && ehEsporte(lista[i].titulo)))) lista.splice(i, 1);
  const en = lista.filter((n) => n && n.id && n.titulo && !FONTES_BR.has(n.fonte));
  if (!en.length) return;
  try {
    await tabelas(env);
    const ids = [...new Set(en.map((n) => n.id))], achou = new Map();
    for (let i = 0; i < ids.length; i += 90) {
      const parte = ids.slice(i, i + 90);
      const r = await env.DB.prepare(`SELECT id, titulo, trecho, orig FROM traducao_ia WHERE id IN (${parte.map(() => '?').join(',')})`).bind(...parte).all();
      (r.results || []).forEach((x) => achou.set(x.id, x));
    }
    const faltam = [];
    for (const n of en) {
      const t = achou.get(n.id);
      // tradução de uma manchete que já mudou (ou antiga, sem a manchete guardada) é refeita
      const atual = t && t.orig === chaveOrig(n.titulo) && (t.titulo || t.trecho === '-');
      if (t && t.titulo && (atual || !t.orig)) { n.tituloPt = paraBrasil(t.titulo, n.titulo, true); if (t.trecho) n.trechoPt = paraBrasil(t.trecho, n.trecho); }
      if (!atual) faltam.push(n);
    }
    if (faltam.length && env.AI && !traduzindo) {
      traduzindo = true;
      const job = traduzirPendentes(env, faltam.sort((a, b) => (b.data || 0) - (a.data || 0)).slice(0, 36)).catch(() => {}).finally(() => { traduzindo = false; });
      if (ctx?.waitUntil) ctx.waitUntil(job); else await job;
    }
  } catch (e) { /* sem tradução do servidor: o aparelho traduz como antes */ }
}

async function traduzirPendentes(env, itens) {
  const modelo = await modeloAtual(env);
  const gl = await glossario(env);
  // manchetes repetidas (dados, PMI, taxa de referência): a memória resolve sem chamar a IA
  const agora0 = Date.now(), daMemoria = [];
  const resto = [];
  for (const n of itens) {
    const tre = String(n.trecho || '').trim();
    const m = mascara(limpaTit(n.titulo));
    const pronto = (!tre || chaveOrig(tre) === chaveOrig(n.titulo)) && m.chave ? await lerMemoria(env, m) : null;
    if (pronto) daMemoria.push(env.DB.prepare('INSERT OR REPLACE INTO traducao_ia (id, titulo, trecho, modelo, ts, orig, orig_txt, suspeita, revisado) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)')
      .bind(n.id, pronto.slice(0, 400), '', 'memoria', agora0, chaveOrig(n.titulo), limpaTit(n.titulo).slice(0, 400)));
    else resto.push(n);
  }
  if (daMemoria.length) { await env.DB.batch(daMemoria); await somarUso(env, 0, daMemoria.length); }
  for (let i = 0; i < resto.length; i += LOTE) {
    const uso = await usoHoje(env);
    if (uso.neuronios >= LIMITE_DIA) return; // limitador: acabou a cota do dia
    const lote = resto.slice(i, i + LOTE);
    const textos = [];
    lote.forEach((n) => { textos.push(limpaTit(n.titulo)); textos.push(String(n.trecho || '').replace(/\s+/g, ' ').trim()); });
    const r = await traduzir(env, textos, modelo, dicaGlossario(gl, textos.join(' ')));
    const agora = Date.now(), st = [];
    lote.forEach((n, k) => {
      let tit = r.textos[k * 2];
      const tre = r.textos[k * 2 + 1], en = limpaTit(n.titulo);
      if (!tit) return;
      tit = aplicarGlossario(gl, tit, en);
      if (inventou(en, tit)) { // guarda vazio (trecho '-'), para não tentar de novo a cada rodada
        st.push(env.DB.prepare("INSERT OR REPLACE INTO traducao_ia (id, titulo, trecho, modelo, ts, orig, orig_txt, suspeita, revisado) VALUES (?, '', '-', ?, ?, ?, ?, 'inventada', 1)")
          .bind(n.id, modelo, agora, chaveOrig(n.titulo), en.slice(0, 400)));
        return;
      }
      const susp = suspeita(en, tit);
      st.push(env.DB.prepare('INSERT OR REPLACE INTO traducao_ia (id, titulo, trecho, modelo, ts, orig, orig_txt, suspeita, revisado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)')
        .bind(n.id, tit.slice(0, 400), (tre || '').slice(0, 600), modelo, agora, chaveOrig(n.titulo), en.slice(0, 400), susp.length ? susp.join(',') : null));
      if (!susp.length) { const g = gravarMemoria(env, en, tit, agora); if (g) st.push(g); }
    });
    if (st.length) await env.DB.batch(st);
    await somarUso(env, r.neuronios, lote.length);
  }
}

/* ---------- 29/11/2026: aprender sozinho ----------
   1. Glossário: termos guardados no banco vão junto nas instruções quando aparecem na notícia.
   2. Memória: manchete com o mesmo formato (só os números mudam) reaproveita a tradução, sem IA.
   3. Revisão: a cada hora um modelo maior revê as traduções suspeitas (número faltando, palavra em inglês, tamanho
      estranho) e uma amostra das outras; corrige no banco e ensina termos novos ao glossário (vale depois de 2 vezes). */
let cacheGl = null, cacheGlTs = 0;
export async function glossario(env, fresco = false) {
  if (!fresco && cacheGl && Date.now() - cacheGlTs < 10 * 60e3) return cacheGl;
  try {
    const r = await env.DB.prepare("SELECT en, pt, origem, vezes FROM glossario_ia WHERE origem <> 'auto' OR vezes >= 2").all();
    cacheGl = (r.results || []).filter((x) => x.en && x.pt); cacheGlTs = Date.now();
  } catch (e) { cacheGl = cacheGl || []; }
  return cacheGl;
}
const reTermo = (en) => new RegExp(`(?<![\\p{L}])${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu');
export function dicaGlossario(gl, texto) {
  const usados = (gl || []).filter((g) => reTermo(g.en).test(texto)).slice(0, 25);
  return usados.length ? 'Glossário desta notícia (obrigatório): ' + usados.map((g) => `"${g.en}" = ${g.pt}`).join('; ') + '.' : '';
}
// termo do glossário que ficou em inglês na tradução é trocado (só quando o termo aparece no original)
export function aplicarGlossario(gl, pt, en) {
  let t = String(pt || '');
  for (const g of gl || []) if (reTermo(g.en).test(en) && reTermo(g.en).test(t) && !reTermo(g.pt).test(t)) t = t.replace(new RegExp(reTermo(g.en).source, 'giu'), g.pt);
  return t;
}

// números: "49.4" no inglês vira "49,4" no português; "1,0835" (milhar em inglês) vira "1.0835"
const RE_NUM = /[-+]?\$?\d[\d.,]*%?/g;
/* 06/12/2026 (auditoria): itens sem manchete de verdade ("- Reuters", "ロイター") faziam a IA inventar uma notícia inteira
   ("Fed mantém taxa de juros em 5,50%"). Agora esses itens nem entram na lista, e tradução ou revisão que traz número
   que não está no original, ou fica muito maior que ele, é descartada (o aparelho traduz como antes). */
const SO_FONTE = /^(reuters|ロイター|路透社?|bloomberg|ap|afp|associated press|cnbc|marketwatch|wsj|financialjuice)( news| notícias)?$/i;
export function semManchete(t) {
  const x = String(t || '').replace(/^FinancialJuice:\s*/i, '').replace(/[\s\-–—|:•·.,]+/g, ' ').trim();
  return !/\p{L}/u.test(x) || SO_FONTE.test(x);
}
/* 06/12/2026 (auditoria): notícias de esporte (NBA, NHL, futebol inglês, basquete universitário...) chegavam pela Reuters e
   pelo Google News, gastavam cota de tradução e não interessam ao terminal. Saem da lista. Regra conservadora: só com
   marca clara de esporte e sem nenhuma palavra de mercado ("Dow snaps win streak", "AI rout" continuam). */
const ESP_FORTE = /\b(NBA|NHL|NFL|MLB|MLS|NWSL|WNBA|NCAA|Super Bowl|World Cup|FIFA|UEFA|Premier League|Champions League|Europa League|Bundesliga|La Liga|German Cup|FA Cup|Big Ten|Big 12|Big East|SEC title|CFP|Heisman|Formula One|Grand Prix|F1|Tour de France|Tour of Flanders|Olympics?|cricket|Big Bash|rugby|Six Nations|Wimbledon|ATP|WTA|PGA|LPGA|UFC|BWF|hat-trick|triple-double|3-pointer|shootout goal|OT goal|win streak|winning streak|winning ways|head coach|coach|out for season|roundup|relegation|quarterback|touchdown|playoffs?|Man United|Manchester City|Manchester United|Chelsea|Liverpool|Arsenal|Tottenham|Real Madrid|Barcelona|Bayern|Dortmund|Juventus|PSG)\b/i;
const ESP_SIGLA = /\b(QB|WR|RB)\b|\bTD\b(?! (Securities|Bank|Cowen))|^(No\.|Top 25)\s?\d*|\bNo\. \d{1,2} [A-Z]|\bvs\.? .+: (First|Second) Half|\b(wins?|victory) over\b|\brout(s|ed)?\b|\((foot|knee|ankle|elbow|shoulder|hamstring|illness|back|groin|concussion|wrist|hip)\)|\b(innings|wickets?|(first|second|third|fourth|fifth) test|day (one|two|three|four|five) of)\b|\b\d{1,3}-\d{1,3}\b.*\b(win|rout|crush|victory|draw|beat|past|over)\b|\b(win|past|over|beat)\b.*\b\d{1,3}-\d{1,3}\b/;
const TIMES = /\b(Flames|Red Wings|Devils|Sharks|Hawks|Knicks|Avs|Avalanche|Bruins|Wild|Ducks|Knights|Jazz|Warriors|Clippers|Suns|Pacers|Pistons|Grizzlies|Magic|Mavericks|Penguins|Blues|Lakers|Pelicans|Nets|Thunder|Mammoth|Jets|Chiefs|Rams|Wizards|Senators|Kraken|Blazers|Cavs|Cavaliers|Celtics|Raptors|Rockets|Spurs|Timberwolves|76ers|Hornets|Bucks|Nuggets|Oilers|Canucks|Canadiens|Maple Leafs|Hurricanes|Capitals|Islanders|Flyers|Predators|Blackhawks|Sabres|Packers|Cowboys|Patriots|Steelers|Ravens|49ers|Seahawks|Broncos|Raiders|Chargers|Dolphins|Bengals|Browns|Colts|Jaguars|Titans|Vikings|Falcons|Buccaneers|Commanders)\b/;
const JOGO = /\b(past|over|top|tops|edge|edges|beat|beats|face|faces|vs\.?|against|clash|snap|snaps|extend|extends|win|wins|rally|rallies|sneak|lead|leads|defeat|defeats|blast|host|hosts|battle|visit|visits)\b/i;
const MERCADO = /(\$|€|£|%|\b(stocks?|shares?|equit\w*|earnings|revenue|sales|profits?|brand|markets?|investors?|traders?|index|indices|Nasdaq|Dow|S&P|FTSE|Ibovespa|bonds?|yields?|Treasur\w*|dollar|euro|yen|yuan|pound|rupee|peso|gold|silver|oil|crude|gas|bitcoin|crypto|AI|tech|chips?|banks?|Fed|ECB|BoE|BoJ|RBI|central|rates?|inflation|tariffs?|GDP|economy|IPO|valuation|deal|billion|million|sponsor\w*|broadcast\w*|rights|automaker|company|producer|exporter)\b)/i;
export function ehEsporte(t) {
  const x = String(t || '').replace(/^FinancialJuice:\s*/i, '');
  if (MERCADO.test(x)) return false;
  return ESP_FORTE.test(x) || ESP_SIGLA.test(x) || (TIMES.test(x) && JOGO.test(x));
}
const digitos = (t) => (String(t || '').match(/\d[\d.,]*/g) || []).map((n) => n.replace(/\D/g, '').replace(/^0+(?=\d)/, ''));
export function inventou(en, pt) {
  const t = String(pt || '');
  if (!t.trim()) return false;
  if (t.length > String(en || '').length * 2.5 + 30) return true;
  const base = new Set(digitos(en));
  // ano acrescentado a uma data ("Dec. 6" vira "6 de dezembro de 2026") não conta como número inventado
  return digitos(t).some((d) => !/^20[2-3]\d$/.test(d) && !base.has(d) && ![...base].some((b) => b.includes(d) || d.includes(b)));
}
export function numeroPt(s) {
  const m = String(s).match(/^([-+]?\$?)([\d.,]*\d)(%?)$/);
  if (!m) return s;
  let n = m[2];
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) n = n.replace(/,/g, '§').replace(/\./g, ',').replace(/§/g, '.');
  else if (/^\d+\.\d+$/.test(n)) n = n.replace('.', ',');
  return m[1] + n + m[3];
}
export function mascara(en) {
  const nums = String(en || '').match(RE_NUM) || [];
  if (!nums.length) return { chave: '', nums };
  let k = 0;
  const chave = chaveOrig(String(en).replace(RE_NUM, () => `{${k++}}`));
  return { chave: chave.replace(/\{\d+\}/g, '').replace(/[^\p{L}]/gu, '').length >= 12 ? chave : '', nums };
}
async function lerMemoria(env, m) {
  const r = await env.DB.prepare('SELECT pt FROM memoria_ia WHERE chave = ?').bind(m.chave).first().catch(() => null);
  if (!r) return null;
  const pt = r.pt.replace(/\{(\d+)\}/g, (x, i) => (m.nums[+i] != null ? numeroPt(m.nums[+i]) : x));
  if (/\{\d+\}/.test(pt)) return null;
  env.DB.prepare('UPDATE memoria_ia SET vezes = vezes + 1 WHERE chave = ?').bind(m.chave).run().catch(() => {});
  return pt;
}
// guarda o formato quando cada número do inglês aparece uma vez na tradução (já no jeito brasileiro)
export function modeloDeMemoria(en, pt) {
  const m = mascara(en);
  if (!m.chave) return null;
  let t = String(pt);
  for (let i = 0; i < m.nums.length; i++) {
    const n = numeroPt(m.nums[i]).replace(/^\+/, '');
    const re = new RegExp(`(?<![\\d.,])${n.replace(/[.*+?^${}()|[\]\\$]/g, '\\$&')}(?![\\d]|[.,]\\d)`);
    const achou = t.match(new RegExp(re.source, 'g'));
    if (!achou || achou.length !== 1) return null;
    t = t.replace(re, `{${i}}`);
  }
  return { chave: m.chave, pt: t };
}
function gravarMemoria(env, en, pt, agora) {
  const m = modeloDeMemoria(en, pt);
  return m ? env.DB.prepare('INSERT INTO memoria_ia (chave, pt, vezes, ts) VALUES (?, ?, 0, ?) ON CONFLICT(chave) DO UPDATE SET pt = excluded.pt, ts = excluded.ts').bind(m.chave, m.pt.slice(0, 400), agora) : null;
}

// sinais de tradução ruim, sem IA
const INGLES = new Set(('the and of to with amid after before as for from into over under while but bulls bears stocks shares yields bonds '
  + 'rises falls gains drops says said will would could should may might expects expected outlook ahead despite since than '
  + 'their its his her this that these those which who week month year market markets rate rates data').split(' '));
export function suspeita(en, pt) {
  const r = [], t = String(pt || '');
  if (!t.trim()) return ['vazia'];
  const nums = (String(en).match(RE_NUM) || []).map((n) => numeroPt(n).replace(/^[+$]+/, '').replace(/%$/, ''));
  if (nums.some((n) => !t.replace(/\s/g, '').includes(n))) r.push('numero');
  const pal = t.toLowerCase().match(/\p{L}+/gu) || [];
  if (pal.filter((w) => INGLES.has(w)).length >= 2 || /\b(bulls|bears)\b/i.test(t)) r.push('ingles');
  const razao = t.length / Math.max(1, String(en).length);
  if (razao > 2.1 || razao < 0.45) r.push('tamanho');
  if (/\b(bulls?|bullish)\b/i.test(en) && /urso/i.test(t)) r.push('sentido');
  if (/\b(bears?|bearish)\b/i.test(en) && /touro/i.test(t)) r.push('sentido');
  return r;
}

// 30/11/2026: na primeira rodada o Gemma 4 não devolveu o JSON e o Mistral revisou bem; Mistral primeiro
const REVISORES = ['mistral', 'gptoss', 'llama70'];
// o resultado da última revisão fica na config (revisao_ia), para o admin e para achar falhas
export async function revisarTraducoes(env) {
  let res;
  try { res = await revisarTraducoes0(env); } catch (e) { res = { revisadas: 0, motivo: 'erro: ' + String(e.message || e).slice(0, 200) }; }
  res.ts = Date.now();
  await env.DB.prepare("INSERT INTO config (chave, valor) VALUES ('revisao_ia', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(JSON.stringify(res)).run().catch(() => {});
  return res;
}
async function revisarTraducoes0(env) {
  await tabelas(env);
  const uso = await usoHoje(env);
  if (uso.neuronios >= LIMITE_DIA * 0.75) return { revisadas: 0, motivo: 'cota' }; // a revisão usa só a sobra da cota
  const desde = Date.now() - 2 * 864e5;
  const susp = await env.DB.prepare('SELECT id, titulo, orig, orig_txt FROM traducao_ia WHERE suspeita IS NOT NULL AND revisado IS NULL AND ts > ? ORDER BY ts DESC LIMIT 10').bind(desde).all();
  const amostra = await env.DB.prepare("SELECT id, titulo, orig, orig_txt FROM traducao_ia WHERE suspeita IS NULL AND revisado IS NULL AND modelo <> 'memoria' AND ts > ? ORDER BY RANDOM() LIMIT 6").bind(desde).all();
  const itens = [...(susp.results || []), ...(amostra.results || [])];
  if (!itens.length) return { revisadas: 0 };
  const linhas = itens.map((x, i) => `${i + 1}. EN: ${x.orig_txt || x.orig}\n${i + 1}. PT: ${x.titulo}`).join('\n');
  const sistema = 'Você revisa traduções de manchetes financeiras do inglês para o português do Brasil, para um terminal de mercado. '
    + 'Para cada item, confira sentido, números, termos do mercado brasileiro e se sobrou inglês. Corrija só o que estiver errado; se estiver certo, repita igual. '
    + 'Estilo: direto, sem ponto final, só a primeira palavra e nomes próprios com maiúscula, falas no formato "Fulano (cargo): frase". '
    + 'Quando a correção envolver um termo do mercado que pode se repetir, informe o par em "termos" (inglês em minúsculas, até 4 palavras). '
    + 'Responda só com JSON: {"itens":[{"n":1,"pt":"tradução final","termos":[["supply concerns","preocupações com a oferta"]]}]}';
  let r = null, usado = null;
  const erros = {};
  for (const m of REVISORES) {
    try {
      const M = MODELOS[m];
      const pedido = { messages: [{ role: 'system', content: sistema }, { role: 'user', content: linhas }], max_tokens: 3000, temperature: 0.1 };
      if (M.esforco) pedido.reasoning_effort = 'low';
      const out = await env.AI.run(M.id, pedido);
      const txt = textoDaResposta(out), j = JSON.parse((txt.match(/\{[\s\S]*\}/) || ['{}'])[0]);
      if (!Array.isArray(j.itens)) throw new Error('resposta sem itens');
      const u = out && out.usage;
      r = { itens: j.itens, neuronios: custo(m, u?.prompt_tokens ?? pedacos(sistema + linhas), u?.completion_tokens ?? pedacos(txt)) };
      usado = m; break;
    } catch (e) { erros[m] = String(e.message || e).slice(0, 160); /* tenta o próximo revisor */ }
  }
  if (!r) return { revisadas: 0, motivo: 'revisor indisponível', erros };
  const st = [], agora = Date.now();
  let mudou = 0;
  for (const x of r.itens) {
    const it = itens[(x.n | 0) - 1];
    if (!it) continue;
    const en = it.orig_txt || it.orig, pt = String(x.pt || '').trim().replace(/\.$/, '');
    const ok = pt && !semManchete(en) && !inventou(en, pt) && !suspeita(en, pt).includes('numero') && pt.length < 400;
    if (ok && pt !== it.titulo) { mudou++; st.push(env.DB.prepare('UPDATE traducao_ia SET titulo = ?, suspeita = NULL, revisado = 1, modelo = modelo || ? WHERE id = ?').bind(pt, '+' + usado, it.id)); }
    else st.push(env.DB.prepare('UPDATE traducao_ia SET revisado = 1 WHERE id = ?').bind(it.id));
    if (ok && it.orig_txt) { const g = gravarMemoria(env, it.orig_txt, pt, agora); if (g) st.push(g); }
    for (const par of Array.isArray(x.termos) ? x.termos.slice(0, 3) : []) {
      const a = String(par?.[0] || '').toLowerCase().trim(), b = String(par?.[1] || '').trim();
      if (!a || !b || a === b.toLowerCase() || a.split(/\s+/).length > 4 || b.length > 60 || !reTermo(a).test(en)) continue;
      // termo aprendido: conta as vezes; só entra nas traduções a partir da segunda vez (e nunca troca um termo do Dante)
      st.push(env.DB.prepare("INSERT INTO glossario_ia (en, pt, origem, vezes, ts) VALUES (?, ?, 'auto', 1, ?) ON CONFLICT(en) DO UPDATE SET vezes = CASE WHEN glossario_ia.origem = 'auto' AND glossario_ia.pt = excluded.pt THEN glossario_ia.vezes + 1 ELSE glossario_ia.vezes END, pt = CASE WHEN glossario_ia.origem = 'auto' AND glossario_ia.vezes < 2 THEN excluded.pt ELSE glossario_ia.pt END, ts = excluded.ts").bind(a, b, agora));
    }
  }
  if (st.length) await env.DB.batch(st);
  await somarUso(env, r.neuronios, 0);
  cacheGl = null;
  return { revisadas: itens.length, corrigidas: mudou, revisor: usado, neuronios: Math.round(r.neuronios), erros };
}

// admin: o glossário (os aprendidos e os do Dante) e o que a revisão fez
export async function painelGlossario(env) {
  await tabelas(env);
  const g = await env.DB.prepare('SELECT en, pt, origem, vezes FROM glossario_ia ORDER BY ts DESC LIMIT 300').all();
  const mem = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(vezes) AS usos FROM memoria_ia').first();
  const rev = await env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN modelo LIKE '%+%' THEN 1 ELSE 0 END) AS corr FROM traducao_ia WHERE revisado = 1 AND ts > ?").bind(Date.now() - 7 * 864e5).first();
  return { termos: g.results || [], memoria: { formatos: mem?.n || 0, usos: mem?.usos || 0 }, revisao: { revisadas: rev?.n || 0, corrigidas: rev?.corr || 0 } };
}
export async function salvarTermo(env, en, pt, apagar) {
  await tabelas(env);
  const a = String(en || '').toLowerCase().trim().slice(0, 60);
  if (!a) throw new Error('Termo vazio');
  if (apagar) await env.DB.prepare('DELETE FROM glossario_ia WHERE en = ?').bind(a).run();
  else await env.DB.prepare("INSERT INTO glossario_ia (en, pt, origem, vezes, ts) VALUES (?, ?, 'dante', 1, ?) ON CONFLICT(en) DO UPDATE SET pt = excluded.pt, origem = 'dante', ts = excluded.ts").bind(a, String(pt || '').trim().slice(0, 60), Date.now()).run();
  cacheGl = null;
}

// limpeza: traduções com mais de 30 dias saem do banco (as notícias já saíram da lista)
export async function limparTraducoes(env) {
  await tabelas(env);
  await env.DB.prepare('DELETE FROM traducao_ia WHERE ts < ?').bind(Date.now() - 30 * 864e5).run();
  await env.DB.prepare("DELETE FROM ia_uso WHERE dia < date('now', '-90 day')").run();
  await env.DB.prepare('DELETE FROM memoria_ia WHERE ts < ? AND vezes = 0').bind(Date.now() - 30 * 864e5).run().catch(() => {});
}
