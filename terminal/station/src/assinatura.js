/* Assinatura manual por Pix.
   Cada conta tem uma validade (usuarios.expira, ISO; vazio = sem validade). Liberação grátis pelo administrador vale 1 dia (ele escolhe de 1 a 30 no /admin).
   A pessoa escolhe um plano em /assinar, paga o QR Code do Pix (gerado aqui, com a chave salva em /admin),
   manda o comprovante e o administrador aprova em /admin: a validade soma o período do plano.
   Um robô diário (cron em wrangler.jsonc) avisa por e-mail 3 dias antes de vencer e desativa quem venceu (os dados ficam). */
import qrcode from './qrcode.js';
import { boasVindasNoPagamento } from './boasvindas.js';
import { MARCAS } from './marcas.js';
// utilidades do src/index.js, entregues por ligarAssinatura() quando o worker carrega
let json, html, mesmaOrigem, config, salvarConfig, enviarEmail, avisar, BASE_CSS, lerCookie, sha256hex, limparCacheSessao, emailLiberado, dentroDoLimite, situacaoCartao, pixStripeDisponivel;
export function ligarAssinatura(u) {
  ({ json, html, mesmaOrigem, config, salvarConfig, enviarEmail, avisar, BASE_CSS, lerCookie, sha256hex, limparCacheSessao, emailLiberado, dentroDoLimite, situacaoCartao, pixStripeDisponivel } = u);
}

export const PLANOS = {
  // 25/12/2026 (Dante; Completo baixou de 29,90 para 24,90 no mesmo dia): saem o teste de 48 horas e a degustação; entram o Básico (R$ 9,90) e o Completo (R$ 24,90), só mensais,
  // mesmo preço no Pix e no cartão. Os planos antigos saem da venda (oculto/legado) mas continuam valendo para quem já tem:
  // as renovações automáticas, os pedidos de Pix antigos e o /admin ainda usam esses nomes, e quem assina mantém o preço.
  basico: { nome: 'Básico', periodo: '1 mês', meses: 1, valor: 990, valorCartao: 990, basico: true, desc: 'Mesa, Notícias e Educação' },
  completo: { nome: 'Completo', periodo: '1 mês', meses: 1, valor: 2490, valorCartao: 2490, desc: 'Todas as abas e o assistente de IA' },
  gratis: { nome: 'Grátis', periodo: '48 horas', horas: 48, valor: 0, unico: true, gratis: true, oculto: true },
  degustacao: { nome: 'Degustação', periodo: '7 dias', dias: 7, valor: 499, unico: true, oculto: true },
  mensal: { nome: '1 mês', periodo: '1 mês', meses: 1, valor: 2490, valorCartao: 1990, oculto: true, legado: true },
  trimestral: { nome: 'Trimestral', periodo: '3 meses', meses: 3, valor: 7990, oculto: true, legado: true },
  semestral: { nome: '6 meses', periodo: '6 meses', meses: 6, valor: 13900, valorCartao: 9990, oculto: true, legado: true },
  anual: { nome: '12 meses', periodo: '12 meses', meses: 12, valor: 24990, valorCartao: 17990, soCartao: true, oculto: true, legado: true },
};
// 25/12/2026 (Dante): o que cada plano inclui, em lista embaixo do preço (vitrine, /planos e /assinar)
export const ITENS = {
  basico: { itens: ['Mesa com cotações ao vivo do Brasil e do mundo', 'Gráficos de cada ativo, de 1 dia a 5 anos', 'Notícias do Brasil e do mundo traduzidas na hora', 'Jornal com abertura, meio-dia e fechamento', 'Educação com trilhas do básico ao avançado'] },
  // 31/12/2026 (Dante): o Completo abre pelas ferramentas que o profissional procura (Fed, Copom, insiders, CFTC, 13F)
  completo: { topo: 'Tudo do Básico, mais as ferramentas de mesa profissional:', itens: ['Placar Fed x Copom: probabilidades no estilo FedWatch e das opções de Copom da B3', 'Quem é dono: acionistas de cada empresa, free float e quem entrou ou saiu (CVM)', 'Radar e alertas de insiders: compras e vendas de controladores e diretores (CVM 44)', 'Quem compra o Brasil: estrangeiro, insiders e especuladores numa tela', 'Especuladores: posição dos grandes fundos em dólar, juros, petróleo e ouro (CFTC)', 'Grandes gestores dos EUA: o que compraram e venderam no trimestre (13F)', 'Fluxo na B3 por investidor: estrangeiro, institucional e pessoa física', 'Curva de juros DI, indicadores e calendário econômico', 'Opções: montador de estratégias, gregas, volatilidade e probabilidades', 'Assistente de IA que explica o mercado (até 25 perguntas por dia)', 'Watchlist, mapa de calor, fundamentos, proventos e calculadoras'] },
};
// planos com acesso só a Mesa, Notícias e Educação, sem a IA (o teste de 48 horas antigo e o Básico)
// preço "de" para a vitrine: só valores realmente cobrados (ver pagamentos); o Básico não tem preço anterior
export const DE_POR = { completo: { de: 2990, nota: 'preço do acesso completo até outubro de 2026' } };
export const PLANOS_LIMITADOS = ['gratis', 'basico'];
export const GRATIS_DIAS = 1; // liberação grátis feita pelo administrador (era 3 até 26/10/2026; no /admin ele escolhe os dias)
const AVISO_DIAS = 3; // e-mail de aviso antes de vencer
const ARQ_MAX = 1900000; // comprovante: o D1 guarda até 2 MB por valor
const ARQ_DIAS = 30; // o comprovante é apagado 30 dias depois da decisão
const SITE = 'https://mercadomacro.com.br';

const reais = (c) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');
const dataBR = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');
export function somarPeriodo(baseIso, plano) {
  const d = new Date(baseIso);
  if (plano.horas) d.setTime(d.getTime() + plano.horas * 36e5);
  else if (plano.dias) d.setTime(d.getTime() + plano.dias * 864e5);
  else {
    // 31/01 + 1 mês = 28/02 (ou 29/02), não 03/03
    const dia = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + plano.meses);
    if (d.getUTCDate() !== dia) d.setUTCDate(0);
  }
  return d.toISOString();
}
// a validade nova conta a partir de hoje, ou do fim da validade atual se ela ainda não venceu
export function baseValidade(expira) {
  const agora = new Date().toISOString();
  return expira && expira > agora ? expira : agora;
}

/* ---------------- banco ---------------- */
let pronto = false;
export async function garantirAssinatura(env) {
  if (pronto) return;
  const cols = (await env.DB.prepare('PRAGMA table_info(usuarios)').all()).results.map((c) => c.name);
  const q = [];
  if (!cols.includes('expira')) q.push(env.DB.prepare('ALTER TABLE usuarios ADD COLUMN expira TEXT'));
  if (!cols.includes('aviso_venc')) q.push(env.DB.prepare('ALTER TABLE usuarios ADD COLUMN aviso_venc TEXT'));
  // plano do acesso atual: cortesia, degustacao, mensal, trimestral, semestral, anual, sem (sem validade) ou data (data escolhida)
  if (!cols.includes('plano')) q.push(env.DB.prepare('ALTER TABLE usuarios ADD COLUMN plano TEXT'));
  // celular opcional (só números, com 55 e DDD), para o administrador avisar pelo WhatsApp
  if (!cols.includes('celular')) q.push(env.DB.prepare('ALTER TABLE usuarios ADD COLUMN celular TEXT'));
  // assinatura no cartão pelo Stripe (src/stripe.js): cliente e assinatura que renova sozinha
  if (!cols.includes('stripe_cliente')) q.push(env.DB.prepare('ALTER TABLE usuarios ADD COLUMN stripe_cliente TEXT'));
  // última vez que o site aberto renovou o passe (a cada ~8 min): mostra quem está online no /admin (30/10/2026)
  if (!cols.includes('visto')) q.push(env.DB.prepare('ALTER TABLE usuarios ADD COLUMN visto TEXT'));
  if (!cols.includes('stripe_assinatura')) q.push(env.DB.prepare('ALTER TABLE usuarios ADD COLUMN stripe_assinatura TEXT'));
  // data em que a renovação no cartão para (a pessoa cancelou no Stripe; vale até o fim do período pago)
  if (!cols.includes('stripe_cancela')) q.push(env.DB.prepare('ALTER TABLE usuarios ADD COLUMN stripe_cancela TEXT'));
  // histórico do que o administrador fez em cada conta
  q.push(env.DB.prepare('CREATE TABLE IF NOT EXISTS historico (id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id INTEGER NOT NULL, quando TEXT NOT NULL, texto TEXT NOT NULL)'));
  q.push(env.DB.prepare(`CREATE TABLE IF NOT EXISTS pagamentos (id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id INTEGER NOT NULL,
    plano TEXT NOT NULL, valor INTEGER NOT NULL, status TEXT NOT NULL, criado TEXT NOT NULL, enviado TEXT, decidido TEXT,
    validade TEXT, arquivo BLOB, tipo_arq TEXT)`));
  await env.DB.batch(q);
  // ref = fatura do Stripe ("stripe:in_..."), para não somar a mesma fatura duas vezes
  const pcols = (await env.DB.prepare('PRAGMA table_info(pagamentos)').all()).results.map((c) => c.name);
  if (!pcols.includes('ref')) await env.DB.prepare('ALTER TABLE pagamentos ADD COLUMN ref TEXT').run();
  // 16/11/2026: comprovante guardado no R2 (pix/<id>) em vez de dentro do banco; no_r2 = 1 quando está lá
  if (!pcols.includes('no_r2')) await env.DB.prepare('ALTER TABLE pagamentos ADD COLUMN no_r2 INTEGER NOT NULL DEFAULT 0').run();
  // 23/11/2026: forma do pagamento pelo Stripe ('cartao', 'pix-auto', 'pix'); vazio nos antigos e no Pix manual
  if (!pcols.includes('forma')) await env.DB.prepare('ALTER TABLE pagamentos ADD COLUMN forma TEXT').run();
  pronto = true;
}

// conta logada que ainda não tem acesso ao site (aguardando liberação ou com a validade vencida): só vê /assinar
export async function contaDaSessao(req, env) {
  const tok = lerCookie(req);
  if (!tok) return null;
  await garantirAssinatura(env);
  return env.DB.prepare(`SELECT u.id, u.nome, u.email, u.admin, u.status, u.expira FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.token = ? AND s.expira > ? AND u.status IN ('ativo', 'pendente', 'expirado')`).bind(await sha256hex(tok), Date.now()).first();
}

// guarda uma linha no histórico da pessoa (falhar aqui nunca impede a ação)
export function registrar(env, uid, texto) {
  return env.DB.prepare('INSERT INTO historico (usuario_id, quando, texto) VALUES (?, ?, ?)').bind(uid, new Date().toISOString(), String(texto).slice(0, 300)).run().catch(() => null);
}
// celular: do Brasil (com ou sem 55, com DDD) ou de fora, começando com + e o código do país (30/11/2026: um cliente dos EUA
// digitou o número sem o +1 e ele virou "(40) 7738-6470", com um DDD que não existe). Devolve só dígitos com o código do país
// (55DDDNÚMERO ou, de fora, 1XXXXXXXXXX), '' (vazio) ou null (inválido)
const DDD_BR = new Set(('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 '
  + '71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99').split(' '));
export function normalizarCelular(v) {
  const t = String(v || '').trim();
  let d = t.replace(/\D/g, '');
  if (!d) return '';
  const internacional = /^(\+|00)/.test(t);
  if (internacional && t.startsWith('00')) d = d.slice(2);
  if (internacional && !d.startsWith('55')) return d.length >= 8 && d.length <= 15 && d[0] !== '0' ? d : null;
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (!(d.length === 10 || d.length === 11) || !DDD_BR.has(d.slice(0, 2))) return null;
  if (d.length === 11 && d[2] !== '9') return null; // celular com 11 dígitos começa com 9 depois do DDD
  return '55' + d;
}

/* ---------------- Pix (BR Code do Banco Central, QR estático com valor) ---------------- */
const campo = (id, v) => id + String(v.length).padStart(2, '0') + v;
function crc16(s) {
  let c = 0xffff;
  for (const b of new TextEncoder().encode(s)) {
    c ^= b << 8;
    for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, '0');
}
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
export function brcode({ chave, nome, cidade, valor, txid }) {
  const p = campo('00', '01') + campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)) + campo('52', '0000') + campo('53', '986')
    + campo('54', (valor / 100).toFixed(2)) + campo('58', 'BR') + campo('59', semAcento(nome).slice(0, 25)) + campo('60', semAcento(cidade).slice(0, 15))
    + campo('62', campo('05', txid)) + '6304';
  return p + crc16(p);
}
// chave Pix: e-mail, celular (+55...), CPF/CNPJ (só números) ou aleatória
export function normalizarChave(s) {
  const t = String(s || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t)) return t.toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return t.toLowerCase();
  const d = t.replace(/\D/g, '');
  // celular precisa vir com +55 ou com o DDD entre parênteses (só números de 11 dígitos é CPF)
  if (/^\+\d/.test(t) || /^\(\d{2}\)/.test(t)) return d.length === 13 && d.startsWith('55') ? '+' + d : d.length === 11 ? '+55' + d : null;
  if ((d.length === 11 || d.length === 14) && /^[\d.\-\/\s]+$/.test(t)) return d;
  return null;
}
function qrSvg(texto) {
  const q = qrcode(0, 'M');
  q.addData(texto);
  q.make();
  return q.createSvgTag({ cellSize: 5, margin: 4, scalable: true, alt: 'QR Code do Pix' });
}

/* ---------------- e-mails ---------------- */
const reqSite = () => new Request(SITE + '/');
function emailVencendo(env, u, dias) {
  return enviarEmail(env, reqSite(), {
    para: u.email, nome: u.nome, assunto: dias <= 1 ? 'Seu acesso ao Mercado Macro termina amanhã' : `Seu acesso ao Mercado Macro termina em ${dias} dias`,
    paragrafos: [`Seu acesso ao Mercado Macro vale até ${dataBR(u.expira)}. Depois disso a conta é desativada (seus dados e listas ficam guardados).`,
      'Para continuar, escolha um plano no cartão ou no Pix. No cartão e no Pix Automático a renovação é automática, sem você precisar lembrar; no Pix de pagamento único, o acesso é renovado assim que o pagamento é confirmado.'],
    botao: 'Ver planos', link: SITE + '/assinar',
  });
}
function emailVenceu(env, u) {
  return enviarEmail(env, reqSite(), {
    para: u.email, nome: u.nome, assunto: 'Seu acesso ao Mercado Macro terminou',
    paragrafos: [`Seu acesso ao Mercado Macro terminou em ${dataBR(u.expira)}. Seus dados e listas continuam guardados.`,
      'Para voltar, entre com seu e-mail e senha e escolha um plano.'],
    botao: 'Renovar acesso', link: SITE + '/assinar',
  });
}
export async function emailAprovado(env, req, u, plano, validade, teste = false) {
  // primeiro pagamento: vai o e-mail de boas-vindas (src/boasvindas.js), que já traz o plano e a validade no topo
  const bv = teste ? null : await boasVindasNoPagamento(env, { id: u.uid ?? u.id, nome: u.nome, email: u.email }, { plano: plano.nome, valor: reais(plano.valor), ate: dataBR(validade) }).catch(() => null);
  if (bv && bv.ok) return bv;
  return enviarEmail(env, req, {
    para: u.email, nome: u.nome, assunto: 'Pagamento confirmado no Mercado Macro',
    paragrafos: [`Recebemos seu pagamento do plano ${plano.nome} (${reais(plano.valor)}). Seu acesso vale até ${dataBR(validade)}.`],
    botao: 'Entrar no Mercado Macro', link: SITE + '/',
  });
}
function emailRecusado(env, req, u, plano) {
  return enviarEmail(env, req, {
    para: u.email, nome: u.nome, assunto: 'Não conseguimos confirmar seu pagamento',
    paragrafos: [`Não conseguimos confirmar o pagamento do plano ${plano.nome} (${reais(plano.valor)}) com o comprovante enviado.`,
      'Se você já pagou, responda este e-mail com o comprovante que a gente confere de novo.'],
    botao: 'Ver planos', link: SITE + '/assinar',
  });
}

// /admin: manda para o administrador os e-mails que o assinante recebe (vence em 3 dias, venceu e pagamento confirmado)
export async function emailsDeTeste(env, req, eu) {
  const agora = new Date().toISOString();
  const r = [
    await emailVencendo(env, { ...eu, expira: new Date(Date.now() + 3 * 864e5).toISOString() }, 3).catch((e) => ({ ok: false, erro: String(e) })),
    await emailVenceu(env, { ...eu, expira: agora }).catch((e) => ({ ok: false, erro: String(e) })),
    await emailAprovado(env, req, eu, PLANOS.mensal, somarPeriodo(agora, PLANOS.mensal), true).catch((e) => ({ ok: false, erro: String(e) })),
  ];
  return { enviados: r.filter((x) => x.ok).length, erro: (r.find((x) => !x.ok) || {}).erro };
}

/* ---------------- robô diário: avisa quem vai vencer e desativa quem venceu ---------------- */
export async function rotinaAssinaturas(env) {
  await garantirAssinatura(env);
  const agora = new Date().toISOString(), limite = new Date(Date.now() + AVISO_DIAS * 864e5).toISOString();
  const venceram = (await env.DB.prepare(`SELECT id, nome, email, expira FROM usuarios WHERE status = 'ativo' AND admin = 0 AND expira IS NOT NULL AND expira <= ?`).bind(agora).all()).results;
  if (venceram.length) {
    await env.DB.batch(venceram.map((u) => env.DB.prepare(`UPDATE usuarios SET status = 'expirado' WHERE id = ? AND status = 'ativo'`).bind(u.id)));
    limparCacheSessao();
    for (const u of venceram) await emailVenceu(env, u).catch(() => {});
  }
  const vencendo = (await env.DB.prepare(`SELECT id, nome, email, expira FROM usuarios WHERE status = 'ativo' AND admin = 0 AND expira > ? AND expira <= ?
    AND (aviso_venc IS NULL OR aviso_venc != expira) AND COALESCE(plano, '') != 'gratis' AND (stripe_assinatura IS NULL OR stripe_cancela IS NOT NULL)`).bind(agora, limite).all()).results;
  let avisados = 0;
  for (const u of vencendo) {
    const r = await emailVencendo(env, u, Math.max(1, Math.ceil((Date.parse(u.expira) - Date.now()) / 864e5))).catch(() => ({ ok: false }));
    // marca mesmo sem e-mail ligado para não repetir; se o envio falhar, tenta de novo amanhã
    if (r.ok || r.desligado) { await env.DB.prepare('UPDATE usuarios SET aviso_venc = expira WHERE id = ?').bind(u.id).run(); if (r.ok) avisados++; }
  }
  // comprovantes saem do banco 30 dias depois da decisão; pedidos sem comprovante somem em 7 dias
  const corteArq = new Date(Date.now() - ARQ_DIAS * 864e5).toISOString();
  if (env.BACKUP) {
    const velhos = (await env.DB.prepare('SELECT id FROM pagamentos WHERE no_r2 = 1 AND decidido IS NOT NULL AND decidido < ?').bind(corteArq).all()).results || [];
    if (velhos.length) {
      await env.BACKUP.delete(velhos.map((p) => chaveComp(p.id)));
      await env.DB.prepare(`UPDATE pagamentos SET no_r2 = 0 WHERE id IN (${velhos.map(() => '?').join(',')})`).bind(...velhos.map((p) => p.id)).run();
    }
    await moverComprovantes(env).catch((e) => console.error('mover comprovantes:', e.message));
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE pagamentos SET arquivo = NULL WHERE arquivo IS NOT NULL AND decidido IS NOT NULL AND decidido < ?').bind(corteArq),
    // pedido sem comprovante há 7 dias: fica guardado como "vencido" (se a pessoa pagar o QR antigo, dá para achar pelo número)
    env.DB.prepare(`UPDATE pagamentos SET status = 'vencido' WHERE status = 'aguardando' AND criado < ?`).bind(new Date(Date.now() - 7 * 864e5).toISOString()),
  ]);
  if (venceram.length || vencendo.length) {
    await avisar(env, 'Assinaturas', [
      venceram.length ? `Venceram hoje (conta desativada): ${venceram.map((u) => u.nome).join(', ')}` : '',
      vencendo.length ? `Vencem em até ${AVISO_DIAS} dias: ${vencendo.map((u) => `${u.nome} (${dataBR(u.expira)})`).join(', ')}` : '',
      (await config(env)).mail_key ? (avisados ? `${avisados} receberam e-mail de aviso.` : '') : 'O e-mail está desligado em /admin: ninguém foi avisado por e-mail.',
    ].filter(Boolean).join('\n')).catch(() => {});
  }
}

/* ---------------- páginas e API de quem assina ---------------- */
async function pixConfig(env) {
  const c = await config(env);
  return c.pix_chave && c.pix_nome && c.pix_cidade ? { chave: c.pix_chave, nome: c.pix_nome, cidade: c.pix_cidade } : null;
}
async function jaUsouDegustacao(env, uid) {
  // a degustação é para quem nunca pagou: some depois de qualquer pagamento enviado ou aprovado
  return !!(await env.DB.prepare(`SELECT 1 FROM pagamentos WHERE usuario_id = ? AND status IN ('enviado', 'aprovado')`).bind(uid).first());
}
// 09/12/2026: a mesma pessoa com outra conta. Cliente com acesso vencido criou conta nova para recomeçar; agora o teste grátis
// e a degustação olham também as contas com o mesmo e-mail "de verdade" (Gmail ignora pontos e o que vem depois do +;
// os outros provedores, o +) ou com o mesmo celular. Só contas que já tiveram plano (grátis ou pago) contam.
export function emailCanonico(e) {
  let [loc, dom] = String(e || '').trim().toLowerCase().split('@');
  if (!loc || !dom) return String(e || '').trim().toLowerCase();
  loc = loc.split('+')[0];
  if (dom === 'gmail.com' || dom === 'googlemail.com') { loc = loc.replace(/\./g, ''); dom = 'gmail.com'; }
  return loc + '@' + dom;
}
export function mesmaPessoa(a, b) {
  if (!a || !b) return false;
  if (emailCanonico(a.email) === emailCanonico(b.email)) return true;
  const ca = String(a.celular || '').replace(/\D/g, ''), cb = String(b.celular || '').replace(/\D/g, '');
  return ca.length >= 10 && ca === cb;
}
async function outraContaJaUsou(env, conta, soPago = false) {
  if (!conta || !conta.id) return false;
  const eu = await env.DB.prepare('SELECT id, email, celular FROM usuarios WHERE id = ?').bind(conta.id).first().catch(() => null);
  if (!eu) return false;
  const rs = (await env.DB.prepare(`SELECT u.id, u.email, u.celular FROM usuarios u WHERE u.id != ? AND u.admin = 0 AND ((? = 0 AND u.plano IS NOT NULL)
      OR EXISTS (SELECT 1 FROM pagamentos p WHERE p.usuario_id = u.id AND p.status IN ('enviado', 'aprovado'))
      OR (? = 0 AND EXISTS (SELECT 1 FROM historico h WHERE h.usuario_id = u.id AND h.texto LIKE 'Ativou o plano grátis%')))`).bind(conta.id, soPago ? 1 : 0, soPago ? 1 : 0).all().catch(() => ({ results: [] }))).results || [];
  return rs.some((x) => mesmaPessoa(eu, x));
}
// 30/11/2026: as 48 horas grátis também valem uma vez por aparelho. Apareceram contas com e-mail temporário e dados gerados
// (Lara Amorim e Isadora, @tuamaeaquelaursa.com, celulares quase iguais) para repetir o teste. O aparelho é reconhecido por um
// cookie posto quando o teste começa e, por 7 dias, pelo endereço de internet com o navegador (guardados só como resumo, sem o IP)
const COOKIE_TESTE = 'mm_t';
async function marcaAparelho(req) {
  const ip = req.headers.get('CF-Connecting-IP') || '', ua = req.headers.get('User-Agent') || '';
  if (!ip) return null;
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mm-teste|' + ip + '|' + ua));
  return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function aparelhoJaTestou(env, req, conta) {
  if (!req) return false;
  if (/(?:^|;\s*)mm_t=/.test(req.headers.get('Cookie') || '')) return true;
  const m = await marcaAparelho(req);
  if (!m) return false;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS testes_aparelho (marca TEXT NOT NULL, usuario_id INTEGER NOT NULL, ts INTEGER NOT NULL)').run();
  return !!(await env.DB.prepare('SELECT 1 FROM testes_aparelho WHERE marca = ? AND usuario_id != ? AND ts > ?').bind(m, conta.id, Date.now() - 7 * 864e5).first());
}
// as 48 horas grátis: uma vez por conta, só para quem nunca pagou
async function podeGratis(env, conta, req = null) {
  if (conta.admin) return false;
  if (await aparelhoJaTestou(env, req, conta).catch(() => false)) return false;
  if (await jaUsouDegustacao(env, conta.id)) return false;
  if (await outraContaJaUsou(env, conta)) return false;
  return !(await env.DB.prepare(`SELECT 1 FROM usuarios WHERE id = ? AND plano = 'gratis'`).bind(conta.id).first())
    && !(await env.DB.prepare(`SELECT 1 FROM historico WHERE usuario_id = ? AND texto LIKE 'Ativou o plano grátis%'`).bind(conta.id).first());
}
function pedidoPix(pix, p) {
  const copia = brcode({ ...pix, valor: p.valor, txid: 'MM' + String(p.id).padStart(6, '0') });
  return { id: p.id, plano: p.plano, valor: p.valor, status: p.status, copia, svg: qrSvg(copia) };
}

export async function apiAssinatura(req, env, conta, acao) {
  await garantirAssinatura(env);
  if (acao === '' && req.method === 'GET') {
    const pags = (await env.DB.prepare('SELECT id, plano, valor, status, criado, enviado, decidido, validade FROM pagamentos WHERE usuario_id = ? ORDER BY id DESC LIMIT 20').bind(conta.id).all()).results;
    // a degustação também some se a mesma pessoa já pagou com outra conta (09/12/2026)
    const deg = (await jaUsouDegustacao(env, conta.id)) || (await outraContaJaUsou(env, conta, true));
    const gratis = await podeGratis(env, conta, req);
    const sit = situacaoCartao ? await situacaoCartao(env, conta.id).catch(() => ({})) : {};
    const pixStripe = pixStripeDisponivel ? await pixStripeDisponivel(env).catch(() => false) : false;
    return json({
      nome: conta.nome, status: conta.status, expira: conta.expira, admin: !!conta.admin,
      liberado: !!conta.admin || (conta.status === 'ativo' && (!conta.expira || conta.expira > new Date().toISOString())),
      pix: !!(await pixConfig(env)) || pixStripe,
      pixStripe,
      ...sit,
      pixRecorrente: !!sit.pixRecorrente && pixStripe,
      formaAssinatura: sit.formaAssinatura || 'cartao',
      plano: ((await env.DB.prepare('SELECT plano FROM usuarios WHERE id = ?').bind(conta.id).first()) || {}).plano || null,
      planos: Object.entries(PLANOS).filter(([k, p]) => !p.oculto && !(p.soCartao && !sit.cartao) && (p.gratis ? gratis : !(p.unico && deg))).map(([k, p]) => ({ id: k, nome: p.nome, desc: p.desc || '', itens: ITENS[k] || null, periodo: p.periodo, valor: p.valor, valorCartao: p.valorCartao || null, meses: p.meses || 0, unico: !!p.unico, soCartao: !!p.soCartao })),
      pagamentos: pags,
    });
  }
  if (req.method !== 'POST') return json({ erro: 'Método não permitido.' }, 405);
  if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
  if (acao === 'gratis') {
    if (PLANOS.gratis.oculto) return json({ erro: 'O teste grátis acabou. Escolha o Básico (R$ 9,90) ou o Completo (R$ 24,90).' }, 400);
    if (!(await podeGratis(env, conta, req))) return json({ erro: 'As 48 horas grátis são uma vez por pessoa e por aparelho, para quem ainda não usou nem assinou. Escolha um plano.' }, 400);
    if (!(await dentroDoLimite(env, 'gratis:' + conta.id, 3, 3600))) return json({ erro: 'Muitas tentativas. Tente de novo mais tarde.' }, 429);
    const agora = new Date().toISOString();
    const validade = somarPeriodo(baseValidade(conta.status === 'ativo' ? conta.expira : null), PLANOS.gratis);
    await env.DB.prepare(`UPDATE usuarios SET status = 'ativo', expira = ?, plano = 'gratis', aviso_venc = NULL, decidido = CASE WHEN status = 'ativo' THEN decidido ELSE ? END WHERE id = ?`)
      .bind(validade, agora, conta.id).run();
    // conta o teste começado (resumo semanal, 15/11/2026)
    await env.DB.prepare('INSERT INTO visitas (dia, tipo, n) VALUES (?, ?, 1) ON CONFLICT(dia, tipo) DO UPDATE SET n = n + 1')
      .bind(new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10), 'teste_gratis').run().catch(() => {});
    limparCacheSessao();
    await registrar(env, conta.id, `Ativou o plano grátis de 48 horas, acesso até ${new Date(validade).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}`);
    await avisar(env, 'Plano grátis ativado', `${conta.nome} começou as 48 horas grátis.`).catch(() => {});
    const marca = await marcaAparelho(req).catch(() => null);
    if (marca) await env.DB.prepare('INSERT INTO testes_aparelho (marca, usuario_id, ts) VALUES (?, ?, ?)').bind(marca, conta.id, Date.now()).run().catch(() => {});
    await env.DB.prepare('DELETE FROM testes_aparelho WHERE ts < ?').bind(Date.now() - 30 * 864e5).run().catch(() => {});
    return json({ ok: true, expira: validade }, 200, { 'Set-Cookie': `${COOKIE_TESTE}=1; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Lax` });
  }
  if (acao === 'pedido') {
    const b = await req.json().catch(() => ({}));
    const plano = PLANOS[b.plano];
    if (!plano || plano.oculto || plano.gratis) return json({ erro: 'Plano inválido.' }, 400);
    if (plano.soCartao) return json({ erro: 'O plano de 12 meses é só no cartão.' }, 400);
    const pix = await pixConfig(env);
    if (!pix) return json({ erro: 'O pagamento por Pix ainda não está disponível. Escreva para contato@mercadomacro.com.br.' }, 503);
    if (plano.unico && ((await jaUsouDegustacao(env, conta.id)) || (await outraContaJaUsou(env, conta, true)))) return json({ erro: 'A degustação é só para quem ainda não assinou.' }, 400);
    // um pedido em aberto por plano: escolher de novo mostra o mesmo QR Code; se o preço mudou, o pedido antigo vence e sai um novo
    await env.DB.prepare(`UPDATE pagamentos SET status = 'vencido' WHERE usuario_id = ? AND plano = ? AND status = 'aguardando' AND valor != ?`).bind(conta.id, b.plano, plano.valor).run();
    let p = await env.DB.prepare(`SELECT id, plano, valor, status FROM pagamentos WHERE usuario_id = ? AND plano = ? AND status = 'aguardando'`).bind(conta.id, b.plano).first();
    if (!p) {
      const n = await env.DB.prepare(`SELECT COUNT(*) n FROM pagamentos WHERE usuario_id = ? AND status = 'aguardando'`).bind(conta.id).first();
      if (n.n >= 4) return json({ erro: 'Você já tem pedidos em aberto. Envie o comprovante de um deles.' }, 429);
      const ins = await env.DB.prepare(`INSERT INTO pagamentos (usuario_id, plano, valor, status, criado) VALUES (?, ?, ?, 'aguardando', ?)`)
        .bind(conta.id, b.plano, plano.valor, new Date().toISOString()).run();
      p = { id: ins.meta.last_row_id, plano: b.plano, valor: plano.valor, status: 'aguardando' };
    }
    return json(pedidoPix(pix, p));
  }
  if (acao === 'comprovante') {
    const fd = await req.formData().catch(() => null);
    const id = Number(fd && fd.get('id'));
    const arq = fd && fd.get('arquivo');
    if (!Number.isInteger(id) || !arq || typeof arq === 'string') return json({ erro: 'Escolha o arquivo do comprovante.' }, 400);
    const tipo = String(arq.type || '');
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(tipo)) return json({ erro: 'Envie uma foto (JPG ou PNG) ou um PDF do comprovante.' }, 400);
    if (arq.size > ARQ_MAX) return json({ erro: 'Arquivo grande demais (máximo 1,9 MB). Tire uma captura da tela do comprovante.' }, 413);
    const p = await env.DB.prepare(`SELECT id, plano, valor, status FROM pagamentos WHERE id = ? AND usuario_id = ?`).bind(id, conta.id).first();
    if (!p || !['aguardando', 'enviado', 'vencido'].includes(p.status)) return json({ erro: 'Pedido não encontrado. Escolha o plano de novo.' }, 400);
    if (PLANOS[p.plano].unico && (await env.DB.prepare(`SELECT 1 FROM pagamentos WHERE usuario_id = ? AND id != ? AND status IN ('enviado', 'aprovado')`).bind(conta.id, id).first()))
      return json({ erro: 'A degustação é só para quem ainda não assinou. Escolha outro plano.' }, 400);
    const abertos = await env.DB.prepare(`SELECT COUNT(*) n FROM pagamentos WHERE usuario_id = ? AND status = 'enviado' AND id != ?`).bind(conta.id, id).first();
    if (abertos.n >= 2) return json({ erro: 'Você já tem comprovantes esperando conferência. Aguarde a resposta por e-mail.' }, 429);
    if (!(await dentroDoLimite(env, 'comp:' + conta.id, 6, 3600))) return json({ erro: 'Muitos envios seguidos. Tente de novo mais tarde.' }, 429);
    const dados = new Uint8Array(await arq.arrayBuffer());
    // no R2 quando ligado (o banco fica leve e a cópia diária menor); sem R2 (ou se falhar), no banco como antes
    const noR2 = await guardarComprovante(env, id, dados, tipo);
    await env.DB.prepare(`UPDATE pagamentos SET status = 'enviado', enviado = ?, arquivo = ?, tipo_arq = ?, no_r2 = ? WHERE id = ?`).bind(new Date().toISOString(), noR2 ? null : dados, tipo, noR2 ? 1 : 0, id).run();
    const plano = PLANOS[p.plano];
    await registrar(env, conta.id, `Enviou comprovante do plano ${plano.nome} (${reais(p.valor)}, pedido MM${String(p.id).padStart(6, '0')})`);
    await telegramArquivo(env, dados, tipo, `Pagamento para conferir\n${conta.nome} (${conta.email})\nPlano ${plano.nome}: ${reais(p.valor)} (pedido MM${String(p.id).padStart(6, '0')})\nAprovar em ${SITE}/admin`).catch(() => {});
    return json({ ok: true });
  }
  return json({ erro: 'Não encontrado.' }, 404);
}
const chaveComp = (id) => 'pix/' + id;
async function guardarComprovante(env, id, dados, tipo) {
  if (!env.BACKUP) return false;
  try { await env.BACKUP.put(chaveComp(id), dados, { httpMetadata: { contentType: tipo } }); return true; }
  catch (e) { console.error('comprovante no R2:', e.message); return false; }
}
// comprovantes que ainda estão dentro do banco vão para o R2 (poucos por vez; roda junto da rotina diária)
export async function moverComprovantes(env, max = 20) {
  if (!env.BACKUP) return 0;
  await garantirAssinatura(env);
  const r = await env.DB.prepare('SELECT id, arquivo, tipo_arq FROM pagamentos WHERE arquivo IS NOT NULL LIMIT ?').bind(max).all();
  let n = 0;
  for (const p of r.results || []) {
    if (!(await guardarComprovante(env, p.id, new Uint8Array(p.arquivo), p.tipo_arq || 'application/octet-stream'))) continue;
    await env.DB.prepare('UPDATE pagamentos SET arquivo = NULL, no_r2 = 1 WHERE id = ?').bind(p.id).run();
    n++;
  }
  return n;
}
async function telegramArquivo(env, dados, tipo, legenda) {
  const c = await config(env);
  if (!(c.tg_token && c.tg_chat)) return false;
  const fd = new FormData();
  fd.append('chat_id', c.tg_chat);
  fd.append('caption', legenda.slice(0, 1024));
  const foto = tipo !== 'application/pdf';
  fd.append(foto ? 'photo' : 'document', new Blob([dados], { type: tipo }), foto ? 'comprovante.' + tipo.split('/')[1] : 'comprovante.pdf');
  const r = await fetch(`https://api.telegram.org/bot${c.tg_token}/${foto ? 'sendPhoto' : 'sendDocument'}`, { method: 'POST', body: fd });
  if ((await r.json().catch(() => ({}))).ok) return true;
  return avisar(env, 'Pagamento para conferir', legenda); // a foto não foi: manda ao menos o texto
}

/* ---------------- administração ---------------- */
export async function apiAdminAssinatura(req, env, acao) {
  await garantirAssinatura(env);
  if (acao === 'pix') {
    const c = await config(env);
    if (req.method === 'GET') return json({ chave: c.pix_chave || null, nome: c.pix_nome || null, cidade: c.pix_cidade || null, alterada: c.pix_alterada || null });
    if (req.method !== 'POST' || !mesmaOrigem(req)) return json({ erro: 'Método não permitido.' }, 405);
    const b = await req.json().catch(() => ({}));
    // a chave decide para onde vai o dinheiro: toda troca fica com data e avisa no Telegram
    const aviso = (txt) => avisar(env, 'Chave Pix alterada', txt + '\n\nSe não foi você, troque a senha do administrador agora.').catch(() => false);
    if (b.acao === 'desligar') {
      await salvarConfig(env, { pix_chave: null, pix_nome: null, pix_cidade: null, pix_alterada: new Date().toISOString() });
      await aviso('O Pix das assinaturas foi desligado no /admin.');
      return json({ ok: true });
    }
    const chave = normalizarChave(b.chave);
    if (!chave) return json({ erro: 'Essa chave Pix não parece válida. Use o e-mail, o celular com DDD, o CPF/CNPJ (só números) ou a chave aleatória.' }, 400);
    const nome = semAcento(b.nome).slice(0, 25), cidade = semAcento(b.cidade).slice(0, 15);
    if (nome.length < 3 || cidade.length < 3) return json({ erro: 'Preencha o nome de quem recebe e a cidade, como aparecem no seu banco.' }, 400);
    await salvarConfig(env, { pix_chave: chave, pix_nome: nome, pix_cidade: cidade, pix_alterada: new Date().toISOString() });
    if (chave !== c.pix_chave) await aviso(`Nova chave: ${chave} (${nome}, ${cidade}).` + (c.pix_chave ? `\nAntes: ${c.pix_chave}.` : ''));
    return json({ ok: true, chave, nome, cidade });
  }
  if (acao === 'acesso' && req.method === 'POST') {
    // o administrador define o acesso de uma pessoa: cortesia (1 a 30 dias), um dos planos, sem validade ou até uma data
    if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
    const b = await req.json().catch(() => ({}));
    const u = await env.DB.prepare('SELECT id, nome, email, status, expira FROM usuarios WHERE id = ? AND admin = 0').bind(Number(b.id)).first();
    if (!u) return json({ erro: 'Usuário inválido.' }, 400);
    const agora = new Date().toISOString();
    const base = b.inicio === 'somar' ? baseValidade(u.expira) : agora;
    let validade;
    const dias = Math.min(30, Math.max(1, Math.round(Number(b.dias)) || GRATIS_DIAS)); // cortesia: 1 a 30 dias, escolhidos no /admin
    if (b.tipo === 'cortesia') validade = somarPeriodo(base, { dias });
    else if (PLANOS[b.tipo]) validade = somarPeriodo(base, PLANOS[b.tipo]);
    else if (b.tipo === 'sem') validade = null;
    else if (b.tipo === 'data' && /^\d{4}-\d{2}-\d{2}$/.test(b.ate || '')) {
      validade = new Date(b.ate + 'T23:59:00-03:00').toISOString(); // fim do dia, horário de Brasília
      if (validade <= agora) return json({ erro: 'Escolha uma data a partir de hoje.' }, 400);
    } else return json({ erro: 'Escolha o tipo de acesso.' }, 400);
    const pago = !!b.pago && !!PLANOS[b.tipo];
    const q = [env.DB.prepare(`UPDATE usuarios SET status = 'ativo', expira = ?, plano = ?, aviso_venc = NULL, decidido = CASE WHEN status = 'ativo' THEN decidido ELSE ? END WHERE id = ?`)
      .bind(validade, b.tipo, agora, u.id)];
    // pagamento recebido por fora (Pix direto, dinheiro): entra na conta do mês
    if (pago) q.push(env.DB.prepare(`INSERT INTO pagamentos (usuario_id, plano, valor, status, criado, decidido, validade) VALUES (?, ?, ?, 'aprovado', ?, ?, ?)`)
      .bind(u.id, b.tipo, PLANOS[b.tipo].valor, agora, agora, validade));
    await env.DB.batch(q);
    limparCacheSessao();
    const nomeTipo = b.tipo === 'cortesia' ? `Cortesia de ${dias} ${dias === 1 ? 'dia' : 'dias'}` : PLANOS[b.tipo] ? PLANOS[b.tipo].nome : b.tipo === 'sem' ? 'Sem validade' : 'Até uma data';
    await registrar(env, u.id, `Acesso definido: ${nomeTipo}${validade ? ', até ' + dataBR(validade) : ''}${b.inicio === 'somar' ? ' (somado ao que tinha)' : ''}${pago ? `. Pagamento por fora registrado: ${reais(PLANOS[b.tipo].valor)}` : ''}`);
    let r = null;
    if (pago) r = await emailAprovado(env, req, u, PLANOS[b.tipo], validade).catch(() => ({ ok: false }));
    else if (u.status !== 'ativo') r = await emailLiberado(env, req, u.nome, u.email, false, validade).catch(() => ({ ok: false }));
    return json({ ok: true, expira: validade, email: !r ? null : r.ok ? 'enviado' : r.desligado ? 'desligado' : 'falhou' });
  }
  if (acao === 'historico' && req.method === 'GET') {
    const id = Number(new URL(req.url).searchParams.get('id'));
    const u = await env.DB.prepare('SELECT id, nome, email, celular, status, admin, criado, decidido, ultimo_acesso, expira, plano FROM usuarios WHERE id = ?').bind(id).first();
    if (!u) return json({ erro: 'Usuário não encontrado.' }, 404);
    const [pags, hist] = await env.DB.batch([
      env.DB.prepare('SELECT id, plano, valor, status, criado, enviado, decidido, validade FROM pagamentos WHERE usuario_id = ? ORDER BY id DESC').bind(id),
      env.DB.prepare('SELECT quando, texto FROM historico WHERE usuario_id = ? ORDER BY id DESC LIMIT 100').bind(id),
    ]);
    return json({ usuario: u, pagamentos: pags.results.map((p) => ({ ...p, nome_plano: (PLANOS[p.plano] || {}).nome || p.plano })), historico: hist.results });
  }
  if (acao === 'numeros' && req.method === 'GET') {
    // funil mês a mês (horário de Brasília): cadastros, quem pagou pela primeira vez, pagamentos e receita
    const mesBR = (col) => `strftime('%Y-%m', datetime(${col}, '-3 hours'))`;
    const desde = new Date(Date.now() - 3 * 36e5); desde.setUTCDate(1); desde.setUTCMonth(desde.getUTCMonth() - 5); desde.setUTCHours(3, 0, 0, 0);
    const d = desde.toISOString();
    const [cad, pag, pri, tot] = await env.DB.batch([
      env.DB.prepare(`SELECT ${mesBR('criado')} m, COUNT(*) n FROM usuarios WHERE admin = 0 AND criado >= ? GROUP BY m`).bind(d),
      env.DB.prepare(`SELECT ${mesBR('decidido')} m, COUNT(*) n, SUM(valor) total FROM pagamentos WHERE status = 'aprovado' AND decidido >= ? GROUP BY m`).bind(d),
      env.DB.prepare(`SELECT ${mesBR('p1')} m, COUNT(*) n FROM (SELECT MIN(decidido) p1 FROM pagamentos WHERE status = 'aprovado' GROUP BY usuario_id) WHERE p1 >= ? GROUP BY m`).bind(d),
      env.DB.prepare(`SELECT
        (SELECT COUNT(*) FROM usuarios WHERE admin = 0 AND status IN ('ativo', 'expirado')) liberados,
        (SELECT COUNT(DISTINCT p.usuario_id) FROM pagamentos p JOIN usuarios u ON u.id = p.usuario_id WHERE p.status = 'aprovado' AND u.admin = 0) pagantes,
        (SELECT COUNT(*) FROM usuarios WHERE admin = 0 AND status = 'ativo' AND (expira IS NULL OR expira > ?) AND id IN (SELECT usuario_id FROM pagamentos WHERE status = 'aprovado')) assinantes,
        (SELECT COALESCE(SUM(valor), 0) FROM pagamentos WHERE status = 'aprovado') receita`).bind(new Date().toISOString()),
    ]);
    const meses = [];
    for (let i = 0; i < 6; i++) { const x = new Date(desde); x.setUTCMonth(x.getUTCMonth() + i); meses.push(x.toISOString().slice(0, 7)); }
    const por = (r, k) => Object.fromEntries(r.results.map((x) => [x.m, x[k]]));
    const c = por(cad, 'n'), pn = por(pag, 'n'), pt = por(pag, 'total'), pr = por(pri, 'n');
    return json({ meses: meses.map((m) => ({ mes: m, cadastros: c[m] || 0, novos_pagantes: pr[m] || 0, pagamentos: pn[m] || 0, receita: pt[m] || 0 })), ...tot.results[0] });
  }
  if (acao === 'pagamentos' && req.method === 'GET' && new URL(req.url).searchParams.get('todos') === '1') {
    // planilha: todos os pagamentos (sem o arquivo do comprovante)
    const r = await env.DB.prepare(`SELECT p.id, p.plano, p.valor, p.status, p.criado, p.enviado, p.decidido, p.validade, u.nome, u.email
      FROM pagamentos p JOIN usuarios u ON u.id = p.usuario_id ORDER BY p.id DESC`).all();
    return json({ pagamentos: r.results.map((p) => ({ ...p, nome_plano: (PLANOS[p.plano] || {}).nome || p.plano })) });
  }
  if (acao === 'pagamentos' && req.method === 'GET') {
    const r = await env.DB.prepare(`SELECT p.id, p.plano, p.valor, p.status, p.criado, p.enviado, p.decidido, p.validade, p.tipo_arq, (p.arquivo IS NOT NULL OR p.no_r2 = 1) tem_arq, COALESCE(p.ref, '') LIKE 'stripe:%' cartao, COALESCE(p.ref, '') LIKE 'stripe:pi_%' pix_stripe, COALESCE(p.forma, '') = 'pix-auto' pix_auto,
      u.id uid, u.nome, u.email FROM pagamentos p JOIN usuarios u ON u.id = p.usuario_id
      WHERE p.status = 'enviado' OR (p.status IN ('aprovado', 'recusado') AND p.decidido > ?) ORDER BY p.status = 'enviado' DESC, p.id DESC LIMIT 60`)
      .bind(new Date(Date.now() - 60 * 864e5).toISOString()).all();
    // recebido no mês, no horário de Brasília (UTC-3), somado no banco (a lista acima é limitada)
    const ini = new Date(Date.now() - 3 * 36e5); ini.setUTCDate(1); ini.setUTCHours(3, 0, 0, 0);
    const mes = await env.DB.prepare(`SELECT COUNT(*) n, COALESCE(SUM(valor), 0) total FROM pagamentos WHERE status = 'aprovado' AND decidido >= ?`).bind(ini.toISOString()).first();
    return json({ mes, pagamentos: r.results.map((p) => ({ ...p, nome_plano: (PLANOS[p.plano] || {}).nome || p.plano })) });
  }
  if (acao === 'comprovante' && req.method === 'GET') {
    const id = Number(new URL(req.url).searchParams.get('id'));
    const p = await env.DB.prepare('SELECT arquivo, tipo_arq, no_r2 FROM pagamentos WHERE id = ?').bind(id).first();
    if (p && p.no_r2 && env.BACKUP) {
      const o = await env.BACKUP.get(chaveComp(id));
      if (o) p.arquivo = new Uint8Array(await o.arrayBuffer());
    }
    if (!p || !p.arquivo) return new Response('Comprovante não encontrado (eles são apagados 30 dias depois da decisão).', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    return new Response(new Uint8Array(p.arquivo), { headers: { 'Content-Type': p.tipo_arq, 'Content-Disposition': 'inline', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; object-src 'self'" } });
  }
  if (acao === 'pagamentos' && req.method === 'POST') {
    if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
    const b = await req.json().catch(() => ({}));
    const p = await env.DB.prepare(`SELECT p.id, p.plano, p.status, u.id uid, u.nome, u.email, u.status ustatus, u.expira FROM pagamentos p JOIN usuarios u ON u.id = p.usuario_id WHERE p.id = ?`).bind(Number(b.id)).first();
    if (!p || !['enviado', 'aguardando', 'vencido'].includes(p.status)) return json({ erro: 'Esse pagamento já foi decidido.' }, 400);
    if (!['ativo', 'pendente', 'expirado'].includes(p.ustatus)) return json({ erro: 'Essa conta está bloqueada ou recusada. Libere a conta antes.' }, 400);
    const plano = PLANOS[p.plano];
    const agora = new Date().toISOString();
    if (b.acao === 'aprovar') {
      const validade = somarPeriodo(baseValidade(p.ustatus === 'pendente' ? null : p.expira), plano);
      // só aprova uma vez, mesmo com dois cliques ou duas abas ao mesmo tempo.
      // Pagamento e acesso na mesma transação (batch do D1): se uma parte falhar, nada é gravado e dá para aprovar de novo.
      // O acesso só muda se o pagamento foi aprovado agora, por este pedido (mesmo id e mesmo horário de decisão).
      const [r1] = await env.DB.batch([
        // e só se a conta ainda estiver como foi lida (outro pagamento aprovado no mesmo instante não se perde; 04/11/2026)
        env.DB.prepare(`UPDATE pagamentos SET status = 'aprovado', decidido = ?, validade = ? WHERE id = ? AND status IN ('enviado', 'aguardando', 'vencido')
          AND EXISTS (SELECT 1 FROM usuarios WHERE id = ? AND status IS ? AND expira IS ?)`).bind(agora, validade, p.id, p.uid, p.ustatus, p.expira),
        env.DB.prepare(`UPDATE usuarios SET status = 'ativo', expira = ?, decidido = ?, plano = ? WHERE id = ? AND EXISTS (SELECT 1 FROM pagamentos WHERE id = ? AND status = 'aprovado' AND decidido = ?)`)
          .bind(validade, agora, p.plano, p.uid, p.id, agora),
      ]);
      if (!r1.meta.changes) {
        const ainda = await env.DB.prepare(`SELECT 1 FROM pagamentos WHERE id = ? AND status IN ('enviado', 'aguardando', 'vencido')`).bind(p.id).first();
        return json({ erro: ainda ? 'A validade dessa conta mudou agora (outro pagamento). Clique em Aprovar de novo.' : 'Esse pagamento já foi decidido.' }, ainda ? 409 : 400);
      }
      await registrar(env, p.uid, `Pagamento aprovado: ${plano.nome} (${reais(plano.valor)}), acesso até ${dataBR(validade)}`);
      limparCacheSessao();
      const r = await emailAprovado(env, req, p, plano, validade).catch(() => ({ ok: false }));
      return json({ ok: true, validade, email: r.ok ? 'enviado' : r.desligado ? 'desligado' : 'falhou' });
    }
    if (b.acao === 'recusar') {
      const r1 = await env.DB.prepare(`UPDATE pagamentos SET status = 'recusado', decidido = ? WHERE id = ? AND status IN ('enviado', 'aguardando', 'vencido')`).bind(agora, p.id).run();
      if (!r1.meta.changes) return json({ erro: 'Esse pagamento já foi decidido.' }, 400);
      await registrar(env, p.uid, `Pagamento recusado: ${plano.nome} (${reais(plano.valor)})`);
      const r = await emailRecusado(env, req, p, plano).catch(() => ({ ok: false }));
      return json({ ok: true, email: r.ok ? 'enviado' : r.desligado ? 'desligado' : 'falhou' });
    }
    return json({ erro: 'Ação inválida.' }, 400);
  }
  return null;
}

/* ---------------- planos na vitrine (montados aqui para os preços nunca ficarem diferentes) ---------------- */
// curto (página inicial, 15/11/2026): só nome, preço, preço por mês e uma frase; os detalhes de Pix e cartão ficam em /planos
export function planosVitrine(cartao = false, curto = false) {
  const porMes = (p) => (p.meses > 1 ? `<small>${reais(Math.round(p.valor / p.meses))} por mês</small>` : '<small>&nbsp;</small>');
  // com o cartão ligado, cada plano mostra também o preço no cartão (renovação automática)
  const noCartao = (p) => (!curto && cartao && p.valorCartao ? `<small class="vt-pl-cartao">No cartão: <b>${reais(p.valorCartao)}</b>${p.meses > 1 ? ` (${reais(Math.round(p.valorCartao / p.meses))} por mês)` : ''}, com renovação automática</small>` : '');
  const nota = { basico: 'Para acompanhar o dia', completo: 'O terminal inteiro', gratis: 'Abre a Mesa, Notícias e Educação, sem a IA', degustacao: 'Uma semana, uma vez só', mensal: 'Para experimentar', semestral: 'Mais tempo, menos por mês', anual: 'O menor preço por mês' };
  // plano só no cartão: aparece só com o Stripe ligado, com o preço do cartão no lugar do Pix
  const soCartao = (p) => ({ ...p, valor: p.valorCartao });
  // degustação saiu da página de assinatura (04/11/2026), então também não aparece nas páginas públicas (07/11/2026)
  // 19/11/2026 (auditoria da vitrine): em /planos, com o cartão ligado, o preço grande é o do cartão (o mais barato, como na
  // página de assinatura) e o Pix vem embaixo; antes era o contrário e o plano parecia mais caro do que é
  const cartaoPrimeiro = (id, p) => `<li class="vt-pl"><b>${p.nome}</b><strong>${reais(p.valorCartao)}</strong><span>No cartão ou no Pix Automático, com renovação automática</span>${porMes(soCartao(p))}<small class="vt-pl-cartao">No Pix sem renovação: <b>${reais(p.valor)}</b>, pagamento único</small><em>${nota[id] || ''}</em></li>`;
  // 25/12/2026 (layout novo, prévia com ?planos=novo): selo, preço por dia e um botão por plano; escondidos no layout atual
  const extra = (id, p) => (curto && p.meses === 1 && !p.oculto ? `<span class="vt-pl-dia">${reais(Math.ceil(p.valor / 30))} por dia</span><button type="button" class="vt-pl-bt" data-ir="cadastrar" data-plano="${id}">Assinar o ${p.nome}</button>` : '');
  // 31/12/2026 (Dante): de/por só com preço que foi cobrado de verdade; o plano mensal com tudo custou R$ 29,90
  // em outubro de 2026 (pagamentos aprovados). Aparece só com a prévia ?oferta=1 (classe html.oferta no nova.js)
  const deTxt = (id) => (DE_POR[id] && PLANOS[id] && !PLANOS[id].oculto && DE_POR[id].de > PLANOS[id].valor
    ? `<span class="vt-pl-de"><s>De ${reais(DE_POR[id].de)}</s><em>−${Math.round((1 - PLANOS[id].valor / DE_POR[id].de) * 100)}%</em><small>${DE_POR[id].nota}</small></span>` : '');
  const selo = (id) => (curto && id === 'completo' ? '<span class="vt-pl-selo">Mais completo</span>' : '');
  const lista = (id) => (ITENS[id] ? `<ul class="vt-pl-itens">${ITENS[id].topo ? `<li class="t">${ITENS[id].topo}</li>` : ''}${ITENS[id].itens.map((t) => `<li>${t}</li>`).join('')}</ul>` : '');
  return Object.entries(PLANOS).filter(([id, p]) => !p.oculto && id !== 'degustacao' && !(p.soCartao && !cartao)).map(([id, p]) => [id, (!curto && cartao && p.valorCartao && !p.soCartao && !p.gratis) ? cartaoPrimeiro(id, p) : p.soCartao
    ? `<li class="vt-pl destaque"><b>${p.nome}</b><strong>${reais(p.valorCartao)}</strong><span>${curto ? 'No cartão' : 'Só no cartão, com renovação automática'}</span>${porMes(soCartao(p))}<em>${nota[id] || ''}</em></li>`
    : `<li class="vt-pl"><b>${p.nome}</b><strong>${p.gratis ? 'R$ 0' : reais(p.valor)}</strong><span>${p.gratis ? (curto ? 'Sem cartão' : p.periodo + ' de acesso') : curto ? (cartao ? 'Pix ou cartão' : 'No Pix') : p.meses && !p.unico ? 'Pagamento único no Pix' : p.periodo + ' de acesso'}</span>${porMes(p)}${noCartao(p)}<em>${nota[id] || ''}</em></li>`]).map(([id, h]) => h.replace('<strong>', deTxt(id) + '<strong>').replace(/<\/li>$/, lista(id) + extra(id, PLANOS[id]) + '</li>').replace(/^(<li class="vt-pl[^"]*">)/, '$1' + selo(id)).replace(/^<li class="vt-pl">/, id === 'completo' ? '<li class="vt-pl destaque">' : '<li class="vt-pl">')).join('');
}

// página inicial (15/11/2026): o menor preço por mês e as perguntas frequentes, com os preços do mesmo PLANOS
export function menorPorMes(cartao = false) {
  const v = Object.values(PLANOS).filter((p) => !p.oculto && p.meses && !(p.soCartao && !cartao))
    .map((p) => Math.round(((cartao && p.valorCartao) || p.valor) / p.meses));
  return reais(Math.min(...v));
}
// vitrine nova (30/11/2026): o menor preço por dia, para comparar com um cafezinho
export function menorPorDia(cartao = false) {
  const v = Object.values(PLANOS).filter((p) => !p.oculto && p.meses && !(p.soCartao && !cartao))
    .map((p) => ((cartao && p.valorCartao) || p.valor) / p.meses);
  return reais(Math.ceil(Math.min(...v) / 30));
}
export function perguntasVitrine(cartao = false) {
  // sem preços na página inicial por enquanto (15/11/2026, pedido do Dante): eles aparecem depois do cadastro e em /planos
  return [
    ['Quanto custa?', 'São dois planos mensais. O Básico, por R$ 9,90, abre a Mesa, as Notícias e a Educação. O Completo, por R$ 24,90, abre todas as abas (Mercado, Indicadores, Fundamentos, Calendário, Opções e as outras) e o assistente de IA. Dá para começar no Básico e passar para o Completo quando quiser. O fechamento do mercado, os indicadores de hoje e as calculadoras desta página são abertos para todos, sem cadastro.'],
    ['Preciso de cartão de crédito?', 'Não. Você pode pagar no Pix (pagamento único de 1 mês), no Pix Automático ou no cartão, pelo mesmo preço.'],
    ['Como cancelo?', 'No cartão ou no Pix Automático, você cancela quando quiser na página de assinatura (no Pix Automático, também pelo app do banco), sem multa, e o acesso continua até o fim do período pago. No Pix de pagamento único não há renovação: o acesso termina na data de validade. Na primeira assinatura, dá para pedir o reembolso integral em até 7 dias.'],
    ['Funciona no celular?', 'Sim. O painel se ajusta à tela do celular e pode ser instalado como aplicativo, no celular e no computador. A conta pode ficar aberta em até 2 aparelhos ao mesmo tempo.'],
    ['O Mercado Macro recomenda investimentos?', 'Não. O conteúdo é informativo: o painel organiza dados, notícias e ferramentas para você acompanhar o mercado, mas não faz recomendação de compra ou venda de ativos.'],
    ['De onde vêm os dados?', 'De fontes oficiais e de mercado, como Banco Central, IBGE, CVM, Tesouro Direto e FRED. Algumas cotações podem ter atraso; quando uma fonte falha, o painel mostra o último dado conhecido e avisa.'],
  ];
}

/* ---------------- página /assinar ---------------- */
// script da página /assinar: servido em /js/pg/assinar.js (index.js, scriptDaPagina) desde 22/11/2026 (regra de scripts)
export const SCRIPT_ASSINAR = `(function(){
  var MARCAS = ${JSON.stringify(MARCAS)};
  var CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 8.5l3 3 7-7"/></svg>';
  var CADEADO = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 7V5a3 3 0 0 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2z"/></svg>';
  var raiz = document.getElementById('raiz'), dados = null, escolhido = null, forma = null;
  // volta do Stripe (?cartao=ok): o aviso do pagamento chega em segundos; confere de novo algumas vezes
  var voltouCartao = new URLSearchParams(location.search).get('cartao') === 'ok', tentativas = 0;
  // 22/11/2026: volta do Pix pelo Stripe (?pix=ok): o aviso do pagamento chega em segundos
  var voltouPix = new URLSearchParams(location.search).get('pix') === 'ok', inicioPix = Date.now();
  if (voltouCartao || voltouPix) history.replaceState(null, '', '/assinar');
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function reais(c){ return 'R$ ' + (c / 100).toFixed(2).replace('.', ','); }
  function data(s){ return s ? new Date(s).toLocaleDateString('pt-BR') : '—'; }
  function api(u, o){ return fetch(u, Object.assign({ credentials: 'same-origin' }, o || {})).then(function(r){ return r.json().catch(function(){ return {}; }).then(function(j){ if (!r.ok) throw j; return j; }); }); }
  function marca(k){ return '<span class="mc' + (k === 'applepay' ? ' ap' : '') + '">' + MARCAS[k] + '</span>'; }
  var ST = { aguardando: 'aguardando comprovante', enviado: 'comprovante enviado, em conferência', aprovado: 'aprovado', recusado: 'não confirmado', vencido: 'pedido vencido (sem comprovante)' };
  // nomes: no cartão é assinatura (Mensal, Semestral, Anual); no Pix é tempo de acesso (1 mês, 6 meses)
  var NOME_CARTAO = { 1: 'Mensal', 6: 'Semestral', 12: 'Anual' };
  var CADA = { 1: 'por mês', 6: 'a cada 6 meses', 12: 'por ano' };
  document.getElementById('sair').onclick = function(){ fetch('/api/auth/sair', { method: 'POST', credentials: 'same-origin' }).then(function(){ location.href = '/entrar'; }); };
  function carregar(){
    api('/api/assinatura').then(function(j){
      dados = j;
      // /assinar?plano=mensal (vindo do aviso no site) já abre aquele plano
      var q = new URLSearchParams(location.search).get('plano');
      if (q && !escolhido && j.planos.some(function(p){ return p.id === q; })) escolhido = q;
      if (q) history.replaceState(null, '', '/assinar');
      desenhar();
      if (voltouCartao && !j.renovaCartao && tentativas++ < 8) setTimeout(carregar, 2500);
      if (voltouPix && !pixCreditado(j) && tentativas++ < 10) setTimeout(carregar, 2500);
    }).catch(function(){ raiz.innerHTML = '<p class="nota">Não foi possível carregar. Atualize a página.</p>'; });
  }
  function situacao(j){
    if (j.admin) return '<div class="sit">Conta de administrador: sem validade.</div>';
    if (j.status === 'pendente') return '<div class="sit alerta">Olá, <b>' + esc(j.nome.split(' ')[0]) + '</b>. Para começar a usar, escolha um plano abaixo' + (temGratis() ? ', ou comece com 48 horas grátis' : '') + '. Por trás do Mercado Macro tem gente de verdade, atualizando o painel todo dia; o valor da assinatura é simbólico e ajuda a manter tudo no ar e a trazer novidades.</div>';
    if (!j.liberado) return '<div class="sit alerta">Seu acesso terminou' + (j.expira ? ' em <b>' + data(j.expira) + '</b>' : '') + '. Seus dados e listas continuam guardados. Escolha um plano para voltar.</div>';
    return '<div class="sit">Seu acesso vale ' + (j.expira ? 'até <b>' + data(j.expira) + '</b>. Se renovar antes, o novo período começa depois dessa data.' : '<b>sem data para terminar</b>.') + '</div>';
  }
  // Pix pelo Stripe creditado depois de voltar da página de pagamento (pagamento aprovado nos últimos minutos)
  function pixCreditado(j){ return (j.pagamentos || []).some(function(p){ return p.status === 'aprovado' && p.decidido && new Date(p.decidido).getTime() > inicioPix - 15 * 60000; }); }
  function menorPorMesPixAuto(){ return Math.min.apply(null, planosDe('pix').filter(function(p){ return p.valorCartao; }).map(function(p){ return Math.round(p.valorCartao / p.meses); })); }
  function temGratis(){ return dados.planos.some(function(p){ return p.id === 'gratis'; }); }
  // o que dá para pagar agora em cada forma
  // 25/12/2026: quem tem o Básico com renovação automática pode passar para o Completo (o Básico é encerrado quando o Completo for pago)
  function sobe(){ return dados.plano === 'basico' && !!dados.renovaCartao; }
  function podeCartao(){ return !!dados.cartao && (!dados.renovaCartao || sobe()); }
  function planosDe(f){
    return dados.planos.filter(function(p){
      if (!p.meses || p.unico) return false; // grátis tem caixa própria; a degustação saiu da página em 03/11/2026
      if (sobe() && p.id !== 'completo') return false;
      return f === 'cartao' ? !!p.valorCartao : !p.soCartao;
    }).sort(function(a, b){ return a.meses - b.meses; });
  }
  function preco(p, f){ return f === 'cartao' ? p.valorCartao : p.valor; }
  function porMes(p, f){ return Math.round(preco(p, f) / p.meses); }
  function menorPorMes(f){ return Math.min.apply(null, planosDe(f).map(function(p){ return porMes(p, f); })); }
  function desconto(p, f){
    var base = planosDe(f).filter(function(x){ return x.meses === 1; })[0];
    if (!base || p.meses === 1) return 0;
    return Math.round((1 - porMes(p, f) / preco(base, f)) * 100);
  }
  function desenhar(){
    var j = dados;
    document.getElementById('volta').innerHTML = j.liberado ? '<a href="/">Voltar ao site</a>' : '';
    var h = situacao(j);
    if (voltouCartao && !j.renovaCartao) h += '<div class="sit alerta">Pagamento recebido pelo Stripe. Estamos confirmando; o acesso é liberado em instantes.</div>';
    // 22/11/2026: a assinatura pode ser no cartão ou no Pix Automático
    var ondeAss = j.formaAssinatura === 'pix' ? 'no Pix Automático' : 'no cartão';
    if (voltouPix) h += pixCreditado(j) ? '<div class="sit">Pix confirmado. Obrigado! Seu acesso já está liberado.</div>' : '<div class="sit alerta">Pix recebido pelo Stripe. Estamos confirmando; o acesso é liberado em instantes.</div>';
    if (j.renovaCartao && j.cancelaEm) h += '<div class="sit">Renovação automática ' + ondeAss + ' <b>cancelada</b>: não haverá nova cobrança e o acesso continua até o fim do período já pago. <button type="button" class="bt2" id="gerenciar" style="margin-left:6px">Reativar ou ver faturas</button></div>';
    else if (j.renovaCartao) h += '<div class="sit">Renovação automática ' + ondeAss + ' <b>ligada</b>: ' + (j.formaAssinatura === 'pix' ? 'o banco avisa 3 dias antes de cada cobrança e o acesso é renovado automaticamente.' : 'o Stripe cobra no fim de cada período e o acesso é renovado automaticamente.') + ' <button type="button" class="bt2" id="gerenciar" style="margin-left:6px">' + (j.formaAssinatura === 'pix' ? 'Cancelar ou ver faturas' : 'Trocar cartão ou cancelar') + '</button></div>';
    var enviado = j.pagamentos.filter(function(p){ return p.status === 'enviado'; })[0];
    if (enviado) h += '<div class="sit">Recebemos seu comprovante do plano <b>' + esc(nomePlano(enviado.plano)) + '</b> (' + reais(enviado.valor) + '). Você recebe um e-mail quando o pagamento for conferido.</div>';
    if (sobe()) h += '<div class="sit">Seu plano é o <b>Básico</b>. Para abrir todas as abas e o assistente de IA, passe para o <b>Completo</b> abaixo: a assinatura do Básico é encerrada quando o Completo for pago, sem cobrança dupla.</div>';
    if (temGratis()) h += '<div class="sit alerta"><b>Ainda não conhece?</b> Comece com 48 horas grátis, sem pagar nada e sem cadastrar cartão. <button type="button" class="bt2" id="gratis-abrir" style="margin-left:6px">Começar grátis</button><div id="gratis-box"></div></div>';
    var formas = [];
    if (podeCartao() && planosDe('cartao').length) formas.push('cartao');
    if (j.pix && planosDe('pix').length) formas.push('pix');
    if (sobe()) formas = formas.filter(function(f){ return f === 'cartao'; }); // a troca do Básico para o Completo é pela assinatura (cartão ou Pix Automático do Stripe)
    if (escolhido) { var pe = j.planos.filter(function(p){ return p.id === escolhido; })[0]; if (pe && pe.soCartao) forma = 'cartao'; }
    if (formas.indexOf(forma) < 0) forma = formas[0] || null;
    if (!formas.length) {
      if (!j.renovaCartao) h += '<div class="sit">O pagamento ainda não está disponível. Escreva para <a href="mailto:contato@mercadomacro.com.br" style="color:var(--accent-text)">contato@mercadomacro.com.br</a>.</div>';
    } else {
      if (formas.length > 1) {
        h += '<h2>1. Como você quer pagar</h2><div class="forma">'
          + '<button type="button" class="fm" data-f="cartao" aria-pressed="' + (forma === 'cartao') + '"><span class="t">Cartão de crédito' + (j.pixRecorrente || !(menorPorMes('cartao') < menorPorMes('pix')) ? '' : ' <span class="selo">Mais barato</span>') + '</span>'
          + '<span class="marcas">' + marca('visa') + marca('mastercard') + marca('applepay') + '</span>'
          + '<span class="s">Renovação automática. Cancele quando quiser.</span><span class="a">a partir de ' + reais(menorPorMes('cartao')) + ' por mês</span></button>'
          + '<button type="button" class="fm" data-f="pix" aria-pressed="' + (forma === 'pix') + '"><span class="t"><span class="px">' + MARCAS.pix + '</span>Pix</span>'
          + (j.pixRecorrente
            ? '<span class="s">Pix Automático (renova sozinho, mesmo preço do cartão) ou pagamento único.</span><span class="a">a partir de ' + reais(menorPorMesPixAuto()) + ' por mês</span></button>'
            : '<span class="s">Pagamento único, sem renovação automática. Quando acabar, você renova se quiser.</span><span class="a">a partir de ' + reais(menorPorMes('pix')) + ' por mês</span></button>')
          + '</div>';
      }
      h += '<h2>' + (formas.length > 1 ? '2. Escolha o plano' : 'Escolha o plano') + (formas.length === 1 ? (forma === 'pix' ? ' no Pix' : ' no cartão') : '') + '</h2><div id="planos"></div><div id="acao"></div>';
    }
    h += '<h2>Dúvidas frequentes</h2><div class="faq">'
      + '<details><summary>O que acontece no fim do período?</summary><p><b>No cartão</b>, o Stripe cobra o mesmo valor e o acesso é renovado automaticamente, até você cancelar. <b>No Pix</b>' + (j.pixRecorrente ? ' Automático, o banco avisa 3 dias antes e cobra o mesmo valor, até você cancelar. <b>No Pix de pagamento único</b>' : '') + ', o acesso termina na data marcada; avisamos por e-mail 3 dias antes e você renova só se quiser.</p></details>'
      + '<details><summary>Como cancelo a assinatura no cartão?</summary><p>Aqui nesta página, no botão "Trocar cartão ou cancelar". Não tem multa, e o acesso continua até o fim do período já pago.</p></details>'
      + '<details><summary>Tem reembolso?</summary><p>Na primeira assinatura, você pode pedir o reembolso integral em até 7 dias depois do pagamento. Depois desse prazo, e nas renovações, não há reembolso do período em curso, mas você pode cancelar para não ser cobrado de novo. Detalhes em <a href="/planos" style="color:var(--accent-text)">Planos e termos</a>.</p></details>'
      + '<details><summary>Quais cartões são aceitos?</summary><p>Visa, Mastercard e os demais cartões de crédito aceitos pelo Stripe. No iPhone e no Mac, o Apple Pay também aparece na hora de pagar. Os dados do cartão ficam com o Stripe; o Mercado Macro não vê nem guarda o número do cartão.</p></details>'
      + '<details><summary>Posso parcelar?</summary><p>Muitos bancos oferecem "Pix no crédito" (ou "Pix parcelado") na hora de pagar o Pix: o banco parcela no seu cartão.</p></details>'
      + '</div>';
    // só o que teve pagamento de fato: pedidos de Pix que só geraram o QR Code (aguardando ou vencido) ficam de fora
    var feitos = j.pagamentos.filter(function(p){ return p.status !== 'aguardando' && p.status !== 'vencido'; });
    if (feitos.length) h += '<h2>Seus pagamentos</h2><table><tr><th>Data</th><th>Plano</th><th>Valor</th><th>Situação</th></tr>' + feitos.map(function(p){
      return '<tr><td>' + data(p.criado) + '</td><td>' + esc(nomePlano(p.plano)) + '</td><td>' + reais(p.valor) + '</td><td>' + esc(ST[p.status] || p.status) + (p.status === 'aprovado' && p.validade ? ' (até ' + data(p.validade) + ')' : '') + '</td></tr>';
    }).join('') + '</table>';
    h += '<p class="nota" style="margin-top:18px">Dúvidas: <a href="mailto:contato@mercadomacro.com.br" style="color:var(--text-2)">contato@mercadomacro.com.br</a>.' + (j.pixStripe ? '' : ' O comprovante do Pix é usado apenas para conferir o pagamento e é apagado após 30 dias.') + ' <a href="/planos" style="color:var(--text-2)">Planos e termos</a> (cancelamento e reembolso).</p>';
    raiz.innerHTML = h;
    var g = document.getElementById('gerenciar');
    if (g) g.onclick = function(){ irStripe('/api/assinatura/cartao-gerenciar', {}, g); };
    var ga = document.getElementById('gratis-abrir');
    if (ga) ga.onclick = function(){ abrirGratis(); };
    if (forma) desenharPlanos();
    if (escolhido === 'gratis') abrirGratis();
  }
  function desenharPlanos(){
    var box = document.getElementById('planos'); if (!box) return;
    var lista = planosDe(forma);
    if (escolhido && !lista.some(function(p){ return p.id === escolhido; })) escolhido = null;
    var maisBarato = menorPorMes(forma);
    var h = '<div class="planos">' + lista.map(function(p){
      var v = preco(p, forma), d = desconto(p, forma), cartao = forma === 'cartao';
      var nome = p.desc ? p.nome : cartao ? (NOME_CARTAO[p.meses] || p.nome) : p.nome; // Básico e Completo: o nome do plano, não Mensal
      var selo = p.meses > 1 && d > 0 && porMes(p, forma) === maisBarato ? '<span class="selo">Melhor preço</span>' : d > 0 ? '<span class="selo leve">' + d + '% de desconto</span>' : '';
      return '<button type="button" class="pl" data-p="' + p.id + '" aria-pressed="' + (escolhido === p.id) + '"><span class="n">' + esc(nome) + selo + '</span>'
        + '<span class="v">' + reais(v) + '</span>'
        + '<span class="u">' + (cartao ? CADA[p.meses] || ('a cada ' + p.meses + ' meses') : 'pagamento único') + '</span>'
        + '<span class="e">' + (p.meses > 1 ? (cartao ? 'equivale a ' + reais(porMes(p, forma)) + ' por mês' : 'equivale a ' + p.meses + ' × ' + reais(porMes(p, forma))) : '') + '</span>'
        + (p.desc ? '<span class="e">' + esc(p.desc) + '</span>' : '')
        + (p.itens ? '<span class="it">' + (p.itens.topo ? '<span class="t">' + esc(p.itens.topo) + '</span>' : '') + p.itens.itens.map(function(t){ return '<span>' + esc(t) + '</span>'; }).join('') + '</span>' : '') // spans: o cartão é um botão
        + '<span class="r">' + (cartao
          ? 'Renovação automática: ' + reais(v) + ' ' + (p.meses === 1 ? 'todo mês' : p.meses === 12 ? 'todo ano' : 'a cada ' + p.meses + ' meses') + '. Cancele quando quiser.'
          : esc(p.periodo) + ' de acesso, sem renovação automática. Ao fim do período, você renova se quiser.') + '</span></button>';
    }).join('') + '</div>';
    // no Pix, lembra que no cartão sai mais barato
    if (forma === 'pix' && podeCartao() && !dados.pixRecorrente) {
      var m = planosDe('cartao').filter(function(p){ return p.meses === 1; })[0];
      if (m) h += '<p class="dica">No cartão o plano mensal sai por <b>' + reais(m.valorCartao) + ' por mês</b> (no Pix, ' + reais(m.valor) + '). <button type="button" id="ver-cartao">Ver planos no cartão</button></p>';
    }
    if (forma === 'cartao') h += '<p class="dica"><b>Preço de lançamento:</b> quem assinar no cartão agora mantém este valor nas renovações, mesmo que o preço suba depois.</p>';
    box.innerHTML = h;
    var vc = document.getElementById('ver-cartao');
    if (vc) vc.onclick = function(){ trocarForma('cartao'); };
    if (escolhido) pedir(escolhido); else document.getElementById('acao').innerHTML = '';
  }
  function trocarForma(f){
    forma = f;
    raiz.querySelectorAll('.fm').forEach(function(x){ x.setAttribute('aria-pressed', x.dataset.f === f); });
    desenharPlanos();
  }
  function nomePlano(id){ return { basico: 'Básico', completo: 'Completo', gratis: 'Grátis', degustacao: 'Degustação', mensal: '1 mês', trimestral: '3 meses', semestral: '6 meses', anual: '12 meses' }[id] || id; }
  raiz.addEventListener('click', function(e){
    var f = e.target.closest('.fm');
    if (f) { trocarForma(f.dataset.f); return; }
    var b = e.target.closest('.pl'); if (!b) return;
    escolhido = b.dataset.p;
    raiz.querySelectorAll('.pl').forEach(function(x){ x.setAttribute('aria-pressed', x === b); });
    pedir(escolhido);
    var a = document.getElementById('acao'); if (a && a.scrollIntoView && a.getBoundingClientRect().top > innerHeight - 120) a.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  function abrirGratis(){
    var box = document.getElementById('gratis-box'); if (!box) return;
    box.innerHTML = '<p style="margin:10px 0">Você ganha 48 horas de acesso, sem pagar nada e sem cadastrar cartão. Depois, se gostar, é só escolher um plano.</p>'
      + '<button type="button" class="bt" id="gratis">Começar agora</button><p class="msg" id="msg-gratis" role="status" aria-live="polite"></p>';
    document.getElementById('gratis').onclick = function(){
      var b = this, m = document.getElementById('msg-gratis'); b.disabled = true; m.className = 'msg'; m.textContent = 'Liberando…';
      api('/api/assinatura/gratis', { method: 'POST' }).then(function(){ m.textContent = 'Pronto! Abrindo o Mercado Macro…'; location.href = '/'; })
        .catch(function(j){ b.disabled = false; m.className = 'msg erro'; m.textContent = (j && j.erro) || 'Não foi possível liberar agora. Tente de novo.'; });
    };
  }
  function pedir(plano){
    var box = document.getElementById('acao'); if (!box) return;
    var pl = dados.planos.filter(function(x){ return x.id === plano; })[0]; if (!pl) return;
    if (forma === 'cartao') {
      var v = pl.valorCartao, nome = NOME_CARTAO[pl.meses] || pl.nome, cada = pl.meses === 1 ? 'todo mês' : pl.meses === 12 ? 'todo ano' : 'a cada ' + pl.meses + ' meses';
      box.innerHTML = '<div class="caixa"><h3>' + esc(nome) + ' no cartão: ' + reais(v) + ' ' + (CADA[pl.meses] || '') + '</h3>'
        + '<p class="sub">Você paga ' + reais(v) + ' agora e depois ' + reais(v) + ' ' + cada + ', até você cancelar.' + (pl.valor && !pl.soCartao ? ' No Pix, o mesmo período custa ' + reais(pl.valor) + '.' : '') + '</p>'
        + '<ul class="lista"><li>' + CHECK + 'Acesso liberado assim que o pagamento é aprovado.</li>'
        + '<li>' + CHECK + 'Cancele aqui mesmo quando quiser, sem multa. O acesso continua até o fim do período pago.</li>'
        + '<li>' + CHECK + 'Pagamento na página segura do Stripe. O Mercado Macro não vê os dados do cartão.</li></ul>'
        + '<div class="pagar"><button type="button" class="bt" id="pagar-cartao">Assinar ' + esc(nome) + ' com cartão</button>'
        + '<span class="seg">' + CADEADO + 'Pagamento seguro pelo Stripe</span></div>'
        + '<p class="msg" id="msg-cartao" role="status" aria-live="polite"></p></div>';
      document.getElementById('pagar-cartao').onclick = function(){ irStripe('/api/assinatura/cartao', { plano: plano }, this, document.getElementById('msg-cartao')); };
      return;
    }
    // 22/11/2026: Pix pelo Stripe (acesso liberado sozinho, sem comprovante); sem o Pix do Stripe, segue o Pix manual
    if (dados.pixStripe) {
      var auto = dados.pixRecorrente && pl.valorCartao && !dados.renovaCartao;
      var nomeAuto = NOME_CARTAO[pl.meses] || pl.nome, cadaAuto = CADA[pl.meses] || '';
      box.innerHTML = (auto ? '<div class="caixa"><h3>' + esc(nomeAuto) + ' no Pix Automático: ' + reais(pl.valorCartao) + ' ' + cadaAuto + '</h3>'
        + '<p class="sub">Mesmo preço do cartão. Renova sozinho até você cancelar.</p>'
        + '<ul class="lista"><li>' + CHECK + 'Você autoriza uma vez no app do seu banco e já paga o primeiro período. Acesso liberado na hora.</li>'
        + '<li>' + CHECK + 'Nas renovações, o banco avisa 3 dias antes de cobrar.</li>'
        + '<li>' + CHECK + 'Cancele quando quiser, aqui ou no app do banco. O acesso continua até o fim do período pago.</li></ul>'
        + '<div class="pagar"><button type="button" class="bt" id="pagar-pix-auto">Assinar com Pix Automático</button>'
        + '<span class="seg">' + CADEADO + 'Pagamento seguro pelo Stripe</span></div>'
        + '<p class="msg" id="msg-pix-auto" role="status" aria-live="polite"></p></div>'
        + '<p class="nota" style="margin:12px 0 8px">Prefere pagar só este período, sem renovação?</p>' : '')
        + '<div class="caixa"><h3>' + esc(pl.nome) + ' no Pix: ' + reais(pl.valor) + '</h3>'
        + '<p class="sub">Pagamento único, sem renovação automática.</p>'
        + '<ul class="lista"><li>' + CHECK + 'Acesso liberado na hora, assim que o Pix é pago. Não precisa mandar comprovante.</li>'
        + '<li>' + CHECK + 'Você paga pelo QR Code ou pelo Pix copia e cola, na página segura do Stripe.</li>'
        + '<li>' + CHECK + 'O QR Code vale por 1 hora.</li></ul>'
        + '<div class="pagar"><button type="button" class="' + (auto ? 'bt2' : 'bt') + '" id="pagar-pix">Pagar ' + reais(pl.valor) + ' com Pix</button>'
        + '<span class="seg">' + CADEADO + 'Pagamento seguro pelo Stripe</span></div>'
        + '<p class="msg" id="msg-pix" role="status" aria-live="polite"></p></div>';
      var ba = document.getElementById('pagar-pix-auto');
      if (ba) ba.onclick = function(){
        var m = document.getElementById('msg-pix-auto');
        ba.disabled = true; m.className = 'msg'; m.textContent = 'Abrindo o Pix…';
        api('/api/assinatura/cartao', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plano: plano, forma: 'pix' }) }).then(function(j){
          if (j.semRecorrente) { dados.pixRecorrente = false; pedir(plano); return; }
          if (j.sessao && window.mmAdsCheckout) window.mmAdsCheckout(j.sessao);
          location.href = j.url;
        }).catch(function(j){ ba.disabled = false; m.className = 'msg erro'; m.textContent = (j && j.erro) || 'Não foi possível abrir o Pix agora. Tente de novo.'; });
      };
      document.getElementById('pagar-pix').onclick = function(){
        var b = this, m = document.getElementById('msg-pix');
        b.disabled = true; m.className = 'msg'; m.textContent = 'Abrindo o Pix…';
        api('/api/assinatura/pix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plano: plano }) }).then(function(j){
          if (j.manual) { dados.pixStripe = false; pedir(plano); return; }
          if (j.sessao && window.mmAdsCheckout) window.mmAdsCheckout(j.sessao);
          location.href = j.url;
        }).catch(function(j){ b.disabled = false; m.className = 'msg erro'; m.textContent = (j && j.erro) || 'Não foi possível abrir o Pix agora. Tente de novo.'; });
      };
      return;
    }
    box.innerHTML = '<div class="caixa"><p class="nota">Gerando o Pix…</p></div>';
    api('/api/assinatura/pedido', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plano: plano }) }).then(function(p){
      box.innerHTML = '<div class="caixa"><div class="pix"><div class="qr">' + p.svg + '</div><div><h3>' + esc(nomePlano(p.plano)) + ' no Pix: ' + reais(p.valor) + '</h3>'
        + '<p>Pagamento único, sem renovação. Abra o app do seu banco, escolha pagar com Pix e leia o QR Code, ou use o Pix copia e cola:</p>'
        + '<div class="cc"><input id="cc" readonly value="' + esc(p.copia) + '" aria-label="Pix copia e cola"><button type="button" class="bt2" id="copiar">Copiar</button></div>'
        + '<div class="arq"><label for="arq">Depois de pagar, envie o comprovante (foto, captura de tela ou PDF):</label><input type="file" id="arq" accept="image/*,application/pdf">'
        + '<button type="button" class="bt" id="enviar">Enviar comprovante</button><p class="msg" id="msg" role="status" aria-live="polite"></p></div></div></div></div>';
      document.getElementById('copiar').onclick = function(){ var t = this, i = document.getElementById('cc'); i.select();
        (navigator.clipboard ? navigator.clipboard.writeText(p.copia) : Promise.reject()).then(function(){ t.textContent = 'Copiado'; }, function(){ try { document.execCommand('copy'); t.textContent = 'Copiado'; } catch (_) { t.textContent = 'Selecione e copie'; } }); };
      document.getElementById('enviar').onclick = function(){ enviar(p, this); };
    }).catch(function(j){ box.innerHTML = '<p class="msg erro">' + esc((j && j.erro) || 'Não foi possível gerar o Pix. Tente de novo.') + '</p>'; });
  }
  // cartão: o servidor cria a página de pagamento (ou do portal) no Stripe e o navegador vai para lá
  function irStripe(url, corpo, b, m){
    b.disabled = true; if (m) { m.className = 'msg'; m.textContent = 'Abrindo o Stripe…'; }
    api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }).then(function(j){
      if (j.sessao && window.mmAdsCheckout) window.mmAdsCheckout(j.sessao);
      location.href = j.url;
    })
      .catch(function(j){ b.disabled = false; var t = (j && j.erro) || 'Não foi possível abrir o pagamento agora. Tente de novo.'; if (m) { m.className = 'msg erro'; m.textContent = t; } else alert(t); });
  }
  // fotos grandes viram JPEG de até 1600 px antes de enviar
  function reduzir(f){
    if (!/^image\\//.test(f.type) || f.size < 900000) return Promise.resolve(f);
    return new Promise(function(ok){
      var img = new Image(), u = URL.createObjectURL(f);
      img.onload = function(){ var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u); c.toBlob(function(b){ ok(b ? new File([b], 'comprovante.jpg', { type: 'image/jpeg' }) : f); }, 'image/jpeg', 0.82); };
      img.onerror = function(){ URL.revokeObjectURL(u); ok(f); };
      img.src = u;
    });
  }
  function enviar(p, b){
    var m = document.getElementById('msg'), f = document.getElementById('arq').files[0];
    if (!f) { m.className = 'msg erro'; m.textContent = 'Escolha o arquivo do comprovante.'; return; }
    b.disabled = true; m.className = 'msg'; m.textContent = 'Enviando…';
    reduzir(f).then(function(arq){
      var fd = new FormData(); fd.append('id', p.id); fd.append('arquivo', arq, arq.name || 'comprovante');
      return api('/api/assinatura/comprovante', { method: 'POST', body: fd });
    }).then(function(){ escolhido = null; carregar(); window.scrollTo(0, 0); })
      .catch(function(j){ m.className = 'msg erro'; m.textContent = (j && j.erro) || 'Não foi possível enviar. Tente de novo.'; b.disabled = false; });
  }
  carregar();
})();`;
export function paginaAssinar(versao) {
  const versaoJsAssinar = versao(SCRIPT_ASSINAR);
  return html(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Assinatura | Mercado Macro</title>
<meta name="robots" content="noindex">
<link rel="icon" type="image/png" href="/icone-mercado-macro.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${BASE_CSS}
main{max-width:820px;margin:0 auto;padding:24px 16px 56px}
header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}
header h1{font-size:20px;margin:0;flex:1}
@media (max-width:480px){header h1{flex-basis:100%}}
header a,header button{color:var(--accent-text);font-size:13px;background:none;border:0;cursor:pointer;padding:0;text-decoration:underline}
.sit{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:0 0 14px;color:var(--text-2);line-height:1.5}
.sit b{color:var(--text)}
.sit.alerta{border-color:var(--accent)}
h2{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--text-3);margin:26px 0 10px;font-weight:700}
.marcas{display:inline-flex;gap:5px;align-items:center;flex-wrap:wrap}
.mc{display:inline-flex;align-items:center;justify-content:center;background:#fff;border:1px solid #d9dee7;border-radius:5px;height:24px;width:38px;padding:2px 5px}
.mc svg{height:100%;width:100%;display:block}.mc.ap{padding:3px 4px}
.forma{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.fm{background:var(--surface);border:1.5px solid var(--line);border-radius:14px;padding:14px 16px;text-align:left;color:var(--text);cursor:pointer;font:inherit;display:flex;flex-direction:column;gap:6px}
.fm:hover{border-color:var(--line-2)}
.fm[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent) inset}
.fm .t{display:flex;align-items:center;gap:8px;font-weight:700;font-size:15.5px}
.fm .t .px{width:20px;height:20px;display:inline-flex}.fm .t .px svg{width:100%;height:100%}
.fm .s{color:var(--text-2);font-size:13px;line-height:1.45}
.fm .a{color:var(--text-3);font-size:12.5px}
.selo{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.02em;border-radius:999px;padding:2px 8px;background:var(--accent);color:var(--on-accent)}
.selo.leve{background:transparent;color:var(--accent-text);border:1px solid var(--accent)}
.planos{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}
.pl{position:relative;background:var(--surface);border:1.5px solid var(--line);border-radius:14px;padding:16px;text-align:left;color:var(--text);cursor:pointer;display:flex;flex-direction:column;gap:3px;font:inherit}
.pl:hover{border-color:var(--line-2)}
.pl[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent) inset}
.pl .n{font-weight:700;font-size:15px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.pl .v{font-size:26px;font-weight:700;white-space:nowrap;margin-top:6px}
.pl .u{color:var(--text-2);font-size:13px}
.pl .e{color:var(--text-3);font-size:12.5px;min-height:18px}
.pl .r{color:var(--text-2);font-size:12.5px;line-height:1.45;border-top:1px dashed var(--line-2);padding-top:8px;margin-top:8px}
.pl .it{margin:8px 0 0;display:flex;flex-direction:column;gap:5px;font-size:12.5px;line-height:1.4;color:var(--text-2)}
.pl .it>span{position:relative;padding-left:18px}
.pl .it>span::before{content:'';position:absolute;left:2px;top:4px;width:9px;height:5px;border-left:2px solid var(--accent);border-bottom:2px solid var(--accent);transform:rotate(-45deg)}
.pl .it>span.t{padding-left:0;font-weight:600;color:var(--text)}
.pl .it>span.t::before{display:none}
.dica{margin-top:10px;color:var(--text-2);font-size:13px;line-height:1.5;background:var(--surface-2);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.dica button{background:none;border:0;color:var(--accent-text);font:inherit;font-weight:600;cursor:pointer;text-decoration:underline;padding:0}
.caixa{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:18px;margin-top:14px}
.caixa h3{margin:0 0 4px;font-size:17px}
.caixa .sub{margin:0 0 12px;color:var(--text-2);font-size:14px;line-height:1.5}
.lista{list-style:none;margin:0 0 16px;padding:0;display:grid;gap:7px}
.lista li{display:flex;gap:8px;align-items:flex-start;color:var(--text-2);font-size:13.5px;line-height:1.45}
.lista svg{flex:none;width:16px;height:16px;margin-top:2px;color:var(--pos)}
.pagar{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.seg{color:var(--text-3);font-size:12px;display:flex;align-items:center;gap:6px}
.seg svg{width:14px;height:14px}
.pix{display:grid;grid-template-columns:220px 1fr;gap:18px;align-items:start}
.qr{background:#fff;border-radius:10px;padding:8px;width:220px}.qr svg{display:block;width:100%;height:auto}
.pix h3{margin:0 0 6px;font-size:16px}
.pix p{margin:0 0 10px;color:var(--text-2);font-size:13.5px;line-height:1.5}
.cc{display:flex;gap:6px}.cc input{flex:1;min-width:0;background:var(--surface-2);border:1px solid var(--line-2);border-radius:8px;color:var(--text);padding:9px 10px;font:12px ui-monospace,Menlo,Consolas,monospace}
.bt{background:var(--accent);color:var(--on-accent);border:0;border-radius:10px;padding:12px 18px;font-weight:700;cursor:pointer;min-height:46px;font-size:15px}
.bt2{background:var(--surface-2);color:var(--text);border:1px solid var(--line-2);border-radius:8px;padding:9px 12px;font-weight:600;cursor:pointer;min-height:40px}
.bt:disabled,.bt2:disabled{opacity:.6;cursor:default}
.arq{margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
.arq label{display:block;font-size:13px;color:var(--text-2);margin-bottom:6px}
.arq input[type=file]{color:var(--text-2);font-size:13px;max-width:100%;margin-bottom:10px;display:block}
.faq details{border-top:1px solid var(--line);padding:12px 2px}
.faq details:last-child{border-bottom:1px solid var(--line)}
.faq summary{cursor:pointer;font-weight:600;font-size:14px;list-style:none;display:flex;justify-content:space-between;gap:10px}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:'+';color:var(--text-3);font-weight:400;font-size:18px;line-height:1}
.faq details[open] summary::after{content:'−'}
.faq p{margin:8px 0 0;color:var(--text-2);font-size:13.5px;line-height:1.55}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{text-align:left;padding:8px 6px;border-top:1px solid var(--line)}th{color:var(--text-3);font-weight:600;border-top:0}
.nota{color:var(--text-3);font-size:12.5px;line-height:1.5}
.msg{font-size:13px;color:var(--text-2);margin:8px 0 0}.msg.erro{color:var(--neg)}.msg:empty{display:none}
@media (max-width:600px){.forma{grid-template-columns:1fr}.pix{grid-template-columns:1fr}.qr{margin:0 auto}.pagar .bt{width:100%}}
</style></head><body><main>
<header><h1>Assinatura do Mercado Macro</h1><span id="volta"></span><a href="/conta" class="cta-conta">Minha conta</a><button type="button" id="sair">Sair</button></header>
<div id="raiz"><p class="nota">Carregando…</p></div>
</main>
<script src="/vitrine/assinatura-ads.js?v=4"></script>
<script src="/js/pg/assinar.js?v=${versaoJsAssinar}"></script></body></html>`);
}
