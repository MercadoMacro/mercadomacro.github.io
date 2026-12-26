/* Jornal Mercado Macro (22/11/2026, pedido do Dante): páginas públicas de notícias em formato de jornal, para ganhar
   leitores pelo Google e pelo compartilhamento.
   - A IA do site (Gemini, src/assistente.js) escreve só com os NOSSOS dados (números da abertura e do fechamento,
     agenda) e com as manchetes do depósito de notícias, sempre com as fontes e os links no fim. Não reescreve matéria
     de outro veículo: junta o que várias fontes disseram, com texto próprio.
   - Toda matéria nasce como rascunho e só vai ao ar com o "Aprovar" do administrador em /admin > Jornal.
     A chave "Jornal ligado" em /admin desliga a geração automática (as já publicadas continuam no ar).
   - Ritmo (dias úteis, horário de Brasília): 8h15 abertura, 12h30 e 15h30 o assunto do dia, 17h política, 18h45 fechamento.
   - 23/12/2026 (pedido do Dante): matéria de Política (Congresso, governo, Judiciário), escrita com as fontes de política
     do site (as mesmas do botão "Política" das Notícias), em tom neutro e sem tomar partido. Também nasce rascunho.
   Páginas: /jornal (capa), /jornal/<slug> (matéria), /jornal/rss.xml. Tabela D1: jornal. */
import { escreverIA, manchetesParaResumo, dadosParaManha, FONTES_POLITICA } from './assistente.js';

const SITE = 'https://mercadomacro.com.br';
const SECOES = ['Mercados', 'Economia', 'Juros', 'Câmbio', 'Empresas', 'Internacional', 'Cripto', 'Commodities', 'Política'];
const TIPOS = { abertura: 'Abertura', tema: 'Assunto do dia', politica: 'Política', fechamento: 'Fechamento' };
const VENCE_MS = 18 * 3600000; // rascunho não aprovado em 18 horas perde a hora e sai da fila
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

let deps = {};
export function ligarJornal(d) { deps = d; }

export const esc = (s) => String(s ?? '').replace(/R\$ (?=\d)/g, 'R$\u00a0').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brt = (ms) => new Date(ms - 3 * 3600000);
const diaBR = (ms) => brt(ms).toISOString().slice(0, 10);
const horaBR = (ms) => brt(ms).toISOString().slice(11, 16).replace(':', 'h');
const dataLonga = (ms) => { const d = brt(ms); return `${DIAS[d.getUTCDay()]}, ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`; };
// 01/12/2026: na capa, só a hora quando é de hoje ("18h46"); de outro dia, "30/11, 18h46"
export const horaCapa = (ms, agora = Date.now()) => diaBR(ms) === diaBR(agora) ? horaBR(ms) : `${brt(ms).toISOString().slice(8, 10)}/${brt(ms).toISOString().slice(5, 7)}, ${horaBR(ms)}`;
const dataCurta = (ms) => { const d = brt(ms); return `${d.getUTCDate()} de ${MESES[d.getUTCMonth()].slice(0, 3)}. de ${d.getUTCFullYear()}, ${horaBR(ms)}`; };

export function slugify(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '');
}

let tabelaOk = false;
async function tabela(env) {
  if (tabelaOk) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS jornal (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE, chave TEXT UNIQUE, tipo TEXT, secao TEXT,
    titulo TEXT, linha_fina TEXT, corpo TEXT, fontes TEXT, status TEXT, criado INTEGER, publicado INTEGER, modelo TEXT)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS jornal_status ON jornal (status, publicado)').run();
  // 23/11/2026: números do terminal guardados com a matéria (quadro "Números do terminal")
  const cols = (await env.DB.prepare('PRAGMA table_info(jornal)').all()).results.map((c) => c.name);
  if (!cols.includes('dados')) await env.DB.prepare('ALTER TABLE jornal ADD COLUMN dados TEXT').run();
  // 27/11/2026 (SEO): quando uma matéria publicada é editada, a data de atualização vai para o Google (dateModified)
  if (!cols.includes('atualizado')) await env.DB.prepare('ALTER TABLE jornal ADD COLUMN atualizado INTEGER').run();
  if (!cols.includes('impacto')) await env.DB.prepare('ALTER TABLE jornal ADD COLUMN impacto TEXT').run();
  // 29/11/2026: gráficos da matéria (lista em JSON); o corpo marca onde cada um entra com [[grafico:N]]
  if (!cols.includes('graficos')) await env.DB.prepare('ALTER TABLE jornal ADD COLUMN graficos TEXT').run();
  // 01/12/2026: foto própria da matéria (caminho em /jornal-img/materias/) e crédito do fotógrafo
  if (!cols.includes('foto')) await env.DB.prepare('ALTER TABLE jornal ADD COLUMN foto TEXT').run();
  if (!cols.includes('foto_credito')) await env.DB.prepare('ALTER TABLE jornal ADD COLUMN foto_credito TEXT').run();
  // 01/12/2026: "Em 3 pontos" escritos pela IA junto com a matéria (lista em JSON)
  if (!cols.includes('pontos')) await env.DB.prepare('ALTER TABLE jornal ADD COLUMN pontos TEXT').run();
  tabelaOk = true;
}
async function ligado(env) {
  const r = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'jornal_ligado'").first().catch(() => null);
  return !!r && r.valor === '1';
}

/* ---------------- texto pela IA ---------------- */
export const INSTRUCOES_JORNAL = `Você é editor do Jornal Mercado Macro, a redação de um terminal financeiro brasileiro. Escreve matérias curtas, claras e neutras, no estilo de um jornal de economia (Wall Street Journal, Valor Econômico), para o público brasileiro.
Você recebe: o tipo de matéria, números e agenda vindos do próprio terminal (quando houver) e uma lista numerada de manchetes de vários veículos, com horário de Brasília.
Responda SOMENTE com um objeto JSON, sem nada antes ou depois, neste formato:
{"secao": "Mercados", "titulo": "...", "linha_fina": "...", "pontos": ["...", "...", "..."], "paragrafos": ["...", "..."], "fontes": [3, 7, 12], "impacto": {"bolsa": "alta", "dolar": "queda", "juros": "queda"}}
Regras:
- secao: uma destas: Mercados (bolsa e dólar no dia), Economia (atividade, inflação, contas públicas, governo), Juros (Selic, Copom, Tesouro, juros futuros), Câmbio, Empresas (uma empresa ou setor específico), Internacional (EUA, Europa, China e o resto do mundo), Cripto, Commodities (petróleo, minério, agro), Política (Congresso, governo federal, Judiciário, eleições; só na matéria do tipo POLÍTICA). Escolha a que mais combina com o assunto, não use Mercados por padrão.
- titulo: até 90 caracteres, informativo, sem ponto final, sem pergunta, sem exagero nem sensacionalismo. Pode ter número.
- Comece o título pelo fato que mexeu com o mercado (por exemplo: "Trabuco na Fazenda faz Bolsa disparar e derruba o dólar"). NÃO use prefixo com dois-pontos como "Ibovespa hoje:", "Mercado hoje:" ou "Petrobras:": o tipo da matéria já aparece numa etiqueta acima do título. Cite no título o ativo ou indicador principal com o nome que as pessoas pesquisam (Ibovespa, dólar, Selic, IPCA, Petrobras, Vale).
- impacto: a direção do dia para bolsa brasileira, dólar e juros, SOMENTE quando os dados ou as manchetes mostram essa direção ("alta" ou "queda"). Deixe de fora a chave sem direção clara; se nenhuma tiver, mande {}.
- linha_fina: uma frase de 120 a 200 caracteres que completa o título.
- pontos: exatamente 3 frases curtas (até 20 palavras cada) para quem só vai ler o resumo: 1) o que aconteceu, com o número principal; 2) por que aconteceu; 3) o que mais pesou ou o que vem pela frente. Não repita o título. Cada número dos pontos precisa estar nos parágrafos.
- paragrafos: de 4 a 6 parágrafos, de 2 a 4 frases cada, de 280 a 480 palavras no total. O primeiro diz o mais importante (o quê, quanto, por quê). Os outros dão contexto, números e o que vem pela frente na agenda.
- Use SOMENTE os números, nomes, datas e fatos recebidos. Não invente nada, não arredonde de outro jeito e não calcule números novos. Se não tiver um dado, não fale dele.
- Escreva com suas palavras: não copie frases das manchetes. Quando um fato vier de um veículo, cite o veículo no texto ("segundo a Reuters").
- fontes: os números (entre colchetes na lista) das manchetes que você usou, de 2 a 8.
- Não faça recomendação de compra ou venda, não diga se algo "vale a pena" e não preveja preço. Pode dizer o que o mercado acompanha.
- Deixe de fora opinião, fofoca e esporte. Fora da matéria do tipo POLÍTICA, deixe de fora também política partidária. Na de POLÍTICA, siga as regras próprias que vêm no pedido. Não use emojis, markdown, negrito nem títulos dentro do texto.
- Escreva em português do Brasil correto, com todos os acentos (dívida pública, política, câmbio, índice) e sem palavras grudadas ("a nota de 10 anos", não "anote").
- Opinião de executivo, analista ou autoridade vai sempre atribuída a quem disse, no título e no texto ("CEO diz que ações estão subvalorizadas"), nunca como fato do jornal.`;

// 01/12/2026: revisão automática de acentos e erros comuns da IA antes de o rascunho ir para aprovação.
// Só palavras sem ambiguidade (ou com o par que tira a dúvida): "publica" sozinho pode ser verbo, "dívida pública" não.
const REVISAO = [
  [/\bdivida(s)? publica(s)?\b/gi, 'dívida$1 pública$2'], [/\bdivida (bruta|liquida|líquida)\b/gi, (m, x) => `dívida ${x.replace(/liquida/i, 'líquida')}`],
  [/\bpolitica(s)? (monetaria|fiscal|economica|cambial)\b/gi, (m, s, x) => `política${s || ''} ${x.replace(/monetaria/i, 'monetária').replace(/economica/i, 'econômica')}`],
  [/\beconomic([oa]s?)\b/gi, 'econômic$1'], [/\bcredito(s)?\b/gi, 'crédito$1'], [/\bdeficit(s)?\b/gi, 'déficit$1'], [/\bsuperavit(s)?\b/gi, 'superávit$1'],
  [/\binflacao\b/gi, 'inflação'], [/\bprojecao\b/gi, 'projeção'], [/\bprojecoes\b/gi, 'projeções'], [/\bprevisao\b/gi, 'previsão'], [/\bindice(s)?\b/gi, 'índice$1'],
  [/\bpetroleo\b/gi, 'petróleo'], [/\bminerio\b/gi, 'minério'], [/\bacoes\b/gi, 'ações'], [/\bbilhoes\b/gi, 'bilhões'], [/\bmilhoes\b/gi, 'milhões'],
  [/\bnao\b/g, 'não'], [/\btambem\b/gi, 'também'], [/\bmes\b/g, 'mês'], [/\bcambio\b/gi, 'câmbio'],
  // 16/12/2026: a matéria do petróleo saiu quase toda sem acento ("avanca", "tensoes geopoliticas", "Golfo Persico")
  ...Object.entries({ avanca: 'avança', avancou: 'avançou', avancaram: 'avançaram', tensoes: 'tensões', geopolitica: 'geopolítica', geopoliticas: 'geopolíticas', geopolitico: 'geopolítico', geopoliticos: 'geopolíticos', reducao: 'redução', precos: 'preços', preco: 'preço', cotacao: 'cotação', cotacoes: 'cotações', apos: 'após', preocupacao: 'preocupação', preocupacoes: 'preocupações', regiao: 'região', cenario: 'cenário', cenarios: 'cenários', possiveis: 'possíveis', possivel: 'possível', oscilacao: 'oscilação', oscilacoes: 'oscilações', previsoes: 'previsões', organizacao: 'organização', instituicoes: 'instituições', logistico: 'logístico', logisticos: 'logísticos', exportacao: 'exportação', exportacoes: 'exportações', importacao: 'importação', ultima: 'última', ultimo: 'último', ultimas: 'últimas', ultimos: 'últimos', folego: 'fôlego', energetico: 'energético', ambito: 'âmbito', Persico: 'Pérsico', Oriente_Medio: 'Oriente Médio', decisao: 'decisão', sessao: 'sessão', alta_historica: 'alta histórica', })
    .map(([k, v]) => [new RegExp(`\\b${k.replace(/_/g, ' ')}\\b`, 'g'), v]),
  [/\bcom anote\b/gi, 'com a nota'], [/\banote de (\d)/gi, 'a nota de $1'], [/\s+([,.;:])/g, '$1'], [/ {2,}/g, ' '],
];
export function revisarTexto(t) {
  let out = String(t || '');
  for (const [re, sub] of REVISAO) out = out.replace(re, (...a) => {
    const m = a[0], novo = typeof sub === 'function' ? sub(...a) : m.replace(new RegExp(re.source, re.flags.replace('g', '')), sub);
    return /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(m) ? novo.charAt(0).toUpperCase() + novo.slice(1) : novo;
  });
  return out;
}
// os pontos não podem trazer número que não esteja no texto (evita número inventado no resumo)
export function pontosConferidos(pontos, texto) {
  const base = String(texto).replace(/\s+/g, ' ');
  const nums = (t) => (String(t).match(/\d[\d.,]*/g) || []).map((n) => n.replace(/[.,]$/, ''));
  const ps = (Array.isArray(pontos) ? pontos : []).map((p) => String(p || '').replace(/\s+/g, ' ').trim().replace(/^[-•\d.)\s]+/, ''))
    .filter((p) => p.length >= 15 && p.length <= 200 && nums(p).every((n) => base.includes(n)));
  return ps.length === 3 ? ps : null;
}

// 23/12/2026: manchetes da matéria de Política: as fontes de política do site (fora do resumo e das outras matérias)
// e, das outras fontes brasileiras, só as que falam de Congresso, governo, Judiciário ou eleições
export const POLITICA_RE = /(?<!\p{L})(congresso|c[âa]mara dos deputados|senado|senador(es|a|as)?|deputad[oa]s?|stf|supremo|tse|planalto|pal[áa]cio do planalto|governo federal|governo lula|lula|alckmin|ministr[oa]s?|pec|projeto de lei|medida provis[óo]ria|vota[çc][ãa]o|votar[áa]?|reforma|elei[çc](ão|ões)|eleitora(l|is)|partidos?|oposi[çc][ãa]o|base aliada|centr[ãa]o|cpi|impeachment|or[çc]amento|emendas?|arcabou[çc]o fiscal|lei de diretrizes|ldo|loa)(?!\p{L})/iu;
export function manchetesPolitica(lista, agora = Date.now(), janela = 10 * 3600000, max = 45) {
  const vistos = new Set();
  return (Array.isArray(lista) ? lista : [])
    .filter((n) => n && typeof n.titulo === 'string' && n.titulo.trim() && Number.isFinite(+n.data) && agora - n.data < janela && agora - n.data >= 0)
    .filter((n) => FONTES_POLITICA.has(n.fonte) || POLITICA_RE.test(n.titulo))
    .filter((n) => { const k = n.titulo.toLowerCase().replace(/[^a-z0-9à-ú]+/g, ' ').trim(); return !vistos.has(k) && vistos.add(k); })
    .sort((a, b) => b.data - a.data)
    .slice(0, max);
}

// manchetes numeradas (o número volta em "fontes" e vira o link no fim da matéria)
function manchetesNumeradas(ms) {
  return ms.map((n, i) => {
    const fonte = n.fonte === 'Google News' && n.veiculo ? n.veiculo : n.fonte;
    const trecho = String(n.trecho || n.resumo || '').replace(/\s+/g, ' ').trim().slice(0, 220);
    return `[${i + 1}] ${horaBR(+n.data)} ${fonte}: ${n.titulo.replace(/\s+/g, ' ').trim()}${trecho ? ' | ' + trecho : ''}`;
  }).join('\n');
}

// lê o JSON da IA e confere tudo; devolve null se não servir
export function lerMateria(texto, ms) {
  const t = String(texto || '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  const i = t.indexOf('{'), f = t.lastIndexOf('}');
  if (i < 0 || f <= i) return null;
  let j;
  try { j = JSON.parse(t.slice(i, f + 1)); } catch (e) { return null; }
  if (j && j.repetido === true && !j.titulo) return { repetido: true };
  const limpa = (s) => String(s || '').replace(/\*\*|__|#+\s/g, '').replace(/\s+/g, ' ').trim();
  const titulo = limpa(j.titulo).replace(/\.$/, '');
  const linha = limpa(j.linha_fina);
  const pars = (Array.isArray(j.paragrafos) ? j.paragrafos : []).map(limpa).filter((p) => p.length >= 40).slice(0, 8);
  if (titulo.length < 20 || titulo.length > 120 || linha.length < 40 || pars.length < 3) return null;
  if (/\bR[,.]\d|R\$\s*[,.]/.test(titulo + ' ' + linha)) return null; // 16/12/2026: "dólar sobe a R,78" saiu publicado
  const palavras = pars.join(' ').split(/\s+/).length;
  if (palavras < 150 || palavras > 900) return null;
  const nums = [...new Set((Array.isArray(j.fontes) ? j.fontes : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= ms.length))].slice(0, 8);
  const fontes = nums.map((n) => { const m = ms[n - 1]; return { t: m.titulo, f: m.fonte === 'Google News' && m.veiculo ? m.veiculo : m.fonte, link: m.link }; })
    .filter((x) => /^https?:\/\//i.test(x.link || ''));
  const tituloR = revisarTexto(titulo.slice(0, 120)), linhaR = revisarTexto(linha.slice(0, 260)), parsR = pars.map(revisarTexto);
  const pontos = pontosConferidos((Array.isArray(j.pontos) ? j.pontos : []).map((x) => revisarTexto(limpa(x))), [tituloR, linhaR, ...parsR].join(' '));
  return { secao: SECOES.includes(j.secao) ? j.secao : 'Mercados', titulo: tituloR, linha_fina: linhaR, paragrafos: parsR, fontes, impacto: lerImpacto(j.impacto), pontos, repetido: j.repetido === true };
}
// abertura que trata o pregão de hoje como se já tivesse começado
export function aberturaFalaDoPregao(m) {
  const t = [m.titulo, m.linha_fina, ...(m.paragrafos || [])].join(' ');
  // 03/12/2026: "Ibovespa futuro cai" passou às 8h30; o futuro só negocia a partir das 9h. Agora vale também para o
  // futuro e o minicontrato e para os verbos de movimento no presente (cai, sobe, recua, avança...)
  const sujeito = '(ibovespa(\\s+futuro)?|[íi]ndice futuro|mini[- ]?[íi]ndice|win[a-z]?\\d{0,2}|bolsa brasileira|b3|ibov)';
  const verbo = '(abre|abrem|abriu|opera|operam|operava|inicia o pregão|começa o dia|cai|caem|recua|recuam|sobe|sobem|avança|avançam|dispara|despenca|tomba|registra (alta|queda))';
  // limites por letra (\p{L}), não \b: \b não reconhece í e ç ("índice", "avança")
  return new RegExp(`(?<!\\p{L})${sujeito}(?!\\p{L})[^.]{0,40}(?<!\\p{L})${verbo}(?!\\p{L})`, 'iu').test(t)
    || /\b(abre|abriu)\s+(em|o dia em)\s+(alta|baixa|queda)\b/i.test(m.titulo);
}
// 28/11/2026: selo "Impacto: Bolsa ↑ · Dólar ↓ · Juros ↓" (só alta/queda; o resto é ignorado)
export function lerImpacto(x) {
  const o = {};
  if (x && typeof x === 'object') for (const k of ['bolsa', 'dolar', 'juros']) if (x[k] === 'alta' || x[k] === 'queda') o[k] = x[k];
  return Object.keys(o).length ? o : null;
}

// números do fechamento em linhas simples
export function dadosParaFechamento(d) {
  const f = (v, c = 2) => (v == null || !isFinite(v) ? 'sem dado' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
  const L = [`Fechamento do pregão de ${d.pregaoDia || 'hoje'} (variação contra o fechamento anterior):`];
  for (const [k, c] of Object.entries(d.cards || {})) if (c && c.v != null) L.push(`- ${c.nome}: ${f(c.v, k === 'tnx' || k === 'dolar' ? 3 : 2)}${c.ch != null && isFinite(c.ch) ? ` (${c.ch > 0 ? '+' : ''}${f(c.ch)}%)` : ''}`);
  if (d.altas?.length) L.push('Maiores altas do Ibovespa: ' + d.altas.map((a) => `${a.t} (${a.ch > 0 ? '+' : ''}${f(a.ch)}%)`).join(', '));
  if (d.baixas?.length) L.push('Maiores baixas do Ibovespa: ' + d.baixas.map((a) => `${a.t} (${f(a.ch)}%)`).join(', '));
  const j = d.juros || {};
  if (j.selic != null) L.push(`Selic: ${f(j.selic)}% ao ano`);
  if (j.pre) L.push(`${j.pre.nome}: ${f(j.pre.taxa)}% ao ano`);
  if (j.ipca) L.push(`${j.ipca.nome}: IPCA + ${f(j.ipca.taxa)}% ao ano`);
  if (j.ipca12 != null) L.push(`IPCA em 12 meses: ${f(j.ipca12)}%`);
  if (d.fluxo) L.push(`Investidor estrangeiro na B3 em ${d.fluxo.data}: saldo de R$ ${f((d.fluxo.dia || 0) / 1e6)} bi no dia, R$ ${f((d.fluxo.mes || 0) / 1e6)} bi no mês`);
  return L.join('\n');
}

// quadro "Números do terminal" guardado com a matéria (valores do momento em que ela foi escrita)
const CASAS = { dolar: 3, tnx: 3, euro: 3, ibov: 0, btc: 0 };
export function quadroDosDados(d, rotulo, abertura = false) {
  const itens = Object.entries(d?.cards || {}).filter(([, c]) => c && c.v != null && isFinite(c.v))
    .map(([k, c]) => ({ k, nome: String(c.nome || k), v: Number(c.v), ch: c.ch != null && isFinite(c.ch) ? Number(c.ch) : null, cas: CASAS[k] ?? 2, dia: c.dia || null })).slice(0, abertura ? 20 : 12);
  const acoes = (l) => (Array.isArray(l) ? l : []).filter((a) => a && a.t && isFinite(a.ch)).slice(0, 5).map((a) => ({ t: String(a.t), ch: Number(a.ch) }));
  if (!itens.length) return null;
  // 30/11/2026: na abertura o quadro vira o "Panorama antes da abertura", com a agenda de hoje
  const ag = abertura ? (d.agendaCanal && d.agendaCanal.length ? d.agendaCanal : d.agenda || []).slice(0, 10).map((a) => ({ hora: a.hora, pais: a.pais, titulo: a.titulo, proj: a.proj || '' })) : null;
  return { rotulo, itens, altas: acoes(d.altas), baixas: acoes(d.baixas), ...(abertura ? { abertura: true, agenda: ag } : {}) };
}

export const MODELO_RESERVA = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
async function reservaCloudflare(env, pedido) {
  let tempo;
  const out = await Promise.race([
    env.AI.run(MODELO_RESERVA, { messages: [{ role: 'system', content: INSTRUCOES_JORNAL }, { role: 'user', content: pedido }], max_tokens: 1800, temperature: 0.3 }),
    new Promise((ok) => { tempo = setTimeout(() => ok(null), 60000); }),
  ]).finally(() => clearTimeout(tempo));
  const texto = String(out?.response ?? out?.result?.response ?? '').trim();
  return texto ? { ok: true, texto, modelo: 'llama-3.3-70b (reserva)' } : { ok: false, erro: 'a IA de reserva não respondeu' };
}

/* ---------------- geração ---------------- */
// gera uma matéria do tipo pedido e guarda como rascunho. chave evita duas do mesmo horário.
export async function gerarMateria(env, tipo, { agora = Date.now(), chave = null, avisar = true } = {}) {
  if (!TIPOS[tipo]) return { erro: 'tipo desconhecido' };
  await tabela(env);
  await env.DB.prepare("UPDATE jornal SET status = 'vencida' WHERE status = 'rascunho' AND criado < ?").bind(agora - VENCE_MS).run();
  const dia = diaBR(agora);
  if (chave && (await env.DB.prepare('SELECT 1 FROM jornal WHERE chave = ?').bind(chave).first())) return { erro: 'já gerada', ja: true };
  const lista = await deps.listaNoticias().catch(() => []);
  const janela = tipo === 'abertura' ? 16 : tipo === 'fechamento' ? 10 : 5;
  const ms = tipo === 'politica' ? manchetesPolitica(lista, agora) : manchetesParaResumo(lista, agora, janela * 3600000, 60);
  if (ms.length < 6) return { erro: tipo === 'politica' ? 'poucas manchetes de política agora' : 'poucas manchetes agora' };
  let dados = '', quadro = null;
  if (tipo === 'abertura' || tipo === 'tema') {
    // 23/11/2026: o assunto do dia também recebe os números de agora (e guarda o quadro com a matéria)
    const d = await deps.dadosAbertura(env).catch(() => null);
    if (d) { if (tipo === 'abertura') dados = dadosParaManha(d); else dados = dadosParaFechamento({ ...d, pregaoDia: 'agora' }).replace(/^Fechamento do pregão de agora/, `Números do terminal às ${horaBR(agora)}`); quadro = quadroDosDados(d, tipo === 'abertura' ? 'Panorama antes da abertura' : `Números do terminal às ${horaBR(agora)}`, tipo === 'abertura'); }
  }
  if (tipo === 'fechamento') {
    const d = await deps.dadosFechamento(env);
    if (!d || d.semDados || !d.pregao) return { erro: 'sem pregão hoje' };
    dados = dadosParaFechamento(d);
    quadro = quadroDosDados(d, `Fechamento de ${d.pregaoDia || 'hoje'}`);
  }
  // o assunto do dia não repete o de mais cedo
  const hoje = (await env.DB.prepare("SELECT titulo FROM jornal WHERE criado >= ? AND status IN ('rascunho', 'publicada')").bind(agora - 14 * 3600000).all()).results.map((r) => r.titulo);
  // 16/12/2026: dia da semana do último pregão (o pedido dizia "fechou a sexta" e a IA copiava isso numa quarta)
  const diaIbov = quadro?.itens?.find((x) => x.k === 'ibov')?.dia;
  const ultimoPregao = diaIbov ? `${['no domingo', 'na segunda-feira', 'na terça-feira', 'na quarta-feira', 'na quinta-feira', 'na sexta-feira', 'no sábado'][new Date(diaIbov + 'T12:00:00Z').getUTCDay()]} (${diaIbov.slice(8, 10)}/${diaIbov.slice(5, 7)})` : 'no último pregão';
  const pedido = [
    `Tipo de matéria: ${{
      abertura: 'ABERTURA. Como os mercados chegam ao dia (Ásia, Europa, futuros dos EUA, dólar, commodities), o que pesa no Brasil e a agenda de hoje com horários. Título sobre o fato mais forte da manhã. '
        + 'ATENÇÃO: esta matéria sai às 8h15, ANTES da abertura da B3 (10h) e do mercado de câmbio. O Ibovespa e o dólar dos dados são do FECHAMENTO do pregão anterior: '
        + `escreva "o Ibovespa fechou ${ultimoPregao} em..." e nunca que o Ibovespa abre, abriu, opera, sobe ou cai hoje. O título não pode afirmar direção do Ibovespa hoje. `
        + `O último pregão foi ${ultimoPregao}: não use outro dia da semana para ele. `
        + 'O Ibovespa futuro (índice futuro, minicontrato WIN) e o dólar futuro só negociam a partir das 9h e não estão nos dados: não escreva que eles abrem, sobem ou caem. '
        + 'Na agenda, cite só os eventos da lista "Agenda de hoje" dos dados, com o horário dela; não acrescente indicadores que não estejam lá.',
      tema: 'ASSUNTO DO DIA. Escolha o assunto mais importante para o mercado brasileiro nas manchetes abaixo, de preferência um que apareça em várias fontes, e explique o que aconteceu, por que importa e o que vem pela frente. '
        + 'O assunto NÃO pode ser a mesma empresa ou o mesmo evento de uma matéria da lista "Já publicamos hoje". Se todos os assuntos fortes já foram publicados, responda só {"repetido": true}.',
      politica: 'POLÍTICA. Escolha o assunto mais importante da política brasileira nas manchetes abaixo (Congresso, governo federal, Judiciário, eleições), de preferência um que apareça em várias fontes, '
        + 'e explique o que aconteceu, quem disse o quê e os próximos passos (votação, prazo, julgamento, sanção). Quando as manchetes mostrarem, diga o que o assunto muda para as contas públicas, os impostos ou a economia; se não mostrarem, não invente essa ligação. '
        + 'Regras desta matéria: secao "Política". Tom neutro e informativo, sem tomar partido de governo, oposição, partido ou político. Não use adjetivos de juízo (polêmico, desastroso, acertado, vergonhoso, histórico) nem palavras que tomem lado. '
        + 'Toda declaração, crítica ou defesa vai atribuída a quem disse ("segundo o ministro", "a oposição afirma"); quando as manchetes trouxerem lados diferentes, mostre os dois com espaço parecido. '
        + 'Não diga quem tem razão, quem vai ganhar uma votação ou uma eleição, nem o que deveria ser feito. Pesquisa eleitoral só com os números como vieram e o nome do instituto, sem comentar quem sobe ou desce além disso. '
        + 'Não fale de efeito no preço de ações, dólar ou juros e mande "impacto": {}. O título começa pelo fato político principal, sem opinião. '
        + 'O assunto NÃO pode ser o mesmo de uma matéria da lista "Já publicamos hoje". Se todos os assuntos fortes já foram publicados, responda só {"repetido": true}.',
      fechamento: 'FECHAMENTO. Como fechou o pregão: Ibovespa, dólar, juros, bolsas de Nova York, commodities, maiores altas e baixas e o que explicou o dia segundo as manchetes.',
    }[tipo]}`,
    `Data: ${dataLonga(agora)}.`,
    hoje.length ? `Já publicamos hoje (não repita o assunto): ${hoje.join(' | ')}` : '',
    dados ? `\nDados do terminal:\n${dados}` : '',
    `\nManchetes (horário de Brasília):\n${manchetesNumeradas(ms)}`,
  ].filter(Boolean).join('\n');
  let r = await escreverIA(env, pedido, INSTRUCOES_JORNAL, 60000);
  // 24/11/2026: o Gemini ficou sobrecarregado ("high demand") das 12h30 às 13h e demorou demais às 18h45; quando ele falha,
  // a matéria sai pela IA da Cloudflare (Llama 3.3 70B). Você aprova do mesmo jeito; o modelo fica anotado na matéria
  if (!r.ok && env.AI) r = await reservaCloudflare(env, pedido).catch((e) => ({ ok: false, erro: r.erro + ' · reserva: ' + e.message }));
  if (!r.ok) return { erro: r.erro || 'a IA não respondeu' };
  let m = lerMateria(r.texto, ms);
  if (!m) return { erro: 'a IA respondeu fora do formato' };
  // 01/12/2026 (Dante: duas matérias da Vale no mesmo dia): assunto do dia repetido não vira rascunho; vira aviso
  // sugerindo atualizar a matéria já publicada, com as manchetes novas
  if (tipo === 'politica') { m.secao = 'Política'; m.impacto = null; }
  if (tipo === 'tema' || tipo === 'politica') {
    const igual = m.repetido ? null : await materiaDoMesmoAssunto(env, m, agora);
    if (m.repetido || igual) {
      if (igual && avisar && deps.avisar) await deps.avisar(env, 'Jornal: novidades sobre um assunto já publicado', `${tipo === 'politica' ? 'A matéria de Política' : 'O Assunto do dia'} saiu sobre o mesmo tema de "${igual.titulo}" e não virou rascunho.\n\nManchetes novas:\n${m.fontes.map((f) => `- ${f.f}: ${f.t}`).join('\n')}\n\nSe quiser, acrescente na matéria em ${SITE}/admin#jornal (Editar).`).catch(() => {});
      // marca a rodada como feita (status 'repetida', fora do site e do admin) para não tentar de novo nem avisar duas vezes
      if (chave) await env.DB.prepare("INSERT OR IGNORE INTO jornal (slug, chave, tipo, secao, titulo, linha_fina, corpo, fontes, status, criado) VALUES (?, ?, ?, ?, ?, '', '[]', ?, 'repetida', ?)")
        .bind(chave + '-repetida', chave, tipo, m.secao || 'Mercados', m.titulo || 'sem assunto novo', JSON.stringify(m.fontes || []), agora).run().catch(() => {});
      return { erro: igual ? `mesmo assunto de "${igual.titulo}" (sugerida atualização)` : 'sem assunto novo hoje' };
    }
  }
  // 30/11/2026: a abertura de 30/11 saiu como "Ibovespa abre em baixa" às 8h15, antes de a B3 abrir. Agora isso volta para a IA
  // uma vez com o aviso; se insistir, a matéria não é gravada (melhor sem abertura que com um fato falso)
  if (tipo === 'abertura' && aberturaFalaDoPregao(m)) {
    const r2 = await escreverIA(env, pedido + '\n\nSua versão anterior disse que o Ibovespa abriu ou está operando hoje. Isso é falso: a B3 ainda não abriu. Reescreva.', INSTRUCOES_JORNAL, 60000);
    const m2 = r2.ok ? lerMateria(r2.texto, ms) : null;
    if (!m2 || aberturaFalaDoPregao(m2)) return { erro: 'a abertura falou do pregão de hoje antes de a B3 abrir' };
    m = m2; r = r2;
  }
  if (tipo === 'abertura') m.impacto = null;
  let slug = `${dia}-${slugify(m.titulo)}`;
  if (await env.DB.prepare('SELECT 1 FROM jornal WHERE slug = ?').bind(slug).first()) slug += '-' + String(agora).slice(-4);
  const ins = await env.DB.prepare(`INSERT OR IGNORE INTO jornal (slug, chave, tipo, secao, titulo, linha_fina, corpo, fontes, status, criado, modelo, dados, impacto, pontos)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'rascunho', ?, ?, ?, ?, ?)`)
    .bind(slug, chave, tipo, m.secao, m.titulo, m.linha_fina, JSON.stringify(m.paragrafos), JSON.stringify(m.fontes), agora, r.modelo || null, quadro ? JSON.stringify(quadro) : null, m.impacto ? JSON.stringify(m.impacto) : null, m.pontos ? JSON.stringify(m.pontos) : null).run();
  if (!ins.meta.changes) return { erro: 'já gerada', ja: true };
  if (avisar && deps.avisar) await deps.avisar(env, 'Jornal: matéria para aprovar', `${TIPOS[tipo]} · ${m.titulo}\n\nVeja, edite e aprove em ${SITE}/admin#jornal`).catch(() => {});
  return { ok: true, id: ins.meta.last_row_id, slug, titulo: m.titulo };
}

// mesmo assunto: outra matéria de hoje (não recusada) com 2+ links de fonte em comum ou a mesma empresa no título
export const EMPRESAS_JORNAL = ['Petrobras', 'Vale', 'Itaú', 'Bradesco', 'Banco do Brasil', 'Santander', 'BTG', 'Nubank', 'Embraer', 'Ambev', 'WEG', 'Magazine Luiza', 'Magalu', 'Raízen',
  'Cosan', 'Braskem', 'Gerdau', 'Usiminas', 'CSN', 'Suzano', 'Klabin', 'JBS', 'Marfrig', 'BRF', 'Eletrobras', 'Sabesp', 'Copel', 'Cemig', 'Localiza', 'Natura', 'Hapvida', 'Rede D\'Or',
  'Prio', 'Vibra', 'Ultrapar', 'Azul', 'Gol', 'TIM', 'Vivo', 'Americanas', 'Casas Bahia', 'Oncoclínicas', 'Banco Master', 'BRB', 'Caixa', 'Berkshire', 'Tesla', 'Nvidia', 'Apple', 'Microsoft', 'Alphabet', 'Amazon', 'Meta'];
export function mesmoAssunto(a, b) {
  const links = (x) => new Set((x.fontes || []).map((f) => f.link).filter(Boolean));
  const la = links(a), comuns = [...links(b)].filter((l) => la.has(l)).length;
  if (comuns >= 2) return true;
  const emp = (t) => EMPRESAS_JORNAL.filter((e) => new RegExp('(^|[^\\p{L}])' + e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}])', 'u').test(t));
  const ea = emp(a.titulo), eb = emp(b.titulo);
  return ea.some((e) => eb.includes(e));
}
async function materiaDoMesmoAssunto(env, m, agora) {
  const rs = (await env.DB.prepare("SELECT titulo, fontes FROM jornal WHERE criado >= ? AND status IN ('rascunho', 'publicada') AND tipo IN ('tema', 'politica')").bind(agora - 14 * 3600000).all()).results;
  for (const r of rs) { let f = []; try { f = JSON.parse(r.fontes || '[]'); } catch (e) {} if (mesmoAssunto(m, { titulo: r.titulo, fontes: f })) return r; }
  return null;
}

// cron de 15 minutos: horários do jornal (dias úteis)
export function slotDoJornal(quando, diaUtil) {
  if (!diaUtil) return null;
  const h = quando.getUTCHours(), m = quando.getUTCMinutes();
  if (h === 11 && m === 15) return 'abertura';
  if (h === 15 && m === 30) return 'tema';
  if (h === 18 && m === 30) return 'tema';
  if (h === 20 && m === 0) return 'politica'; // 23/12/2026: 17h em Brasília
  if (h === 21 && m === 45) return 'fechamento';
  return null;
}
// 23/11/2026: se a rodada do horário falhar (IA fora do formato, poucas manchetes, lentidão), tenta de novo nos
// quatro quartos de hora seguintes (até 1 hora depois; eram 30 minutos até 24/11) com a mesma chave; cada tentativa fica registrada (config jornal_rodadas) e aparece no /admin
export async function rodadaJornal(env, quando, diaUtil) {
  let tipo = null, inicio = null;
  for (const atras of [0, 15, 30, 45, 60]) {
    const q = new Date(+quando - atras * 60000);
    tipo = slotDoJornal(q, diaUtil);
    if (tipo) { inicio = q; break; }
  }
  if (!tipo || !(await ligado(env))) return null;
  const chave = `${diaBR(+inicio)}-${tipo}-${inicio.getUTCHours()}`;
  let r;
  try { r = await gerarMateria(env, tipo, { agora: +quando, chave }); } catch (e) { r = { erro: 'falha: ' + (e && e.message) }; }
  if (r.ja) return r;
  if (r.erro) console.log('jornal:', tipo, r.erro);
  await registrarRodada(env, { quando: +quando, tipo, ok: !!r.ok, erro: r.erro || null, titulo: r.titulo || null });
  return r;
}
async function registrarRodada(env, item) {
  try {
    const atual = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'jornal_rodadas'").first();
    let lista = []; try { lista = JSON.parse(atual?.valor || '[]'); } catch (e) {}
    lista = [item, ...lista].slice(0, 12);
    await env.DB.prepare("INSERT INTO config (chave, valor) VALUES ('jornal_rodadas', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(JSON.stringify(lista)).run();
  } catch (e) { console.error('jornal rodadas:', e.message); }
}
async function rodadas(env) {
  const r = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'jornal_rodadas'").first().catch(() => null);
  try { return JSON.parse(r?.valor || '[]'); } catch (e) { return []; }
}

/* ---------------- administrador: /api/admin/jornal ---------------- */
const linha = (r) => ({ id: r.id, slug: r.slug, tipo: r.tipo, tipoNome: TIPOS[r.tipo] || r.tipo, secao: r.secao, titulo: r.titulo, linha_fina: r.linha_fina,
  corpo: JSON.parse(r.corpo || '[]'), fontes: JSON.parse(r.fontes || '[]'), status: r.status, criado: r.criado, publicado: r.publicado, atualizado: r.atualizado || null, impacto: (() => { try { return r.impacto ? JSON.parse(r.impacto) : null; } catch (e) { return null; } })(), dados: (() => { try { return r.dados ? JSON.parse(r.dados) : null; } catch (e) { return null; } })(), foto: r.foto || null, foto_credito: r.foto_credito || null, pontos: (() => { try { const x = r.pontos ? JSON.parse(r.pontos) : null; return Array.isArray(x) && x.length ? x : null; } catch (e) { return null; } })(), graficos: (() => { try { const g = r.graficos ? JSON.parse(r.graficos) : []; return Array.isArray(g) ? g : []; } catch (e) { return []; } })() });
async function limparCache(slug) {
  if (typeof caches === 'undefined') return;
  const ps = ['/jornal', ...['Mercados', 'Economia', 'Juros', 'Empresas', 'Internacional', 'Commodities', 'Política'].map((f) => '/jornal?secao=' + encodeURIComponent(f)), '/jornal/rss.xml', '/jornal/hoje.json', '/jornal/sitemap-news.xml', '/sitemap.xml', '/dolar-hoje', '/ibovespa-hoje', '/selic-e-cdi-hoje', ...(slug ? ['/jornal/' + slug] : [])];
  await Promise.all(ps.map((p) => caches.default.delete(new Request(SITE + p)).catch(() => false)));
}
// 25/11/2026 (Dante): leituras do Jornal por matéria e por origem (Google, Terminal, Telegram...), somadas por dia.
// Só o endereço da matéria e o nome do site de origem; nada da pessoa.
let leiturasProntas = false;
export function contarLeitura(env, ctx, p, origem) {
  const slug = p === '/jornal' || p === '/jornal/' ? '(capa)' : p.slice('/jornal/'.length).replace(/\/$/, '');
  if (slug !== '(capa)' && !/^[a-z0-9-]{1,140}$/.test(slug)) return;
  const dia = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const run = async () => {
    if (!leiturasProntas) { await env.DB.prepare('CREATE TABLE IF NOT EXISTS jornal_leituras (dia TEXT NOT NULL, slug TEXT NOT NULL, origem TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, slug, origem))').run(); leiturasProntas = true; }
    await env.DB.prepare('INSERT INTO jornal_leituras (dia, slug, origem, n) VALUES (?, ?, ?, 1) ON CONFLICT(dia, slug, origem) DO UPDATE SET n = n + 1').bind(dia, slug, String(origem).slice(0, 60)).run();
  };
  ctx.waitUntil(run().catch(() => {}));
}
async function leiturasJornal(env) {
  try {
    const desde = new Date(Date.now() - 3 * 3600e3 - 6 * 86400e3).toISOString().slice(0, 10);
    const rs = (await env.DB.prepare('SELECT l.slug, l.origem, SUM(l.n) n, j.titulo, j.tipo FROM jornal_leituras l LEFT JOIN jornal j ON j.slug = l.slug WHERE l.dia >= ? GROUP BY l.slug, l.origem').bind(desde).all()).results;
    const dias = (await env.DB.prepare('SELECT dia, SUM(n) n FROM jornal_leituras WHERE dia >= ? GROUP BY dia ORDER BY dia').bind(desde).all()).results;
    const por = new Map(), origens = {};
    for (const r of rs) {
      const m = por.get(r.slug) || { slug: r.slug, titulo: r.slug === '(capa)' ? 'Capa do Jornal' : r.titulo || r.slug, tipo: TIPOS[r.tipo] || '', total: 0, origens: {} };
      m.total += r.n; m.origens[r.origem] = (m.origens[r.origem] || 0) + r.n; por.set(r.slug, m);
      origens[r.origem] = (origens[r.origem] || 0) + r.n;
    }
    return { desde, materias: [...por.values()].sort((a, b) => b.total - a.total).slice(0, 15), origens, dias };
  } catch (e) { return { desde: null, materias: [], origens: {}, dias: [] }; }
}
export async function apiAdminJornal(req, env, json) {
  await tabela(env);
  const u = new URL(req.url);
  if (req.method === 'GET') {
    const previa = Number(u.searchParams.get('previa'));
    if (previa) {
      const r = await env.DB.prepare('SELECT * FROM jornal WHERE id = ?').bind(previa).first();
      if (!r) return new Response('Matéria não encontrada.', { status: 404 });
      return html(paginaMateria(linha(r), r.status !== 'publicada'), 200, true);
    }
    const lista = (await env.DB.prepare(`SELECT * FROM jornal WHERE status IN ('rascunho', 'publicada') OR (criado > ? AND status != 'repetida') ORDER BY CASE status WHEN 'rascunho' THEN 0 ELSE 1 END, COALESCE(publicado, criado) DESC LIMIT 60`)
      .bind(Date.now() - 3 * 86400000).all()).results.map(linha);
    const pub = await env.DB.prepare("SELECT COUNT(*) n FROM jornal WHERE status = 'publicada'").first();
    return json({ ligado: await ligado(env), publicadas: pub.n, materias: lista, tipos: TIPOS, secoes: SECOES, rodadas: await rodadas(env), leituras: await leiturasJornal(env) });
  }
  const b = await req.json().catch(() => ({}));
  if (b.acao === 'ligar') {
    await env.DB.prepare("INSERT INTO config (chave, valor) VALUES ('jornal_ligado', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(b.ligado ? '1' : '0').run();
    return json({ ok: true, ligado: !!b.ligado });
  }
  if (b.acao === 'gerar') {
    const r = await gerarMateria(env, b.tipo, { avisar: false });
    return r.ok ? json(r) : json({ erro: 'Não deu para gerar: ' + r.erro + '.' }, 400);
  }
  const id = Number(b.id);
  const r = id ? await env.DB.prepare('SELECT * FROM jornal WHERE id = ?').bind(id).first() : null;
  if (!r) return json({ erro: 'Matéria não encontrada.' }, 404);
  if (b.acao === 'editar') {
    const titulo = String(b.titulo || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const linhaFina = String(b.linha_fina || '').replace(/\s+/g, ' ').trim().slice(0, 260);
    const pars = String(b.corpo || '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 24);
    const secao = SECOES.includes(b.secao) ? b.secao : r.secao;
    if (titulo.length < 10 || !pars.length) return json({ erro: 'Título e texto não podem ficar vazios.' }, 400);
    await env.DB.prepare("UPDATE jornal SET titulo = ?, linha_fina = ?, corpo = ?, secao = ?, atualizado = CASE WHEN status = 'publicada' THEN ? ELSE atualizado END WHERE id = ?").bind(titulo, linhaFina, JSON.stringify(pars), secao, Date.now(), id).run();
    if (r.status === 'publicada') await limparCache(r.slug);
    return json({ ok: true });
  }
  if (b.acao === 'aprovar') {
    if (r.status === 'publicada') return json({ ok: true });
    await env.DB.prepare("UPDATE jornal SET status = 'publicada', publicado = ? WHERE id = ?").bind(Date.now(), id).run();
    await limparCache(r.slug);
    return json({ ok: true, link: SITE + '/jornal/' + r.slug });
  }
  if (b.acao === 'recusar') { await env.DB.prepare("UPDATE jornal SET status = 'recusada' WHERE id = ? AND status = 'rascunho'").bind(id).run(); return json({ ok: true }); }
  if (b.acao === 'despublicar') {
    await env.DB.prepare("UPDATE jornal SET status = 'recusada' WHERE id = ?").bind(id).run();
    await limparCache(r.slug);
    return json({ ok: true });
  }
  return json({ erro: 'Ação desconhecida.' }, 400);
}

/* ---------------- páginas públicas ---------------- */
const html = (corpo, status = 200, privado = false) => new Response(corpo, { status, headers: {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': privado ? 'private, no-store' : 'public, max-age=600',
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY' } });

const CSS = `
:root{--papel:#fbfaf7;--tinta:#111;--cinza:#5d5d5d;--fio:#d9d5cc;--fio2:#111;--acento:#8a5a00;--caixa:#f2efe7}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--papel);color:var(--tinta);font:17px/1.55 Georgia,'Times New Roman',serif}
a{color:inherit;text-decoration:none}a:hover{text-decoration:underline}
.sans{font-family:Inter,system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}
.topo{max-width:1180px;margin:0 auto;padding:10px 16px 0;display:flex;justify-content:space-between;gap:12px;font-size:12px;color:var(--cinza)}
.topo a.bt{background:var(--tinta);color:#fff;padding:6px 12px;border-radius:3px;font-weight:600}
.cab{max-width:1180px;margin:0 auto;padding:6px 16px 0;text-align:center}
.cab .nome{font:700 clamp(34px,7vw,66px)/1.05 'Playfair Display',Georgia,serif;letter-spacing:-.5px;margin:6px 0 4px}
.cab .lema{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--cinza)}
.faixa{max-width:1180px;margin:10px auto 0;padding:7px 16px;border-top:3px double var(--fio2);border-bottom:1px solid var(--fio2);display:flex;justify-content:space-between;gap:16px;font-size:12.5px;flex-wrap:wrap}
.faixa .cot{display:flex;gap:16px;flex-wrap:wrap}.faixa b{font-weight:700}.faixa .cot{font-variant-numeric:tabular-nums}.up{color:#0a7a3d}.dn{color:#b4231b}
main{max-width:1180px;margin:0 auto;padding:18px 16px 40px}
.kick{font:700 11.5px/1.2 Inter,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--acento);margin:0 0 6px}
.capa{display:grid;grid-template-columns:2fr 1fr;gap:28px;border-bottom:1px solid var(--fio);padding-bottom:22px}
.capa h2{font:700 clamp(26px,3.4vw,40px)/1.12 'Playfair Display',Georgia,serif;margin:0 0 10px}
.capa .lf{font-size:19px;color:#333;margin:0 0 10px}
.capa .lead p{margin:0 0 10px}
.lado{border-left:1px solid var(--fio);padding-left:22px}
.lado h3{font:700 12px Inter,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;margin:0 0 10px;border-bottom:2px solid var(--tinta);padding-bottom:6px}
.lado li{list-style:none;padding:10px 0;border-bottom:1px solid var(--fio)}.lado ul{margin:0;padding:0}
.lado li a{font:700 17px/1.25 Georgia,serif}.hora{display:block;font:12px Inter,system-ui,sans-serif;color:var(--cinza);margin-top:4px}
.grade{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:22px}
.grade article{border-top:1px solid var(--tinta);padding-top:10px;position:relative}.grade h3 a::after{content:'';position:absolute;inset:0}.grade article:hover h3 a{text-decoration:underline}
.ler{display:inline-block;margin:10px 0 2px;font:700 14px Inter,system-ui,sans-serif;color:var(--tinta);border-bottom:2px solid var(--tinta);padding-bottom:1px}.ler:hover{text-decoration:none;opacity:.75}
.grade h3{font:700 21px/1.22 'Playfair Display',Georgia,serif;margin:0 0 6px}.grade p{margin:0;color:#333;font-size:15.5px}
.vazio{text-align:center;color:var(--cinza);padding:40px 0}
.est::before{content:'';display:inline-block;width:7px;height:7px;border-radius:50%;background:#c58a00;margin:0 5px 1px 0}.est.on::before{background:#0a7a3d}
.imp{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 12px;font-size:12px}.imp span{font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--cinza);font-size:10.5px}
.imp b{border:1px solid currentColor;border-radius:4px;padding:2px 7px;font-weight:700;font-variant-numeric:tabular-nums}
.grade .imp{margin:10px 0 0;position:relative;z-index:1}
.termo{background:var(--tinta);color:#f3efe6;border-radius:8px;padding:16px;margin:0 0 20px}
.termo .tk{font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#d9b15a;margin:0}.termo h3{font:700 19px/1.2 'Playfair Display',Georgia,serif;letter-spacing:0;text-transform:none;border:0;margin:2px 0 0;padding:0;color:#fff}
.termo .td{font-size:12px;color:#b9b3a6;margin:2px 0 10px}.termo .tn b{font:700 34px/1 Inter,system-ui,sans-serif}.termo .tn span{font-size:13px;color:#d8d2c4;margin-left:6px}
.termo .tb{height:8px;border-radius:99px;background:linear-gradient(90deg,#b4231b,#c58a00 50%,#0a7a3d);margin:10px 0 12px;position:relative}.termo .tb i{position:absolute;left:0;top:-3px;bottom:-3px;border-right:3px solid #fff;border-radius:2px}
.termo ul{margin:0 0 12px;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:6px}.termo li{list-style:none;border:1px solid #3a3a3a;border-radius:6px;padding:6px 8px;font-size:11.5px;color:#b9b3a6;display:flex;justify-content:space-between;gap:6px}
.termo li b{color:#f3efe6}.termo li b.up{color:#4cc38a}.termo li b.dn{color:#ff7a70}.termo a{display:block;text-align:center;background:#d9b15a;border:1px solid #d9b15a;color:#141414;border-radius:6px;padding:10px 8px;font-weight:700;font-size:13.5px;text-decoration:none}.termo a:hover{background:#e8c470}
.pregao .tag{display:inline-block;font:700 10px Inter,system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;background:var(--tinta);color:#fff;border-radius:3px;padding:2px 6px;margin:0 0 5px}.pregao li a{display:block}
.lado h3+ul+h3,.lado .termo+h3{margin-top:6px}.lado ul+h3{margin-top:18px}
.editorias{max-width:1180px;margin:0 auto 18px;display:flex;gap:0;border-bottom:1px solid var(--fio);font-size:13px;font-weight:600;overflow-x:auto}
.editorias a{padding:9px 16px;color:var(--cinza);text-decoration:none;border-right:1px solid var(--fio);white-space:nowrap}.editorias a:first-child{padding-left:0}.editorias a.on{color:var(--tinta)}.editorias a:hover{color:var(--acento)}
.capa.nova .lf{margin-bottom:8px}.pregao-graf{margin:14px 0 6px;border-top:1px solid var(--fio);border-bottom:1px solid var(--fio);padding:10px 0}
.pregao-graf figcaption{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;font-size:13px;margin-bottom:6px}.pregao-graf figcaption small{color:var(--cinza);margin-left:auto}
.pregao-graf svg{width:100%;height:220px;display:block}.pregao-graf .eixo{display:flex;justify-content:space-between;font-size:11px;color:var(--cinza);margin-top:4px;font-variant-numeric:tabular-nums}
.pontos{background:var(--caixa);border-left:3px solid var(--acento);padding:12px 16px 10px;margin:14px 0 10px}.pontos .pk{margin:0 0 6px;font:700 11px Inter,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--acento)}
.pontos ol{margin:0;padding-left:20px;font-size:15px;line-height:1.5}.pontos li{margin:0 0 6px}
.secund{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:20px;padding-top:16px;border-top:1px solid var(--fio)}.secund article+article{border-left:1px solid var(--fio);padding-left:18px}
.secund h3{font:700 17px/1.25 Georgia,serif;margin:4px 0 6px}.secund p{font-size:14px;color:#444;margin:0 0 6px}
@media (max-width:860px){.secund{grid-template-columns:1fr}.secund article+article{border-left:0;padding-left:0;border-top:1px solid var(--fio);padding-top:12px}}
.lado .agenda li{display:grid;grid-template-columns:52px 1fr;gap:8px;padding:7px 0;font:13px/1.35 Inter,system-ui,sans-serif}.lado .agenda b{font-variant-numeric:tabular-nums}
section.cta.cta-capa{display:flex;justify-content:space-between;align-items:center;gap:18px;flex-wrap:wrap;margin:22px 0 4px;background:var(--tinta);color:#e9e4d8;border:0;border-radius:8px}
section.cta-capa b{color:#fff}section.cta-capa div:first-child{max-width:640px}section.cta.cta-capa a{background:#d9b15a;color:var(--tinta);margin:0}section.cta-capa span{display:block;font-size:12px;color:#b9b3a6;margin-top:6px;text-align:center}
.filtros{display:flex;gap:8px;flex-wrap:wrap;margin:26px 0 0}.filtros a{border:1px solid var(--fio);background:#fff;border-radius:999px;padding:6px 13px;font-size:13px;font-weight:600}.filtros a.on{background:var(--tinta);color:#fff;border-color:var(--tinta)}.filtros a:hover{text-decoration:none;border-color:var(--tinta)}
.canal{display:flex;justify-content:space-between;align-items:center;gap:18px;flex-wrap:wrap;border:1px solid var(--fio);background:#fff;border-radius:8px;padding:18px;margin:28px 0 0;font-size:15px;line-height:1.5}
.canal b{display:block;font:700 20px/1.3 'Playfair Display',Georgia,serif;margin:4px 0}.canal a{background:#229ED9;color:#fff;border-radius:6px;padding:11px 16px;font-weight:700}
.mat{max-width:720px;margin:0 auto}
.mat h1{font:700 clamp(28px,4.4vw,44px)/1.12 'Playfair Display',Georgia,serif;margin:4px 0 12px}
.mat .lf{font-size:20px;line-height:1.45;color:#333;margin:0 0 16px}
.mat .corpo h2{font:700 21px/1.3 Georgia,serif;margin:26px 0 10px}
.lista{margin:0 0 18px;padding-left:20px;font-size:17px;line-height:1.55}
.lista li{margin:0 0 6px}
.foto{display:block;width:100%;height:auto;aspect-ratio:1200/630;object-fit:cover;border-radius:6px;margin:0 0 16px;background:#e9e6df}
.assin{font:13px/1.5 Inter,system-ui,sans-serif;color:var(--cinza);border-top:1px solid var(--fio);border-bottom:1px solid var(--fio);padding:10px 0;margin:0 0 22px}
.assin b{color:var(--tinta)}
.mat .corpo p{font-size:19px;line-height:1.7;margin:0 0 18px}
.mat .corpo p:first-child::first-letter{font:700 3.3em/.8 'Playfair Display',Georgia,serif;float:left;margin:6px 8px 0 0}
.convite{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:22px 0;padding:12px 14px;background:var(--caixa);border-left:3px solid var(--acento);font-size:14.5px;line-height:1.4}
.convite a{flex-shrink:0;background:var(--tinta);color:#fff;padding:8px 14px;border-radius:3px;font-weight:700;text-decoration:none}
.credito{font-size:12px;color:var(--cinza);margin:-10px 0 14px;text-align:right}
.graf{margin:26px 0;padding:16px 0 12px;border-top:2px solid var(--tinta);border-bottom:1px solid var(--fio)}
.graf h3{font:700 17px/1.3 Inter,system-ui,sans-serif;margin:0 0 2px}.mat .corpo .graf .gsub{line-height:1.4;font-size:13px;color:var(--cinza);margin:0 0 12px}
.gbar{margin:0;padding:0}.gbar li{list-style:none;display:grid;grid-template-columns:minmax(96px,34%) 1fr 58px;align-items:center;gap:10px;padding:5px 0;font-size:14px}
.gbar .gr{line-height:1.25}.gbar .gb{height:16px;background:var(--caixa);border-radius:2px;overflow:hidden}.gbar .gb i{display:block;height:100%;background:#9a9384}
.gbar li.on .gb i{background:var(--acento)}.gbar b{text-align:right;font-variant-numeric:tabular-nums}.gbar li.on b,.gbar li.on .gr{font-weight:700}
.gnums{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.gnums div{background:var(--caixa);border:1px solid var(--fio);border-radius:6px;padding:12px}
.gnums b{display:block;font:700 28px/1.1 Inter,system-ui,sans-serif;color:var(--acento);font-variant-numeric:tabular-nums}.gnums span{display:block;font-weight:600;font-size:14px;margin-top:4px}.gnums small{display:block;color:var(--cinza);font-size:12.5px;margin-top:2px}
.graf figcaption{font-size:12.5px;color:var(--cinza);margin-top:10px}
.corpo a.int{text-decoration:underline;text-decoration-color:var(--fio);text-underline-offset:3px}
.quadro{border-top:2px solid var(--tinta);margin:26px 0;font:14px/1.45 Inter,system-ui,sans-serif}
.quadro h2,.leia h2{font-size:12px;letter-spacing:.12em;text-transform:uppercase;margin:10px 0 8px}
.quadro table{width:100%;border-collapse:collapse}.quadro th,.quadro td{padding:6px 4px;border-bottom:1px solid var(--fio);text-align:right;font-variant-numeric:tabular-nums}
.pan{border:1px solid var(--fio);border-top:3px solid var(--tinta);border-radius:6px;margin:18px 0 22px;padding:12px 14px;font:14px/1.45 Inter,system-ui,sans-serif}
.pan h2{font-size:12px;letter-spacing:.12em;text-transform:uppercase;margin:0 0 10px}.pan h3{font-size:12px;margin:0 0 4px;color:var(--cinza);text-transform:uppercase;letter-spacing:.06em}
.pgs{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px 18px}.pan table{width:100%;border-collapse:collapse}
.pan th,.pan td{padding:4px 2px;border-bottom:1px solid var(--fio);text-align:right;font-variant-numeric:tabular-nums}.pan th{text-align:left;font-weight:500}
.pag{margin-top:12px}.pag ul{margin:0;padding-left:18px}.pag li{margin:3px 0}.pag span{color:var(--cinza)}.pan .qn{color:var(--cinza);font-size:12.5px;margin:10px 0 0}.pan .qn a{text-decoration:underline}
.quadro th{text-align:left;font-weight:600}.quadro .qa{margin:10px 0 0}.quadro .qn{color:var(--cinza);font-size:12.5px;margin:10px 0 0}.quadro .qn a{text-decoration:underline}
.leia{border-top:2px solid var(--tinta);margin:26px 0;font:15px/1.4 Inter,system-ui,sans-serif}.leia ul{margin:0;padding:0}.leia li{list-style:none;padding:8px 0;border-bottom:1px solid var(--fio)}.leia li a{font:700 17px/1.3 Georgia,serif}
.fontes{font:14px/1.5 Inter,system-ui,sans-serif;border-top:2px solid var(--tinta);padding-top:12px;margin-top:26px}
.fontes h2{font-size:12px;letter-spacing:.12em;text-transform:uppercase;margin:0 0 8px}
.fontes li{margin:0 0 6px}.fontes a{text-decoration:underline;text-underline-offset:2px}
.part{font:13.5px/1.5 Inter,system-ui,sans-serif;display:flex;gap:8px;flex-wrap:wrap;margin:22px 0}
.part a{border:1px solid var(--fio);background:#fff;border-radius:999px;padding:7px 14px;font-weight:600}
.cta{background:var(--caixa);border:1px solid var(--fio);padding:18px;margin:26px 0;font:15px/1.5 Inter,system-ui,sans-serif}
.cta b{display:block;font:700 19px/1.3 'Playfair Display',Georgia,serif;margin-bottom:6px}
.cta a{display:inline-block;margin-top:10px;background:var(--tinta);color:#fff;padding:10px 16px;border-radius:3px;font-weight:700}
.aviso{font:12.5px/1.5 Inter,system-ui,sans-serif;color:var(--cinza)}
.previa{background:#fff3cd;border:1px solid #e0c36a;color:#5c4400;font:600 14px Inter,system-ui,sans-serif;padding:10px 14px;margin:0 0 18px}
footer{max-width:1180px;margin:0 auto;padding:18px 16px 30px;border-top:3px double var(--fio2);font:12.5px/1.6 Inter,system-ui,sans-serif;color:var(--cinza);display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
@media (max-width:860px){.capa{grid-template-columns:1fr}.lado{border-left:0;padding-left:0}.grade{grid-template-columns:1fr 1fr}}
@media (max-width:560px){.grade{grid-template-columns:1fr}.topo .lema-topo{display:none}.mat .corpo p{font-size:18px}}
`;

function moldura({ titulo, descricao, canonico, ld, corpo, faixa = '', tipoOg = 'website', imagem = '', ultima = null, robots = 'index,follow,max-image-preview:large' }) {
  const agora = Date.now();
  const estado = `${esc(estadoMercado(agora))}${ultima ? `<span class="lema-topo"> · última matéria ${esc(dataCurta(ultima))}</span>` : ''}`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)}</title><meta name="description" content="${esc(descricao)}"><link rel="canonical" href="${canonico}">
<meta property="og:type" content="${tipoOg}"><meta property="og:site_name" content="Mercado Macro"><meta property="og:title" content="${esc(titulo)}"><meta property="og:description" content="${esc(descricao)}">
<meta property="og:url" content="${canonico}"><meta property="og:image" content="${imagem || SITE + '/previa-link-mercado-macro.png?v=3'}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:locale" content="pt_BR"><meta name="twitter:card" content="summary_large_image"><meta name="robots" content="${robots}">
<link rel="alternate" type="application/rss+xml" title="Jornal Mercado Macro" href="${SITE}/jornal/rss.xml">
<link rel="icon" href="/favicon.ico"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Inter:wght@400;600;700&display=swap">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}
<style>${CSS}h1.nome{margin:0;font-weight:inherit}</style></head><body>
<div class="topo sans"><span><span class="lema-topo">${esc(dataLonga(agora))} · </span><span class="est${estadoMercado(agora) === 'Mercado aberto' ? ' on' : ''}">${estado}</span> · <a href="/jornal">Últimas</a> · <a href="/fechamento-do-mercado">Fechamento</a> · <a href="/indicadores-hoje">Indicadores</a></span><a class="bt" href="/?origem=jornal">Abrir o terminal</a></div>
<header class="cab"><${/<h1[\s>]/.test(corpo) ? 'div' : 'h1'} class="nome"><a href="/jornal">Jornal Mercado Macro</a></${/<h1[\s>]/.test(corpo) ? 'div' : 'h1'}><div class="lema">Economia e mercados, todo dia útil</div></header>
${faixa}
<main>${corpo}</main>
<footer><span>© Mercado Macro · Conteúdo informativo, não é recomendação de investimento.</span><span><a href="/jornal/sobre">Quem somos e política editorial</a> · <a href="/jornal/rss.xml">RSS</a> · <a href="/privacidade">Privacidade</a> · <a href="/termos">Termos</a></span></footer>
<script src="/jornal-leitura.js?v=1" defer></script>
<script src="/vitrine/topo.js?v=2" data-tema="claro" defer></script>
</body></html>`;
}

// faixa de cotações do último fechamento guardado (tabela fechamentos, src/fechamento-publico.js)
async function faixaCotacoes(env) {
  try {
    const r = await env.DB.prepare('SELECT dia, dados FROM fechamentos ORDER BY dia DESC LIMIT 1').first();
    if (!r) return '';
    const d = JSON.parse(r.dados), c = d.cards || {};
    const item = (k, cas) => { const x = c[k]; if (!x || x.v == null) return ''; const ch = x.ch; return `<span>${esc(x.nome)} <b>${Number(x.v).toLocaleString('pt-BR', { minimumFractionDigits: cas, maximumFractionDigits: cas })}</b>${ch != null && isFinite(ch) ? ` <span class="${ch >= 0 ? 'up' : 'dn'}">${ch > 0 ? '▲' : ch < 0 ? '▼' : ''} ${ch > 0 ? '+' : ''}${ch.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%</span>` : ''}</span>`; };
    const cot = [item('ibov', 0), item('dolar', 3), item('sp', 0), item('nasdaq', 0), item('brent', 2), item('btc', 0)].filter(Boolean).join('');
    if (!cot) return '';
    return `<div class="faixa sans"><span class="cot">${cot}</span><span>Fechamento de ${r.dia.slice(8, 10)}/${r.dia.slice(5, 7)} · <a href="/fechamento-do-mercado/${r.dia}">ver</a></span></div>`;
  } catch (e) { return ''; }
}

// 23/11/2026: links para as páginas grátis do site, na primeira vez que o assunto aparece (no máximo 3 por matéria)
const LINKS_INTERNOS = [
  [/\b(d[óo]lar)\b/i, '/indicadores-hoje'],
  [/\b(Ibovespa)\b/, '/fechamento-do-mercado'],
  [/\b(Selic|CDI)\b/, '/selic-e-cdi-hoje'], // 18/12/2026 (Search Console): a página da Selic estava na 2ª página do Google
  [/\b(renda fixa|Tesouro Direto|CDBs?)\b/i, '/calculadora-renda-fixa'],
  [/\b(balan[çc]a comercial)\b/i, '/balanca-comercial'],
  [/\b(juros compostos)\b/i, '/calculadora-juros-compostos'],
];
export function corpoComLinks(pars, graficos = [], secaoConvite = '') {
  const usados = new Set();
  return pars.map((p) => {
    // 29/11/2026: "[[grafico:N]]" sozinho no parágrafo vira o gráfico N da matéria (sem o gráfico, some)
    if (String(p).trim() === '[[convite]]') return conviteMeio(secaoConvite);
    const g = /^\[\[grafico:(\d+)\]\]$/.exec(String(p).trim());
    if (g) return graficoHtml(graficos[+g[1]]);
    // 27/11/2026: "## Título" vira subtítulo e um bloco de linhas começando com "- " vira lista (ex.: agenda da semana)
    if (/^##\s+/.test(p)) return `<h2>${esc(p.replace(/^##\s+/, ''))}</h2>`;
    const linhas = String(p).split('\n').map((l) => l.trim()).filter(Boolean);
    if (linhas.length > 1 && linhas.every((l) => /^[-•]\s+/.test(l))) {
      return `<ul class="lista">${linhas.map((l) => { const t = esc(l.replace(/^[-•]\s+/, '')); const i = t.indexOf(': '); return `<li>${i > 0 && i < 40 ? `<b>${t.slice(0, i)}</b>${t.slice(i)}` : t}</li>`; }).join('')}</ul>`;
    }
    let h = esc(p);
    for (const [re, url] of LINKS_INTERNOS) {
      if (usados.has(url) || usados.size >= 3) continue;
      if (re.test(h)) { h = h.replace(re, `<a class="int" href="${url}">$1</a>`); usados.add(url); }
    }
    return `<p>${h}</p>`;
  }).join('');
}
/* 29/11/2026: gráficos simples, só HTML e CSS (sem script, sem biblioteca), legíveis no celular e no compartilhamento.
   barras: {tipo:'barras', titulo, sub, unidade, casas, itens:[{rotulo, v, destaque}], fonte, nota}
   numeros: {tipo:'numeros', titulo, itens:[{rotulo, valor, detalhe}], fonte} */
export function graficoHtml(g) {
  if (!g || !Array.isArray(g.itens) || !g.itens.length) return '';
  const rodape = (g.nota || g.fonte) ? `<figcaption>${g.nota ? esc(g.nota) + ' ' : ''}${g.fonte ? `Fonte: ${esc(g.fonte)}.` : ''}</figcaption>` : '';
  const cab = `${g.titulo ? `<h3>${esc(g.titulo)}</h3>` : ''}${g.sub ? `<p class="gsub">${esc(g.sub)}</p>` : ''}`;
  if (g.tipo === 'numeros') {
    return `<figure class="graf sans">${cab}<div class="gnums">${g.itens.map((i) => `<div><b>${esc(i.valor)}</b><span>${esc(i.rotulo)}</span>${i.detalhe ? `<small>${esc(i.detalhe)}</small>` : ''}</div>`).join('')}</div>${rodape}</figure>`;
  }
  const vs = g.itens.map((i) => Number(i.v)).filter((v) => isFinite(v));
  if (!vs.length) return '';
  const max = Math.max(...vs.map(Math.abs)) || 1, un = g.unidade || '', cas = g.casas ?? 0;
  const linhas = g.itens.filter((i) => isFinite(Number(i.v))).map((i) => {
    const v = Number(i.v), w = Math.max(1.5, (Math.abs(v) / max) * 100);
    return `<li${i.destaque ? ' class="on"' : ''}><span class="gr">${esc(i.rotulo)}</span><span class="gb"><i style="width:${w.toFixed(1)}%"></i></span><b>${num(v, cas)}${esc(un)}</b></li>`;
  }).join('');
  return `<figure class="graf sans" role="img" aria-label="${esc(g.titulo || 'Gráfico')}: ${esc(g.itens.map((i) => `${i.rotulo} ${num(Number(i.v), cas)}${un}`).join('; '))}">${cab}<ul class="gbar" aria-hidden="true">${linhas}</ul>${rodape}</figure>`;
}
/* 06/12/2026 (auditoria): convite curto para o terminal depois do 2º parágrafo de texto (o do fim quase ninguém via no celular).
   O link leva origem=jornal-meio, para o /admin separar os cadastros que vieram dele. */
const CONVITES = {
  Mercados: 'Ibovespa, dólar e bolsas do mundo ao vivo', Câmbio: 'Dólar, euro e moedas emergentes ao vivo', Juros: 'Curva de juros, Selic e Focus atualizados',
  Economia: 'Agenda econômica, Focus e indicadores atualizados', Internacional: 'Bolsas do mundo, Treasuries e notícias traduzidas na hora',
  Cripto: 'Bitcoin e as principais criptomoedas ao vivo', Commodities: 'Petróleo, minério, ouro e grãos ao vivo', Empresas: 'Cotações e notícias das empresas na hora',
  Política: 'Notícias de Brasília e do mercado na hora',
};
export function conviteMeio(secao) {
  const t = CONVITES[secao] || CONVITES.Mercados;
  return `<aside class="convite sans"><span><b>${esc(t)}</b> no terminal Mercado Macro. Planos a partir de R$ 9,90 por mês.</span><a href="/entrar?origem=jornal-meio">Conhecer os planos</a></aside>`;
}
export function comConvite(pars) {
  const out = [], lista = Array.isArray(pars) ? pars : [];
  const texto = (p) => !/^(##\s|\[\[)/.test(String(p).trim()) && !/^[-•]\s/.test(String(p).trim());
  if (lista.filter(texto).length < 4) return lista;
  let n = 0, feito = false;
  for (const p of lista) { out.push(p); if (!feito && texto(p) && ++n === 2) { out.push('[[convite]]'); feito = true; } }
  return out;
}
const num = (v, c) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
const varp = (ch) => (ch == null ? '' : `<span class="${ch >= 0 ? 'up' : 'dn'}">${ch > 0 ? '+' : ''}${num(ch, 2)}%</span>`);
const GRUPOS_PAN = [['Brasil', ['ibov', 'ewz', 'dolar']], ['Estados Unidos', ['spf', 'nqf', 'dowf', 'tnx', 'dxy']], ['Europa', ['stoxx', 'dax', 'ftse']],
  ['Ásia', ['nikkei', 'hsi', 'xangai']], ['Commodities e cripto', ['brent', 'ouro', 'btc']]];
const DOM = (d) => (d ? `${Number(d.slice(8, 10))}/${d.slice(5, 7)}` : '');
// 30/11/2026: panorama da abertura, no topo da matéria: os mercados por região e a agenda de hoje
export function panoramaHtml(q) {
  if (!q || !q.abertura || !Array.isArray(q.itens)) return '';
  const por = Object.fromEntries(q.itens.map((i) => [i.k, i]));
  const linha = (i) => `<tr><th scope="row">${esc(i.k === 'ibov' || i.k === 'dolar' ? `${i.nome}${i.dia ? ` (fech. ${DOM(i.dia)})` : ''}` : i.nome)}</th><td>${num(i.v, i.cas ?? 2)}</td><td>${varp(i.ch)}</td></tr>`;
  const grupos = GRUPOS_PAN.map(([g, ks]) => { const l = ks.map((k) => por[k]).filter(Boolean); return l.length ? `<div class="pgr"><h3>${esc(g)}</h3><table><tbody>${l.map(linha).join('')}</tbody></table></div>` : ''; }).join('');
  const ag = Array.isArray(q.agenda) ? q.agenda : [];
  return `<section class="pan sans"><h2>${esc(q.rotulo || 'Panorama antes da abertura')}</h2><div class="pgs">${grupos}</div>
<div class="pag"><h3>Agenda de hoje</h3>${ag.length ? `<ul>${ag.map((a) => `<li><b>${esc(a.hora)}</b> ${esc(a.pais)}: ${esc(a.titulo)}${a.proj ? ` <span>(projeção ${esc(a.proj)})</span>` : ''}</li>`).join('')}</ul>` : '<p>Sem eventos de alto impacto no Brasil e nos EUA.</p>'}</div>
<p class="qn">A B3 abre às 10h; Ibovespa e dólar são do último fechamento. Futuros e bolsas lá fora no momento da matéria, com variação contra o fechamento anterior. <a href="/indicadores-hoje">Ver indicadores de agora</a></p></section>`;
}
export function quadroHtml(q) {
  if (!q || !Array.isArray(q.itens) || !q.itens.length) return '';
  const acoes = (t, l) => (l && l.length ? `<p class="qa"><b>${t}:</b> ${l.map((a) => `${esc(a.t)} ${varp(a.ch)}`).join(' · ')}</p>` : '');
  return `<section class="quadro sans"><h2>${esc(q.rotulo || 'Números do terminal')}</h2><table><tbody>${q.itens.map((i) => `<tr><th scope="row">${esc(i.nome)}</th><td>${num(i.v, i.cas ?? 2)}</td><td>${varp(i.ch)}</td></tr>`).join('')}</tbody></table>${acoes('Maiores altas do Ibovespa', q.altas)}${acoes('Maiores baixas do Ibovespa', q.baixas)}<p class="qn">Dados do terminal Mercado Macro no momento da matéria. <a href="/indicadores-hoje">Ver indicadores de agora</a></p></section>`;
}

// imagem de compartilhamento por assunto, 1200x630 (27/11/2026, SEO): mesma regra de site/jornal-faixa.js, primeira opção
const IMG_ASSUNTO = [
  [/petr[óo]leo|brent|opep|combust[íi]vel|petrobras/i, 'petroleo'],
  [/bitcoin|cripto|ethereum/i, 'cripto'],
  [/\bouro\b|gold/i, 'ouro'],
  [/data ?cent(er|ro)|nuvem|\bcloud\b/i, 'datacenter'],
  [/nvidia|intelig[êe]ncia artificial|\bias?\b|chip|semicondutor|big techs?|tecnologia/i, 'chip'],
  [/embraer|avi[ãa]o|aeronave|a[ée]rea/i, 'aviao'],
  [/\bfed\b|powell|fomc|treasur/i, 'fed'],
  [/china|chin[êe]s|chinesa|pequim|xangai|yuan|[áa]sia/i, 'china'],
  [/agro|safra|soja|milho|gr[ãa]os|caf[ée]|conab|colheita|lavoura/i, 'agro'],
  [/porto|export|import|balan[çc]a comercial|com[ée]rcio exterior|frete|min[ée]rio/i, 'porto'],
  [/ind[úu]stria|industrial|\bpmi\b|f[áa]brica|montadora|ve[íi]culos|manufatura/i, 'industria'],
  [/ipca|infla[çc][ãa]o|pre[çc]os|alimentos|supermercado|varejo|consumo|vendas/i, 'mercado'],
  [/(ibovespa|bolsa|a[çc][õo]es)[^\s,;:]*\s+(\S+\s+){0,2}(cai|caiu|recua|recuou|despenca|perde|afunda|fecha em (queda|baixa)|em queda|em baixa)/i, 'queda'],
  [/ibovespa|bolsa|a[çc][õo]es|\bb3\b/i, 'bolsa'],
  [/congresso|c[âa]mara|senado|\bpec\b|vota[çc][ãa]o|deputad|senador/i, 'congresso'],
  [/bancos?\b|banc[áa]ri|cr[ée]dito|itaú|bradesco|santander|nubank|inadimpl/i, 'agencia'],
  [/fazenda|fiscal|governo|lula|haddad|bras[íi]lia|minist|copom|selic|or[çc]amento/i, 'brasilia'],
  [/d[óo]lar|c[âa]mbio|\breal\b/i, 'cambio'],
  [/fus[ãa]o|aquisi[çc][ãa]o|balan[çc]o|lucro|resultado|\bceo\b|empresa/i, 'reuniao'],
  [/eua|trump|tarifa|wall street|nova york|\bny\b|s&p|nasdaq|europa/i, 'wallstreet']];
const IMG_SECAO = { Mercados: 'bolsa', Economia: 'brasilia', Juros: 'brasilia', 'Câmbio': 'cambio', Empresas: 'reuniao', Internacional: 'wallstreet', Cripto: 'cripto', Commodities: 'petroleo2', Política: 'brasilia' };
/* 06/12/2026 (auditoria): na página a imagem do topo vem em WebP de 800px (cerca de 60% mais leve);
   a JPG de 1200px fica para telas de alta densidade e para a prévia do WhatsApp e das redes (og:image). */
export function imgTopo(imagem, alta = true) {
  const jpg = String(imagem || '').replace(SITE, '');
  const og = /^\/jornal-img\/og\/[a-z0-9-]+\.jpg$/.test(jpg);
  const fonte = og ? `src="${jpg.replace(/\.jpg$/, '.webp')}" srcset="${jpg.replace(/\.jpg$/, '.webp')} 800w, ${jpg} 1200w" sizes="(max-width: 820px) 100vw, 780px"` : `src="${jpg}"`;
  return `<img class="foto" ${fonte} alt="" width="1200" height="630" decoding="async"${alta ? ' fetchpriority="high"' : ' loading="lazy"'}>`;
}
export function imagemMateria(m) {
  // 01/12/2026: foto própria da matéria tem prioridade (só arquivos do próprio site, em /jornal-img/materias/)
  if (m.foto && /^\/jornal-img\/materias\/[a-z0-9-]+\.(jpg|webp|png)$/.test(m.foto)) return `${SITE}${m.foto}`;
  const t = m.titulo || '';
  const a = IMG_ASSUNTO.find(([re]) => re.test(t));
  const nome = a ? a[1] : m.tipo === 'abertura' ? 'nyse' : m.tipo === 'fechamento' ? 'mesa' : IMG_SECAO[m.secao] || 'mesa';
  return `${SITE}/jornal-img/og/${nome}.jpg`;
}

/* ---------- capa nova (28/11/2026): etiqueta, título sem prefixo, selo de impacto, termômetro, filtros ---------- */
// link do canal público do Telegram (vazio = o bloco "Receba às 8h e às 18h" não aparece)
// imagem de compartilhamento da capa do Jornal e da página Quem somos (28/11/2026): a do terminal não combinava com o Jornal
const IMG_JORNAL = `${SITE}/jornal-img/og/jornal.jpg?v=3`;
export const CANAL_TELEGRAM = 'https://t.me/mercado_macro';
// "Ibovespa hoje: Bolsa dispara" vira "Bolsa dispara" (o tipo já aparece na etiqueta); o título guardado fica igual (Google)
export function tituloLimpo(t) {
  const s = String(t || '');
  const m = s.match(/^([^:]{2,28}):\s+(\S.*)$/);
  if (!m || m[2].length < 20) return s;
  return m[2].charAt(0).toUpperCase() + m[2].slice(1);
}
export function etiqueta(m) { return m.tipo === 'abertura' || m.tipo === 'fechamento' ? TIPOS[m.tipo] : m.secao || 'Mercados'; }
// direção do dia: a que a IA indicou ou, na abertura e no fechamento, a dos números guardados com a matéria
export function impactoDe(m) {
  if (m.impacto) return m.impacto;
  // 03/12/2026: na abertura os números são do fechamento anterior; o selo parecia dizer a direção de hoje
  if (m.tipo === 'abertura' || m.dados?.abertura) return null;
  const it = m.dados?.itens || [];
  const ch = (re) => { const x = it.find((i) => re.test(i.nome)); return x && x.ch != null && Math.abs(x.ch) >= 0.2 ? (x.ch > 0 ? 'alta' : 'queda') : null; };
  const o = {}, b = ch(/^ibovespa/i), d = ch(/^d[óo]lar/i);
  if (b) o.bolsa = b; if (d) o.dolar = d;
  return Object.keys(o).length ? o : null;
}
export function seloImpacto(m) {
  const i = impactoDe(m);
  if (!i) return '';
  const nomes = { bolsa: 'Bolsa', dolar: 'Dólar', juros: 'Juros' };
  return `<p class="imp sans"><span>Impacto:</span>${Object.entries(i).map(([k, v]) => `<b class="${v === 'alta' ? 'up' : 'dn'}">${nomes[k]} ${v === 'alta' ? '↑' : '↓'}</b>`).join('')}</p>`;
}
const minutosLeitura = (m) => Math.max(1, Math.round((m.corpo || []).filter((p) => !/^\[\[grafico:/.test(p)).join(' ').split(/\s+/).length / 200));
// mercado aberto: dias úteis, 10h às 17h de Brasília (feriados da B3 ficam como "fechado" pela falta de matéria nova)
export function estadoMercado(agora) {
  const d = brt(agora), dia = d.getUTCDay(), h = d.getUTCHours();
  return dia >= 1 && dia <= 5 && h >= 10 && h < 17 ? 'Mercado aberto' : 'Mercado fechado';
}
// termômetro do último pregão: bolsa, real, juros do Tesouro e Nova York viram uma nota de 0 a 100
export function termometro(hoje, ontem) {
  const c = hoje?.cards || {};
  const lim = (v, a) => Math.max(-a, Math.min(a, v));
  const vet = [];
  if (c.ibov?.ch != null) vet.push({ nome: 'Ações Brasil', v: c.ibov.ch, pts: lim(c.ibov.ch * 6, 15) });
  if (c.dolar?.ch != null) vet.push({ nome: 'Real', v: -c.dolar.ch, pts: lim(-c.dolar.ch * 8, 15) });
  const pre = hoje?.juros?.pre?.taxa, preA = ontem?.juros?.pre?.taxa;
  if (pre != null && preA != null) vet.push({ nome: 'Juros', v: preA - pre, pts: lim((preA - pre) * 30, 10), juros: true });
  if (c.sp?.ch != null && c.sp.dia === hoje.pregaoDia) vet.push({ nome: 'Nova York', v: c.sp.ch, pts: lim(c.sp.ch * 5, 10) });
  if (vet.length < 2) return null;
  const nota = Math.round(Math.max(0, Math.min(100, 50 + vet.reduce((a, x) => a + x.pts, 0))));
  const rotulo = nota >= 60 ? 'Apetite por risco' : nota <= 40 ? 'Aversão a risco' : 'Neutro';
  return { nota, rotulo, vet: vet.map((x) => ({ nome: x.nome, estado: x.juros ? (x.v > 0.05 ? 'Alívio' : x.v < -0.05 ? 'Pressão' : 'Estável') : x.v > 0.3 ? 'Forte' : x.v < -0.3 ? 'Fraco' : 'Estável', bom: x.v > (x.juros ? 0.05 : 0.3), ruim: x.v < (x.juros ? -0.05 : -0.3) })) };
}
function blocoTermometro(t, dia) {
  if (!t) return '';
  return `<div class="termo sans"><p class="tk">Amostra do terminal</p><h3>Termômetro do mercado</h3><p class="td">Último pregão · ${dia.slice(8, 10)}/${dia.slice(5, 7)}</p>
<div class="tn"><b>${t.nota}</b><span>/100 · ${esc(t.rotulo)}</span></div><div class="tb" role="img" aria-label="Nota ${t.nota} de 100"><i style="width:${t.nota}%"></i></div>
<ul>${t.vet.map((x) => `<li><span>${esc(x.nome)}</span><b class="${x.bom ? 'up' : x.ruim ? 'dn' : ''}">${esc(x.estado)}</b></li>`).join('')}</ul>
<a href="/?origem=jornal-termometro">Ver ao vivo no terminal →</a></div>`;
}
const FILTROS = ['Mercados', 'Economia', 'Juros', 'Empresas', 'Internacional', 'Commodities', 'Política'];
function cartao(m) {
  return `<article><p class="kick">${esc(etiqueta(m))}</p><h3><a href="/jornal/${m.slug}">${esc(tituloLimpo(m.titulo))}</a></h3><p>${esc(m.linha_fina)}</p>${seloImpacto(m)}<span class="hora">${esc(dataCurta(m.publicado))} · ${minutosLeitura(m)} min de leitura</span></article>`;
}

export function paginaMateria(m, previa = false, outras = []) {
  const url = `${SITE}/jornal/${m.slug}`;
  const quando = m.publicado || m.criado;
  const enc = encodeURIComponent;
  const imagem = imagemMateria(m);
  const mudou = m.atualizado && m.atualizado > quando + 10 * 60000 ? m.atualizado : null;
  const ld = { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: m.titulo, description: m.linha_fina, datePublished: new Date(quando).toISOString(),
    dateModified: new Date(mudou || quando).toISOString(), mainEntityOfPage: url, image: [imagem], articleSection: m.secao, inLanguage: 'pt-BR', isAccessibleForFree: true,
    author: { '@type': 'Organization', name: 'Redação Mercado Macro', url: `${SITE}/jornal/sobre` },
    publisher: { '@type': 'NewsMediaOrganization', name: 'Mercado Macro', url: SITE, publishingPrinciples: `${SITE}/jornal/sobre`, logo: { '@type': 'ImageObject', url: `${SITE}/logo-mercado-macro.png` } } };
  const corpo = `<article class="mat">${previa ? '<div class="previa">Prévia: esta matéria ainda não foi publicada.</div>' : ''}
<p class="kick">${esc(etiqueta(m))}${m.tipo === 'tema' || m.tipo === 'politica' ? '' : ` · ${esc(m.secao)}`}</p><h1>${esc(tituloLimpo(m.titulo))}</h1><p class="lf">${esc(m.linha_fina)}</p>${seloImpacto(m)}${m.pontos ? `<div class="pontos sans"><p class="pk">Em 3 pontos</p><ol>${m.pontos.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></div>` : ''}${m.dados && m.dados.abertura ? panoramaHtml(m.dados) : ''}
${imgTopo(imagem)}${m.foto && m.foto_credito ? `<p class="credito sans">Foto: ${esc(m.foto_credito)}</p>` : ''}
<p class="assin">Por <b>Redação Mercado Macro</b> · ${esc(dataCurta(quando))}${mudou ? ` · atualizado ${esc(dataCurta(mudou))}` : ''} · ${minutosLeitura(m)} min de leitura<br>Texto produzido com apoio de inteligência artificial a partir dos dados do terminal e de notícias de vários veículos, e revisado antes de publicar. <a href="/jornal/sobre">Como fazemos</a></p>
<div class="corpo">${corpoComLinks(comConvite(m.corpo), m.graficos, m.secao)}</div>
${m.dados && m.dados.abertura ? '' : quadroHtml(m.dados)}
${m.fontes.length ? `<section class="fontes"><h2>Fontes</h2><ul>${m.fontes.map((f) => `<li>${esc(f.f)}: <a href="${esc(f.link)}" rel="noopener nofollow" target="_blank">${esc(f.t)}</a></li>`).join('')}</ul></section>` : ''}
<div class="part"><a href="https://wa.me/?text=${enc(m.titulo + ' ' + url)}" target="_blank" rel="noopener">Compartilhar no WhatsApp</a><a href="https://t.me/share/url?url=${enc(url)}&amp;text=${enc(m.titulo)}" target="_blank" rel="noopener">Telegram</a><a href="https://twitter.com/intent/tweet?url=${enc(url)}&amp;text=${enc(m.titulo)}" target="_blank" rel="noopener">X</a><a href="https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}" target="_blank" rel="noopener">LinkedIn</a></div>
<div class="cta"><b>Acompanhe o mercado ao vivo</b>Cotações, notícias traduzidas na hora, agenda econômica e a Jade, assistente de IA, num só terminal. Planos a partir de R$ 9,90 por mês.<br><a href="/entrar?origem=jornal">Conhecer os planos</a></div>
${outras.length ? `<section class="leia sans"><h2>Leia também</h2><ul>${outras.map((o) => `<li><a href="/jornal/${esc(o.slug)}">${esc(o.titulo)}</a><span class="hora">${esc(o.secao)} · ${esc(dataCurta(o.publicado))}</span></li>`).join('')}</ul></section>` : ''}
<p class="aviso">Conteúdo informativo, sem recomendação de compra ou venda de ativos. Números de fontes públicas e de mercado, sujeitos a revisão.</p></article>`;
  return moldura({ titulo: `${m.titulo} | Jornal Mercado Macro`, descricao: m.linha_fina, canonico: url, ld, corpo, tipoOg: 'article', imagem });
}

// 01/12/2026: agenda do próximo pregão na lateral da capa ({ dia, eventos: [{ hora, pais, titulo }] }), vinda do terminal
const SEMANA_DIA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export function blocoAgenda(a) {
  if (!a || !a.dia || !a.eventos?.length) return '';
  const nome = SEMANA_DIA[new Date(a.dia + 'T12:00:00Z').getUTCDay()];
  return `<h3>Agenda de ${a.hoje ? 'hoje' : nome.toLowerCase()} (${a.dia.slice(8, 10)}/${a.dia.slice(5, 7)})</h3><ul class="agenda">${a.eventos.slice(0, 6).map((e) => `<li><b>${esc(e.hora.replace(':', 'h'))}</b><span>${esc(e.pais)} · ${esc(e.titulo)}</span></li>`).join('')}</ul>`;
}

// ---------- capa nova (prévia /jornal/previa-capa, 01/12/2026; só vai para /jornal com o ok do Dante) ----------
// "Em 3 pontos": usa m.pontos quando o gerador escrever; até lá, a primeira frase dos três primeiros parágrafos
export function tresPontos(m) {
  if (Array.isArray(m.pontos) && m.pontos.length) return m.pontos.slice(0, 3);
  return (m.corpo || []).filter((p) => p && !/^\[\[grafico:|^##\s/.test(p)).slice(0, 3)
    .map((p) => { const f = String(p).match(/^.{40,260}?[.!?](?=\s|$)/); return (f ? f[0] : String(p).slice(0, 220).replace(/[\s,;:]+\S*$/, '') + '…').replace(/,?\s*(conforme|segundo|de acordo com) (apontou|informou|reportou|divulgou)?\s*[^,.]*\.$/i, '.').trim(); });
}
// gráfico do pregão (Ibovespa de 5 em 5 min) em SVG simples, no lugar da foto em Abertura e Fechamento
export function graficoPregao(serie, nome = 'Ibovespa') {
  const pts = (serie?.c || []).map((v, i) => [serie.t[i], v]).filter((x) => x[1] != null && isFinite(x[1]));
  if (pts.length < 10) return '';
  const vs = pts.map((x) => x[1]), mn = Math.min(...vs), mx = Math.max(...vs), W = 760, H = 250, pad = 8;
  const ant = serie.ant != null && isFinite(serie.ant) ? serie.ant : vs[0];
  const lo = Math.min(mn, ant), hi = Math.max(mx, ant), y = (v) => pad + (1 - (v - lo) / ((hi - lo) || 1)) * (H - 2 * pad);
  const x = (i) => (i / (pts.length - 1)) * W;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const ult = vs.at(-1), ch = (ult / ant - 1) * 100, cor = ch >= 0 ? '#0a7a3d' : '#b4231b';
  const hora = (t) => brt(t * 1000).toISOString().slice(11, 16).replace(':', 'h');
  return `<figure class="pregao-graf sans" role="img" aria-label="${esc(nome)} no pregão: ${num(ult, 0)} pontos, ${ch > 0 ? '+' : ''}${num(ch, 2)}%">
<figcaption><b>${esc(nome)}</b> <span class="${ch >= 0 ? 'up' : 'dn'}">${num(ult, 0)} · ${ch > 0 ? '▲ +' : '▼ '}${num(ch, 2)}%</span><small>pregão de ${brt(pts[0][0] * 1000).toISOString().slice(8, 10)}/${brt(pts[0][0] * 1000).toISOString().slice(5, 7)}, de 5 em 5 min</small></figcaption>
<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${y(ant).toFixed(1)}" y2="${y(ant).toFixed(1)}" stroke="#bdb6a8" stroke-dasharray="4 4"/><path d="${d}L${W},${H}L0,${H}Z" fill="${cor}" opacity=".08"/><path d="${d}" fill="none" stroke="${cor}" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg>
<div class="eixo"><span>${hora(pts[0][0])}</span><span>tracejado: fechamento anterior (${num(ant, 0)})</span><span>${hora(pts.at(-1)[0])}</span></div></figure>`;
}
function capaNova(l, sec, pregaoGraf) {
  const visual = (l.tipo === 'abertura' || l.tipo === 'fechamento') && pregaoGraf ? pregaoGraf
    : `<a href="/jornal/${l.slug}" tabindex="-1" aria-hidden="true">${imgTopo(imagemMateria(l))}</a>`;
  const pts = tresPontos(l);
  return `<p class="kick">${esc(etiqueta(l))}</p><h2><a href="/jornal/${l.slug}">${esc(tituloLimpo(l.titulo))}</a></h2><p class="lf">${esc(l.linha_fina)}</p>${seloImpacto(l)}
${visual}
${pts.length ? `<div class="pontos sans"><p class="pk">Em 3 pontos</p><ol>${pts.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></div>` : ''}
<a class="ler" href="/jornal/${l.slug}">Ler análise completa <span aria-hidden="true">→</span></a><span class="hora">Por Redação Mercado Macro · ${esc(horaCapa(l.publicado))} · ${minutosLeitura(l)} min de leitura</span>
${sec.length ? `<div class="secund">${sec.map((m) => `<article><p class="kick">${esc(etiqueta(m))}</p><h3><a href="/jornal/${m.slug}">${esc(tituloLimpo(m.titulo))}</a></h3><p>${esc(m.linha_fina)}</p><span class="hora">${esc(horaCapa(m.publicado))}</span></article>`).join('')}</div>` : ''}`;
}

export async function paginaJornal(req, env, p, agendaFn = null, pregaoFn = null) {
  await tabela(env);
  if (p === '/jornal/rss.xml') return rss(env);
  if (p === '/jornal/sitemap-news.xml') return sitemapNoticias(env);
  if (p === '/jornal/sobre' || p === '/jornal/sobre/') return paginaSobre();
  // 01/12/2026: capa nova aprovada pelo Dante; /jornal/previa-capa leva para /jornal
  if (p === '/jornal/previa-capa') return Response.redirect(new URL('/jornal', req.url).toString(), 301);
  const nova = true;
  if (p === '/jornal' || p === '/jornal/') {
    const u = new URL(req.url), filtro = FILTROS.includes(u.searchParams.get('secao')) ? u.searchParams.get('secao') : null;
    const ms = (await env.DB.prepare("SELECT * FROM jornal WHERE status = 'publicada' ORDER BY publicado DESC LIMIT 60").all()).results.map(linha);
    const faixa = await faixaCotacoes(env);
    const chips = `<nav class="filtros sans" aria-label="Editorias"><a href="/jornal"${filtro ? '' : ' class="on"'}>Todas</a>${FILTROS.map((f) => `<a href="/jornal?secao=${encodeURIComponent(f)}"${f === filtro ? ' class="on"' : ''}>${f}</a>`).join('')}</nav>`;
    const cta = `<section class="cta cta-capa sans"><div><b>Do noticiário à decisão em segundos</b>Dólar, juros, bolsas do mundo, notícias traduzidas com o impacto no mercado e a Jade, assistente de IA, num só terminal.</div><div><a href="/entrar?origem=jornal-capa">Assinar a partir de R$ 9,90</a><span>Pix ou cartão, cancele quando quiser</span></div></section>`;
    const canal = CANAL_TELEGRAM ? `<section class="canal sans"><div><span class="kick">Canal grátis no Telegram</span><b>O mercado no seu celular, sem ruído</b>Siga o canal do Mercado Macro no Telegram e acompanhe as matérias do Jornal e os destaques do dia.</div><a href="${esc(CANAL_TELEGRAM)}" target="_blank" rel="noopener">Entrar no canal do Telegram</a></section>` : '';
    let corpo;
    if (!ms.length) corpo = '<p class="vazio">As primeiras matérias saem em breve.</p>';
    else if (filtro) {
      const lst = ms.filter((m) => m.secao === filtro || (filtro === 'Commodities' && m.secao === 'Cripto') || (filtro === 'Mercados' && m.secao === 'Câmbio'));
      corpo = `${chips}${lst.length ? `<section class="grade">${lst.map(cartao).join('')}</section>` : '<p class="vazio">Ainda não há matérias desta editoria. <a href="/jornal">Ver todas</a>.</p>'}${cta}`;
    } else {
      let fech = null, ant = null;
      try {
        const fs = (await env.DB.prepare('SELECT dia, dados FROM fechamentos ORDER BY dia DESC LIMIT 2').all()).results;
        if (fs[0]) fech = { dia: fs[0].dia, d: JSON.parse(fs[0].dados) };
        if (fs[1]) ant = JSON.parse(fs[1].dados);
      } catch (e) { /* sem termômetro */ }
      let agenda = null;
      try { agenda = agendaFn ? await agendaFn() : null; } catch (e) { agenda = null; }
      const [l, ...resto] = ms;
      const diaL = diaBR(l.publicado);
      // 01/12/2026: a coluna do pregão não repete a manchete principal
      const pregao = ['abertura', 'fechamento'].map((t) => ms.find((m) => m.tipo === t && diaBR(m.publicado) === diaL)).filter((m) => m && m.slug !== l.slug);
      const usados = new Set([l.slug, ...pregao.map((m) => m.slug)]);
      // na capa nova, 3 chamadas secundárias logo abaixo da manchete saem da lateral
      const sec = nova ? resto.filter((m) => !usados.has(m.slug)).slice(0, 3) : [];
      sec.forEach((m) => usados.add(m.slug));
      const lado = resto.filter((m) => !usados.has(m.slug)).slice(0, 5);
      lado.forEach((m) => usados.add(m.slug));
      let pregaoGraf = '';
      if (nova && pregaoFn && (l.tipo === 'abertura' || l.tipo === 'fechamento')) { try { pregaoGraf = graficoPregao(await pregaoFn()); } catch (e) { pregaoGraf = ''; } }
      const grade = ms.filter((m) => !usados.has(m.slug)).slice(0, 24);
      const editorias = nova ? `<nav class="editorias sans" aria-label="Editorias"><a href="/jornal" class="on">Capa</a><a href="/jornal?secao=Mercados">Mercados</a><a href="/jornal?secao=Empresas">Empresas</a><a href="/jornal?secao=Internacional">Internacional</a><a href="/jornal?secao=Juros">Juros</a><a href="/jornal?secao=Commodities">Commodities</a><a href="/jornal?secao=Pol%C3%ADtica">Política</a></nav>` : '';
      corpo = `${editorias}<section class="capa${nova ? ' nova' : ''}"><div class="lead">${nova ? capaNova(l, sec, pregaoGraf) : `<a href="/jornal/${l.slug}" tabindex="-1" aria-hidden="true">${imgTopo(imagemMateria(l))}</a><p class="kick">${esc(etiqueta(l))}</p><h2><a href="/jornal/${l.slug}">${esc(tituloLimpo(l.titulo))}</a></h2><p class="lf">${esc(l.linha_fina)}</p>${seloImpacto(l)}<p>${esc(l.corpo[0] || '')}</p><a class="ler" href="/jornal/${l.slug}">Ler matéria completa <span aria-hidden="true">→</span></a><span class="hora">Por Redação Mercado Macro · ${esc(dataCurta(l.publicado))} · ${minutosLeitura(l)} min de leitura</span>`}</div>
<aside class="lado">${fech ? blocoTermometro(termometro(fech.d, ant), fech.dia) : ''}
${pregao.length ? `<h3>Pregão de ${diaL.slice(8, 10)}/${diaL.slice(5, 7)}</h3><ul class="pregao">${pregao.map((m) => `<li><span class="tag">${esc(TIPOS[m.tipo] || m.tipo)}</span><a href="/jornal/${m.slug}">${esc(tituloLimpo(m.titulo))}</a><span class="hora">${esc(horaCapa(m.publicado))}</span></li>`).join('')}</ul>` : ''}
${blocoAgenda(agenda)}
<h3>Mais recentes</h3><ul>${lado.map((m) => `<li><a href="/jornal/${m.slug}">${esc(tituloLimpo(m.titulo))}</a><span class="hora">${esc(etiqueta(m))} · ${esc(horaCapa(m.publicado))}</span></li>`).join('') || '<li class="hora">As próximas matérias aparecem aqui.</li>'}</ul></aside></section>
${cta}
${grade.length ? `${chips}<section class="grade">${grade.map(cartao).join('')}</section>` : chips}
${canal}`;
    }
    const ld = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: filtro ? `Jornal Mercado Macro: ${filtro}` : 'Jornal Mercado Macro', url: `${SITE}/jornal${filtro ? '?secao=' + encodeURIComponent(filtro) : ''}` };
    return html(moldura({ titulo: filtro ? `${filtro} | Jornal Mercado Macro` : 'Jornal Mercado Macro: economia e mercados hoje', descricao: 'Abertura, fechamento e o assunto do dia no mercado brasileiro e internacional, com dados do terminal Mercado Macro.', canonico: `${SITE}/jornal${filtro ? '?secao=' + encodeURIComponent(filtro) : ''}`, ld, corpo, faixa, ultima: ms[0]?.publicado || null, imagem: IMG_JORNAL }));
  }
  // 25/11/2026: matérias de hoje (horário de Brasília) para a faixa "Jornal de hoje" na aba Notícias do terminal
  if (p === '/jornal/hoje.json') {
    const agora = Date.now(), br = new Date(agora - 3 * 3600e3);
    const inicio = Date.UTC(br.getUTCFullYear(), br.getUTCMonth(), br.getUTCDate()) + 3 * 3600e3;
    // ?ultimas=1 (vitrine nova, 30/11/2026): as 4 últimas publicadas, de qualquer dia, da mais nova para a mais velha
    const ultimas = new URL(req.url).searchParams.get('ultimas') === '1';
    const rs = (ultimas
      ? await env.DB.prepare("SELECT slug, tipo, secao, titulo, linha_fina, publicado FROM jornal WHERE status = 'publicada' ORDER BY publicado DESC LIMIT 4").all()
      : await env.DB.prepare("SELECT slug, tipo, secao, titulo, linha_fina, publicado FROM jornal WHERE status = 'publicada' AND publicado >= ? ORDER BY publicado ASC LIMIT 6").bind(inicio).all()).results;
    const itens = rs.map((r) => ({ slug: r.slug, tipo: TIPOS[r.tipo] || r.tipo, secao: r.secao, titulo: r.titulo, linha_fina: r.linha_fina, publicado: r.publicado }));
    return new Response(JSON.stringify({ itens }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
  }
  const slug = p.slice('/jornal/'.length).replace(/\/$/, '');
  const r = /^[a-z0-9-]{5,140}$/.test(slug) ? await env.DB.prepare("SELECT * FROM jornal WHERE slug = ? AND status = 'publicada'").bind(slug).first() : null;
  if (!r && /^\d{4}-\d{2}-\d{2}-[a-z0-9-]{10,130}$/.test(slug)) {
    // 28/11/2026: link antigo ou cortado (endereço encurtado depois, link colado pela metade): manda para a matéria do mesmo dia que começa igual
    const par = await env.DB.prepare("SELECT slug FROM jornal WHERE status = 'publicada' AND substr(slug, 1, 11) = ? AND (? LIKE slug || '%' OR slug LIKE ? || '%') ORDER BY publicado DESC LIMIT 1").bind(slug.slice(0, 11), slug, slug).first();
    if (par) return new Response(null, { status: 301, headers: { Location: `/jornal/${par.slug}`, 'Cache-Control': 'public, max-age=3600' } });
  }
  if (!r) return html(moldura({ titulo: 'Matéria não encontrada | Jornal Mercado Macro', descricao: 'Matéria não encontrada.', canonico: `${SITE}/jornal`, corpo: '<p class="vazio">Matéria não encontrada. <a href="/jornal">Ver as últimas</a>.</p>' }), 404);
  const outras = (await env.DB.prepare("SELECT slug, titulo, secao, publicado FROM jornal WHERE status = 'publicada' AND id != ? ORDER BY publicado DESC LIMIT 3").bind(r.id).all()).results;
  return html(paginaMateria(linha(r), false, outras));
}

async function rss(env) {
  const ms = (await env.DB.prepare("SELECT * FROM jornal WHERE status = 'publicada' ORDER BY publicado DESC LIMIT 30").all()).results;
  const itens = ms.map((r) => `<item><title>${esc(r.titulo)}</title><link>${SITE}/jornal/${r.slug}</link><guid isPermaLink="true">${SITE}/jornal/${r.slug}</guid><pubDate>${new Date(r.publicado).toUTCString()}</pubDate><category>${esc(r.secao)}</category><description>${esc(r.linha_fina)}</description></item>`).join('');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Jornal Mercado Macro</title><link>${SITE}/jornal</link><description>Economia e mercados, todo dia útil.</description><language>pt-BR</language>${itens}</channel></rss>`,
    { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}

// sitemap: matérias publicadas
export async function slugsParaSitemap(env) {
  try { await tabela(env); return (await env.DB.prepare("SELECT slug, publicado, atualizado FROM jornal WHERE status = 'publicada' ORDER BY publicado DESC LIMIT 1000").all()).results; } catch (e) { return []; }
}

/* Sitemap de notícias do Google (27/11/2026, SEO): só as matérias dos últimos 2 dias, como o Google News pede */
async function sitemapNoticias(env) {
  let r = (await env.DB.prepare("SELECT slug, titulo, publicado FROM jornal WHERE status = 'publicada' AND publicado > ? ORDER BY publicado DESC LIMIT 1000").bind(Date.now() - 2 * 86400000).all()).results;
  // 26/12/2026 (Search Console, "Tag XML ausente"): em feriado e fim de semana não há matéria de 2 dias e o sitemap saía vazio;
  // aí entram as 10 últimas publicadas (o Google só ignora as antigas, sem erro)
  if (!r.length) r = (await env.DB.prepare("SELECT slug, titulo, publicado FROM jornal WHERE status = 'publicada' ORDER BY publicado DESC LIMIT 10").all()).results;
  const x = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${r.map((m) => `  <url><loc>${SITE}/jornal/${x(m.slug)}</loc><news:news><news:publication><news:name>Jornal Mercado Macro</news:name><news:language>pt</news:language></news:publication><news:publication_date>${new Date(m.publicado).toISOString()}</news:publication_date><news:title>${x(m.titulo)}</news:title></news:news></url>`).join('\n')}
</urlset>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}

/* Quem somos e política editorial (27/11/2026, SEO e transparência): como as matérias são feitas, com IA e revisão,
   de onde vêm os números, como corrigimos erros e o aviso de que não é recomendação de investimento */
function paginaSobre() {
  const url = `${SITE}/jornal/sobre`;
  const ld = { '@context': 'https://schema.org', '@type': 'AboutPage', name: 'Quem somos e política editorial', url,
    about: { '@type': 'NewsMediaOrganization', name: 'Mercado Macro', url: SITE, publishingPrinciples: url, correctionsPolicy: url + '#correcoes', email: 'contato@mercadomacro.com.br', logo: `${SITE}/logo-mercado-macro.png` } };
  const corpo = `<article class="mat"><p class="kick">Institucional</p><h1>Quem somos e política editorial</h1>
<p class="lf">O Jornal Mercado Macro explica, todo dia útil, o que mexeu com a bolsa, o dólar, os juros e a economia, em português direto.</p>
<div class="corpo">
<h2>Quem somos</h2>
<p>O Mercado Macro é um terminal financeiro brasileiro que reúne cotações, indicadores, notícias e ferramentas de análise num só lugar. O Jornal Mercado Macro é a parte editorial do projeto: abertura e fechamento do mercado, os assuntos do dia e explicações sobre economia.</p>
<h2>Como as matérias são feitas</h2>
<p>As matérias são escritas com apoio de inteligência artificial, a partir de duas bases: os números registrados pelo próprio terminal no momento da matéria (cotações, juros, indicadores) e notícias de vários veículos, sempre listados no fim de cada texto, na seção Fontes, com link.</p>
<p>Antes de publicar, cada matéria passa por revisão da equipe do Mercado Macro, que confere os números com os dados do terminal, retira afirmações sem fonte e ajusta o texto. Matérias que não passam na revisão não são publicadas.</p>
<h2>De onde vêm os números</h2>
<p>Banco Central, IBGE, Tesouro Direto, B3 e dados de mercado de bolsas do Brasil e do exterior. Quando um número vem de outro veículo, a matéria diz qual. Os números de mercado podem ter atraso de alguns minutos e são revisados pelas fontes oficiais.</p>
<h2 id="correcoes">Correções</h2>
<p>Se encontrar um erro, escreva para <a href="mailto:contato@mercadomacro.com.br">contato@mercadomacro.com.br</a>. Erros de informação são corrigidos na própria matéria, que passa a mostrar a data de atualização.</p>
<h2>Independência e investimentos</h2>
<p>O conteúdo é informativo e não é recomendação de compra ou venda de ativos. O Jornal não publica conteúdo pago disfarçado de notícia. Antes de investir, avalie seu perfil e, se precisar, procure um profissional certificado.</p>
<h2>Contato</h2>
<p><a href="mailto:contato@mercadomacro.com.br">contato@mercadomacro.com.br</a> · <a href="/">Terminal Mercado Macro</a> · <a href="/privacidade">Política de privacidade</a></p>
</div></article>`;
  return new Response(moldura({ titulo: 'Quem somos e política editorial | Jornal Mercado Macro', descricao: 'Como o Jornal Mercado Macro faz as matérias: dados do terminal, fontes citadas, apoio de inteligência artificial e revisão antes de publicar.', canonico: url, ld, corpo, imagem: IMG_JORNAL }),
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
