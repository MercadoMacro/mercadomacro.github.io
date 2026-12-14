// Vigia do site Mercado Macro: testa o site e as rotas do Worker e abre/atualiza/fecha
// uma issue no GitHub conforme o resultado. Roda pelo .github/workflows/vigia.yml.
// O Worker só responde a pedidos com Origin do site, por isso o cabeçalho abaixo.
import { writeFileSync, appendFileSync, readFileSync } from 'node:fs';

const SITE = 'https://station.danilo-nillo.workers.dev';
const API = 'https://shrill-meadow-89c1.danilo-nillo.workers.dev';
const NEWS = 'https://news.cota-cotacao10.workers.dev/';
// worker da vitrine na segunda conta da Cloudflare (terminal/vitrine-worker)
const VITRINE = 'https://mercadomacro-vitrine.cota-cotacao10.workers.dev';
const HDR = { Origin: SITE, 'X-MM-Robo': 'vigia', 'User-Agent': 'MercadoMacro-Vigia/1.0', Accept: 'application/json,text/html,*/*' };

// passe do servidor de dados: troca o token OIDC do GitHub (permissão id-token no vigia.yml) por um passe
// de 10 min em /api/robo/passe. Fora do GitHub (teste local), segue sem passe.
let passe = '', passeAte = 0;
async function pegaPasse() {
  if (passe && Date.now() < passeAte) return passe;
  const { ACTIONS_ID_TOKEN_REQUEST_URL: u, ACTIONS_ID_TOKEN_REQUEST_TOKEN: t } = process.env;
  if (!u || !t) return '';
  try {
    const oidc = await (await fetch(u + '&audience=mercadomacro-passe', { headers: { Authorization: 'bearer ' + t }, signal: AbortSignal.timeout(20000) })).json();
    const r = await fetch('https://mercadomacro.com.br/api/robo/passe', { method: 'POST', headers: { Authorization: 'Bearer ' + oidc.value }, signal: AbortSignal.timeout(20000) });
    const j = await r.json();
    if (r.ok && j.passe) { passe = j.passe; passeAte = Date.now() + 7 * 60000; }
    else console.log('passe do robô recusado: HTTP ' + r.status);
  } catch (e) { console.log('sem passe do robô: ' + e.message); }
  return passe;
}
async function comPasse(url) {
  if (!url.startsWith(API)) return url;
  const p = await pegaPasse();
  return p ? url + (url.includes('?') ? '&' : '?') + 'mmp=' + encodeURIComponent(p) : url;
}

const temLista = (x) => Array.isArray(x) && x.length > 0;
const hoje = new Date();
const ymd = (d) => d.toISOString().slice(0, 10);
const daqui = (n) => ymd(new Date(hoje.getTime() + n * 86400000));

// [nome que aparece na issue, caminho, validação do JSON (devolve texto de erro ou nada)]
const ROTAS = [
  // procura o formulário de entrar, não um texto de botão ("Pedir acesso" virou "Criar conta grátis" em 15/11/2026)
  ['Site (tela de login)', SITE + '/', null, (t) => (/id="auth-t"|id="p-entrar"|Entre no painel/.test(t) ? '' : 'a tela de login não apareceu')],
  ['Cotações (/quotes)', API + '/quotes?symbols=%5EBVSP,BRL=X', (j) => {
    const ok = Object.values(j).filter((v) => v && v.chart && v.chart.result).length;
    return ok ? '' : 'nenhum símbolo veio do Yahoo';
  }],
  ['Vitrine: cotações (worker da 2ª conta)', VITRINE + '/quotes?symbols=%5EBVSP,BRL=X', (j) => {
    const ok = Object.values(j).filter((v) => v && v.chart && v.chart.result).length;
    return ok ? '' : 'nenhum símbolo veio do Yahoo';
  }],
  ['Vitrine: Banco Central (worker da 2ª conta)', VITRINE + '/bcb?c=432&n=1', (j) => (temLista(j) && j[0].valor ? '' : 'série vazia')],
  ['Gráfico 3M (/history)', API + '/history?symbols=%5EBVSP', (j) => (j['^BVSP'] && !j['^BVSP'].error ? '' : 'Ibovespa sem histórico')],
  ['Agenda econômica (/calendar)', API + '/calendar', (j) => (temLista(j) || temLista(j.events) ? '' : 'agenda vazia')],
  ['Indicadores Brasil (/ind/bundle)', API + '/ind/bundle?g=br', (j) => (j.data && Object.keys(j.data).length ? '' : 'pacote sem dados')],
  ['Indicadores EUA (/ind/bundle)', API + '/ind/bundle?g=us', (j) => (j.data && Object.keys(j.data).length ? '' : 'pacote sem dados')],
  ['FRED (/fred/series)', API + '/fred/series?id=FEDFUNDS&limit=3', (j) => (temLista(j.obs) ? '' : 'série vazia')],
  ['Tesouro Direto (/tesouro)', API + '/tesouro', (j) => {
    if (!temLista(j.titulos)) return 'sem títulos';
    // o que indica quebra é título sem data de vencimento. Quando o Tesouro suspende a negociação (mercado agitado),
    // o arquivo traz só o Selic e o Reserva: isso não é defeito nosso (16/11/2026)
    const semData = j.titulos.filter((t) => !/^\d{2}\/\d{2}\/\d{4}$/.test(t.vencimento || ''));
    return semData.length ? 'títulos sem data de vencimento (o CSV do Tesouro mudou?)' : '';
  }],
  ['Boletim Focus (/focus)', API + '/focus?full=1', (j) => (temLista(j.anuais) ? '' : 'sem expectativas')],
  ['Minério de ferro (/minerio)', API + '/minerio', (j) => (j.valor > 0 ? '' : 'sem preço')],
  ['CDS Brasil (/cds)', API + '/cds', (j) => (j.valor > 0 ? '' : 'sem valor')],
  ['Banco Central SGS (/bcb)', API + '/bcb?c=432&q=' + encodeURIComponent('/ultimos/1'), (j) => (temLista(j) && j[0].valor ? '' : 'série vazia')],
  ['Dólar reserva Twelve Data (/td)', API + '/td?s=' + encodeURIComponent('USD/BRL'), (j) => (j.cotacoes && j.cotacoes['USD/BRL'] && j.cotacoes['USD/BRL'].valor > 0 ? '' : 'sem cotação')],
  ['IBGE SIDRA (/sidra)', API + '/sidra?q=ipca12', (j) => (temLista(j) && j.length > 1 ? '' : 'tabela vazia')],
  ['Balanços EUA (/finnhub/earnings)', API + `/finnhub/earnings?from=${daqui(0)}&to=${daqui(7)}`, (j) => (j.fonte ? '' : 'resposta sem fonte')],
  ['Fundamentos EUA (/finnhub/fund)', API + '/finnhub/fund?s=AAPL', (j) => (j.fonte ? '' : 'resposta sem fonte')],
  ['Notícias (worker de notícias)', NEWS, null, (t) => (t.length > 50 ? '' : 'resposta vazia')],
  ['Fluxo de investidores B3 (GitHub)', 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/fluxo/fluxo.json',
    (j) => (!temLista(j.dias) ? 'sem pregões' : (Date.now() - Date.parse(j.dias[j.dias.length - 1].data)) / 86400000 > 8 ? 'último pregão com mais de 8 dias' : '')],
  ['Posição dos especuladores CFTC (GitHub)', 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/posicoes/cot.json',
    (j) => { const ss = temLista(j.mercados) && j.mercados[0].semanas; return !temLista(ss) ? 'sem mercados' : (Date.now() - Date.parse(ss[ss.length - 1].d)) / 86400000 > 17 ? 'relatório com mais de 17 dias' : ''; }],
  ['Carteiras 13F SEC (GitHub)', 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/posicoes/13f.json',
    (j) => (temLista(j.fundos) ? '' : 'sem fundos')],
  ['Agenda de balanços B3 (GitHub)', 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/balancos-br/agenda.json',
    (j) => (temLista(j.proximos) || temLista(j.divulgados) ? (Date.now() - Date.parse(j.gerado)) / 86400000 > 5 ? 'agenda com mais de 5 dias' : '' : 'agenda vazia')],
  ['Fundamentos B3 (GitHub)', 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/fundamentos/index.json',
    (j) => (temLista(j.empresas) ? '' : 'índice sem empresas')]
];

async function testa([nome, url, valJson, valTexto]) {
  const t0 = Date.now();
  try {
    const r = await fetch(await comPasse(url), { headers: HDR, signal: AbortSignal.timeout(25000) });
    const texto = await r.text();
    const ms = Date.now() - t0;
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try { const e = JSON.parse(texto).error; if (e) msg += ': ' + e; } catch {}
      return { nome, ok: false, ms, msg };
    }
    let erro = '';
    if (valJson) {
      let j;
      try { j = JSON.parse(texto); } catch { return { nome, ok: false, ms, msg: 'resposta não é JSON' }; }
      erro = j && j.error ? String(j.error) : valJson(j);
    } else if (valTexto) erro = valTexto(texto);
    return { nome, ok: !erro, ms, msg: erro || 'ok' };
  } catch (e) {
    return { nome, ok: false, ms: Date.now() - t0, msg: e.name === 'TimeoutError' ? 'sem resposta em 25 s' : String(e.message || e) };
  }
}

// 14/12/2026 (pedido do Dante): o Boletim Focus só sai na segunda às 8h25. Fora da janela de segunda entre 8h30 e
// 9h30 (Brasília) a rota do Focus não é testada: o Banco Central recusa pedidos da Cloudflare em vários horários
// (HTTP 403) e isso só gerava aviso no Telegram, sem relatório novo para conferir.
export function testaFocusAgora(agora = new Date()) {
  const br = new Date(agora.getTime() - 3 * 3600000), min = br.getUTCHours() * 60 + br.getUTCMinutes();
  return br.getUTCDay() === 1 && min >= 8 * 60 + 30 && min <= 9 * 60 + 30;
}
const focusHoje = testaFocusAgora();
for (let i = ROTAS.length - 1; i >= 0; i--) if (!focusHoje && /^Boletim Focus/.test(ROTAS[i][0])) ROTAS.splice(i, 1);
let res = await Promise.all(ROTAS.map(testa));
// quem falhou tem uma segunda chance depois de 45 s (evita alarme por soluço de rede)
const falhas1 = res.map((r, i) => (r.ok ? -1 : i)).filter((i) => i >= 0);
if (falhas1.length) {
  await new Promise((ok) => setTimeout(ok, 45000));
  const de_novo = await Promise.all(falhas1.map((i) => testa(ROTAS[i])));
  falhas1.forEach((i, k) => { res[i] = de_novo[k]; });
}

// 14/12/2026: avisar só o que dura. Uma rota entra na lista de problemas depois de 2 rodadas seguidas falhando
// (3 para Banco Central, Tesouro e IBGE, que recusam a Cloudflare por algumas horas e o site cobre com a última
// resposta boa) e só sai depois de 2 rodadas seguidas funcionando. O estado vem da rodada anterior (cache do GitHub).
export function aplicarEstado(res, antes = {}) {
  const depois = {};
  const limite = (nome) => (/Banco Central|Tesouro|SIDRA|Focus/.test(nome) ? 3 : 2);
  const lista = res.map((r) => {
    const e = { f: 0, ok: 0, ativo: false, ...(antes[r.nome] || {}) };
    if (r.ok) { e.ok += 1; e.f = 0; if (e.ativo && e.ok >= 2) e.ativo = false; }
    else { e.f += 1; e.ok = 0; if (e.f >= limite(r.nome)) e.ativo = true; }
    depois[r.nome] = e;
    if (!e.ativo) return null;
    return r.ok ? { ...r, ok: false, msg: 'voltou a responder; confirmando na próxima rodada' } : r;
  });
  return { avisar: lista.filter(Boolean), estado: depois };
}
const ARQ_ESTADO = process.env.VIGIA_ESTADO || 'vigia-estado.json';
let estadoAntes = {};
try { estadoAntes = JSON.parse(readFileSync(ARQ_ESTADO, 'utf8')); } catch (e) { /* primeira rodada */ }
const { avisar: confirmadas, estado: estadoNovo } = aplicarEstado(res, estadoAntes);
writeFileSync(ARQ_ESTADO, JSON.stringify(estadoNovo));
const quando = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const linhas = res.map((r) => `| ${r.ok ? 'OK' : '**FALHOU**'} | ${r.nome} | ${r.msg.replace(/\|/g, '/').slice(0, 160)} | ${r.ms} ms |`);
const tabela = ['| Situação | Rota | Detalhe | Tempo |', '|---|---|---|---|', ...linhas].join('\n');
const falhas = confirmadas; // só as que passaram do limite de rodadas seguidas (a tabela mostra todas)
const resumo = falhas.length
  ? `Vigia de ${quando} (Brasília): ${falhas.length} de ${res.length} verificações falharam.\n\n${tabela}`
  : `Vigia de ${quando} (Brasília): tudo funcionando (${res.length} verificações).\n\n${tabela}`;

console.log(resumo);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, resumo + '\n');
writeFileSync(process.env.VIGIA_OUT || 'vigia-resultado.json', JSON.stringify({
  quando, total: res.length, falhas: falhas.map((r) => r.nome), resumo,
  detalhes: falhas.map((r) => `${r.nome}: ${r.msg.slice(0, 120)}`),
}));
