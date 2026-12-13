/* Relatório semanal do Mercado Macro (29/11/2026): /semana (a mais recente) e /semana/AAAA-MM-DD.
   Os números vêm de terminal/semanal/AAAA-MM-DD.json, gravado toda sexta pelo robô .github/workflows/semanal.yml
   (terminal/semanal/gerar_semanal.py). O texto vem do Resumo semanal publicado no terminal, quando é da mesma semana.
   Gráficos em SVG montados aqui mesmo, sem biblioteca. Botão "Baixar PDF" = impressão do navegador (uma página por bloco). */

const SITE = 'https://mercadomacro.com.br';
const RAW = 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/semanal/';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MES3 = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const COR = { tinta: '#0b1f3a', azul: '#2f6fb5', laranja: '#e8912d', verde: '#178a52', vermelho: '#c2372c', cinza: '#8a94a6', grade: '#e6e9ef', claro: '#5f6b80' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, c = 1) => (v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
const pct = (v, c = 1) => (v == null ? '—' : (v > 0 ? '+' : '') + num(v, c) + '%');
const dm = (d) => `${Number(d.slice(8, 10))}/${d.slice(5, 7)}`;
const ms = (d) => Date.parse(d + 'T12:00:00Z');
export function nomeSemana(a, b) {
  const [ya, ma, da] = a.split('-').map(Number), [yb, mb, db] = b.split('-').map(Number);
  return ma === mb ? `${da} a ${db} de ${MESES[mb - 1]}` : `${da} de ${MESES[ma - 1]} a ${db} de ${MESES[mb - 1]}` + (ya !== yb ? ` de ${yb}` : '');
}

// nomes de setor da CVM encurtados para caber no gráfico ("Construção Civil, Mat. Constr. e Decoração" → "Construção Civil")
export const setorCurto = (n) => { const t = String(n || '').replace(/^Emp\. Adm\. Part\. - /i, '').split(',')[0].replace(/\s+/g, ' ').trim().slice(0, 28); return t.charAt(0).toUpperCase() + t.slice(1); };
// setores com o mesmo nome curto viram um só (média ponderada pelo número de ações)
export function juntarSetores(lista) {
  const g = new Map();
  for (const [nome, v, n = 1] of lista || []) { const k = setorCurto(nome), a = g.get(k) || [0, 0]; g.set(k, [a[0] + v * n, a[1] + n]); }
  return [...g].map(([k, [soma, n]]) => [k, Math.round(soma / n * 100) / 100]).sort((a, b) => b[1] - a[1]);
}
// tópico da capa: no máximo duas frases e uns 300 caracteres, para a capa caber numa página
export function encurtar(t, max = 300) {
  // frase termina em . ! ? seguido de espaço e maiúscula (o ponto de "176.573" não conta)
  const f = String(t || '').match(/[\s\S]*?[.!?](?=\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ]|\s*$)\s*/g) || [String(t || '')];
  let o = '';
  for (const x of f.slice(0, 2)) { if ((o + x).length > max && o) break; o += x; }
  o = o.trim();
  return o.length > max ? o.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : o;
}

// nomes dos eventos da agenda em português (a fonte vem em inglês)
const EVENTOS = [
  [/^Non Farm Payrolls/i, 'Payroll (vagas fora do setor agrícola)'], [/^Unemployment Rate/i, 'Taxa de desemprego'],
  [/^JOLTs Job Openings/i, 'Vagas em aberto (JOLTS)'], [/^Initial Jobless Claims/i, 'Pedidos de seguro-desemprego'], [/^ADP Employment Change/i, 'Emprego privado ADP'],
  [/^ISM Manufacturing PMI/i, 'PMI industrial ISM'], [/^ISM Services PMI/i, 'PMI de serviços ISM'], [/^ISM Non-Manufacturing PMI/i, 'PMI de serviços ISM'],
  [/^S&P Global Services PMI/i, 'PMI de serviços S&P Global'], [/^S&P Global Manufacturing PMI/i, 'PMI industrial S&P Global'], [/^S&P Global Composite PMI/i, 'PMI composto S&P Global'],
  [/^RatingDog Manufacturing PMI/i, 'PMI industrial RatingDog'], [/^RatingDog Services PMI/i, 'PMI de serviços RatingDog'], [/^NBS Manufacturing PMI/i, 'PMI industrial oficial'], [/^NBS Non Manufacturing PMI/i, 'PMI não industrial oficial'],
  [/^Michigan Consumer Sentiment/i, 'Confiança do consumidor Michigan'], [/^CB Consumer Confidence/i, 'Confiança do consumidor Conference Board'],
  [/^Core PCE Price Index/i, 'Núcleo do PCE'], [/^PCE Price Index/i, 'Inflação PCE'], [/^Core Inflation Rate/i, 'Núcleo da inflação'], [/^Inflation Rate/i, 'Inflação'], [/^Core CPI/i, 'Núcleo da inflação ao consumidor'], [/^CPI/i, 'Inflação ao consumidor'], [/^PPI/i, 'Inflação ao produtor'],
  [/^IPC-Fipe Inflation/i, 'IPC-Fipe'], [/^IPCA-15/i, 'IPCA-15'], [/^IPCA/i, 'IPCA'], [/^IGP-M/i, 'IGP-M'],
  [/^GDP Growth Rate/i, 'PIB'], [/^GDP/i, 'PIB'], [/^Industrial Production/i, 'Produção industrial'], [/^Retail Sales/i, 'Vendas no varejo'], [/^Balance of Trade/i, 'Balança comercial'], [/^Current Account/i, 'Conta corrente'],
  [/^Fed Interest Rate Decision/i, 'Decisão de juros do Fed'], [/^ECB Interest Rate Decision/i, 'Decisão de juros do BCE'], [/^Interest Rate Decision/i, 'Decisão de juros'], [/^Selic|^BCB Interest Rate/i, 'Decisão da Selic (Copom)'],
  [/^FOMC Minutes/i, 'Ata do Fomc'], [/^Copom Minutes/i, 'Ata do Copom'], [/^Fed Chair (.+) Speech/i, 'Discurso do presidente do Fed, $1'], [/^ECB President (.+) Speech/i, 'Discurso da presidente do BCE, $1'],
  [/^Unemployment Rate/i, 'Taxa de desemprego'], [/^Caged|^Net Payrolls|Formal Job Creation/i, 'Caged (empregos formais)'], [/^Focus/i, 'Boletim Focus'],
];
// calendário em português (Investing BR, desde 12/2026): "(Oct)" vira "(out)", "(Mensal)" vira "(no mês)" etc.
const MES_EN = { Jan: 'jan', Feb: 'fev', Mar: 'mar', Apr: 'abr', May: 'mai', Jun: 'jun', Jul: 'jul', Aug: 'ago', Sep: 'set', Oct: 'out', Nov: 'nov', Dec: 'dez' };
export function eventoPtBr(s) {
  return String(s || '').replace(/\((Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\)/g, (m, x) => `(${MES_EN[x]})`)
    .replace(/\(Q([1-4])\)/g, '($1º tri)').replace(/\(Mensal\)/gi, '(no mês)').replace(/\(Anual\)/gi, '(em 12 meses)').replace(/\(Trimestral\)/gi, '(no trimestre)')
    .replace(/\bde do\b/g, 'do').replace(/^PIB do Brasil/i, 'PIB').replace(/\s+/g, ' ').trim();
}
// valores do calendário: "-55,000B" -> "−55 bi", "77,50K" -> "77,5 mil", "7,490M" -> "7,49 mi"; o resto fica como veio
export function valorPt(v) {
  const m = String(v || '').trim().match(/^(-?)(\d+(?:,\d+)?)\s*([KMB])$/i);
  if (!m) return String(v || '').trim();
  const n = Number(m[2].replace(',', '.'));
  const txt = n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return (m[1] ? '−' : '') + txt + { K: ' mil', M: ' mi', B: ' bi' }[m[3].toUpperCase()];
}
// fica de fora da agenda: posição de especuladores (CFTC), que sai toda sexta e não é dado da economia
export const AGENDA_FORA = /posi[çc][õo]es l[íi]quidas de especuladores|\bCFTC\b/i;
export function eventoPt(t) {
  const s = eventoPtBr(String(t || '').trim());
  for (const [re, pt] of EVENTOS) {
    if (re.test(s)) {
      const resto = s.replace(re, '').trim();
      const marca = [/\bMoM\b/.test(resto) && 'no mês', /\bYoY\b/.test(resto) && 'em 12 meses', /\bQoQ\b/.test(resto) && 'no trimestre', /\b(Flash|Prel)\b/i.test(resto) && 'prévia', /\bFinal\b/.test(resto) && 'final'].filter(Boolean);
      return s.replace(re, pt).replace(resto, '').trim() + (marca.length ? ` (${marca.join(', ')})` : '');
    }
  }
  return s;
}

/* ---------- gráficos ---------- */
// barras horizontais: rows = [[rótulo, valor]], destaque = rótulo pintado de laranja
export function barras(rows, { w = 520, linha = 22, destaque = null, sufixo = '%', cores = 'sinal', rotulo = 150 } = {}) {
  if (!rows?.length) return '<p class="vazio">Sem dados nesta semana.</p>';
  const h = rows.length * linha + 8;
  const neg = Math.max(0, ...rows.map((r) => -r[1])), pos = Math.max(0, ...rows.map((r) => r[1])), total = neg + pos || 1;
  const area = w - rotulo - 56, zero = rotulo + 6 + area * neg / total, esc1 = area / total;
  const barrasSvg = rows.map(([r, v], i) => {
    const y = 4 + i * linha, bw = Math.max(1, Math.abs(v) * esc1), x = v >= 0 ? zero : zero - bw;
    const cor = destaque && r === destaque ? COR.laranja : cores === 'sinal' ? (v >= 0 ? COR.verde : COR.vermelho) : COR.cinza;
    // valor negativo escrito à direita do zero (à esquerda ele batia no nome da ação)
    const tx = v >= 0 ? x + bw + 5 : zero + 5, anc = 'start';
    return `<text x="${rotulo - 8}" y="${y + linha / 2 + 4}" text-anchor="end" class="r">${esc(r)}</text><rect x="${x.toFixed(1)}" y="${y + 3}" width="${bw.toFixed(1)}" height="${linha - 7}" rx="2" fill="${cor}"/><text x="${tx.toFixed(1)}" y="${y + linha / 2 + 4}" text-anchor="${anc}" class="v">${esc(pct(v))}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" class="g" role="img"><line x1="${zero}" x2="${zero}" y1="0" y2="${h}" stroke="${COR.grade}"/>${barrasSvg}</svg>`;
}

// linhas por data: series = [{ nome, cor, pts: [[AAAA-MM-DD, valor]] }]
export function linhas(series, { w = 520, h = 240, fmt = (v) => num(v, 0), rotulos = false, area = false, ticks = 5, xfmt = null } = {}) {
  const todos = series.flatMap((s) => s.pts);
  if (todos.length < 2) return '<p class="vazio">Sem dados nesta semana.</p>';
  const L = 52, R = rotulos ? 36 : 14, T = rotulos ? 22 : 10, B = 26;
  const xs = todos.map((p) => ms(p[0])), ys = todos.map((p) => p[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (x1 === x0) x1 = x0 + 1;
  const pad = (y1 - y0) * 0.12 || Math.abs(y1) * 0.05 || 1; y0 -= pad; y1 += pad;
  const X = (d) => L + (ms(d) - x0) / (x1 - x0) * (w - L - R), Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (h - T - B);
  const gy = Array.from({ length: ticks }, (_, i) => y0 + (y1 - y0) * (i + 0.5) / ticks);
  const grade = gy.map((v) => `<line x1="${L}" x2="${w - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${COR.grade}"/><text x="${L - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="t">${esc(fmt(v))}</text>`).join('');
  // marcas no eixo x: até 6, nas datas da série mais longa
  const base = series.reduce((a, s) => (s.pts.length > a.length ? s.pts : a), []);
  const passo = Math.max(1, Math.ceil(base.length / 6));
  const fx = xfmt || ((d) => (x1 - x0 > 200 * 864e5 ? `${MES3[Number(d.slice(5, 7)) - 1]}/${d.slice(2, 4)}` : dm(d)));
  // marcas sem encavalar: a última vence a anterior se ficarem a menos de 40 px; a primeira e a última alinhadas pela borda
  const sel = base.filter((_, i) => i % passo === 0 || i === base.length - 1).map((p) => p[0]);
  if (sel.length > 1 && X(sel.at(-1)) - X(sel.at(-2)) < 40) sel.splice(sel.length - 2, 1);
  for (let i = sel.length - 1; i > 0; i--) if (fx(sel[i]) === fx(sel[i - 1])) sel.splice(i - 1, 1);
  const marcas = sel.map((d, i) => `<text x="${X(d).toFixed(1)}" y="${h - 8}" text-anchor="${i === 0 && sel.length > 1 ? 'start' : i === sel.length - 1 && sel.length > 1 ? 'end' : 'middle'}" class="t">${esc(fx(d))}</text>`).join('');
  const caminhos = series.map((s) => {
    if (!s.pts.length) return '';
    const d = s.pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('');
    const ar = area ? `<path d="${d}L${X(s.pts.at(-1)[0]).toFixed(1)} ${h - B}L${X(s.pts[0][0]).toFixed(1)} ${h - B}Z" fill="${s.cor}" fill-opacity=".08"/>` : '';
    const pts = rotulos ? s.pts.map((p) => `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="3" fill="${s.cor}"/><text x="${X(p[0]).toFixed(1)}" y="${(Y(p[1]) - 8).toFixed(1)}" text-anchor="middle" class="v">${esc(fmt(p[1]))}</text>`).join('') : '';
    return `${ar}<path d="${d}" fill="none" stroke="${s.cor}" stroke-width="${s.grossa ? 2.4 : 1.8}" stroke-linejoin="round"/>${pts}`;
  }).join('');
  const leg = series.length > 1 ? `<div class="leg">${series.map((s) => `<span><i style="background:${s.cor}"></i>${esc(s.nome)}</span>`).join('')}</div>` : '';
  return `<svg viewBox="0 0 ${w} ${h}" class="g" role="img">${grade}${marcas}${caminhos}</svg>${leg}`;
}

/* ---------- texto do Resumo semanal (o mesmo formato da aba) ---------- */
export function blocosDoResumo(txt) {
  const linhasT = String(txt || '').split('\n');
  const titulo = (linhasT.find((l) => l.trim()) || '').replace(/\*/g, '').trim();
  const blocos = [], intro = [];
  let atual = null, comecou = false;
  for (const l0 of linhasT) {
    const l = l0.trim();
    if (!l) continue;
    if (!comecou) { comecou = true; continue; }
    const m = l.match(/^(?:\S{1,3}\s+)?\*\*(.+?)\*\*$/);
    if (m) { atual = { h: m[1].trim(), p: [] }; blocos.push(atual); continue; }
    (atual ? atual.p : intro).push(l.replace(/^📊\s*/, '').replace(/\*\*/g, ''));
  }
  return { titulo, intro, blocos };
}
// o resumo é da semana do relatório? compara os números de dia e o ano do título ("Semana de 23 a 27 de novembro de 2026")
export function mesmaSemana(titulo, seg, fim) {
  const m = String(titulo).toLowerCase().match(/semana de (.*?\d{4})/);
  if (!m) return false;
  const nums = (m[1].match(/\d+/g) || []).map(Number);
  return nums.includes(Number(seg.slice(8, 10))) && nums.includes(Number(fim.slice(8, 10))) && nums.includes(Number(fim.slice(0, 4)));
}
// 01/12/2026: o texto escrito no meio da semana ("até quarta-feira, o Ibovespa...") trazia números velhos para a capa.
// Só vale o resumo gravado depois do fechamento do último pregão (17h de Brasília) e sem cara de parcial.
export function resumoFinal(v, fim) {
  if (!v || !v.txt) return false;
  if (v.ts && v.ts < Date.parse(fim + 'T20:00:00Z')) return false;
  return !/\b(at[ée] (segunda|ter[çc]a|quarta|quinta)(-feira)?|na parcial|parcial da semana|semana parcial)\b/i.test(v.txt);
}
async function resumoDaSemana(env, seg, fim) {
  try {
    const r = await env.DB.prepare("SELECT chave, valor FROM config WHERE chave IN ('resumo_semanal', 'resumo_semanal_hist')").all();
    const itens = [];
    for (const x of r.results || []) {
      const v = JSON.parse(x.valor);
      if (Array.isArray(v)) itens.push(...v); else if (v) itens.push(v);
    }
    const ok = itens.filter((v) => v && v.txt && mesmaSemana(blocosDoResumo(v.txt).titulo, seg, fim) && resumoFinal(v, fim)).sort((a, b) => (b.ts || 0) - (a.ts || 0))[0];
    return ok ? blocosDoResumo(ok.txt) : null;
  } catch (e) { return null; }
}

/* ---------- página ---------- */
async function lerJson(nome) {
  const r = await fetch(RAW + nome, { cf: { cacheTtl: 600, cacheEverything: true }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

export const CSS = `*{box-sizing:border-box}body{margin:0;background:#eef1f5;color:${COR.tinta};font:15px/1.5 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
a{color:${COR.azul}}.wrap{max-width:1120px;margin:0 auto;padding:16px}
.barra{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:4px 0 14px}.barra img{height:30px;width:auto}.barra .sp{flex:1}
.barra a.bt,.barra button{font:600 14px Inter,system-ui,sans-serif;border:1px solid #c9d1de;background:#fff;color:${COR.tinta};border-radius:8px;padding:8px 14px;cursor:pointer;text-decoration:none}
.barra button.pdf{background:${COR.tinta};color:#fff;border-color:${COR.tinta}}
.pg{background:#fff;border-radius:10px;box-shadow:0 1px 3px rgba(11,31,58,.08);margin:0 0 18px;overflow:hidden}
.cab{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding:16px 22px 9px;border-bottom:3px solid ${COR.laranja}}
.cab h2{margin:0;font-size:22px;letter-spacing:-.01em}.cab h2 small{display:block;font-size:14px;font-weight:500;color:${COR.claro};margin-top:2px}
.cab .d{text-align:right;font-size:12px;color:${COR.claro};white-space:nowrap}.cab .d b{display:block;color:${COR.tinta};font-size:13px}
.capa .cab{background:${COR.tinta};color:#fff;border-bottom-color:${COR.laranja}}.capa .cab h2{font-size:26px}.capa .cab h2 small,.capa .cab .d{color:#b9c4d6}.capa .cab .d b{color:#fff}
.capa .tag{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${COR.laranja};margin-bottom:6px}
.cp{padding:12px 22px 16px}.col2{display:grid;grid-template-columns:1fr 1fr;gap:20px}.col3{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:0 0 14px}.kpi{border:1px solid ${COR.grade};border-radius:6px;padding:8px 11px}
.kpi span{display:block;font-size:11.5px;color:${COR.claro};text-transform:uppercase;letter-spacing:.06em;font-weight:600}.kpi b{display:block;font-size:20px;margin-top:2px;font-variant-numeric:tabular-nums}
.kpi em{font-style:normal;font-weight:700;font-size:13px}.up{color:${COR.verde}}.dn{color:${COR.vermelho}}
ul.top{margin:0;padding-left:18px}ul.top li{margin:0 0 7px;font-size:13.5px;line-height:1.45}ul.top li b{color:${COR.tinta}}
h3{font-size:13px;margin:0 0 6px;padding-bottom:4px;border-bottom:1px solid ${COR.grade};text-transform:uppercase;letter-spacing:.05em;color:${COR.claro}}
.g{width:100%;height:auto;display:block}.g text{font:11px Inter,system-ui,sans-serif;fill:${COR.tinta}}.g .t{fill:${COR.claro};font-size:10.5px}.g .v{font-weight:600;font-size:10.5px}.g .r{font-size:11px}
.leg{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:${COR.claro};margin-top:4px}.leg i{display:inline-block;width:12px;height:3px;border-radius:2px;margin-right:5px;vertical-align:middle}
.fonte{font-size:10.5px;color:${COR.claro};padding:7px 22px 10px;border-top:1px solid ${COR.grade}}
table.t{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}table.t th{font-size:11px;color:${COR.claro};text-align:right;padding:5px 6px;border-bottom:1px solid ${COR.grade};font-weight:600}
table.t th:first-child,table.t td:first-child{text-align:left}table.t td{text-align:right;padding:4px 6px;border-bottom:1px solid #eef1f5}
table.t td.p{background:rgba(23,138,82,.12)}table.t td.n{background:rgba(194,55,44,.11)}
.ag{display:grid;grid-template-columns:repeat(5,1fr);border:1px solid ${COR.grade};border-radius:8px;overflow:hidden}.ag>div{border-left:1px solid ${COR.grade};min-height:160px}.ag>div:first-child{border-left:0}
.ag h4{margin:0;background:${COR.tinta};color:#fff;font-size:12.5px;text-align:center;padding:7px 4px}.ag ul{margin:0;padding:8px 10px 10px 22px;font-size:12.5px}.ag li{margin:0 0 6px}.ag li span{color:${COR.claro};font-size:11.5px}
.txt p{margin:0 0 10px;font-size:14px}
table.emp td.mc{text-align:left;font-size:12px;line-height:1.35}table.emp td span,table.emp2 td span{color:${COR.claro};font-size:11px}table.emp th:nth-child(3){text-align:left}table.emp2 td:nth-child(2),table.emp2 th:nth-child(2){text-align:left}
table.merc td,table.merc th{padding:4px 6px}table.merc td.up{color:${COR.verde};font-weight:600}table.merc td.dn{color:${COR.vermelho};font-weight:600}
table.t tr.gr td{background:#f4f6f9;color:${COR.claro};font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;text-align:left;padding:5px 6px}
table.ag2 td:nth-child(2),table.ag2 td:nth-child(3),table.ag2 th:nth-child(2),table.ag2 th:nth-child(3){text-align:left}table.ag2 tr.alto td{font-weight:700}table.ag2 td.vz{text-align:left;color:${COR.claro}}.vazio{color:${COR.claro};font-size:13px;margin:6px 0}
.aviso{font-size:12px;color:${COR.claro}}
@media (max-width:820px){.col2,.col3{grid-template-columns:1fr}.kpis{grid-template-columns:1fr 1fr}.ag{grid-template-columns:1fr}.ag>div{border-left:0;border-top:1px solid ${COR.grade};min-height:0}.cab{flex-direction:column}.cab .d{text-align:left}}
@page{size:A4 landscape;margin:8mm}
@media print{html{zoom:.74}body{background:#fff}.pg{break-inside:avoid}.wrap{max-width:none;padding:0}.barra{display:none}.pg{box-shadow:none;border:1px solid ${COR.grade};break-after:page;page-break-after:always;margin:0}.pg:last-child{break-after:auto}
.col2{grid-template-columns:1fr 1fr}.col3{grid-template-columns:repeat(3,1fr)}.kpis{grid-template-columns:repeat(4,1fr)}.ag{grid-template-columns:repeat(5,1fr)}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`;

function cabecalho(titulo, sub, d) {
  return `<div class="cab"><h2>${esc(titulo)}${sub ? `<small>${esc(sub)}</small>` : ''}</h2><div class="d"><b>${esc(d)}</b>Mercado Macro · Resumo semanal</div></div>`;
}
const nomeTipo = { estrangeiro: 'Estrangeiro', institucional: 'Institucional', if: 'Inst. financeira', pf: 'Pessoa física', outros: 'Outros' };
const corTipo = { estrangeiro: COR.azul, institucional: COR.laranja, if: COR.cinza, pf: COR.verde, outros: '#9b6bd1' };

// tópicos da capa feitos só com os números finais da semana (sem texto do Resumo, ou com ele ainda parcial)
export function topicosDosNumeros(r) {
  const ib = r.ibov || {}, dol = r.dolar || {}, out = [];
  const mundo = (r.mundo || []).filter((x) => !x[0].startsWith('Ibovespa'));
  const lider = r.mundo?.[0]?.[0]?.startsWith('Ibovespa');
  if (ib.v != null) out.push(`O Ibovespa ${ib.sem >= 0 ? 'subiu' : 'caiu'} ${num(Math.abs(ib.sem), 1)}% na semana, aos ${num(ib.v, 0)} pontos` + (ib.usd != null ? `; em dólares, ${pct(ib.usd)}${lider && mundo.length ? ', o melhor desempenho entre as bolsas acompanhadas' : ''}` : '') + '.');
  const pre = r.curva?.atual?.pre || [], preS = r.curva?.semana?.pre || [];
  const lg = pre.at(-1), lgS = lg && preS.find((x) => x[0] === lg[0]);
  const pb = lgS ? Math.round((lg[1] - lgS[1]) * 100) : null;
  if (dol.v != null) out.push(`O dólar ${dol.sem <= 0 ? 'caiu' : 'subiu'} ${num(Math.abs(dol.sem), 1)}%, a R$ ${num(dol.v, 2)}` + (lg && pb != null && pb !== 0 ? `, e os juros prefixados ${pb < 0 ? 'recuaram' : 'subiram'}: o Prefixado ${lg[0].slice(0, 4)} ${pb < 0 ? 'caiu' : 'subiu'} ${Math.abs(pb)} pb, a ${num(lg[1], 2)}% ao ano` : '') + '.');
  const mk = (n) => (r.mercados || []).find((x) => x[0] === n);
  const ny = ['S&P 500', 'Nasdaq', 'Dow Jones'].map(mk).filter((x) => x && x[3] != null);
  const t10 = mk('Treasury 10 anos (%)');
  if (ny.length) out.push(`Em Nova York, ${ny.map((x) => `${x[0]} ${pct(x[3])}`).join(', ')}` + (t10 && t10[3] != null ? `; o juro do Treasury de 10 anos ${t10[3] <= 0 ? 'caiu' : 'subiu'} ${Math.abs(t10[3])} pb, a ${num(t10[2], 2)}%` : '') + '.');
  else if (mundo.length) out.push(`Lá fora, em dólares: ${mundo.slice(0, 3).map((x) => `${x[0].replace(/ \(.*\)/, '')} ${pct(x[1])}`).join(', ')}.`);
  const m = r.acoes?.melhores?.[0], p = r.acoes?.piores?.at(-1), st = juntarSetores(r.setores || []);
  if (m && p) out.push(`Entre as ações do Ibovespa, ${m[0]} liderou as altas (${pct(m[1])}) e ${p[0]} teve a maior queda (${pct(p[1])})` + (st.length > 1 ? `; por setor, ${st[0][0]} foi o melhor (${pct(st[0][1])}) e ${st.at(-1)[0]} o pior (${pct(st.at(-1)[1])})` : '') + '.');
  return out.slice(0, 4);
}

// tabela "Mercados na semana" (padrão Bloomberg): fechamento e variação na semana, no mês e no ano
const GRUPO_MERC = { bolsa: 'Bolsas', moeda: 'Moedas', juros: 'Juros dos EUA', commod: 'Commodities e cripto' };
function manchMundo(r) {
  const m = r.mundo || [];
  if (!m.length) return 'Bolsas do mundo na semana, em dólares';
  return `${m[0][0].replace(/ \(.*\)/, '')} lidera entre as bolsas do mundo, com ${pct(m[0][1])} em dólares`;
}
export function tabelaMercados(lista, fimIso) {
  if (!lista?.length) return '';
  const mes = MESES[Number(fimIso.slice(5, 7)) - 1];
  // juros: queda em verde (como na curva do Tesouro); o resto, alta em verde
  const cel = (v, juros) => v == null ? '<td>—</td>' : `<td class="${(juros ? -v : v) > 0 ? 'up' : (juros ? -v : v) < 0 ? 'dn' : ''}">${juros ? (v > 0 ? '+' : '') + num(v, 0) + ' pb' : pct(v)}</td>`;
  let grupo = '', linhasT = '';
  for (const [nome, tipo, v, sem, mesV, ano] of lista) {
    if (tipo !== grupo) { grupo = tipo; linhasT += `<tr class="gr"><td colspan="5">${esc(GRUPO_MERC[tipo] || tipo)}</td></tr>`; }
    const casas = tipo === 'juros' ? 2 : tipo === 'moeda' ? (v < 10 ? 4 : 2) : v >= 10000 ? 0 : 2;
    linhasT += `<tr><td>${esc(nome)}</td><td>${num(v, casas)}</td>${cel(sem, tipo === 'juros')}${cel(mesV, tipo === 'juros')}${cel(ano, tipo === 'juros')}</tr>`;
  }
  return `<table class="t merc"><tr><th>Ativo</th><th>Fechamento</th><th>Semana</th><th>Em ${esc(mes)}</th><th>No ano</th></tr>${linhasT}</table>`;
}
// curva do Tesouro em tabela: taxa e variação em pontos-base na semana e no mês
export function tabelaCurva(cv) {
  if (!cv?.atual) return '';
  const linhasT = [];
  for (const [k, rot] of [['pre', 'Prefixado'], ['ipca', 'IPCA+']]) {
    for (const [venc, taxa] of cv.atual[k] || []) {
      const s0 = (cv.semana?.[k] || []).find((x) => x[0] === venc), m0 = (cv.mes?.[k] || []).find((x) => x[0] === venc);
      const pb = (x) => { if (!x) return '<td>—</td>'; const d = Math.round((taxa - x[1]) * 100); return `<td class="${d < 0 ? 'up' : d > 0 ? 'dn' : ''}">${d > 0 ? '+' : ''}${d} pb</td>`; };
      linhasT.push(`<tr><td>${rot} ${venc.slice(0, 4)}</td><td>${num(taxa, 2)}%</td>${pb(s0)}${pb(m0)}</tr>`);
    }
  }
  return linhasT.length ? `<table class="t merc"><tr><th>Título</th><th>Taxa</th><th>Semana</th><th>Um mês</th></tr>${linhasT.join('')}</table>` : '';
}

export function montarRelatorio(r, txt, manch = {}) {
  const [seg, fim] = r.semana, nome = nomeSemana(seg, fim), dataFim = `${Number(fim.slice(8, 10))} de ${MESES[Number(fim.slice(5, 7)) - 1]} de ${fim.slice(0, 4)}`;
  const parcial = r.dias && r.dias.length < 5 ? ` (${r.dias.length} ${r.dias.length === 1 ? 'pregão' : 'pregões'})` : '';
  const ib = r.ibov || {}, dol = r.dolar || {};
  const pre = (r.curva?.atual?.pre || []), preS = (r.curva?.semana?.pre || []);
  const longo = pre.at(-1), longoS = longo && preS.find((p) => p[0] === longo[0]);
  const kpis = [
    ['Ibovespa', `${num(ib.v, 0)} pts`, ib.sem],
    ['Ibovespa em dólares', ib.usd != null ? pct(ib.usd) : '—', null, null, 'na semana, com o câmbio'],
    ['Dólar', dol.v != null ? `R$ ${num(dol.v, 2)}` : '—', dol.sem],
    [longo ? `Prefixado ${longo[0].slice(0, 4)}` : 'Prefixado', longo ? `${num(longo[1], 2)}%` : '—', longoS ? null : null, longoS ? Math.round((longo[1] - longoS[1]) * 100) : null],
  ].map(([n, v, ch, pb, nota]) => `<div class="kpi"><span>${esc(n)}</span><b>${esc(v)}</b>${ch != null ? `<em class="${ch >= 0 ? 'up' : 'dn'}">${esc(pct(ch))} na semana</em>` : pb != null ? `<em class="${pb <= 0 ? 'up' : 'dn'}">${pb > 0 ? '+' : ''}${pb} pb na semana</em>` : `<em style="color:#5f6b80;font-weight:500">${nota ? esc(nota) : '&nbsp;'}</em>`}</div>`).join('');
  // tópicos da capa: o texto do Resumo semanal da mesma semana; sem ele, frases feitas com os números
  let topicos;
  if (txt) {
    const pega = (re) => txt.blocos.find((b) => re.test(b.h));
    const itens = [txt.intro[0], pega(/^ibovespa/i)?.p[0], pega(/juros|d[óo]lar/i)?.p[0], pega(/l[áa] fora/i)?.p[0], pega(/resumo da semana/i)?.p[0]].filter(Boolean);
    topicos = itens.slice(0, 4).map((p) => `<li>${esc(encurtar(p))}</li>`).join('');
  } else {
    topicos = topicosDosNumeros(r).map((t) => `<li>${esc(t)}</li>`).join('');
  }
  const tm = tabelaMercados(r.mercados, fim);
  const melhoresPiores = [...(r.acoes?.melhores || []), ...(r.acoes?.piores || []).filter((x) => !(r.acoes?.melhores || []).some((y) => y[0] === x[0]))];
  const fonte = (s) => `<div class="fonte">Fonte: ${s}. Conteúdo informativo, não é recomendação de investimento.</div>`;

  const capa = `<section class="pg capa">${`<div class="cab"><div><span class="tag">Resumo semanal da Bolsa</span><h2>Semana de ${esc(nome)}${parcial}${txt?.titulo ? `<small>${esc(txt.titulo.replace(/^semana de .*?\d{4}\s*(\([^)]*\))?\s*,?\s*/i, ''))}</small>` : ''}</h2></div><div class="d"><b>${esc(dataFim)}</b>mercadomacro.com.br</div></div>`}
<div class="cp"><div class="kpis">${kpis}</div><div class="col2"><div><h3>A semana em tópicos</h3><ul class="top">${topicos}</ul></div>
<div><h3>Ibovespa desde 2023</h3>${linhas([{ nome: 'Ibovespa', cor: COR.tinta, pts: ib.longo || [] }], { h: 210, area: true })}
<h3 style="margin-top:12px">${tm ? esc(manchMundo(r)) : 'Bolsas do mundo na semana, em dólares'}</h3>${barras((r.mundo || []).map((x) => [x[0], x[1]]), { destaque: 'Ibovespa (Brasil)', cores: 'cinza', rotulo: 160 })}</div></div></div>
${fonte('Mercado Macro, com dados da B3, Yahoo Finance e Tesouro Direto')}</section>`;

  const p1 = tm ? `<section class="pg">${cabecalho('Mercados na semana', `Fechamento de ${dm(fim)} e variação na semana, no mês e no ano`, dataFim)}<div class="cp col2">
<div>${tm}</div><div>${(() => { const ano = (r.mercados || []).filter((x) => x[1] !== 'juros' && x[5] != null).map((x) => [x[0], x[5]]).sort((a, b) => b[1] - a[1]);
  return ano.length ? `<h3>No ano, ${esc(ano[0][0])} lidera com ${pct(ano[0][1])}</h3>${barras(ano, { destaque: 'Ibovespa', rotulo: 150, linha: 20 })}<p class="aviso" style="margin-top:6px">Variação em ${fim.slice(0, 4)}, na moeda de cada ativo.</p>` : ''; })()}</div></div>
${fonte('Mercado Macro, com dados da B3 e do Yahoo Finance. Juros em pontos-base (1 pb = 0,01 ponto percentual)')}</section>` : '';
  const p2 = `<section class="pg">${cabecalho('Desempenho por setor e por ação', `Semana de ${nome}`, dataFim)}<div class="cp col2">
<div><h3>Setores do Ibovespa (média das ações)</h3>${barras(juntarSetores(r.setores), { rotulo: 170, linha: 19 })}</div>
<div><h3>Melhores e piores ações do Ibovespa</h3>${barras(melhoresPiores, { rotulo: 70, linha: 20 })}</div></div>
${fonte(`Mercado Macro, com dados da B3 e do Yahoo Finance; setores da CVM. ${r.acoes?.n || 0} ações do Ibovespa acompanhadas; o setor é a média simples das ações dele`)}</section>`;

  const pe = paginaEmpresas(r, manch, nome, dataFim, fonte);
  const cv = r.curva;
  const curvaSeries = cv ? [
    { nome: `Hoje (${dm(cv.datas[0])})`, cor: COR.tinta, pts: cv.atual.pre, grossa: true },
    { nome: `Semana anterior (${dm(cv.datas[1])})`, cor: COR.laranja, pts: cv.semana.pre },
    { nome: `Um mês antes (${dm(cv.datas[2])})`, cor: COR.cinza, pts: cv.mes.pre }] : [];
  const p3 = `<section class="pg">${cabecalho('Dólar e juros', `O dólar fechou a semana em ${dol.v != null ? 'R$ ' + num(dol.v, 2) : '—'} (${pct(dol.sem)})${longo ? `; o Prefixado ${longo[0].slice(0, 4)} pagava ${num(longo[1], 2)}% ao ano` : ''}`, dataFim)}<div class="cp col2">
<div><h3>${dol.v != null ? `Dólar ${dol.sem <= 0 ? 'cai' : 'sobe'} ${num(Math.abs(dol.sem), 1)}% na semana, a R$ ${num(dol.v, 2)}` : 'Dólar na semana (R$)'}</h3>${linhas([{ nome: 'Dólar', cor: COR.azul, pts: dol.serie || [] }], { h: 250, rotulos: true, fmt: (v) => num(v, 2) })}</div>
<div><h3>${longo && longoS ? `Curva prefixada ${longo[1] < longoS[1] ? 'cai' : 'sobe'}: ${longo[0].slice(0, 4)} ${longo[1] < longoS[1] ? '' : '+'}${Math.round((longo[1] - longoS[1]) * 100)} pb na semana` : 'Curva prefixada do Tesouro Direto (% ao ano, por vencimento)'}</h3>${linhas(curvaSeries, { h: 210, fmt: (v) => num(v, 1) + '%', xfmt: (d) => d.slice(0, 4) })}
${tabelaCurva(cv) ? `<h3 style="margin-top:12px">Taxas do Tesouro Direto e variação (pontos-base)</h3>${tabelaCurva(cv)}` : ''}</div></div>
${fonte('Mercado Macro, com dados do Yahoo Finance (dólar) e do Tesouro Direto (taxas de compra)')}</section>`;

  const fx = r.fluxo;
  const tabela = (linhasT, rot, fmt) => `<table class="t"><tr><th>${rot}</th>${fx.tipos.map((t) => `<th>${nomeTipo[t]}</th>`).join('')}</tr>${linhasT.map((l) => `<tr><td>${esc(l[0])}</td>${l.slice(1).map((v) => `<td class="${v > 0 ? 'p' : v < 0 ? 'n' : ''}">${esc(fmt(v))}</td>`).join('')}</tr>`).join('')}</table>`;
  const p4 = fx ? `<section class="pg">${cabecalho('Fluxo na B3 por tipo de investidor', `Dados até ${dm(fx.ate || fim)} (a B3 divulga com dois dias de atraso)`, dataFim)}<div class="cp col2">
<div><h3>Saldo acumulado em ${fim.slice(0, 4)} (R$ bilhões)</h3>${linhas(fx.tipos.map((t, i) => ({ nome: nomeTipo[t], cor: corTipo[t], pts: (fx.ano || []).map((l) => [l[0], l[i + 1]]) })), { h: 260, fmt: (v) => num(v, 0) })}</div>
<div><h3>Saldo por semana (R$ milhões, semana até a sexta)</h3>${tabela(fx.semanas.map((l) => [dm(l[0]), ...l.slice(1)]).reverse(), 'Semana', (v) => num(v, 0))}
<h3 style="margin-top:14px">Saldo por mês, últimos seis (R$ bilhões)</h3>${tabela(fx.meses.slice(-6).map((l) => [`${MES3[Number(l[0].slice(5, 7)) - 1]}/${l[0].slice(2, 4)}`, ...l.slice(1)]).reverse(), 'Mês', (v) => num(v, 1))}</div></div>
${fonte('B3, Boletim Diário do Mercado (participação dos investidores)')}</section>` : '';

  const ag = r.agenda;
  const nomeDia = (d) => `${DIAS[new Date(ms(d)).getUTCDay()]} (${dm(d)})`;
  const pais = { BRL: 'Brasil', USD: 'EUA', EUR: 'Zona do Euro', CNY: 'China' };
  const diasAg = ag ? Array.from({ length: 5 }, (_, i) => new Date(ms(ag.semana[0]) + i * 864e5).toISOString().slice(0, 10)) : [];
  const p5 = ag ? `<section class="pg">${cabecalho('O que esperar da próxima semana', `Semana de ${nomeSemana(ag.semana[0], ag.semana[1])}`, dataFim)}<div class="cp">
${txt ? (() => { const b = txt.blocos.find((x) => /o que esperar/i.test(x.h) && proximaNoTitulo(x.h, ag.semana[0])); return b ? `<div class="txt">${b.p.map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : ''; })() : ''}
${ag.eventos.some((e) => e.length > 4) ? tabelaAgenda(ag, diasAg, nomeDia, pais) : `<div class="ag">${diasAg.map((d) => { const ev = ag.eventos.filter((e) => e[0] === d); return `<div><h4>${esc(nomeDia(d))}</h4>${ev.length ? `<ul>${ev.map((e) => `<li>${esc(pais[e[2]] || e[2])}: ${esc(eventoPt(e[3]))} <span>${esc(e[1])}</span></li>`).join('')}</ul>` : '<ul><li><span>Sem eventos de alto impacto.</span></li></ul>'}</div>`; }).join('')}</div>`}
<p class="aviso" style="margin-top:8px">Horários de Brasília. Datas e horários podem mudar; confira o calendário atualizado no terminal.</p></div>
${fonte('Mercado Macro, com dados do calendário econômico (Investing.com e TradingView)')}</section>` : '';

  const aviso = `<section class="pg">${cabecalho('Aviso', '', dataFim)}<div class="cp aviso"><p>Este relatório é conteúdo informativo do Mercado Macro, produzido com dados públicos e de mercado registrados pelo terminal, e com o apoio de inteligência artificial, revisado antes da publicação. Não é recomendação de compra ou venda de ativos nem análise de valores mobiliários. Rentabilidade passada não garante resultados futuros. Os números podem ter atraso ou diferenças em relação às fontes oficiais. Antes de investir, avalie seu perfil e, se precisar, procure um profissional certificado.</p>
<p>${r.faltou?.length ? 'Nesta semana, faltaram dados de: ' + esc(r.faltou.join('; ')) + '.' : ''}</p><p><a href="/">Terminal Mercado Macro</a> · <a href="/jornal">Jornal Mercado Macro</a> · <a href="/jornal/sobre">Quem somos e política editorial</a></p></div></section>`;

  return { nome, dataFim, corpo: capa + p1 + p2 + pe + p3 + p4 + p5 + aviso };
}

// empresas da semana (01/12/2026): maiores altas e quedas com a manchete, balanços entregues e proventos
const bi = (v) => v == null ? '—' : (v < 0 ? '−' : '') + 'R$ ' + num(Math.abs(v) / 1e9, Math.abs(v) >= 1e10 ? 1 : 2) + ' bi';
const TIPO_PROV = { JCP: 'JCP', Dividendo: 'Dividendo', Rendimento: 'Rendimento' };
export function paginaEmpresas(r, manch, nome, dataFim, fonte) {
  const ac = r.acoes || {}, em = r.empresas || {};
  const mov = [...(ac.melhores || []).slice(0, 5), ...(ac.piores || []).slice(-5).reverse()];
  if (!mov.length && !em.balancos?.length) return '';
  const linhaMov = (x) => { const m = manch[x[0]]; return `<tr><td><b>${esc(x[0])}</b></td><td class="${x[1] >= 0 ? 'up' : 'dn'}">${pct(x[1])}</td><td class="mc">${m ? `${esc(m.t)}${m.f ? ` <span>${esc(m.f)}</span>` : ''}` : '<span>Sem manchete com o código da ação no arquivo.</span>'}</td></tr>`; };
  const tabMov = mov.length ? `<table class="t merc emp"><tr><th>Ação</th><th>Semana</th><th>Manchete relacionada</th></tr><tr class="gr"><td colspan="3">Maiores altas</td></tr>${mov.slice(0, 5).map(linhaMov).join('')}<tr class="gr"><td colspan="3">Maiores quedas</td></tr>${mov.slice(5).map(linhaMov).join('')}</table>` : '';
  const varP = (a, b) => (a == null || !b ? null : ((a - b) / Math.abs(b)) * 100);
  const tabBal = em.balancos?.length ? `<table class="t merc emp2"><tr><th>Empresa</th><th>Receita</th><th>vs. ano ant.</th><th>Lucro</th><th>Ano ant.</th></tr>${em.balancos.map((b) => { const vr = varP(b.rec, b.rec_a);
    return `<tr><td><b>${esc(b.tk)}</b> <span>${esc(b.tri || '')}</span></td><td>${bi(b.rec)}</td><td class="${vr == null ? '' : vr >= 0 ? 'up' : 'dn'}">${vr == null ? '—' : pct(vr)}</td><td class="${b.luc >= 0 ? '' : 'dn'}">${bi(b.luc)}</td><td>${bi(b.luc_a)}</td></tr>`; }).join('')}</table>` : '<p class="vazio">Nenhum balanço de empresa listada entregue à CVM nesta semana.</p>';
  const provs = (l) => `<table class="t merc emp2"><tr><th>Ação</th><th>Tipo</th><th>Valor por ação</th><th>Data com</th><th>Pagamento</th></tr>${l.map((e) => `<tr><td><b>${esc(e.tk)}</b></td><td>${esc(TIPO_PROV[e.tipo] || e.tipo || '')}</td><td>R$ ${num(e.valor, e.valor < 0.1 ? 4 : 2)}</td><td>${e.com ? dm(e.com) : '—'}</td><td>${e.pag ? dm(e.pag) : 'a definir'}</td></tr>`).join('')}</table>`;
  const tabProv = em.datacom?.length ? provs(em.datacom) : '<p class="vazio">Nenhum provento com data com nesta semana ou na próxima.</p>';
  return `<section class="pg">${cabecalho('Empresas da semana', `Semana de ${nome}`, dataFim)}<div class="cp col2">
<div><h3>Maiores altas e quedas do Ibovespa, e a notícia</h3>${tabMov}<p class="aviso" style="margin-top:6px">A manchete é a notícia mais recente do arquivo do terminal que cita o código da ação; nem sempre é a causa do movimento.</p></div>
<div><h3>Balanços entregues à CVM na semana</h3>${tabBal}
<h3 style="margin-top:14px">Proventos: data com nesta semana e na próxima</h3>${tabProv}<p class="aviso" style="margin-top:6px">Data com: último dia para comprar a ação e ter direito ao provento.</p></div></div>
${fonte('Mercado Macro, com dados da B3, da CVM (ITR e DFP) e do arquivo de notícias do terminal')}</section>`;
}

// agenda em tabela (01/12/2026): hora, país, evento, projeção e anterior; os de maior impacto em negrito
export function tabelaAgenda(ag, diasAg, nomeDia, pais) {
  const linhasT = diasAg.map((d) => {
    const ev = ag.eventos.filter((e) => e[0] === d && !AGENDA_FORA.test(e[3]));
    const cab = `<tr class="gr"><td colspan="5">${esc(nomeDia(d))}</td></tr>`;
    if (!ev.length) return cab + '<tr><td colspan="5" class="vz">Sem eventos de alto impacto.</td></tr>';
    return cab + ev.map((e) => `<tr${e[6] === 'alto' ? ' class="alto"' : ''}><td>${esc(e[1])}</td><td>${esc(pais[e[2]] || e[2])}</td><td>${esc(eventoPt(e[3]))}</td><td>${esc(valorPt(e[4]) || '—')}</td><td>${esc(valorPt(e[5]) || '—')}</td></tr>`).join('');
  }).join('');
  return `<table class="t ag2"><tr><th>Hora</th><th>País</th><th>Evento</th><th>Projeção</th><th>Anterior</th></tr>${linhasT}</table><p class="aviso" style="margin-top:6px">Em negrito, os eventos de maior impacto. Projeção: mediana do mercado no calendário econômico.</p>`;
}

// o "O que esperar" só entra quando o título dele cita a segunda da semana seguinte, por exemplo "(30 de novembro a 4 de dezembro)".
// Um resumo publicado no meio da semana fala dos dias que faltam DESTA semana, e não pode aparecer como a próxima.
export function proximaNoTitulo(h, seg) {
  return (String(h).match(/\d+/g) || []).map(Number).includes(Number(seg.slice(8, 10)));
}

// manchete de cada maior alta e queda da semana (01/12/2026): a notícia mais recente do arquivo que cita o código da
// ação, da segunda até o domingo seguinte; resumos genéricos ("destaques da semana") só se não houver outra
// nome com que a imprensa chama a empresa (com maiúscula, para não pegar palavra comum); sem nome seguro, só o código
export const NOME_ACAO = { ABEV3: 'Ambev', ALOS3: 'Allos', ASAI3: 'Assaí', AURE3: 'Auren', AZZA3: 'Azzas', B3SA3: 'B3', BBAS3: 'Banco do Brasil', BBDC3: 'Bradesco', BBDC4: 'Bradesco',
  BBSE3: 'BB Seguridade', BEEF3: 'Minerva', BPAC11: 'BTG', BRAP4: 'Bradespar', BRAV3: 'Brava', BRKM5: 'Braskem', CMIG4: 'Cemig', CMIN3: 'CSN Mineração', COGN3: 'Cogna',
  CPFE3: 'CPFL', CPLE3: 'Copel', CSAN3: 'Cosan', CSMG3: 'Copasa', CSNA3: 'CSN', CURY3: 'Cury', CXSE3: 'Caixa Seguridade', CYRE3: 'Cyrela', DIRR3: 'Direcional', EGIE3: 'Engie',
  EMBJ3: 'Embraer', ENEV3: 'Eneva', ENGI11: 'Energisa', EQTL3: 'Equatorial', FLRY3: 'Fleury', GGBR4: 'Gerdau', GOAU4: 'Metalúrgica Gerdau', HAPV3: 'Hapvida', HYPE3: 'Hypera',
  IGTI11: 'Iguatemi', IRBR3: 'IRB', ISAE4: 'ISA Energia', ITSA4: 'Itaúsa', ITUB4: 'Itaú', KLBN11: 'Klabin', LREN3: 'Renner', MBRF3: 'MBRF', MGLU3: 'Magazine Luiza', MOTV3: 'Motiva',
  MRVE3: 'MRV', MULT3: 'Multiplan', NATU3: 'Natura', PCAR3: 'Pão de Açúcar', PETR3: 'Petrobras', PETR4: 'Petrobras', POMO4: 'Marcopolo', PRIO3: 'Prio', PSSA3: 'Porto Seguro',
  RADL3: 'Raia Drogasil', RAIL3: 'Rumo', RAIZ4: 'Raízen', RDOR3: "Rede D'Or", RECV3: 'PetroReconcavo', RENT3: 'Localiza', SANB11: 'Santander', SBSP3: 'Sabesp', SLCE3: 'SLC Agrícola',
  SMFT3: 'Smart Fit', SMTO3: 'São Martinho', STBP3: 'Santos Brasil', SUZB3: 'Suzano', TAEE11: 'Taesa', TEND3: 'Tenda', TIMS3: 'TIM', TOTS3: 'Totvs', UGPA3: 'Ultrapar',
  USIM5: 'Usiminas', VALE3: 'Vale', VBBR3: 'Vibra', VIVA3: 'Vivara', VIVT3: 'Vivo', WEGE3: 'WEG', YDUQ3: 'Yduqs' };
export async function manchetesDasAcoes(env, r) {
  const out = {};
  if (!env?.DB || !r?.acoes) return out;
  const [seg, fim] = r.semana;
  const de = Date.parse(seg + 'T03:00:00Z'), ate = Date.parse(fim + 'T03:00:00Z') + 3 * 864e5;
  const tks = [...(r.acoes.melhores || []).slice(0, 5), ...(r.acoes.piores || []).slice(-5)].map((x) => x[0]);
  await Promise.all([...new Set(tks)].map(async (tk) => {
    try {
      const nome = NOME_ACAO[tk];
      const q = await env.DB.prepare("SELECT titulo, fonte, veiculo, data FROM noticias_hist WHERE data BETWEEN ? AND ? AND (titulo LIKE ? OR titulo LIKE ?) ORDER BY data DESC LIMIT 12")
        .bind(de, ate, '%' + tk + '%', nome ? '%' + nome + '%' : '%' + tk + '%').all();
      const reNome = nome ? new RegExp('(^|[^\\p{L}])' + nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}])', 'u') : null;
      const l = (q.results || []).filter((x) => new RegExp('\\b' + tk + '\\b').test(x.titulo) || (reNome && reNome.test(x.titulo)));
      const boa = l.find((x) => !/destaques|maiores altas|maiores quedas|o que mexeu|resumo da semana/i.test(x.titulo)) || l[0];
      if (boa) out[tk] = { t: String(boa.titulo).slice(0, 170), f: (boa.fonte === 'Google News' ? boa.veiculo || '' : boa.fonte) || '' };
    } catch (e) { /* sem manchete */ }
  }));
  return out;
}

// 13/12/2026: semanas para o mapa do site (antes ia só /semana, que é um redirecionamento)
export async function semanasParaSitemap() {
  try { const idx = await lerJson('index.json'); return (idx.semanas || []).slice(0, 60); } catch (e) { return []; }
}

export async function paginaSemana(req, env, p) {
  const dia = (p.match(/^\/semana\/(\d{4}-\d{2}-\d{2})\/?$/) || [])[1];
  if (!dia) {
    try {
      const idx = await lerJson('index.json');
      if (idx.semanas?.[0]) return Response.redirect(SITE + '/semana/' + idx.semanas[0], 302);
    } catch (e) { /* abaixo */ }
    return new Response('O primeiro relatório semanal sai na sexta-feira, depois do fechamento.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  let r;
  try { r = await lerJson(dia + '.json'); } catch (e) {
    return new Response('Relatório semanal não encontrado.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  const txt = await resumoDaSemana(env, r.semana[0], r.semana[1]);
  const manch = await manchetesDasAcoes(env, r);
  const { nome, dataFim, corpo } = montarRelatorio(r, txt, manch);
  const url = `${SITE}/semana/${dia}`;
  const titulo = `Resumo semanal da Bolsa: semana de ${nome} | Mercado Macro`;
  const desc = `Ibovespa ${pct(r.ibov?.sem)} na semana, dólar ${pct(r.dolar?.sem)}. Mercados na semana, no mês e no ano, bolsas do mundo, setores, melhores e piores ações, juros, fluxo na B3 e a agenda da próxima semana.`;
  const ld = { '@context': 'https://schema.org', '@type': 'Report', name: titulo, url, datePublished: r.gerado, inLanguage: 'pt-BR', publisher: { '@type': 'Organization', name: 'Mercado Macro', url: SITE } };
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}"><meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:type" content="article"><meta property="og:title" content="${esc(titulo)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/jornal-img/og/b3.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/icone-192.png"><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script><style>${CSS}</style></head>
<body><div class="wrap"><div class="barra"><a href="/"><img src="/logo-mercado-macro-claro.png" alt="Mercado Macro" width="146" height="30"></a><span class="sp"></span><a class="bt" href="/jornal">Jornal</a><button type="button" class="pdf" id="baixar-pdf">Baixar PDF</button></div>
${corpo}</div><script src="/js/pg/semana.js?v=1"></script></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}

// botão "Baixar PDF": abre a impressão do navegador (Salvar como PDF), com uma página por bloco
export const JS_SEMANA = "document.getElementById('baixar-pdf')?.addEventListener('click', function () { window.print(); });";
