import { jadeAccount, jadeSchema, ligarJade } from './jade-whatsapp.js';
export { JadeWatchlist } from './jade-whatsapp.js';
import { buscarAtivos } from './busca-ativos.js';
export { CapitalRelay } from './capital.js';
export { NewsRelay } from './news-relay.js';
import { noticiasCache, noticiasSoCache } from './noticias.js';
import { rascunhoRadar, funilRadar } from './radar-whatsapp.js';
import { arquivarNoticias, limparArquivo, noticiasAntigas, arquivoParaJade, atrasoNoticias, gravarContagem } from './noticias-arquivo.js';
import { apiAlarmes, checarAlarmes } from './alarmes.js';
import { respostaSelic } from './selic-publica.js';
import { ligarComunicado, apiComunicado, paginaSairDaLista } from './comunicado.js';
import { apiPopupUsuario, apiPopupAdmin } from './popup-novidades.js';
import { ligarBoasVindas, apiBoasVindas } from './boasvindas.js';
import { apiAssistente, apiAdminAssistente, ligarAssistente, apiResumoNoticias, manhaIA, perguntaWhatsApp } from './assistente.js';
import { reciboAds, apiCartao, apiPix, pixStripeDisponivel, apiAdminStripe, webhookStripe, situacaoCartao, stripeLigado, ligarStripe } from './stripe.js';
import { PLANOS, PLANOS_LIMITADOS, planosVitrine, menorPorMes, menorPorDia, perguntasVitrine, ligarAssinatura, emailsDeTeste, garantirAssinatura, contaDaSessao, apiAssinatura, apiAdminAssinatura, paginaAssinar, SCRIPT_ASSINAR, rotinaAssinaturas, GRATIS_DIAS, registrar, normalizarCelular } from './assinatura.js';
import { salvarFechamento, paginaFechamentoPublico, diasParaSitemap, completarJuros, corrigirComFechamentoOficial } from './fechamento-publico.js';
import { ligarJornal, paginaJornal, apiAdminJornal, rodadaJornal, slugsParaSitemap, contarLeitura } from './jornal.js';
import { paginaBalanca } from './balanca-publica.js';
import { paginaSemana, JS_SEMANA, semanasParaSitemap } from './semanal.js';
import { PAGINAS_HOJE, paginaHoje, JS_HOJE } from './paginas-hoje.js';
import { fotografarFechamento } from './foto-fechamento.js';
import { abrir, fechar, cifrarPendentes } from './cofre.js';
import { CSP_VALENDO, CSP_COM_AVISO, CSP_CAIXA_NA, receberAvisoCsp } from './csp.js';
import { receberErroJs, errosRecentes } from './erros-js.js';
import { apiAssessorTexto } from './assessor.js';
import { iconeFonte } from './fonte-icone.js';
/* Mercado Macro: porteiro do site.
   Só entra quem tem cadastro liberado pelo administrador. Sem login, a pessoa vê apenas /entrar.
   Usuários e sessões ficam no banco D1 "mercadomacro-usuarios" (binding DB).
   Senhas: PBKDF2-SHA256 com sal. Sessão: cookie HttpOnly; no banco fica só o hash do token. */

const COOKIE = 'mm_s';
const SESSAO_DIAS = 90;
const SESSAO_DIAS_ADMIN = 30; // conta de administrador: sessão mais curta (auditoria de 28/10/2026)
// cada conta fica aberta em até 2 aparelhos; o 3º login encerra a sessão mais antiga (30/10/2026, contra senha dividida)
const LIMITE_APARELHOS = 2;
const ALERTA_TROCAS = 4; // trocas de aparelho em 7 dias que aparecem no /admin como possível senha dividida
const ITER = 100000; // rodadas do PBKDF2 (o máximo que a Cloudflare aceita); senhas antigas, de 30 mil, são refeitas no próximo login
// arquivos que podem ser vistos sem login (vitrine, ícones, logos, prévia de link e o service worker)
const PUBLICO = /^\/(vitrine\/[\w./-]*|icone-[\w-]+\.png|logo-[\w-]+\.png|previa-link-mercado-macro\.png|jornal-img\/(?:og\/|materias\/)?[\w-]+\.(?:jpg|webp|png)|jornal-leitura\.js|manifest\.webmanifest|sw\.js|favicon\.ico|robots\.txt)$/;
// ferramentas abertas ao público (sem login): endereço -> [arquivo na pasta vitrine, nome no contador de visitas]
const PUBLICAS = {
  '/calculadora-renda-fixa': ['/vitrine/calculadora', 'calculadora'],
  '/calculadora-juros-compostos': ['/vitrine/juros-compostos', 'juros'],
  '/calculadora-aposentadoria': ['/vitrine/aposentadoria', 'aposentadoria'],
  '/indicadores-hoje': ['/vitrine/indicadores', 'indicadores'],
};
// páginas que existem só para quem entrou (não são arquivos)
const ROTAS_LOGADO = /^\/(admin|conta|fechamento|abertura|assinar)$/;
const cacheSessao = new Map(); // token -> { u, ate }
const limparCacheSessao = () => cacheSessao.clear();

// Consolida apenas endereços de páginas; CSS, scripts, imagens e login continuam nas próprias rotas.
function enderecoPublico(p) {
  if (['/index.html', '/vitrine', '/vitrine/', '/vitrine/index', '/vitrine/index.html'].includes(p)) return '/';
  const paginas = { ...PUBLICAS, '/privacidade': ['/vitrine/privacidade'] };
  for (const [destino, [arquivo]] of Object.entries(paginas)) {
    if ([arquivo, arquivo + '/', arquivo + '.html', destino + '/', destino + '.html'].includes(p)) return destino;
  }
  return null;
}


export default {
  // toda segunda às 8h (Brasília) manda o resumo da semana no Telegram (cron em wrangler.jsonc)
  async scheduled(ev, env, ctx) {
    // todo dia às 9h17 (Brasília): avisa por e-mail quem vence em 3 dias e desativa quem venceu (src/assinatura.js)
    // a cada 15 minutos: notícias de alto impacto no canal público do Telegram;
    // no minuto 15 de cada hora dispara o vigia (o agendador do GitHub chega a pular 5 a 10 horas);
    // às 12:15 UTC também roda a rotina das assinaturas; às 11:00 UTC, a abertura do mercado
    // a cada minuto: alarmes de preço da Jade (avisa por push quem ligou os avisos)
    if (ev.cron === '* * * * *') { ctx.waitUntil(checarAlarmes(env, (syms) => precosAgora(env, syms)).catch((e) => console.error('alarmes:', e.message))); return; }
    if (ev.cron === '*/15 * * * *') {
      // 01/12/2026: das 19h30 à meia-noite, troca o fechamento das 18h pelo oficial assim que historico/fechamentos.json sai
      { const hu = new Date(ev.scheduledTime || Date.now()).getUTCHours(); if (hu >= 22 || hu < 3) ctx.waitUntil(corrigirComFechamentoOficial(env).catch(() => {})); }
      const quando = new Date(ev.scheduledTime);
      // às 11:00 UTC a rodada leva a abertura; as notícias ficam para a próxima
      if (!(quando.getUTCHours() === 11 && quando.getUTCMinutes() === 0)) ctx.waitUntil(noticiasNoCanal(env, ctx).catch((e) => console.error('notícias no canal:', e.message)));
      // histórico de manchetes para a busca da Jade (noticias_hist; o worker mercadomacro-busca indexa um arquivo por dia)
      ctx.waitUntil(guardarNoticias(env, ctx).catch((e) => console.error('histórico de notícias:', e.message)));
      // 10h30 a 15h45 (Brasília) em dia útil: pede /di e /dap ao worker de dados, que guarda o ajuste do pregão
      // anterior no D1 (b3_ajuste) para a variação da curva à noite; sem isso dependia de alguém abrir a curva
      const hUtc = quando.getUTCHours(), mUtc = quando.getUTCMinutes();
      if (hUtc >= 13 && hUtc <= 18 && (mUtc === 30 || mUtc === 45) && quando.getUTCDay() >= 1 && quando.getUTCDay() <= 5 && !feriadoB3(new Date(quando - 3 * 3600000).toISOString().slice(0, 10))) ctx.waitUntil(guardarAjusteDI(env));
      // robôs de dados na hora certa (o agendador do GitHub atrasava de 2 a 8 horas; 11/11/2026)
      for (const arq of robosDaHora(quando)) ctx.waitUntil(dispararRobo(env, arq, { agendado: '1' }));
      // 8h00 de Brasília em dia útil: abertura do mercado no canal público do Telegram (era 9h15 até 12/11/2026)
      // com cf_abertura = '1' em config o próprio site posta; sem isso (ou se falhar) dispara o robô do GitHub
      if (hUtc === 11 && mUtc === 0 && quando.getUTCDay() >= 1 && quando.getUTCDay() <= 5 && !feriadoB3(new Date(quando - 3 * 3600000).toISOString().slice(0, 10))) ctx.waitUntil(aberturaNoSite(env));
      // avisos ao administrador (Telegram): 8h30 e 18h30 confere se a abertura e o fechamento saíram no canal;
      // 19h30 lista os robôs do GitHub que falharam nas últimas 24 horas
      const diaUtil = quando.getUTCDay() >= 1 && quando.getUTCDay() <= 5 && !feriadoB3(new Date(quando - 3 * 3600000).toISOString().slice(0, 10));
      if (diaUtil && mUtc === 30 && hUtc === 11) ctx.waitUntil(conferirPostagem(env, 'abertura').catch((e) => console.error('conferir abertura:', e.message)));
      // 14/12/2026: segunda tentativa do fechamento às 18h15 (a de 18h não saiu na sexta 11/12); só ela chama a reserva
      if (diaUtil && mUtc === 15 && hUtc === 21) ctx.waitUntil(fechamentoNoSite(env, true));
      if (diaUtil && mUtc === 30 && hUtc === 21) ctx.waitUntil(conferirPostagem(env, 'fechamento').catch((e) => console.error('conferir fechamento:', e.message)));
      if (mUtc === 30 && hUtc === 22) ctx.waitUntil(conferirRobos(env).catch((e) => console.error('conferir robôs:', e.message)));
      // Jornal Mercado Macro: 8h15, 12h30, 15h30 e 18h45 (Brasília) em dia útil, só com o jornal ligado no /admin
      ctx.waitUntil(rodadaJornal(env, quando, diaUtil).catch((e) => console.error('jornal:', e.message)));
      // 30/11/2026: e-mails avulsos postos na fila (config fila_emails) saem a cada 15 minutos
      ctx.waitUntil(enviarFilaEmails(env).catch((e) => console.error('fila de e-mails:', e.message)));
      // 29/11/2026: a cada hora (aos 45 min) um modelo maior revê as traduções suspeitas e ensina o glossário (src/traducao-ia.js)
      if (mUtc === 45 && env.AI) ctx.waitUntil(import('./traducao-ia.js').then((m) => m.revisarTraducoes(env)).catch((e) => console.error('revisão das traduções:', e.message)));
      if (quando.getUTCMinutes() !== 15) return;
      ctx.waitUntil(dispararRobo(env, 'vigia.yml', {}));
      ctx.waitUntil(cifrarPendentes(env).catch((e) => console.error('cofre:', e.message))); // chaves ainda em texto puro no D1
      // 3h15 (Brasília): cópia do banco no R2 (src/backup.js); se falhar, avisa o administrador no Telegram
      if (quando.getUTCHours() === 6 && env.BACKUP) ctx.waitUntil(import('./backup.js').then((m) => m.fazerBackup(env)).catch((e) => { console.error('backup:', e.message); return avisar(env, 'Cópia do banco falhou', 'A cópia diária do banco no R2 não foi feita: ' + e.message + '. Dá para tentar de novo em /admin, Integrações.').catch(() => {}); }));
      if (quando.getUTCHours() === 12) {
        ctx.waitUntil(rotinaAssinaturas(env).catch((e) => console.error('assinaturas:', e.message)));
      }
      return;
    }
    // 18:00 (Brasília) nos dias úteis: dispara o robô do fechamento (resumo.yml) na hora certa, porque o agendador
    // do GitHub às vezes atrasa, e guarda o fechamento do dia para a página pública /fechamento-do-mercado
    if (ev.cron === '0 23 * * 1-5') { ctx.waitUntil(completarJuros(env, jurosTesouro).catch(() => {})); ctx.waitUntil(corrigirComFechamentoOficial(env).catch(() => {})); return; }
    if (ev.cron === '0 21 * * 1-5') {
      // com cf_fechamento = '1' em config o próprio site fotografa e manda; sem isso (ou se falhar) dispara o robô do GitHub
      ctx.waitUntil(fechamentoNoSite(env));
      ctx.waitUntil(dadosFechamento(env).then((d) => salvarFechamento(env, d)).catch(() => {}));
      return;
    }
    ctx.waitUntil(resumoSemanal(env));
  },
  async fetch(req, env, ctx) {
    return protegerResposta(await this.atender(req, env, ctx));
  },
  async atender(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;
    // Os arquivos internos continuam disponíveis ao binding ASSETS, sem expor URLs duplicadas.
    if (req.method === 'GET' || req.method === 'HEAD') {
      const destino = enderecoPublico(p);
      if (destino) return Response.redirect('https://mercadomacro.com.br' + destino + url.search, 301);
    }
    // um endereço só para o Google: www vai para o endereço sem www
    // endereços do site antigo que o Google ainda conhece vão para a página nova equivalente
    // os PDFs de relatórios antigos não existem mais: 410 avisa o Google para tirar da busca
    if (/^\/reports\/[\w-]+\.pdf$/.test(p)) return new Response('Este relatório não está mais disponível.', { status: 410, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const antigo = enderecoAntigo(p);
    if (antigo) return Response.redirect(antigo, 301);
    if (url.hostname === 'www.mercadomacro.com.br') return Response.redirect('https://mercadomacro.com.br' + p + url.search, 301);
    try {
      if (p === '/entrar') {
        // 23/11/2026: o anúncio leva a /assinar; sem login a pessoa cai aqui com o clique dentro do ?volta= (conta em De onde vêm)
        if (navegacao(req) && /[?&](gclid|gbraid|wbraid)=/.test(url.search + '&' + (url.searchParams.get('volta') || ''))) contar(env, ctx, req, 'anuncio');
        return paginaEntrar(req, env);
      }
      if (p.startsWith('/js/pg/')) { const m = p.match(/^\/js\/pg\/([a-z-]+)\.js$/); return m ? await scriptDaPagina(req, env, m[1]) : new Response('', { status: 404 }); }
      if (p === '/api/vigia') return await avisoDoVigia(req, env);
      if (p === '/api/csp') return await receberAvisoCsp(req, env);
      if (p === '/api/erro-js') return await receberErroJs(req, env, avisar);
      if (p === '/api/robo/passe') return await passeDoRobo(req, env);
      if (p === '/api/stripe/webhook') return await webhookStripe(req, env);
      if (p === '/api/robo/fechamento') return await roboFechamento(req, env);
      if (p === '/api/robo/abertura') return await roboAbertura(req, env);
      if (p === '/api/robo/fechamento-foto') return await roboFechamentoFoto(req, env);
      if (p === '/api/robo/busca-teste') return await roboBuscaTeste(req, env);
      if (p === '/robots.txt') return texto(ROBOTS, 'text/plain');
      if (p === '/favicon.ico') return Response.redirect(new URL('/icone-192.png', req.url).toString(), 301);
      if (p === '/sitemap.xml') return await naBorda(req, ctx, async () => texto(await sitemap(env), 'application/xml'));
      if (p === '/api/publico/selic') return await respostaSelic(req, ctx);
      if (p === '/api/publico/serie') return await serieCincoDias(req, ctx);
      // 30/11/2026: vitrine nova em prévia, aberta mesmo para quem está logado (para o Dante aprovar)
      // 30/11/2026: a vitrine nova virou a página inicial; o endereço da prévia leva para lá
      if (p === '/vitrine-nova' || p === '/vitrine-nova/') return Response.redirect(new URL('/', req.url).toString(), 301);
      // 02/12/2026: segunda rodada da vitrine (perfis em lista, IA sem símbolos, sem o quadro de fluxo repetido)
      if (p === '/vitrine-previa') return Response.redirect(new URL('/', req.url).toString(), 301); // aprovada em 03/12
      // 02/12/2026: a prévia da vitrine polida foi aprovada e virou a página inicial
      if (p === '/vitrine-polida') return Response.redirect(new URL('/', req.url).toString(), 301);
      if (p === '/api/publico/curva') return await curvaResumo(ctx);
      if (p === '/api/publico/explicadas') return await explicadasVitrine(ctx);
      if (p === '/api/publico/passe-chave') return json(await chavePublicaPasse(env), 200, { 'Cache-Control': 'public, max-age=3600' });
      // 27/11/2026 (SEO): dólar, Ibovespa, Selic e CDI hoje
      if (Object.hasOwn(PAGINAS_HOJE, p)) return await naBorda(req, ctx, () => paginaHoje(req, env, p));
      // relatório semanal (29/11/2026, src/semanal.js): /semana leva à mais recente
      if (p === '/semana' || /^\/semana\/\d{4}-\d{2}-\d{2}\/?$/.test(p)) return p === '/semana' ? await paginaSemana(req, env, p) : await naBorda(req, ctx, () => paginaSemana(req, env, p));
      if (p === '/fechamento-do-mercado' || p.startsWith('/fechamento-do-mercado/')) return await naBorda(req, ctx, () => paginaFechamentoPublico(req, env, ctx, p, dadosFechamento, jurosTesouro, () => paginaFixa(req, env, '/vitrine/404', 404)));
      // Jornal Mercado Macro (src/jornal.js): matérias aprovadas no /admin, públicas
      if (p.startsWith('/fonte-icone/') && req.method === 'GET') return await iconeFonte(req, ctx, p);
      // leitura do Jornal (09/12/2026): a página avisa depois de 8 s visível; uma leitura por matéria, por dia e por endereço
      if (p === '/api/jornal/leitura' && req.method === 'POST') {
        const ua = req.headers.get('User-Agent') || '', ip = req.headers.get('CF-Connecting-IP') || '';
        const o = req.headers.get('Origin');
        if (ROBO.test(ua) || !ip || (o && o !== url.origin)) return new Response(null, { status: 204 });
        const b = await req.json().catch(() => ({}));
        const pj = String(b.p || '');
        if (!/^\/jornal(\/[a-z0-9-]{1,140})?\/?$/.test(pj)) return new Response(null, { status: 204 });
        const ch = 'jl:' + (await sha256hex('leitura|' + ip + '|' + pj)).slice(0, 24); // só o resumo; o IP não fica guardado
        if (await dentroDoLimite(env, ch, 1, 86400).catch(() => false)) contarLeitura(env, ctx, pj, b.de === 'terminal' ? 'Terminal' : origemDe(b.ref, b.utm) || 'Dentro do site');
        return new Response(null, { status: 204 });
      }
      if (p === '/jornal' || p.startsWith('/jornal/')) { if (navegacao(req) && p !== '/jornal/rss.xml') { contar(env, ctx, req, 'jornal'); /* 09/12/2026: a leitura passou a ser contada pela página (jornal-leitura.js, depois de 8 s visível), em /api/jornal/leitura */ } return await naBorda(req, ctx, () => paginaJornal(req, env, p, () => agendaProxima(env), () => pregaoIbov(env))); }
      if (p === '/balanca-comercial') { if (navegacao(req)) contar(env, ctx, req, 'balanca'); return await naBorda(req, ctx, paginaBalanca); }
      if (p === '/privacidade') return paginaFixa(req, env, '/vitrine/privacidade', 200);
      if (p === '/planos' || p === '/termos') return await paginaPlanos(req, env);
      if (p === '/telegram') return await irParaCanal(req, env, ctx, url);
      if (p === '/radar') return irParaRadar(req, env, ctx, url);
      if (p === '/api/publico/canal') return await previaCanal(env);
      if (p === '/confirmar') return await paginaConfirmar(req, env, ctx);
      if (p === '/esqueci') return paginaEsqueci();
      if (p === '/sair-da-lista') return await paginaSairDaLista(req, env, paginaLink);
      if (p === '/nova-senha') return await paginaNovaSenha(req, env);
      if (PUBLICAS[p]) { if (navegacao(req)) contar(env, ctx, req, PUBLICAS[p][1]); return paginaFixa(req, env, PUBLICAS[p][0], 200); }
      if (p.startsWith('/api/auth/')) return await apiAuth(req, env, p.slice(10), ctx);
      if (p === '/vitrine/na-caixa' || p === '/vitrine/na-caixa.html') {
        // caixa das Notícias Agrícolas: só abre dentro do próprio site, com a regra de scripts própria (src/csp.js)
        const r = await env.ASSETS.fetch(new Request(new URL('/vitrine/na-caixa', req.url), req));
        const out = new Response(r.body, r);
        out.headers.set('Content-Security-Policy', CSP_CAIXA_NA);
        out.headers.set('X-Frame-Options', 'SAMEORIGIN');
        out.headers.set('Cache-Control', 'public, max-age=3600');
        return out;
      }
      if (PUBLICO.test(p)) return env.ASSETS.fetch(req);

      const u = await usuarioDaSessao(req, env);
      // conta que entrou mas não tem acesso (aguardando liberação ou validade vencida): só a página de assinatura
      const conta = u ? { ...u, status: 'ativo' } : await contaDaSessao(req, env);
      if (p === '/api/conta/jade-whatsapp') {
        const account = req.method === 'POST' ? u : conta;
        return await jadeAccount(req, env, account, json);
      }
      if (p === '/jade-whatsapp-account.js' && conta) return await env.ASSETS.fetch(req);
      if (conta) {
        if (p === '/api/assinatura/recibo-ads' && req.method === 'POST' && mesmaOrigem(req)) return await reciboAds(req, env, conta);
        if (p === '/assinar') return paginaAssinar(versaoJs);
        if (p === '/conta') return html(PAGINA_CONTA); // trocar senha e excluir a conta valem mesmo com o acesso vencido
        if ((p === '/api/assinatura/cartao' || p === '/api/assinatura/cartao-gerenciar') && req.method === 'POST' && mesmaOrigem(req)) return await apiCartao(req, env, conta, p.slice(16));
        if (p === '/api/assinatura/pix' && req.method === 'POST' && mesmaOrigem(req)) return await apiPix(req, env, conta);
        if (p === '/api/assinatura' || p.startsWith('/api/assinatura/')) return await apiAssinatura(req, env, conta, p.slice(16).replace(/^\//, ''));
      }
      if (!u && conta) return navegacao(req) ? redirect('/assinar') : json({ erro: 'Seu acesso não está ativo.', assinar: true }, 403);
      if (!u && (await foiDerrubada(req, env))) {
        // a conta entrou em outro aparelho e esta sessão foi encerrada: volta ao login com o aviso
        const limpa = cookieSessao('', 0);
        if (navegacao(req)) return new Response(null, { status: 302, headers: { Location: '/entrar?aparelho=1', 'Cache-Control': 'no-store', 'Set-Cookie': limpa } });
        return json({ erro: 'Sua conta foi aberta em outro aparelho. Entre de novo.', codigo: 'aparelho' }, 401, { 'X-MM-Sessao': 'aparelho', 'Set-Cookie': limpa });
      }
      if (!u) {
        // a página inicial mostra a vitrine para quem não entrou (e para o Google), sem redirecionar
        if ((p === '/' || p === '/index.html') && navegacao(req)) { contar(env, ctx, req, 'vitrine'); return paginaEntrar(req, env, true); }
        if (navegacao(req)) {
          // endereço que não existe mostra a página de erro (e não manda para o login)
          if (!ROTAS_LOGADO.test(p) && !(await existeArquivo(req, env))) return paginaFixa(req, env, '/vitrine/404', 404);
          const volta = p === '/' || p === '/index.html' ? '' : '?volta=' + encodeURIComponent(p + url.search);
          return redirect('/entrar' + volta);
        }
        return json({ erro: 'Faça login para continuar.' }, 401);
      }
      if (p === '/admin') return u.admin ? html(PAGINA_ADMIN) : redirect('/');
      if (p === '/fechamento' || p.startsWith('/fechamento/') || p === '/abertura' || p.startsWith('/abertura/')) { if (!u.admin) return redirect('/'); }
      if (p === '/conta') return html(PAGINA_CONTA);
      if (p === '/api/ativos/buscar') {
        // cada busca nova consulta o Yahoo: limite por conta
        if (!(await dentroDoLimite(env, 'busca:' + u.id, 120, 600))) return json({ erro: 'Muitas buscas seguidas. Espere alguns minutos.' }, 429);
        return await buscarAtivos(req);
      }
      if (p === '/api/conta/dados') return await apiDados(req, env, u);
      // Relatório do Assessor (24/11/2026, src/assessor.js): comentário da IA a partir de percentuais por classe, sem dado do cliente
      if (p === '/api/assessor/texto') return await apiAssessorTexto(req, env, u, { json, mesmaOrigem, dentroDoLimite });
      // alarmes de preço da Jade no servidor e avisos com o site fechado (11/11/2026, src/alarmes.js)
      if (p === '/api/alarmes' || p.startsWith('/api/push/')) { const r = await apiAlarmes(req, env, u, p, mesmaOrigem, json); if (r) return r; }
      // resumo semanal (07/11/2026): o texto que o administrador salva no site vale para todos; sem ele, o site usa o resumo-semanal.txt
      if (p === '/api/resumo-semanal' && req.method === 'GET') {
        const r = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'resumo_semanal'").first().catch(() => null);
        let v = null; try { v = r ? JSON.parse(r.valor) : null; } catch (e) { v = null; }
        // ?hist=1: resumos de semanas anteriores (29/11/2026), do mais novo para o mais antigo
        if (url.searchParams.get('hist') === '1') {
          const h = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'resumo_semanal_hist'").first().catch(() => null);
          let itens = []; try { itens = h ? JSON.parse(h.valor) : []; } catch (e) { itens = []; }
          return json({ itens: Array.isArray(itens) ? itens : [] }, 200, { 'Cache-Control': 'no-store' });
        }
        return json(v && v.txt ? { txt: v.txt, ts: v.ts } : { txt: null }, 200, { 'Cache-Control': 'no-store' });
      }
      // pop-up de novidades (15/11/2026, src/popup-novidades.js): cada pessoa vê uma vez
      if (p === '/api/novidades') {
        if (req.method === 'POST' && !mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
        return await apiPopupUsuario(req, env, u, json);
      }
      if (p === '/api/passe') {
        // o site aberto renova o passe a cada ~8 min: serve de sinal de "online" no /admin
        // e de que aparelho (14/11/2026): só o tipo (celular, tablet ou computador), tirado do navegador
        await garantirAparelho(env);
        await env.DB.prepare('UPDATE usuarios SET visto = ?, aparelho = ? WHERE id = ?').bind(new Date().toISOString(), tipoAparelho(req.headers.get('User-Agent')), u.id).run().catch(() => 0);
        return await emitirPasse(env, u);
      }
      if (p === '/api/assistente') return await apiAssistente(req, env, u, soGratis(u), {
        // de onde o assistente tira os dados de agora (assistente-dados.js): servidor de dados, cache de notícias, fluxo da B3
        api: (rota) => servidorDados(env, rota), noticias: async () => (await noticiasCache(ctx, { env })).lista, fluxo: fluxoEstrangeiro,
        busca: (pergunta, onde) => buscaConteudo(env, pergunta, onde),
        arquivo: (desde, termo) => arquivoParaJade(env, desde, termo), // manchetes guardadas da semana (noticias_hist)
      });
      // uso das abas (04/11/2026): soma 1 por aba aberta no total e por assinante (o /admin mostra quem está em qual aba); o administrador não conta
      if (p === '/api/uso' && req.method === 'POST') {
        if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
        const b = await req.json().catch(() => ({}));
        const aba = String(b.aba || '');
        if (!u.admin && ABAS_USO[aba]) contarUso(env, ctx, aba, b.nova === 1, u.id);
        return json({ ok: true });
      }
      // preços ao vivo da Capital.com: uma conexão só no servidor, repassada a quem está logado
      if (p === '/api/capital/ws') {
        if (req.headers.get('Upgrade') !== 'websocket' || !mesmaOrigem(req)) return json({ erro: 'Use WebSocket a partir do site.' }, 400);
        // a conexão leva a sessão do site (hash) para o relay poder fechá-la se a pessoa sair ou for bloqueada
        const h = new Headers(req.headers);
        h.set('X-MM-Sessao', await sha256hex(lerCookie(req)));
        return env.CAPITAL.get(env.CAPITAL.idFromName('main')).fetch(new Request(req, { headers: h }));
      }
      if (p === '/api/noticias/ws') {
        if (req.method !== 'GET' || req.headers.get('Upgrade')?.toLowerCase() !== 'websocket' || req.headers.get('Origin') !== url.origin) return json({ erro: 'Use WebSocket a partir do site.' }, 400);
        if (!env.NEWS) return json({ erro: 'Fluxo indisponível.' }, 503);
        const h = new Headers(req.headers); h.set('X-MM-Sessao', await sha256hex(lerCookie(req)));
        return env.NEWS.get(env.NEWS.idFromName('main')).fetch(new Request(req, { headers: h }));
      }
      // texto da manhã pela IA (O que esperar hoje + 5 notícias) para o Resumo de mercado > Abertura
      if (p === '/api/abertura/manha') {
        if (soGratis(u)) return json({ erro: 'O texto da IA é para assinantes.', codigo: 'assinar' }, 403);
        if (!u.admin && !(await dentroDoLimite(env, 'manha:' + u.id, 20, 600))) return json({ erro: 'Muitos pedidos seguidos.' }, 429);
        const d = await dadosAbertura(env);
        return json({ manha: d.manha || null }, 200, { 'Cache-Control': 'no-store' });
      }
      if (p === '/api/noticias/resumo') return await apiResumoNoticias(req, env, u, soGratis(u), async () => (await noticiasCache(ctx, { env })).lista);
      // notícias dos últimos 7 dias, aos poucos (botão "Ver notícias mais antigas" da aba Notícias)
      if (p === '/api/noticias/antigas') {
        const fontes = (url.searchParams.get('fontes') || '').split('|').map((f) => f.trim()).filter(Boolean);
        const r = await noticiasAntigas(env, { antes: url.searchParams.get('antes'), termo: (url.searchParams.get('q') || '').slice(0, 80), fontes, max: 60 });
        return json(r, 200, { 'Cache-Control': 'private, max-age=30' });
      }
      if (p === '/api/noticias') {
        // rapida: responde na hora com a lista guardada e renova em segundo plano (X-Cache: STALE avisa o navegador)
        const { lista, cache, falharam } = await noticiasCache(ctx, { rapida: true, env });
        if (!lista.length) return json({ erro: 'Nenhum feed respondeu.' }, 503); // o navegador usa o worker antigo
        // 25/11/2026: a lista vai sem o texto completo de cada notícia (só o primeiro parágrafo, para o cartão e a busca);
        // o texto inteiro vem de /api/noticias/texto quando a pessoa abre "Ler aqui". A resposta caiu de ~1,6 MB para ~0,5 MB
        return new Response(JSON.stringify(lista.map(noticiaLeve)), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=60', 'X-Cache': cache, 'X-Falharam': falharam } });
      }
      if (p === '/api/noticias/texto') {
        // pela notícia (link): o navegador refaz o id de cada notícia a partir do link (newsFixIds)
        const link = (url.searchParams.get('link') || '').slice(0, 1000);
        const { lista } = await noticiasCache(ctx, { rapida: true, env });
        const n = link && lista.find((x) => String(x.link || '').trim().replace(/&amp;/g, '&') === link);
        if (!n) return json({ erro: 'Notícia não encontrada.' }, 404);
        return json({ resumo: n.resumo || '' }, 200, { 'Cache-Control': 'private, max-age=3600' });
      }
      if (p.startsWith('/api/admin/')) {
        if (!u.admin) return json({ erro: 'Sem permissão.' }, 403);
        return await apiAdmin(req, env, p.slice(11), u);
      }
      if ((p === '/' || p === '/index.html') && navegacao(req)) contar(env, ctx, req, 'terminal');
      const r = await env.ASSETS.fetch(req);
      if (r.status === 404 && navegacao(req)) return paginaFixa(req, env, '/vitrine/404', 404);
      const out = new Response(r.body, r);
      out.headers.set('Cache-Control', 'private, no-cache');
      out.headers.set('X-Content-Type-Options', 'nosniff');
      if ((out.headers.get('Content-Type') || '').includes('text/html')) {
        // A Macro 12 abre em um iframe do próprio terminal, após validar a sessão.
        const macro12 = r.ok && (p === '/hp12' || p === '/hp12.html');
        out.headers.set('X-Frame-Options', macro12 ? 'SAMEORIGIN' : 'DENY');
        out.headers.set('Content-Security-Policy', macro12 ? "frame-ancestors 'self'" : "frame-ancestors 'none'");
        out.headers.set('Referrer-Policy', 'same-origin');
      }
      return out;
    } catch (e) {
      // registra o motivo nos logs da Cloudflare (só o endereço e a mensagem, sem dados da pessoa) para dar para investigar depois
      console.error('erro 500', req.method, p, String(e && e.stack || e).slice(0, 800));
      return json({ erro: 'Erro no servidor. Tente de novo.' }, 500);
    }
  },
};

// páginas públicas iguais para todos: guarda 10 minutos no servidor da Cloudflare (poupa leituras do banco)
async function naBorda(req, ctx, gerar) {
  if (req.method !== 'GET') return gerar();
  const u = new URL(req.url);
  // 28/11/2026: o filtro de editoria do Jornal (?secao=) é outra página; os demais parâmetros (utm, de=terminal) não mudam a página
  const sec = u.searchParams.get('secao');
  // 30/11/2026: /jornal/hoje.json?ultimas=1 (vitrine nova) também é outra resposta
  const chave = new Request(u.origin + u.pathname + (sec ? '?secao=' + encodeURIComponent(sec) : '') + (u.searchParams.get('ultimas') === '1' ? (sec ? '&' : '?') + 'ultimas=1' : ''));
  const salvo = await caches.default.match(chave);
  if (salvo) return salvo;
  const r = await gerar();
  if (r.status === 200) {
    const c = new Response(r.clone().body, r);
    c.headers.set('Cache-Control', 'public, max-age=600');
    ctx.waitUntil(caches.default.put(chave, c).catch(() => {}));
  }
  return r;
}

/* ---------------- contador de visitas (só números por dia, nada pessoal) ---------------- */
const ROBO = /bot|crawl|spider|slurp|lighthouse|headless|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python|node-fetch|vigia/i;
const diaBrasilia = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
function contar(env, ctx, req, tipo) {
  if (ROBO.test(req.headers.get('User-Agent') || '')) return;
  const dia = diaBrasilia();
  ctx.waitUntil(env.DB.prepare('INSERT INTO visitas (dia, tipo, n) VALUES (?, ?, 1) ON CONFLICT(dia, tipo) DO UPDATE SET n = n + 1')
    .bind(dia, tipo).run().catch(() => {}));
  // de onde veio a visita às páginas públicas (só o site de origem, nada da pessoa)
  if (tipo !== 'terminal') {
    const u = new URL(req.url);
    // 23/11/2026: quem chega pelo anúncio do Google (gclid/gbraid/wbraid no endereço, inclusive dentro do ?volta= do login)
    const anuncio = /[?&](gclid|gbraid|wbraid)=/.test(u.search + '&' + (u.searchParams.get('volta') || ''));
    contarOrigem(env, ctx, origemDe(req.headers.get('Referer'), anuncio ? 'google-anuncio' : u.searchParams.get('utm_source') || u.searchParams.get('origem')), 'visita');
  }
}
/* ---------------- de onde vêm os visitantes (26/10/2026) ----------------
   Guarda por dia só o nome do site que mandou a pessoa (Google, Telegram, WhatsApp...), vindo do cabeçalho
   Referer ou de ?utm_source= / ?origem= no link. Sem IP, sem endereço completo, sem ligar a ninguém.
   tipo 'visita' = abriu a vitrine ou uma página pública; 'cadastro' = pediu acesso (a vitrine manda a origem da sessão). */
const ORIGENS = [
  [/^google-anuncio$/, 'Google Anúncio'],
  [/^mail\.google\.|android\.gm$|outlook\.|(^|\.)mail\./, 'E-mail'], [/(^|\.)google\.|googlequicksearchbox/, 'Google'], [/(^|\.)bing\.com$/, 'Bing'], [/duckduckgo/, 'DuckDuckGo'], [/(^|\.)yahoo\./, 'Yahoo'],
  [/(^|\.)t\.me$|telegram/, 'Telegram'], [/whatsapp|(^|\.)wa\.me$/, 'WhatsApp'], [/instagram/, 'Instagram'], [/facebook|(^|\.)fb\.(com|me)$|katana$/, 'Facebook'],
  [/(^|\.)t\.co$|twitter|(^|\.)x\.com$/, 'X (Twitter)'], [/youtube|youtu\.be/, 'YouTube'], [/linkedin|lnkd\.in/, 'LinkedIn'], [/reddit/, 'Reddit'],
  [/tiktok|musically/, 'TikTok'], [/discord/, 'Discord'], [/chatgpt|openai/, 'ChatGPT'], [/perplexity/, 'Perplexity'], [/mercadomacro\.github\.io/, 'Site antigo (GitHub)'],
];
function origemDe(ref, utm) {
  const nome = (h) => { for (const [re, n] of ORIGENS) if (re.test(h)) return n; return null; };
  const u = String(utm || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
  if (u) return nome(u) || 'Link: ' + u;
  let h = '';
  try { h = new URL(String(ref || '')).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { /* sem origem */ }
  if (!h) return 'Direto ou app';
  if (h === 'mercadomacro.com.br' || h.endsWith('.mercadomacro.com.br') || h.endsWith('.workers.dev') || h === 'localhost') return null; // andou dentro do site
  return nome(h) || h.slice(0, 60);
}
// abas do terminal contadas no /admin (nome mostrado na tabela)
const ABAS_USO = { 'market-panel': 'Mercado', 'mesa-panel': 'Mesa', 'watch-panel': 'Watchlist', 'heatmap-panel': 'Mapa de Calor', 'news-panel': 'Notícias',
  'weekly-panel': 'Resumo semanal', 'calendar-panel': 'Calendário', 'analysis-panel': 'Macro e Fluxo', 'fund-panel': 'Fundamentos', 'indicators-panel': 'Indicadores',
  'calculator-panel': 'Calculadora', 'options-panel': 'Opções', 'edu-panel': 'Educação' };
// tipo de aparelho pelo navegador: celular, tablet ou computador (nada além disso é guardado)
export function tipoAparelho(ua) {
  const s = String(ua || '');
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(s)) return 'tablet';
  if (/Mobi|iPhone|iPod|Android|Windows Phone|Opera Mini/i.test(s)) return 'celular';
  return 'computador';
}
let colunaAparelho = false;
async function garantirAparelho(env) {
  if (colunaAparelho) return;
  await env.DB.prepare('ALTER TABLE usuarios ADD COLUMN aparelho TEXT').run().catch(() => {}); // já existe
  colunaAparelho = true;
}
let tabelaUso = false;
async function garantirUso(env) {
  if (tabelaUso) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS uso_abas (dia TEXT NOT NULL, aba TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, pessoas INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, aba))').run();
  // por assinante: guardado 90 dias e apagado junto com a conta (como diz a /privacidade)
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS uso_pessoa (usuario_id INTEGER NOT NULL, dia TEXT NOT NULL, aba TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, ultimo TEXT NOT NULL, PRIMARY KEY (usuario_id, dia, aba))').run();
  tabelaUso = true;
}
// nova = primeira vez que este navegador abre a aba no dia (o navegador decide; o servidor não sabe quem é)
function contarUso(env, ctx, aba, nova, uid) {
  const dia = diaBrasilia(), agora = new Date().toISOString();
  ctx.waitUntil(garantirUso(env).then(() => env.DB.batch([
    env.DB.prepare('INSERT INTO uso_abas (dia, aba, n, pessoas) VALUES (?, ?, 1, ?) ON CONFLICT(dia, aba) DO UPDATE SET n = n + 1, pessoas = pessoas + excluded.pessoas').bind(dia, aba, nova ? 1 : 0),
    env.DB.prepare('INSERT INTO uso_pessoa (usuario_id, dia, aba, n, ultimo) VALUES (?, ?, ?, 1, ?) ON CONFLICT(usuario_id, dia, aba) DO UPDATE SET n = n + 1, ultimo = excluded.ultimo').bind(uid, dia, aba, agora),
    env.DB.prepare('UPDATE usuarios SET visto = ? WHERE id = ?').bind(agora, uid),
  ])).catch(() => {}));
}
let tabelaOrigens = false;
function contarOrigem(env, ctx, origem, tipo) {
  if (!origem) return;
  const dia = diaBrasilia();
  ctx.waitUntil((async () => {
    if (!tabelaOrigens) {
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS origens (dia TEXT NOT NULL, origem TEXT NOT NULL, tipo TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, origem, tipo))').run();
      tabelaOrigens = true;
    }
    await env.DB.prepare('INSERT INTO origens (dia, origem, tipo, n) VALUES (?, ?, ?, 1) ON CONFLICT(dia, origem, tipo) DO UPDATE SET n = n + 1').bind(dia, origem, tipo).run();
  })().catch(() => {}));
}
// bloco do resumo semanal: posição dos especuladores (CFTC) em real, dólar, euro, ouro, petróleo e S&P,
// com aviso quando algum está no extremo de 3 anos (0 a 10 = perto do mais vendido, 90 a 100 = perto do mais comprado)
const COT_RESUMO = ['brl', 'dxy', 'eur', 'ouro', 'wti', 'spx'];
async function especuladores() {
  try {
    const r = await fetch('https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/posicoes/cot.json', { cf: { cacheTtl: 600 } });
    if (!r.ok) return '';
    const j = await r.json();
    const fmt = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toLocaleString('pt-BR');
    let data = '';
    const linhas = [], extremos = [];
    for (const k of COT_RESUMO) {
      const m = (j.mercados || []).find((x) => x.k === k);
      const ss = m && m.semanas;
      if (!ss || ss.length < 21) continue;
      const nets = ss.map((w) => w.el - w.es);
      const net = nets[nets.length - 1], ant = nets[nets.length - 2];
      const min = Math.min(...nets), max = Math.max(...nets);
      const idx = max > min ? Math.round((net - min) / (max - min) * 100) : null;
      data = ss[ss.length - 1].d;
      linhas.push(`- ${m.nome}: ${fmt(net)} contratos (${fmt(net - ant)} na semana)${idx != null ? `, ${idx} de 100 em 3 anos` : ''}`);
      if (idx != null && idx >= 90) extremos.push(`${m.nome} perto do mais comprado em 3 anos`);
      if (idx != null && idx <= 10) extremos.push(`${m.nome} perto do mais vendido em 3 anos`);
    }
    if (!linhas.length) return '';
    return ['', '', `Especuladores nos futuros (CFTC, posição de ${data.slice(8, 10)}/${data.slice(5, 7)}):`, ...linhas, '',
      extremos.length ? 'Atenção: ' + extremos.join('; ') + '.' : 'Nenhum desses mercados está num extremo de 3 anos.'].join('\n');
  } catch (e) {
    return '';
  }
}

// Resumo semanal (Telegram, domingo). 15/11/2026: linha de resumo comparando com a semana anterior, negócio (dinheiro,
// assinaturas novas, renovações, testes grátis, quem vence), uso (abas, Jade, WhatsApp, canais), saúde do site e sem
// os sites de tráfego falso na lista de origens. Tudo vem de tabelas que o site já guarda.
const ORIGEM_FALSA = /blogspot\.|\.xyz$|semalt|buttons-for|free-?traffic|seo-?|best-?seo|traffic2|darodar|ilovevitaly|priceg|hulfingtonpost/i;
async function resumoSemanal(env) {
  const hoje = new Date(Date.now() - 3 * 3600000);
  const dia = (k) => new Date(hoje.getTime() - k * 86400000).toISOString().slice(0, 10);
  const ate = dia(1), de = dia(7), ateA = dia(8), deA = dia(14); // esta semana (até ontem) e a anterior
  const iso = (d, mais = 0) => new Date(Date.parse(d + 'T03:00:00Z') + mais).toISOString();
  const isoDe = iso(de), isoAte = iso(ate, 86400000), isoDeA = iso(deA), isoAteA = iso(ateA, 86400000);
  const q = (sql, ...a) => env.DB.prepare(sql).bind(...a);
  const um = (sql, ...a) => q(sql, ...a).first().then((r) => (r && r.n) || 0).catch(() => 0);
  const todos = (sql, ...a) => q(sql, ...a).all().then((r) => r.results || []).catch(() => []);
  const br = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
  const mil = (x) => Number(x || 0).toLocaleString('pt-BR');
  const reais = (c) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');
  const seta = (a, b, pct = true) => {
    if (!b && !a) return '';
    if (!b) return ' (▲ novo)';
    const d = a - b; if (!d) return ' (=)';
    return ' (' + (d > 0 ? '▲ ' : '▼ ') + (pct ? Math.round(Math.abs(d) / b * 100) + '%' : mil(Math.abs(d))) + ')';
  };

  const vis = async (d1, d2) => { const r = await todos('SELECT tipo, SUM(n) n FROM visitas WHERE dia BETWEEN ? AND ? GROUP BY tipo', d1, d2); const o = {}; r.forEach((x) => { o[x.tipo] = x.n; }); return o; };
  const [V, VA] = await Promise.all([vis(de, ate), vis(deA, ateA)]);
  const n = (t) => V[t] || 0, nA = (t) => VA[t] || 0;
  const pedidos = await um('SELECT COUNT(*) n FROM usuarios WHERE criado >= ? AND criado < ?', isoDe, isoAte);
  const pedidosA = await um('SELECT COUNT(*) n FROM usuarios WHERE criado >= ? AND criado < ?', isoDeA, isoAteA);
  // quem usou o terminal em algum dia da semana (antes: último acesso, que perdia quem voltou no domingo)
  const pessoas = await um('SELECT COUNT(DISTINCT usuario_id) n FROM uso_pessoa WHERE dia BETWEEN ? AND ?', de, ate);
  const pessoasA = await um('SELECT COUNT(DISTINCT usuario_id) n FROM uso_pessoa WHERE dia BETWEEN ? AND ?', deA, ateA);
  const pend = await um(`SELECT COUNT(*) n FROM usuarios WHERE status = 'pendente'`);
  const ativos = await um(`SELECT COUNT(*) n FROM usuarios WHERE status = 'ativo'`);

  // negócio: pagamentos aprovados (Pix e cartão; renovação do cartão também entra como pagamento)
  const pags = async (d1, d2) => todos(`SELECT p.usuario_id, p.plano, p.valor, p.ref,
      (SELECT COUNT(*) FROM pagamentos x WHERE x.usuario_id = p.usuario_id AND x.status IN ('aprovado', 'vencido') AND x.decidido < p.decidido) antes
    FROM pagamentos p WHERE p.status IN ('aprovado', 'vencido') AND p.decidido >= ? AND p.decidido < ?`, d1, d2);
  const [P, PA] = await Promise.all([pags(isoDe, isoAte), pags(isoDeA, isoAteA)]);
  const soma = (l) => l.reduce((t, x) => t + (x.valor || 0), 0);
  const novas = P.filter((x) => !x.antes).length, renov = P.length - novas;
  // Pix pelo Stripe tem ref stripe:pi_ (pagamento único) e entra como Pix; o Pix Automático vem como fatura (stripe:in_) e conta junto com o cartão
  const noCartao = P.filter((x) => /^stripe:/.test(x.ref || '') && !/^stripe:pi_/.test(x.ref || '')).length;
  const pagantes = await um(`SELECT COUNT(*) n FROM usuarios WHERE status = 'ativo' AND plano IN ('mensal', 'semestral', 'anual', 'trimestral', 'degustacao')`);
  const semRenovar = await um(`SELECT COUNT(*) n FROM usuarios WHERE status = 'ativo' AND stripe_assinatura IS NOT NULL AND stripe_cancela IS NOT NULL`);
  const testes = n('teste_gratis'), testesA = nA('teste_gratis');
  const vencem = await todos(`SELECT nome, expira, plano FROM usuarios WHERE status = 'ativo' AND expira >= ? AND expira < ?
    AND COALESCE(plano, '') NOT IN ('cortesia') AND (stripe_assinatura IS NULL OR stripe_cancela IS NOT NULL) ORDER BY expira LIMIT 8`,
    new Date().toISOString(), new Date(Date.now() + 7 * 86400000).toISOString());
  const nomePlano = (p) => ({ gratis: 'teste grátis', degustacao: 'degustação' }[p] || p || 'sem plano');

  // uso
  const abas = await todos('SELECT aba, SUM(n) n FROM uso_abas WHERE dia BETWEEN ? AND ? GROUP BY aba ORDER BY n DESC LIMIT 5', de, ate);
  const jade = await um('SELECT COUNT(*) n FROM jade_perguntas WHERE dia BETWEEN ? AND ?', de, ate);
  const funil = await todos(`SELECT evento, SUM(n) n FROM funil_whatsapp WHERE origem = 'radar' AND dia BETWEEN ? AND ? GROUP BY evento`, de, ate);
  const fn = (e) => (funil.find((x) => x.evento === e) || {}).n || 0;
  const canais = await todos(`SELECT origem, SUM(n) n FROM origens WHERE tipo = 'canal' AND dia BETWEEN ? AND ? GROUP BY origem`, de, ate);
  const cliques = (re) => canais.filter((c) => re.test(c.origem)).reduce((t, c) => t + c.n, 0);
  const clWa = cliques(/^WhatsApp · /), clTg = cliques(/^(?!WhatsApp · )/);

  // de onde vieram, sem tráfego falso
  const org = await todos(`SELECT origem, SUM(CASE WHEN tipo = 'visita' THEN n ELSE 0 END) v, SUM(CASE WHEN tipo = 'cadastro' THEN n ELSE 0 END) c
    FROM origens WHERE dia BETWEEN ? AND ? AND tipo IN ('visita', 'cadastro') GROUP BY origem ORDER BY v DESC, c DESC LIMIT 20`, de, ate);
  const falsas = org.filter((o) => ORIGEM_FALSA.test(o.origem) && !o.c);
  const boas = org.filter((o) => !falsas.includes(o)).slice(0, 6);

  // saúde: fontes de notícias barradas e avisos de segurança
  const feeds = (await todos('SELECT fonte, SUM(ok) ok, SUM(limite) lim, SUM(erro) err FROM feeds_status WHERE dia BETWEEN ? AND ? GROUP BY fonte', de, ate))
    .filter((f) => f.lim + f.err >= 3 && (f.lim + f.err) / (f.ok + f.lim + f.err) >= 0.2);
  const csp = await um('SELECT SUM(n) n FROM csp_avisos WHERE dia BETWEEN ? AND ?', de, ate);
  const cspTop = csp ? (await todos('SELECT bloqueado, SUM(n) n FROM csp_avisos WHERE dia BETWEEN ? AND ? GROUP BY bloqueado ORDER BY n DESC LIMIT 1', de, ate))[0] : null;

  const receita = soma(P), receitaA = soma(PA);
  const txt = [
    `Semana de ${br(de)} a ${br(ate)} (comparada com ${br(deA)} a ${br(ateA)})`,
    '',
    `📌 Em uma linha: terminal aberto ${mil(n('terminal'))} vezes${seta(n('terminal'), nA('terminal'))}, ${pessoas} pessoas usando${seta(pessoas, pessoasA, false)}, ${pedidos} pedidos de acesso${seta(pedidos, pedidosA, false)}, ${novas} ${novas === 1 ? 'assinatura nova' : 'assinaturas novas'} e ${reais(receita)} recebidos${seta(receita, receitaA)}.`,
    '',
    '💰 Negócio',
    `- Recebido: ${reais(receita)} em ${P.length} ${P.length === 1 ? 'pagamento' : 'pagamentos'} (${noCartao} no cartão ou Pix Automático, ${P.length - noCartao} no Pix de pagamento único)${seta(receita, receitaA)}`,
    `- Assinaturas novas: ${novas} · renovações: ${renov}`,
    `- Testes grátis começados: ${testes}${seta(testes, testesA, false)}`,
    `- Assinantes pagantes agora: ${pagantes}${semRenovar ? ` (${semRenovar} com a renovação do cartão desligada)` : ''}`,
    `- Usuários liberados no total: ${ativos} · aguardando liberação: ${pend}${pend ? ' (https://mercadomacro.com.br/admin)' : ''}`,
    ...(vencem.length ? ['', '⏰ Vencem nos próximos 7 dias (sem renovação automática):', ...vencem.map((u) => `- ${String(u.nome || '').split(' ')[0]} (${nomePlano(u.plano)}): ${br(String(u.expira).slice(0, 10))}`)] : ['', '⏰ Ninguém vence nos próximos 7 dias sem renovação automática.']),
    '',
    '👀 Visitas',
    `- Vitrine (página de entrada): ${mil(n('vitrine'))}${seta(n('vitrine'), nA('vitrine'))}`,
    `- Páginas públicas: renda fixa ${n('calculadora')}, juros compostos ${n('juros')}, aposentadoria ${n('aposentadoria')}, indicadores ${n('indicadores')}, balança comercial ${n('balanca')}`,
    ...(boas.length ? ['- De onde vieram (visitas / pedidos):', ...boas.map((o) => `  · ${o.origem}: ${mil(o.v)} / ${o.c}`)] : []),
    ...(falsas.length ? [`  · Tráfego falso escondido: ${mil(falsas.reduce((t, o) => t + o.v, 0))} visitas (${falsas.map((o) => o.origem).slice(0, 3).join(', ')})`] : []),
    '',
    '📊 Uso do terminal',
    ...(abas.length ? [`- Abas mais abertas: ${abas.map((a) => `${ABAS_USO[a.aba] || a.aba} ${mil(a.n)}`).join(', ')}`] : []),
    `- Perguntas à Jade no site: ${mil(jade)}`,
    `- WhatsApp (vindos do Radar): ${fn('inicio')} conversas, ${fn('atendimento')} pediram atendimento, ${fn('planos')} receberam o link dos planos`,
    `- Cliques para entrar nos canais: Telegram ${clTg}, WhatsApp ${clWa}`,
    '',
    '🩺 Saúde do site',
    feeds.length ? `- Fontes de notícias com bloqueio: ${feeds.map((f) => `${f.fonte} (${f.lim + f.err} de ${f.ok + f.lim + f.err} leituras)`).join(', ')}` : '- Fontes de notícias: nenhuma com bloqueio relevante',
    csp ? `- Avisos de segurança (CSP): ${mil(csp)}${cspTop ? ` (o mais comum: ${cspTop.bloqueado === 'inline' ? 'código embutido na página' : String(cspTop.bloqueado).slice(0, 60)})` : ''}. Só avisos: nada é bloqueado ainda` : '- Avisos de segurança (CSP): nenhum',
    '',
    'Mais detalhes (países, aparelhos): painel da Cloudflare > Web Analytics.',
  ].join('\n') + await especuladores();
  const enviado = await avisar(env, 'Resumo semanal do Mercado Macro', txt);
  await env.DB.prepare('DELETE FROM visitas WHERE dia < ?').bind(new Date(hoje.getTime() - 400 * 86400000).toISOString().slice(0, 10)).run();
  await env.DB.prepare('DELETE FROM origens WHERE dia < ?').bind(new Date(hoje.getTime() - 400 * 86400000).toISOString().slice(0, 10)).run().catch(() => {});
  await env.DB.prepare('DELETE FROM uso_abas WHERE dia < ?').bind(new Date(hoje.getTime() - 400 * 86400000).toISOString().slice(0, 10)).run().catch(() => {});
  await env.DB.prepare('DELETE FROM uso_pessoa WHERE dia < ?').bind(new Date(hoje.getTime() - 90 * 86400000).toISOString().slice(0, 10)).run().catch(() => {});
  return enviado;
}

/* ---------------- fechamento do mercado ----------------
   dadosFechamento() junta os números (cotações do worker shrill-meadow pela ligação de serviço API,
   Selic do Banco Central, Tesouro, fluxo.json do robô da B3). Usado por:
   - /fechamento (página com o cartão em imagem; o admin baixa ou manda no Telegram)
   - /api/robo/fechamento (robô resumo.yml, às 18h, que fotografa o mesmo cartão)
   Valor que falhar fica null e aparece como "—"; nada é inventado. */
const ORIGEM_SITE = 'https://station.danilo-nillo.workers.dev';
const FECH_CARDS = [
  ['ibov', 'Ibovespa', '^BVSP'], ['dolar', 'Dólar', 'BRL=X'], ['sp', 'S&P 500', '^GSPC'], ['nasdaq', 'Nasdaq', '^IXIC'],
  ['dow', 'Dow Jones', '^DJI'], ['brent', 'Petróleo Brent', 'BZ=F'], ['ouro', 'Ouro', 'GC=F'], ['btc', 'Bitcoin', 'BTC-USD'],
  ['euro', 'Euro', 'EURBRL=X'], ['tnx', 'Treasury 10 anos', '^TNX'], ['stoxx', 'Euro Stoxx 50', '^STOXX50E'],
];
// as mesmas 45 ações do Ibovespa de "maiores altas e baixas" do site (app.js, IBOV_STOCKS)
const FECH_ACOES = ['PETR4', 'PETR3', 'VALE3', 'ITUB4', 'BBDC4', 'BBAS3', 'B3SA3', 'ABEV3', 'WEGE3', 'ITSA4', 'SUZB3', 'RENT3', 'PRIO3',
  'GGBR4', 'BPAC11', 'EQTL3', 'RDOR3', 'RADL3', 'SBSP3', 'VIVT3', 'CMIG4', 'LREN3', 'HAPV3', 'CSAN3', 'UGPA3', 'KLBN11', 'TOTS3', 'ENEV3',
  'BBSE3', 'CSNA3', 'USIM5', 'MGLU3', 'CYRE3', 'ASAI3', 'HYPE3', 'VBBR3', 'BRAP4', 'SANB11', 'TIMS3', 'EGIE3', 'CPFE3', 'GOAU4', 'RAIL3',
  'MULT3', 'CXSE3'];
// taxa do título prefixado e do IPCA+ mais longos do Tesouro Direto (o que não vier fica de fora)
async function jurosTesouro(env) {
  const out = {};
  try {
    const req = new Request(await urlDados(env, '/tesouro'), { headers: { Origin: ORIGEM_SITE } });
    const r = env.API ? await env.API.fetch(req) : await fetch(req);
    if (!r.ok) return out;
    const j = await r.json();
    const ano = (t) => +String(t.vencimento || '').slice(6);
    const maisLongo = (re) => (j.titulos || []).filter((t) => re.test(t.nome) && ano(t) && typeof t.taxa === 'number').sort((a, b) => ano(b) - ano(a))[0];
    const pre = maisLongo(/^tesouro prefixado \d{4}$/i), ipca = maisLongo(/^tesouro ipca\+ \d{4}$/i);
    if (pre) out.pre = { nome: pre.nome, taxa: pre.taxa };
    if (ipca) out.ipca = { nome: ipca.nome, taxa: ipca.taxa };
  } catch (e) { /* fica "—" */ }
  return out;
}
async function guardarAjusteDI(env) {
  for (const rota of ['/di', '/dap']) {
    try {
      const req = new Request(await urlDados(env, rota), { headers: { Origin: ORIGEM_SITE } });
      const r = env.API ? await env.API.fetch(req) : await fetch(req);
      if (!r.ok) console.error('ajuste ' + rota + ': HTTP ' + r.status);
    } catch (e) { console.error('ajuste ' + rota + ':', e.message); }
  }
}
// último preço de cada símbolo (servidor de dados, /quotes do Yahoo) para os alarmes
async function precosAgora(env, syms) {
  const j = await servidorDados(env, '/quotes?symbols=' + encodeURIComponent(syms.join(',')));
  const out = {};
  for (const s of syms) { const v = j?.[s]?.chart?.result?.[0]?.meta?.regularMarketPrice; if (typeof v === 'number' && isFinite(v)) out[s] = v; }
  return out;
}
// pedido JSON ao servidor de dados (shrill-meadow) com o passe do site
async function servidorDados(env, rota) {
  const req = new Request(await urlDados(env, rota), { headers: { Origin: ORIGEM_SITE } });
  const r = env.API ? await env.API.fetch(req) : await fetch(req);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function dadosFechamento(env) {
  const api = async (rota) => {
    const req = new Request(await urlDados(env, rota), { headers: { Origin: ORIGEM_SITE } });
    const r = env.API ? await env.API.fetch(req) : await fetch(req);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
  const meta = (j, s) => {
    const m = j?.[s]?.chart?.result?.[0]?.meta;
    if (!m || typeof m.regularMarketPrice !== 'number') return null;
    const ant = m.chartPreviousClose ?? m.previousClose;
    const dia = m.regularMarketTime ? new Date((m.regularMarketTime + (m.gmtoffset || 0)) * 1000).toISOString().slice(0, 10) : null;
    return { v: m.regularMarketPrice, ch: ant ? (m.regularMarketPrice / ant - 1) * 100 : null, dia, a: ant ?? null };
  };
  const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const out = { data: hoje, gerado: new Date().toISOString(), cards: {}, altas: [], baixas: [], juros: {}, fluxo: null };
  const [jc, ja] = await Promise.all([
    api('/quotes?symbols=' + FECH_CARDS.map((c) => encodeURIComponent(c[2])).join(',')).catch(() => ({})),
    api('/quotes?symbols=' + FECH_ACOES.map((t) => encodeURIComponent(t + '.SA')).join(',')).catch(() => ({})),
  ]);
  for (const [k, nome, s] of FECH_CARDS) out.cards[k] = { nome, ...(meta(jc, s) || { v: null, ch: null, dia: null }) };
  out.pregaoDia = out.cards.ibov.dia;
  out.pregao = out.cards.ibov.dia === hoje;
  // sem cotação do Ibovespa não dá para saber se houve pregão (o robô tenta de novo mais tarde)
  out.semDados = out.cards.ibov.v == null;
  // altas e baixas: só ações com cotação do mesmo pregão do Ibovespa
  const acoes = FECH_ACOES.map((t) => ({ t, ...(meta(ja, t + '.SA') || {}) })).filter((a) => a.v != null && a.ch != null && a.dia === out.pregaoDia);
  acoes.sort((x, y) => y.ch - x.ch);
  out.altas = acoes.filter((a) => a.ch > 0).slice(0, 5).map(({ t, v, ch }) => ({ t, v, ch }));
  out.baixas = acoes.filter((a) => a.ch < 0).reverse().slice(0, 5).map(({ t, v, ch }) => ({ t, v, ch }));
  out.nAcoes = acoes.length;
  const SGS = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json';
  for (const via of ['api', 'bcb', 'api']) {
    try {
      const j = via === 'api' ? await api('/bcb?c=432&q=' + encodeURIComponent('/ultimos/1')) : await (await fetch(SGS)).json();
      const v = parseFloat(j?.[0]?.valor);
      if (isFinite(v)) { out.juros.selic = v; break; }
    } catch (e) { /* tenta a próxima */ }
  }
  // o arquivo do Tesouro às vezes vem sem taxas bem às 18h; tenta de novo uma vez
  let tj = await jurosTesouro(env);
  if (!tj.pre || !tj.ipca) { await new Promise((r) => setTimeout(r, 15000)); const t2 = await jurosTesouro(env); tj = { pre: tj.pre || t2.pre, ipca: tj.ipca || t2.ipca }; }
  if (tj.pre) out.juros.pre = tj.pre;
  if (tj.ipca) out.juros.ipca = tj.ipca;
  out.fluxo = await fluxoEstrangeiro();
  // IPCA em 12 meses (Banco Central, série 13522), para o texto do canal
  try {
    const j = await api('/bcb?c=13522&q=' + encodeURIComponent('/ultimos/1'));
    const v = parseFloat(j?.[0]?.valor);
    if (isFinite(v)) out.juros.ipca12 = v;
  } catch (e) { /* fica de fora */ }
  out.noticias = await noticiasDoDia().catch(() => []);
  out.notAcoes = await noticiasDasAcoes([...out.altas, ...out.baixas].map((a) => a.t)).catch(() => ({}));
  return out;
}
// lista de notícias do site (cache) ou do worker antigo; só links http(s)
async function listaNoticias() {
  let lista = await noticiasSoCache();
  if (!lista) {
    const r = await fetch('https://news.cota-cotacao10.workers.dev/', { cf: { cacheTtl: 120 } });
    if (!r.ok) return [];
    lista = await r.json();
  }
  return Array.isArray(lista) ? lista.filter((n) => n && /^https?:\/\//i.test(n.link || '')) : [];
}
// para cada ação das maiores altas e baixas: a notícia do dia (fonte em português) que cita o código dela
async function noticiasDasAcoes(tickers) {
  const lista = await listaNoticias();
  const desde = Date.now() - 16 * 3600000;
  const out = {};
  for (const t of tickers) {
    const re = new RegExp('\\b' + t + '\\b', 'i');
    const n = lista.filter((x) => x.titulo && +x.data >= desde && FONTES_PT.has(x.fonte) && re.test(x.titulo)).sort((a, b) => b.data - a.data)[0];
    if (n) out[t] = { t: n.titulo.trim(), f: (n.fonte === 'Google News' ? n.veiculo : n.fonte) || '' };
  }
  return out;
}
// principais notícias do dia: as de maior nota da aba Notícias (worker news, mesmas fontes e mesma nota do site),
// publicadas nas últimas 16 horas, sem repetir assunto e só em português (título traduzido ou fonte brasileira)
const FONTES_PT = new Set(['Folha', 'Valor Econômico', 'InfoMoney', 'Investing.com BR', 'ADVFN BR', 'Notícia Brasil', 'BeInCrypto BR', 'Cointelegraph BR', 'Google News', 'Money Times', 'InvestNews', 'Valor Investe', 'Bloomberg Línea', 'Suno', 'BMC News']);
async function noticiasDoDia() {
  // usa a lista do site se estiver no cache (ler os 25 feeds aqui passaria do limite de pedidos do fechamento)
  const lista = await listaNoticias();
  if (!lista.length) return [];
  const desde = Date.now() - 16 * 3600000;
  const PT = FONTES_PT;
  const palavras = (t) => new Set(t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 3));
  const escolhidas = [];
  const cands = lista.filter((n) => n && n.titulo && n.link && +n.data >= desde && (n.traduzido || PT.has(n.fonte)))
    .sort((a, b) => (b.finalScore - a.finalScore) || (b.data - a.data));
  for (const n of cands) {
    const w = palavras(n.titulo);
    const parecida = escolhidas.some((e) => { let c = 0; for (const x of w) if (e.w.has(x)) c++; return c / Math.max(1, Math.min(w.size, e.w.size)) >= 0.4; });
    const f = (n.fonte === 'Google News' ? n.veiculo : n.fonte) || '';
    // no máximo 2 do mesmo veículo, para variar as fontes
    if (parecida || escolhidas.filter((e) => e.f === f).length >= 2) continue;
    escolhidas.push({ w, t: n.titulo.trim(), f, link: n.link });
    if (escolhidas.length === 4) break;
  }
  return escolhidas.map(({ t, f, link }) => ({ t, f, link }));
}
// saldo do investidor estrangeiro na B3 (fluxo.json do robô da B3): último dia, mês e ano, em R$ mil; null se falhar
async function fluxoEstrangeiro() {
  try {
    const f = await (await fetch('https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/fluxo/fluxo.json', { cf: { cacheTtl: 120 } })).json();
    const ult = f.dias[f.dias.length - 1], mes = ult.data.slice(0, 7), ano = ult.data.slice(0, 4);
    return {
      data: ult.data,
      dia: ult.tipos?.estrangeiro?.saldo ?? null,
      mes: f.meses?.[mes]?.tipos?.estrangeiro?.saldo ?? null,
      ano: (() => {
        const v = Object.entries(f.meses || {}).filter(([k]) => k.startsWith(ano)).map(([, m]) => m.tipos?.estrangeiro?.saldo).filter((x) => typeof x === 'number');
        return v.length ? v.reduce((a, b) => a + b, 0) : null;
      })(),
    };
  } catch (e) { return null; }
}
// feriados sem pregão na B3 (nacionais, Carnaval, Sexta-feira Santa, Corpus Christi, 24 e 31 de dezembro);
// mesma conta de terminal/curva/gerar_curva.py
function feriadoB3(iso) {
  const a = +iso.slice(0, 4);
  // Páscoa (algoritmo de Meeus/Jones/Butcher)
  const g = a % 19, b = Math.floor(a / 100), c = a % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), gg = Math.floor((b - f + 1) / 3), h = (19 * g + b - d - gg + 15) % 30;
  const l = (32 + 2 * e + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((g + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  const p = Date.UTC(a, mes - 1, dia);
  const rel = (n) => new Date(p + n * 864e5).toISOString().slice(5, 10);
  const fixos = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-24', '12-25', '12-31'];
  return fixos.includes(iso.slice(5, 10)) || [-48, -47, -2, 60].map(rel).includes(iso.slice(5, 10));
}
const brn = (v, c) => v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
function textoFechamento(d, curto) {
  const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const pct = (v) => (v == null || !isFinite(v) ? '' : ` (${v > 0 ? '+' : v < 0 ? '−' : ''}${brn(Math.abs(v), 2)}%)`);
  const c = d.cards;
  const l = (k, fmt) => `${c[k].nome}: ${c[k].v != null ? fmt(c[k].v) + pct(c[k].ch) : '—'}`;
  const bi = (mil) => (mil == null ? '—' : `${mil > 0 ? '+' : mil < 0 ? '−' : ''}R$ ${brn(Math.abs(mil) / 1e6, 2)} bi`);
  const j = d.juros;
  const linhas = [
    `Mercado Macro | Fechamento de ${ddmm(d.data)}${!d.pregao && d.pregaoDia ? ` (sem pregão hoje; Ibovespa de ${ddmm(d.pregaoDia)})` : ''}`,
    '',
    l('ibov', (v) => brn(v, 0) + ' pts'), l('dolar', (v) => 'R$ ' + brn(v, 4)), l('euro', (v) => 'R$ ' + brn(v, 4)),
    l('sp', (v) => brn(v, 2)), l('nasdaq', (v) => brn(v, 2)), l('dow', (v) => brn(v, 2)),
    l('brent', (v) => 'US$ ' + brn(v, 2)), l('ouro', (v) => 'US$ ' + brn(v, 2)), l('btc', (v) => 'US$ ' + brn(v, 0)),
  ];
  if (!curto) {
    if (d.altas.length) linhas.push('', 'Maiores altas: ' + d.altas.slice(0, 3).map((a) => `${a.t} +${brn(a.ch, 2)}%`).join(', '));
    if (d.baixas.length) linhas.push('Maiores baixas: ' + d.baixas.slice(0, 3).map((a) => `${a.t} −${brn(-a.ch, 2)}%`).join(', '));
    if (d.noticias && d.noticias.length) linhas.push('', 'Principais notícias', ...d.noticias.map((n) => `- ${n.t}${n.f ? ` (${n.f})` : ''}`));
  }
  linhas.push('', 'Juros',
    `Selic: ${j.selic != null ? brn(j.selic, 2) + '%' : '—'}`,
    `${j.pre ? j.pre.nome : 'Tesouro Prefixado'}: ${j.pre ? brn(j.pre.taxa, 2) + '% a.a.' : '—'}`,
    `${j.ipca ? j.ipca.nome : 'Tesouro IPCA+'}: ${j.ipca ? 'IPCA + ' + brn(j.ipca.taxa, 2) + '%' : '—'}`,
    `Treasury 10 anos (EUA): ${c.tnx.v != null ? brn(c.tnx.v, 2) + '%' : '—'}`,
    '');
  if (d.fluxo) linhas.push(`Estrangeiro na B3 (dados até ${ddmm(d.fluxo.data)}; a B3 publica com atraso)`, `No dia: ${bi(d.fluxo.dia)}`, `No mês: ${bi(d.fluxo.mes)}`, `No ano: ${bi(d.fluxo.ano)}`);
  else linhas.push('Estrangeiro na B3: —');
  linhas.push('', 'Painel completo: https://mercadomacro.com.br');
  return linhas.join('\n');
}
/* ---------------- abertura do mercado ----------------
   Cartão da manhã (/abertura, só administrador): futuros de Nova York, Europa e Ásia agora, dólar, commodities,
   como o Ibovespa fechou no último pregão, agenda do dia (Brasil e EUA) e notícias. O admin baixa ou manda no Telegram.
   Valor que falhar fica null e aparece como "—"; nada é inventado. */
const ABRE_CARDS = [
  ['ibov', 'Ibovespa', '^BVSP'], ['ewz', 'EWZ (Brasil em NY)', 'EWZ'], ['dolar', 'Dólar', 'BRL=X'], ['dxy', 'DXY', 'DX-Y.NYB'],
  ['spf', 'S&P 500 futuro', 'ES=F'], ['nqf', 'Nasdaq futuro', 'NQ=F'], ['dowf', 'Dow futuro', 'YM=F'], ['tnx', 'Treasury 10 anos', '^TNX'],
  ['stoxx', 'Euro Stoxx 50', '^STOXX50E'], ['dax', 'DAX (Alemanha)', '^GDAXI'], ['ftse', 'FTSE (Londres)', '^FTSE'],
  ['nikkei', 'Nikkei (Japão)', '^N225'], ['hsi', 'Hang Seng', '^HSI'], ['xangai', 'Xangai', '000001.SS'],
  ['brent', 'Petróleo Brent', 'BZ=F'], ['ouro', 'Ouro', 'GC=F'], ['btc', 'Bitcoin', 'BTC-USD'],
];
// 01/12/2026: Ibovespa do último pregão de 5 em 5 min, para o gráfico da capa nova do Jornal
async function pregaoIbov(env) {
  const req = new Request(await urlDados(env, '/history?r=1d&symbols=%5EBVSP'), { headers: { Origin: ORIGEM_SITE } });
  const r = env.API ? await env.API.fetch(req) : await fetch(req);
  if (!r.ok) return null;
  const j = (await r.json())['^BVSP'];
  if (!j || !Array.isArray(j.t)) return null;
  let ant = null;
  try { const f = await env.DB.prepare('SELECT dados FROM fechamentos ORDER BY dia DESC LIMIT 1').first(); ant = f ? JSON.parse(f.dados).cards?.ibov?.a ?? null : null; } catch (e) { ant = null; }
  return { t: j.t, c: j.c, ant };
}
// 01/12/2026: agenda do próximo pregão para a lateral da capa do Jornal (antes das 17h vale a de hoje, depois a do
// próximo dia útil). Brasil de média e alta importância, EUA, zona do euro e China só alta. Guardada 30 min.
async function agendaProxima(env) {
  const chave = new Request('https://cache.local/jornal-agenda-v1');
  const hit = await caches.default.match(chave);
  if (hit) return hit.json();
  const req = new Request(await urlDados(env, '/calendar'), { headers: { Origin: ORIGEM_SITE } });
  const r = env.API ? await env.API.fetch(req) : await fetch(req);
  if (!r.ok) return null;
  const cal = await r.json();
  if (!Array.isArray(cal)) return null;
  const b = new Date(Date.now() - 3 * 3600000), hoje = b.toISOString().slice(0, 10);
  let alvo = hoje, ehHoje = b.getUTCHours() < 17 && b.getUTCDay() >= 1 && b.getUTCDay() <= 5;
  if (!ehHoje) { const d = new Date(hoje + 'T12:00:00Z'); do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6); alvo = d.toISOString().slice(0, 10); }
  const PAIS = { BRL: 'Brasil', USD: 'EUA', EUR: 'Zona do euro', CNY: 'China' };
  const MES = { Jan: 'jan', Feb: 'fev', Mar: 'mar', Apr: 'abr', May: 'mai', Jun: 'jun', Jul: 'jul', Aug: 'ago', Sep: 'set', Oct: 'out', Nov: 'nov', Dec: 'dez' };
  const eventos = cal.map((e) => {
    const t = Date.parse(e.date), p = PAIS[e.country];
    if (!p || !isFinite(t) || !e.title) return null;
    if (!(e.impact === 'High' || (p === 'Brasil' && e.impact === 'Medium'))) return null;
    const d = new Date(t - 3 * 3600000);
    if (d.toISOString().slice(0, 10) !== alvo) return null;
    return { t, hora: d.toISOString().slice(11, 16), pais: p, titulo: String(e.title).replace(/\((Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\)/g, (m, x) => `(${MES[x]})`).replace(/\(Mensal\)/gi, '(no mês)').replace(/\(Anual\)/gi, '(em 12 meses)').slice(0, 80) };
  }).filter(Boolean).sort((a, b) => a.t - b.t).filter((e, i, l) => !l.slice(0, i).some((x) => x.titulo === e.titulo && x.pais === e.pais)).map(({ t, ...x }) => x);
  const out = { dia: alvo, hoje: alvo === hoje, eventos };
  await caches.default.put(chave, new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=1800' } }));
  return out;
}

async function dadosAbertura(env) {
  const api = async (rota) => {
    const req = new Request(await urlDados(env, rota), { headers: { Origin: ORIGEM_SITE } });
    const r = env.API ? await env.API.fetch(req) : await fetch(req);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
  const meta = (j, s) => {
    const m = j?.[s]?.chart?.result?.[0]?.meta;
    if (!m || typeof m.regularMarketPrice !== 'number') return null;
    const ant = m.chartPreviousClose ?? m.previousClose;
    const dia = m.regularMarketTime ? new Date((m.regularMarketTime + (m.gmtoffset || 0)) * 1000).toISOString().slice(0, 10) : null;
    return { v: m.regularMarketPrice, ch: ant ? (m.regularMarketPrice / ant - 1) * 100 : null, a: ant ?? null, dia };
  };
  const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const out = { data: hoje, gerado: new Date().toISOString(), cards: {}, agenda: [], agendaCanal: [], semana: [] };
  const [jc, cal] = await Promise.all([
    api('/quotes?symbols=' + ABRE_CARDS.map((c) => encodeURIComponent(c[2])).join(',')).catch(() => ({})),
    api('/calendar').catch(() => null),
  ]);
  for (const [k, nome, s] of ABRE_CARDS) out.cards[k] = { nome, ...(meta(jc, s) || { v: null, ch: null, a: null, dia: null }) };
  // 22/11/2026: o feed traz o mês em inglês no título ("Vendas de Veículos (Mensal) (Oct)")
  const MES_PT = { Jan: 'Jan', Feb: 'Fev', Mar: 'Mar', Apr: 'Abr', May: 'Mai', Jun: 'Jun', Jul: 'Jul', Aug: 'Ago', Sep: 'Set', Oct: 'Out', Nov: 'Nov', Dec: 'Dez', Q1: '1º tri', Q2: '2º tri', Q3: '3º tri', Q4: '4º tri' };
  const tituloPt = (t) => String(t || '').replace(/\((Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Q[1-4])\)/g, (m, x) => `(${MES_PT[x]})`);
  // agenda de hoje (horário de Brasília): Brasil de média e alta importância, EUA só alta
  if (Array.isArray(cal)) {
    const PAIS = { BRL: 'BR', USD: 'EUA', BR: 'BR', US: 'EUA' };
    out.agenda = cal.map((e) => {
      const t = Date.parse(e.date);
      const p = PAIS[e.country];
      if (!p || !isFinite(t)) return null;
      const b = new Date(t - 3 * 3600000);
      if (b.toISOString().slice(0, 10) !== hoje) return null;
      if (!(e.impact === 'High' || (p === 'BR' && e.impact === 'Medium'))) return null;
      return { t, hora: b.toISOString().slice(11, 16), pais: p, titulo: tituloPt(e.title).slice(0, 90), proj: String(e.forecast || '').slice(0, 14), ant: String(e.previous || '').slice(0, 14) };
    }).filter(Boolean).sort((a, b) => a.t - b.t).slice(0, 8).map(({ t, ...x }) => x);
  }
  // para o texto do canal: hoje com as outras economias grandes (só alta importância; Brasil também média)
  // e o resto da semana (Brasil e EUA, alta importância)
  if (Array.isArray(cal)) {
    const PAISC = { BRL: 'BR', USD: 'EUA', EUR: 'Zona do euro', GBP: 'Reino Unido', JPY: 'Japão', CNY: 'China' };
    const evs = cal.map((e) => {
      const t = Date.parse(e.date), p = PAISC[e.country];
      if (!p || !isFinite(t) || !e.title) return null;
      if (!(e.impact === 'High' || (p === 'BR' && e.impact === 'Medium'))) return null;
      const b = new Date(t - 3 * 3600000);
      return { t, dia: b.toISOString().slice(0, 10), hora: b.toISOString().slice(11, 16), pais: p, titulo: tituloPt(e.title).slice(0, 90), proj: String(e.forecast || '').slice(0, 14), alta: e.impact === 'High' };
    }).filter(Boolean).sort((a, b) => a.t - b.t);
    out.agendaCanal = evs.filter((e) => e.dia === hoje).slice(0, 10).map(({ t, dia, alta, ...x }) => x);
    const fimSemana = new Date(Date.parse(hoje + 'T12:00:00Z') + (6 - new Date(hoje + 'T12:00:00Z').getUTCDay()) * 86400000).toISOString().slice(0, 10);
    const porDia = {};
    for (const e of evs) {
      if (!(e.dia > hoje && e.dia < fimSemana && e.alta && (e.pais === 'BR' || e.pais === 'EUA'))) continue;
      const l = (porDia[e.dia] = porDia[e.dia] || []);
      if (l.length < 5 && !l.some((x) => x.titulo === e.titulo && x.pais === e.pais)) l.push({ pais: e.pais, titulo: e.titulo });
    }
    out.semana = Object.keys(porDia).sort().map((dia) => ({ dia, eventos: porDia[dia] }));
  }
  out.agendaOk = Array.isArray(cal);
  [out.noticias, out.fluxo] = await Promise.all([noticiasDoDia().catch(() => []), fluxoEstrangeiro()]);
  // texto da manhã pela IA (O que esperar hoje + 5 notícias); sem ele, a abertura sai como antes
  out.manha = await manhaIA(env, out, await listaNoticias().catch(() => []));
  return out;
}
function textoAbertura(d, curto) {
  const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const pct = (v) => (v == null || !isFinite(v) ? '' : ` (${v > 0 ? '+' : v < 0 ? '−' : ''}${brn(Math.abs(v), 2)}%)`);
  const c = d.cards;
  const l = (k, fmt, nome) => `${nome || c[k].nome}: ${c[k].v != null ? fmt(c[k].v) + pct(c[k].ch) : '—'}`;
  const n0 = (v) => brn(v, 0), n2 = (v) => brn(v, 2);
  const linhas = [
    `Mercado Macro | Abertura de ${ddmm(d.data)}`,
    '',
    l('ibov', (v) => brn(v, 0) + ' pts', `Ibovespa (fechamento${c.ibov.dia ? ' de ' + ddmm(c.ibov.dia) : ''})`),
    l('dolar', (v) => 'R$ ' + brn(v, 4)), l('ewz', (v) => 'US$ ' + n2(v)),
    '', 'Futuros em Nova York', l('spf', n2, 'S&P 500'), l('nqf', n2, 'Nasdaq'), l('dowf', n0, 'Dow Jones'),
  ];
  if (!curto) {
    linhas.push('', 'Europa', l('stoxx', n2), l('dax', n2), l('ftse', n2),
      '', 'Ásia (fechamento)', l('nikkei', n0), l('hsi', n0), l('xangai', n2),
      '', l('brent', (v) => 'US$ ' + n2(v)), l('ouro', (v) => 'US$ ' + n0(v)), l('btc', (v) => 'US$ ' + n0(v)),
      `Treasury 10 anos: ${c.tnx.v != null ? n2(c.tnx.v) + '%' : '—'}`);
    if (d.agenda && d.agenda.length) linhas.push('', 'Agenda de hoje', ...d.agenda.map((a) => `${a.hora} ${a.pais} ${a.titulo}${a.proj ? ` (proj. ${a.proj})` : ''}`));
    if (d.manha) linhas.push('', 'O que esperar hoje', d.manha.visao, '', '5 notícias para começar o dia', ...d.manha.noticias.map((n, i) => `${i + 1}. ${n}`));
    else if (d.noticias && d.noticias.length) linhas.push('', 'Principais notícias', ...d.noticias.map((n) => `- ${n.t}${n.f ? ` (${n.f})` : ''}`));
  }
  linhas.push('', 'Painel completo: https://mercadomacro.com.br');
  return linhas.join('\n');
}
// abertura no canal público: só texto (HTML do Telegram), no modelo que o Severino escolheu
function textoCanalAbertura(d) {
  const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const BAND = { BR: '🇧🇷', EUA: '🇺🇸', 'Zona do euro': '🇪🇺', 'Reino Unido': '🇬🇧', 'Japão': '🇯🇵', China: '🇨🇳' };
  const e = (t) => String(t).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const pct = (v) => (v == null || !isFinite(v) ? '' : ` (${v > 0 ? '+' : v < 0 ? '−' : ''}${brn(Math.abs(v), 2)}%)`);
  const c = d.cards;
  const l = (k, fmt, nome) => `• ${e(nome || (c[k] && c[k].nome) || k)}: ${c[k] && c[k].v != null ? fmt(c[k].v) + pct(c[k].ch) : '—'}`;
  const n0 = (v) => brn(v, 0), n2 = (v) => brn(v, 2);
  const tnx = c.tnx || {};
  const bp = tnx.v != null && tnx.a != null ? Math.round((tnx.v - tnx.a) * 100) : null;
  const bi = (mil) => (mil == null ? '—' : `${mil > 0 ? '+' : mil < 0 ? '−' : ''}R$ ${brn(Math.abs(mil) / 1e6, 2)} bi`);
  const dt = new Date(d.data + 'T12:00:00Z');
  const L = [
    `☀️ <b>Abertura de mercado</b> — ${DIAS[dt.getUTCDay()]}, ${ddmm(d.data)}`,
    '', '<b>Ásia (fechamento)</b>',
    l('nikkei', n0, 'Nikkei (Japão)'), l('hsi', n0, 'Hang Seng (Hong Kong)'), l('xangai', n0, 'Xangai (China)'),
    '', '<b>Europa</b>',
    l('stoxx', n0), l('dax', n0), l('ftse', n0, 'FTSE 100 (Reino Unido)'),
    '', '<b>EUA (pré-abertura)</b>',
    l('spf', n0), l('nqf', n0), l('dowf', n0),
    `• Treasury 10Y: ${tnx.v != null ? n2(tnx.v) + '%' + (bp != null ? ` (${bp > 0 ? '+' : bp < 0 ? '−' : ''}${Math.abs(bp)} bp)` : '') : '—'}`,
    l('dxy', n2, 'DXY (dólar global)'),
    '', '<b>Brasil</b>',
    l('ibov', n0, 'Ibovespa (último fechamento)'), l('dolar', (v) => 'R$ ' + brn(v, 4)), l('ewz', (v) => 'US$ ' + n2(v), `EWZ (Brasil em NY${c.ewz && c.ewz.dia && c.ewz.dia !== d.data ? ', fechamento de ' + ddmm(c.ewz.dia) : ''})`),
  ];
  if (d.fluxo) L.push(`• Estrangeiro na B3 (até ${ddmm(d.fluxo.data)}): ${bi(d.fluxo.dia)} no dia, ${bi(d.fluxo.mes)} no mês, ${bi(d.fluxo.ano)} no ano`);
  L.push('', '<b>Commodities e cripto</b>',
    l('brent', (v) => 'US$ ' + n2(v)), l('ouro', (v) => 'US$ ' + n2(v)), l('btc', (v) => 'US$ ' + n0(v)));
  // agenda, radar e destaques: se a mensagem passar do limite do Telegram, saem itens inteiros do fim
  // (nunca se corta no meio de uma linha, o que quebraria o HTML)
  const ag = (d.agendaCanal || []).map((a) => `• ${a.hora} ${BAND[a.pais] || ''} ${e(a.titulo)}${a.proj ? ` (proj. ${e(a.proj)})` : ''}`);
  const sem = (d.semana || []).map((s) => `• ${CURTO[new Date(s.dia + 'T12:00:00Z').getUTCDay()]} ${ddmm(s.dia)}: ${s.eventos.slice(0, 3).map((x) => `${BAND[x.pais] || ''} ${e(x.titulo)}`).join(', ')}`);
  const dest = d.manha ? d.manha.noticias.map((n, i) => `${i + 1}. ${e(n)}`) : (d.noticias || []).slice(0, 4).map((n) => `• ${e(n.t)}${n.f ? ` (${e(n.f)})` : ''}`);
  const visao = d.manha ? ['', '<b>O que esperar hoje</b>', e(d.manha.visao)] : [];
  const fim = ['', 'Painel completo: <a href="https://mercadomacro.com.br">mercadomacro.com.br</a>'];
  const monta = () => [L[0], ...visao, ...L.slice(1),
    ...(ag.length ? ['', '🗓️ <b>Agenda de hoje (horário de Brasília)</b>', ...ag] : []),
    ...(sem.length ? ['', '<b>No radar da semana</b>', ...sem] : []),
    ...(dest.length ? ['', d.manha ? '<b>5 notícias para começar o dia</b>' : '<b>Destaques</b>', ...dest] : []), ...fim].join('\n');
  let t = monta();
  while (t.length > 3900 && (sem.length || dest.length || ag.length)) { (sem.length ? sem : dest.length ? dest : ag).pop(); t = monta(); }
  return t;
}
// destino 'canal' = canal público do Telegram (config tg_canal); sem destino = conversa do administrador
// fechamento no canal público: só texto (HTML do Telegram), no modelo que o Severino escolheu
function textoCanalFechamento(d) {
  const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const e = (t) => String(t).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  const dt = new Date(d.data + 'T12:00:00Z');
  const pct = (v) => (v == null || !isFinite(v) ? '' : ` (${v > 0 ? '+' : v < 0 ? '−' : ''}${brn(Math.abs(v), 2)}%)`);
  const c = d.cards, j = d.juros || {};
  const l = (k, fmt, nome) => `• ${e(nome || (c[k] && c[k].nome) || k)}: ${c[k] && c[k].v != null ? fmt(c[k].v) + pct(c[k].ch) : '—'}`;
  const acao = (a) => {
    const n = d.notAcoes && d.notAcoes[a.t];
    return `• ${a.t}: R$ ${brn(a.v, 2)}${pct(a.ch)}` + (n ? `\n   ↳ ${e(n.t)}${n.f ? ` (${e(n.f)})` : ''}` : '');
  };
  const tnx = c.tnx || {};
  const bp = tnx.v != null && tnx.a != null ? Math.round((tnx.v - tnx.a) * 100) : null;
  const bi = (mil) => (mil == null ? '—' : `${mil > 0 ? '+' : mil < 0 ? '−' : ''}R$ ${brn(Math.abs(mil) / 1e6, 2)} bi`);
  const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const L = [
    `🌙 <b>Fechamento de mercado</b> — ${DIAS[dt.getUTCDay()]}, ${ddmm(d.data)}${!d.pregao && d.pregaoDia ? ` (sem pregão hoje; números de ${ddmm(d.pregaoDia)})` : ''}`,
    '', '<b>Brasil</b>',
    l('ibov', (v) => brn(v, 0)), l('dolar', (v) => 'R$ ' + brn(v, 4)), l('euro', (v) => 'R$ ' + brn(v, 4)),
    `• Selic (meta): ${j.selic != null ? brn(j.selic, 2) + '% a.a.' : '—'}${j.ipca12 != null ? ` | IPCA (12 meses): ${brn(j.ipca12, 2)}%` : ''}`,
  ];
  if (d.altas && d.altas.length) L.push('', '📈 <b>Maiores altas do Ibovespa</b>', ...d.altas.slice(0, 3).map(acao));
  if (d.baixas && d.baixas.length) L.push('', '📉 <b>Maiores baixas do Ibovespa</b>', ...d.baixas.slice(0, 3).map(acao));
  L.push('', '<b>Exterior</b>',
    l('sp', (v) => brn(v, 2)), l('nasdaq', (v) => brn(v, 2)), l('dow', (v) => brn(v, 2)), l('stoxx', (v) => brn(v, 0)),
    `• Treasury 10Y: ${tnx.v != null ? brn(tnx.v, 2) + '%' + (bp != null ? ` (${bp > 0 ? '+' : bp < 0 ? '−' : ''}${Math.abs(bp)} bp)` : '') : '—'}`,
    '', '<b>Commodities e cripto</b>',
    l('brent', (v) => 'US$ ' + brn(v, 2)), l('ouro', (v) => 'US$ ' + brn(v, 2)), l('btc', (v) => 'US$ ' + brn(v, 0)),
    '', '<b>Juros no Tesouro</b>',
    `• ${e(j.pre ? j.pre.nome : 'Tesouro Prefixado')}: ${j.pre ? brn(j.pre.taxa, 2) + '% a.a.' : '—'}`,
    `• ${e(j.ipca ? j.ipca.nome : 'Tesouro IPCA+')}: ${j.ipca ? 'IPCA + ' + brn(j.ipca.taxa, 2) + '%' : '—'}`);
  if (d.fluxo) L.push('', `<b>Estrangeiro na B3</b> (até ${ddmm(d.fluxo.data)}; a B3 publica com atraso)`, `• No dia: ${bi(d.fluxo.dia)}`, `• No mês: ${bi(d.fluxo.mes)}`, `• No ano: ${bi(d.fluxo.ano)}`);
  L.push('', 'Painel completo: <a href="https://mercadomacro.com.br">mercadomacro.com.br</a>');
  return L.join('\n').slice(0, 4000);
}
async function telegramFoto(env, png, legenda, destino) {
  const c = await config(env);
  const chat = destino === 'canal' ? c.tg_canal : c.tg_chat;
  if (!(c.tg_token && chat)) return { ok: false, erro: destino === 'canal' ? 'Conecte o canal do Telegram primeiro (Ajustes, Avisos no Telegram).' : 'Conecte o Telegram primeiro.' };
  const fd = new FormData();
  fd.append('chat_id', chat);
  fd.append('caption', String(legenda || '').slice(0, 1024));
  fd.append('photo', new Blob([png], { type: 'image/png' }), 'fechamento.png');
  const r = await fetch(`https://api.telegram.org/bot${c.tg_token}/sendPhoto`, { method: 'POST', body: fd });
  const j = await r.json().catch(() => ({ ok: false }));
  return j.ok ? { ok: true } : { ok: false, erro: 'O Telegram recusou a imagem.' };
}
// várias imagens numa postagem só (álbum); a legenda vai na primeira
async function telegramAlbum(env, pngs, legenda, destino) {
  if (pngs.length === 1) return telegramFoto(env, pngs[0], legenda, destino);
  const c = await config(env);
  const chat = destino === 'canal' ? c.tg_canal : c.tg_chat;
  if (!(c.tg_token && chat)) return { ok: false, erro: destino === 'canal' ? 'Conecte o canal do Telegram primeiro (Ajustes, Avisos no Telegram).' : 'Conecte o Telegram primeiro.' };
  const fd = new FormData();
  fd.append('chat_id', chat);
  fd.append('media', JSON.stringify(pngs.map((_, i) => ({ type: 'photo', media: 'attach://f' + i, ...(i === 0 && legenda ? { caption: String(legenda).slice(0, 1024) } : {}) }))));
  pngs.forEach((p, i) => fd.append('f' + i, new Blob([p], { type: 'image/png' }), 'pagina-' + (i + 1) + '.png'));
  const r = await fetch(`https://api.telegram.org/bot${c.tg_token}/sendMediaGroup`, { method: 'POST', body: fd });
  const j = await r.json().catch(() => ({ ok: false }));
  return j.ok ? { ok: true } : { ok: false, erro: 'O Telegram recusou as imagens.' };
}

// avisa o relay da Capital que a chave mudou ou foi apagada: ele descarta a sessão antiga na hora
async function reiniciarCapital(env) {
  try { await env.CAPITAL.get(env.CAPITAL.idFromName('main')).fetch('https://capital/reiniciar', { method: 'POST' }); } catch (_) { /* o relay também confere a chave ao reabrir */ }
}

/* ---------------- passe do servidor de dados (26/10/2026) ----------------
   Quem está logado recebe um passe assinado (ECDSA P-256) que vale 10 minutos; o site o manda em cada
   pedido ao servidor de dados (shrill-meadow-89c1), que confere a assinatura com a chave pública
   (/api/publico/passe-chave). A chave privada é gerada aqui na primeira vez e fica só no D1 (config passe_jwk).
   Bloquear alguém no /admin corta o passe seguinte. */
const PASSE_VALE = 600;
let chavesPasse = null;
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function chavesDoPasse(env) {
  if (chavesPasse) return chavesPasse;
  let jwk = await abrir(env, 'passe_jwk', (await env.DB.prepare("SELECT valor FROM config WHERE chave = 'passe_jwk'").first())?.valor);
  if (!jwk) {
    const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    // INSERT OR IGNORE: se duas instâncias gerarem ao mesmo tempo, fica a primeira e as duas leem a mesma
    await env.DB.prepare("INSERT OR IGNORE INTO config (chave, valor) VALUES ('passe_jwk', ?)").bind(await fechar(env, 'passe_jwk', JSON.stringify(await crypto.subtle.exportKey('jwk', par.privateKey)))).run();
    jwk = await abrir(env, 'passe_jwk', (await env.DB.prepare("SELECT valor FROM config WHERE chave = 'passe_jwk'").first()).valor);
  }
  const priv = JSON.parse(jwk);
  const { d, ...pub } = priv;
  chavesPasse = {
    privada: await crypto.subtle.importKey('jwk', priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']),
    publica: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }
  };
  return chavesPasse;
}
async function chavePublicaPasse(env) {
  return (await chavesDoPasse(env)).publica;
}
async function emitirPasse(env, u) {
  const { privada } = await chavesDoPasse(env);
  const exp = Math.floor(Date.now() / 1000) + PASSE_VALE;
  const corpo = b64u(new TextEncoder().encode(JSON.stringify({ u: u.id, exp })));
  const ass = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privada, new TextEncoder().encode(corpo));
  return json({ passe: corpo + '.' + b64u(ass), exp }, 200, { 'Cache-Control': 'no-store' });
}

// pedidos do próprio servidor do site ao servidor de dados (fechamento, abertura, Tesouro) levam um passe "site"
let passeSite = null;
async function urlDados(env, rota) {
  const base = 'https://shrill-meadow-89c1.danilo-nillo.workers.dev' + rota;
  try {
    if (!passeSite || passeSite.exp - Date.now() / 1000 < 120) passeSite = await (await emitirPasse(env, { id: 'site' })).json();
    return base + (rota.includes('?') ? '&' : '?') + 'mmp=' + encodeURIComponent(passeSite.passe);
  } catch (e) {
    return base;
  }
}

/* ---------------- sessões ---------------- */
function lerCookie(req) {
  const m = (req.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{64})'));
  return m ? m[1] : null;
}
async function usuarioDaSessao(req, env) {
  const tok = lerCookie(req);
  if (!tok) return null;
  const agora = Date.now();
  const c = cacheSessao.get(tok);
  if (c && c.ate > agora) return c.u;
  const h = await sha256hex(tok);
  await garantirAssinatura(env);
  // validade vencida corta o acesso na hora, mesmo antes do robô diário marcar a conta como expirada
  const u = await env.DB.prepare(
    `SELECT u.id, u.nome, u.email, u.admin, u.expira, u.plano FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token = ? AND s.expira > ? AND u.status = 'ativo' AND (u.admin = 1 OR u.expira IS NULL OR u.expira > ?)`).bind(h, agora, new Date(agora).toISOString()).first();
  if (u) {
    if (cacheSessao.size > 500) cacheSessao.clear();
    cacheSessao.set(tok, { u, ate: agora + 10000 }); // curto: bloqueio, saída e troca de senha valem em até 10 s em todas as instâncias
  }
  return u || null;
}
// plano grátis de 48 horas: só Mesa, Notícias e Educação; o Gemini fica para quem assina
// 25/12/2026: o Básico (R$ 9,90) tem o mesmo limite do teste antigo: Mesa, Notícias e Educação, sem a IA
const soGratis = (u) => !!u && !u.admin && PLANOS_LIMITADOS.includes(u.plano) && !!u.expira;
// sessões encerradas por login em outro aparelho: guardadas 30 dias para avisar quem caiu e contar as trocas no /admin
let derrubadasOk = false;
async function garantirDerrubadas(env) {
  if (derrubadasOk) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS sessoes_derrubadas (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, quando INTEGER NOT NULL)').run();
  derrubadasOk = true;
}
async function limitarAparelhos(env, uid) {
  await garantirDerrubadas(env);
  // a sessão mais antiga é a que vence primeiro (todas da conta duram o mesmo tanto)
  const velhas = (await env.DB.prepare('SELECT token FROM sessoes WHERE usuario_id = ? ORDER BY expira DESC LIMIT -1 OFFSET ?').bind(uid, LIMITE_APARELHOS).all()).results;
  if (!velhas.length) return 0;
  const agora = Date.now();
  await env.DB.batch([
    ...velhas.map((v) => env.DB.prepare('INSERT OR REPLACE INTO sessoes_derrubadas (token, usuario_id, quando) VALUES (?, ?, ?)').bind(v.token, uid, agora)),
    ...velhas.map((v) => env.DB.prepare('DELETE FROM sessoes WHERE token = ?').bind(v.token)),
    env.DB.prepare('DELETE FROM sessoes_derrubadas WHERE quando < ?').bind(agora - 30 * 864e5),
  ]);
  cacheSessao.clear();
  await registrar(env, uid, `Entrou em outro aparelho: ${velhas.length === 1 ? 'a sessão mais antiga foi encerrada' : velhas.length + ' sessões antigas foram encerradas'} (limite de ${LIMITE_APARELHOS} aparelhos)`);
  return velhas.length;
}
async function foiDerrubada(req, env) {
  const tok = lerCookie(req);
  if (!tok) return false;
  await garantirDerrubadas(env);
  return !!(await env.DB.prepare('SELECT 1 FROM sessoes_derrubadas WHERE token = ?').bind(await sha256hex(tok)).first());
}
function cookieSessao(tok, maxAge) {
  return `${COOKIE}=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

/* ---------------- dados do usuário guardados na conta (hoje só a watchlist) ---------------- */
// tabela dados_usuario(usuario_id, chave, valor, ts): o site manda a lista ao mudar e busca ao abrir,
// e fica com a versão mais nova (ts em milissegundos, do navegador que mudou por último)
const CHAVES_DADOS = {
  watchlist: v => Array.isArray(v) && v.length <= 30 && v.every(x => x && typeof x.s === 'string' && x.s.length <= 24 && (x.n == null || typeof x.n === 'string' && x.n.length <= 80)),
  watchlists: v => {
    if (!v || v.version !== 1 || !Array.isArray(v.lists) || !v.lists.length || v.lists.length > 10) return false;
    const ids = new Set(), names = new Set();
    return v.lists.every(l => {
      const name = typeof l?.name === 'string' ? l.name.trim().replace(/\s+/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() : '';
      if (!l || typeof l.id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(l.id) || ids.has(l.id) || !name || l.name.length > 30 || names.has(name) || !CHAVES_DADOS.watchlist(l.items) || l.items.some(x => !x.s.length) || new Set(l.items.map(x => x.s)).size !== l.items.length) return false;
      ids.add(l.id); names.add(name); return true;
    });
  },
  // janelas soltas da Mesa (site/mesa-janelas.js): posição e tamanho de cada bloco na grade de 12 colunas
  mesa: v => {
    if (!v || v.v !== 1 || !v.itens || typeof v.itens !== 'object' || Array.isArray(v.itens)) return false;
    const e = Object.entries(v.itens), n = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
    return e.length <= 30 && e.every(([id, p]) => /^[a-z0-9]{2,12}$/.test(id) && p && n(p.w, 2, 12) && n(p.x, 0, 12 - p.w) && n(p.y, 0, 2000) && n(p.h, 8, 240));
  },
  // organização da Mesa 1 (a de sempre), no mesmo formato da Mesa 2 (chave mesa)
  mesa1: v => CHAVES_DADOS.mesa(v),
  // Mesa 2 (13/11/2026): lista própria de cada aba do seletor de ativos (ordem, tirados e incluídos)
  mesa2sel: v => {
    if (!v || v.v !== 1 || !v.abas || typeof v.abas !== 'object' || Array.isArray(v.abas)) return false;
    const e = Object.entries(v.abas);
    return e.length <= 7 && e.every(([id, l]) => ['ind', 'com', 'jur', 'moe', 'cri', 'acoes', 'etfs'].includes(id) && Array.isArray(l) && l.length <= 60
      && new Set(l).size === l.length && l.every(s => typeof s === 'string' && /^[\w^.=\-]{1,24}$/.test(s)));
  },
  // progresso da aba Educação: lições feitas, respostas do quiz e a última aberta
  edu: v => {
    const id = k => /^[a-z0-9-]{1,40}$/.test(k), obj = o => o && typeof o === 'object' && !Array.isArray(o);
    if (!obj(v) || !obj(v.feitas) || !obj(v.quiz) || !(v.ultima == null || typeof v.ultima === 'string' && id(v.ultima))) return false;
    const f = Object.keys(v.feitas), q = Object.keys(v.quiz);
    return f.length <= 200 && q.length <= 200 && f.every(k => id(k) && v.feitas[k] === true)
      && q.every(k => id(k) && obj(v.quiz[k]) && Object.keys(v.quiz[k]).length <= 10
        && Object.entries(v.quiz[k]).every(([i, o]) => /^\d$/.test(i) && Number.isInteger(o) && o >= 0 && o < 10));
  },
  // notícias favoritas (17/11/2026, pedido do Dante): cópia da notícia marcada com ★, por 30 dias, até 200
  noticias_fav: v => {
    if (!v || v.v !== 1 || !Array.isArray(v.itens) || v.itens.length > NEWS_FAV_MAX) return false;
    const s = (x, m) => typeof x === 'string' && x.length <= m, op = (x, m) => x == null || s(x, m), num = x => Number.isFinite(x) && x > 0;
    const ids = new Set();
    return v.itens.every(x => {
      if (!x || !s(x.id, 40) || !/^[\w-]{1,40}$/.test(x.id) || ids.has(x.id) || !s(x.titulo, 400) || !x.titulo || !s(x.link, 1000)
        || !(x.link === '#' || /^https?:\/\//i.test(x.link)) || !s(x.fonte, 80) || !num(x.data) || !num(x.em)) return false;
      ids.add(x.id);
      return op(x.tituloOriginal, 400) && op(x.veiculo, 80) && op(x.trecho, 500) && op(x.trechoPt, 500) && op(x.nivel, 12)
        && (x.tags == null || Array.isArray(x.tags) && x.tags.length <= 8 && x.tags.every(t => s(t, 24)))
        && (x.impactScore == null || Number.isFinite(x.impactScore) && Math.abs(x.impactScore) <= 1000);
    });
  }
};
const NEWS_FAV_MAX = 200;
const NEWS_FAV_CAMPOS = ['id', 'titulo', 'tituloOriginal', 'fonte', 'veiculo', 'link', 'data', 'trecho', 'trechoPt', 'nivel', 'tags', 'impactScore', 'traduzido', 'fr', 'em'];
const limpaFav = x => Object.fromEntries(NEWS_FAV_CAMPOS.filter(k => x[k] != null && x[k] !== '' && x[k] !== false)
  .map(k => [k, k === 'traduzido' || k === 'fr' ? true : k === 'tags' ? x.tags.slice() : x[k]]));
async function apiDados(req, env, u) {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    const k = url.searchParams.get('k') || '';
    if (!CHAVES_DADOS[k]) return json({ erro: 'Chave desconhecida.' }, 400);
    const r = await env.DB.prepare('SELECT valor, ts FROM dados_usuario WHERE usuario_id = ? AND chave = ?').bind(u.id, k).first();
    return json(r ? { usuario: u.id, k, v: JSON.parse(r.valor), ts: r.ts } : { usuario: u.id, k, v: null, ts: 0 }, 200, { 'Cache-Control': 'no-store' });
  }
  if (req.method !== 'PUT') return json({ erro: 'Método não permitido.' }, 405);
  if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
  const txt = await req.text();
  // as favoritas guardam uma cópia de cada notícia (até 200): cabem até 300 KB; o resto continua com 64 KB
  if (txt.length > 300000) return json({ erro: 'Lista grande demais.' }, 413);
  let b;
  try { b = JSON.parse(txt); } catch (e) { return json({ erro: 'Dados inválidos.' }, 400); }
  if (b?.k !== 'noticias_fav' && txt.length > 64000) return json({ erro: 'Lista grande demais.' }, 413);
  // Uma aba antiga não pode gravar dados depois que outra conta entrou neste navegador.
  if (!b || b.usuario !== u.id) return json({ erro: 'A conta mudou. Reabra o painel antes de salvar.' }, 409);
  const ok = CHAVES_DADOS[b && b.k];
  const ts = Math.floor(Number(b && b.ts));
  if (!ok || !ok(b.v) || (!Number.isSafeInteger(ts) || ts <= 0)) return json({ erro: 'Dados inválidos.' }, 400);
  if (b.k === 'watchlist' && txt.length > 8000) return json({ erro: 'Lista grande demais.' }, 413);
  // Abas anteriores à migração não podem gravar na lista antiga e aparentar salvar.
  if (b.k === 'watchlist') {
    const migrated = await env.DB.prepare('SELECT ts FROM dados_usuario WHERE usuario_id = ? AND chave = ?').bind(u.id, 'watchlists').first();
    if (migrated) return json({ erro: 'Suas listas usam uma versão mais nova. Recarregue o painel.' }, 409);
  }
  const cleanItems = items => items.map(x => x.n ? { s: x.s, n: x.n } : { s: x.s });
  const v = b.k === 'mesa' || b.k === 'mesa1' ? { v: 1, itens: Object.fromEntries(Object.entries(b.v.itens).map(([id, p]) => [id, { x: p.x, y: p.y, w: p.w, h: p.h }])) }
    : b.k === 'edu' ? { feitas: b.v.feitas, quiz: b.v.quiz, ultima: b.v.ultima || null }
    : b.k === 'noticias_fav' ? { v: 1, itens: b.v.itens.map(limpaFav) }
    : b.k === 'mesa2sel' ? { v: 1, abas: Object.fromEntries(Object.entries(b.v.abas).map(([id, l]) => [id, l.slice()])) }
    : b.k === 'watchlists'
    ? { version: 1, lists: b.v.lists.map(l => ({ id: l.id, name: l.name.trim().replace(/\s+/g, ' '), items: cleanItems(l.items) })) }
    : cleanItems(b.v);
  if (b.k === 'watchlists' && b.migracao === true) {
    const result = await env.DB.prepare('INSERT OR IGNORE INTO dados_usuario (usuario_id, chave, valor, ts) VALUES (?, ?, ?, ?)')
      .bind(u.id, b.k, JSON.stringify(v), ts).run();
    if (result.meta?.changes === 0) return json({ erro: 'As listas já existem. Atualize a versão da conta.', codigo: 'listas-existem' }, 409);
    return json({ ok: true });
  }
  // só grava se for mais nova que a guardada (dois aparelhos mudando ao mesmo tempo)
  const res = await env.DB.prepare(`INSERT INTO dados_usuario (usuario_id, chave, valor, ts) VALUES (?, ?, ?, ?)
    ON CONFLICT(usuario_id, chave) DO UPDATE SET valor = excluded.valor, ts = excluded.ts WHERE excluded.ts > dados_usuario.ts`)
    .bind(u.id, b.k, JSON.stringify(v), ts).run();
  // nada gravado: a conta já tem uma versão mais nova (de outro aparelho); o site deve recarregar a da conta
  if (res.meta?.changes === 0) return json({ erro: b.k === 'edu' ? 'Seu progresso mudou em outro aparelho.' : b.k === 'mesa' || b.k === 'mesa1' ? 'Sua mesa mudou em outro aparelho.' : b.k === 'noticias_fav' ? 'Suas favoritas mudaram em outro aparelho.' : 'Suas listas mudaram em outro aparelho.', codigo: 'versao-mais-nova' }, 409);
  return json({ ok: true });
}

/* ---------------- cadastro, login, saída ---------------- */
async function apiAuth(req, env, acao, ctx) {
  if (acao === 'eu' && req.method === 'GET') {
    const u = await usuarioDaSessao(req, env);
    if (!u) return json({ logado: false }, 401);
    const out = { logado: true, nome: u.nome, email: u.email, admin: !!u.admin, expira: u.admin ? null : u.expira || null, gratis: soGratis(u), basico: !!u && u.plano === 'basico' };
    if (u.admin) out.pendentes = (await env.DB.prepare(`SELECT COUNT(*) n FROM usuarios WHERE status = 'pendente'`).first()).n;
    else {
      // cartão do plano no topo dos Ajustes (04/11/2026): nome do plano e se o cartão renova sozinho
      const pl = PLANOS[u.plano] || {};
      out.plano = pl.nome || null;
      out.planoDias = pl.horas ? pl.horas / 24 : pl.dias || (pl.meses ? Math.round(pl.meses * 30.4) : null);
      const st = await env.DB.prepare('SELECT stripe_assinatura a, stripe_cancela c FROM usuarios WHERE id = ?').bind(u.id).first();
      out.renova = !!(st && st.a && !st.c);
    }
    return json(out);
  }
  if (req.method !== 'POST') return json({ erro: 'Método não permitido.' }, 405);
  if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
  const ip = req.headers.get('CF-Connecting-IP') || 'local';

  if (acao === 'sair') {
    const tok = lerCookie(req);
    if (tok) { cacheSessao.delete(tok); await env.DB.prepare('DELETE FROM sessoes WHERE token = ?').bind(await sha256hex(tok)).run(); }
    return json({ ok: true }, 200, { 'Set-Cookie': cookieSessao('', 0) });
  }

  const b = await req.json().catch(() => ({}));
  const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  const senha = String(b.senha || '');

  if (acao === 'cadastrar') {
    if (!(await dentroDoLimite(env, 'cad:' + ip, 5, 3600))) return json({ erro: 'Muitos cadastros deste endereço. Tente mais tarde.' }, 429);
    // 16/11/2026: proteção contra robôs (Turnstile da Cloudflare), só depois que a chave secreta é colada em /admin
    const cfgTs = await config(env);
    if (cfgTs.ts_secret && cfgTs.ts_site) {
      const v = await conferirTurnstile(cfgTs.ts_secret, b['cf-turnstile-response'], ip);
      if (v === false) return json({ erro: 'Não conseguimos confirmar que é uma pessoa. Espere a verificação terminar e tente de novo.', turnstile: true }, 400);
    }
    const nome = String(b.nome || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (nome.length < 2) return json({ erro: 'Digite seu nome.' }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ erro: 'E-mail inválido.' }, 400);
    if (emailTemporario(email)) return json({ erro: 'E-mails temporários não são aceitos. Use seu e-mail pessoal ou do trabalho.' }, 400);
    if (senha.length < 8) return json({ erro: 'A senha precisa ter pelo menos 8 caracteres.' }, 400);
    if (senha.length > 200) return json({ erro: 'Senha longa demais.' }, 400);
    const celular = normalizarCelular(b.celular);
    if (celular === null) return json({ erro: 'Celular inválido. Digite com DDD, por exemplo (11) 91234-5678. Se for de fora do Brasil, comece com + e o código do país, por exemplo +1 407 738-6470.' }, 400);
    await garantirAssinatura(env);
    // cadastros que não confirmaram o e-mail em 7 dias são apagados
    await env.DB.prepare(`DELETE FROM usuarios WHERE status = 'confirmar' AND criado < ?`).bind(new Date(Date.now() - 7 * 864e5).toISOString()).run();
    // depois do cadastro a pessoa entra e escolhe um plano; desde 29/10/2026 quem nunca assinou pode começar com 48 horas grátis
    const MSG_FILA = 'Cadastro feito. Agora é só entrar com seu e-mail e senha para começar.';
    const MSG_CONF = 'Enviamos um link para ' + email + '. Confirme o e-mail e depois entre para começar. Não chegou? Veja o spam.';
    const existe = await env.DB.prepare('SELECT id, nome, status FROM usuarios WHERE email = ?').bind(email).first();
    if (existe && existe.status === 'confirmar') {
      // pediu de novo sem ter confirmado: manda outro link
      const r = await emailConfirmar(env, req, existe.id, existe.nome, email).catch(() => ({ ok: false }));
      if (r.ok) return json({ ok: true, confirmar: true, msg: MSG_CONF });
      await env.DB.prepare(`UPDATE usuarios SET status = 'pendente' WHERE id = ?`).bind(existe.id).run();
      return json({ ok: true, msg: MSG_FILA });
    }
    if (existe) return json({ erro: existe.status === 'pendente' ? 'Este e-mail já está cadastrado e aguarda liberação.' : 'Este e-mail já está cadastrado. Use Entrar.' }, 409);
    // com o e-mail ligado em /admin, o cadastro só vai para a fila depois que a pessoa confirma o e-mail
    const comEmail = !!(await config(env)).mail_key;
    const ins = await env.DB.prepare(`INSERT INTO usuarios (nome, email, senha, status, criado, celular) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(nome, email, await hashSenha(senha), comEmail ? 'confirmar' : 'pendente', new Date().toISOString(), celular || null).run();
    // de onde veio quem pediu acesso: a vitrine manda o Referer e o ?utm_source da primeira página da visita.
    // 15/11/2026: contado aqui, antes do e-mail de confirmação (antes ficava depois e, com o e-mail ligado, nunca era contado)
    contarOrigem(env, ctx, origemDe(b.ref, b.utm) || 'Páginas do site', 'cadastro');
    if (comEmail) {
      const r = await emailConfirmar(env, req, ins.meta.last_row_id, nome, email).catch(() => ({ ok: false }));
      if (r.ok) return json({ ok: true, confirmar: true, msg: MSG_CONF });
      // se o e-mail falhar, o pedido vai direto para a fila (como antes)
      await env.DB.batch([
        env.DB.prepare(`UPDATE usuarios SET status = 'pendente' WHERE id = ?`).bind(ins.meta.last_row_id),
        env.DB.prepare('DELETE FROM links_email WHERE usuario_id = ?').bind(ins.meta.last_row_id),
      ]);
    }
    ctx.waitUntil(avisar(env, 'Novo pedido de acesso', `${nome} pediu acesso ao Mercado Macro.\nA pessoa vai escolher um plano; o aviso do pagamento chega aqui.`).catch(() => {}));
    return json({ ok: true, msg: MSG_FILA });
  }

  if (acao === 'celular') {
    // a própria pessoa informa ou apaga o celular (opcional)
    const eu = (await usuarioDaSessao(req, env)) || (await contaDaSessao(req, env));
    if (!eu) return json({ erro: 'Faça login para continuar.' }, 401);
    await garantirAssinatura(env);
    if (b.ler) return json({ celular: (await env.DB.prepare('SELECT celular FROM usuarios WHERE id = ?').bind(eu.id).first()).celular || '' });
    const celular = normalizarCelular(b.celular);
    if (celular === null) return json({ erro: 'Celular inválido. Digite com DDD, por exemplo (11) 91234-5678. Se for de fora do Brasil, comece com + e o código do país.' }, 400);
    await env.DB.prepare('UPDATE usuarios SET celular = ? WHERE id = ?').bind(celular || null, eu.id).run();
    return json({ ok: true, celular });
  }

  if (acao === 'senha') {
    // a própria pessoa troca a senha (precisa estar logada e saber a senha atual)
    const eu = (await usuarioDaSessao(req, env)) || (await contaDaSessao(req, env));
    if (!eu) return json({ erro: 'Faça login para continuar.' }, 401);
    if (!(await dentroDoLimite(env, 'sen:' + eu.id, 10, 900))) return json({ erro: 'Muitas tentativas. Espere 15 minutos.' }, 429);
    const nova = String(b.nova || '');
    if (nova.length < 8) return json({ erro: 'A senha nova precisa ter pelo menos 8 caracteres.' }, 400);
    if (nova.length > 200) return json({ erro: 'Senha longa demais.' }, 400);
    const r = await env.DB.prepare('SELECT senha FROM usuarios WHERE id = ?').bind(eu.id).first();
    if (!r || !(await conferirSenha(String(b.atual || ''), r.senha))) return json({ erro: 'A senha atual não confere.' }, 400);
    const tok = lerCookie(req);
    await env.DB.batch([
      env.DB.prepare('UPDATE usuarios SET senha = ? WHERE id = ?').bind(await hashSenha(nova), eu.id),
      // encerra as outras sessões (outros aparelhos), mantém esta
      env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND token != ?').bind(eu.id, await sha256hex(tok)),
    ]);
    cacheSessao.clear();
    return json({ ok: true });
  }

  if (acao === 'aparelhos') {
    // aparelhos com a conta aberta: { ler: 1 } conta; { sair: 1 } encerra todos menos este
    const eu = (await usuarioDaSessao(req, env)) || (await contaDaSessao(req, env));
    if (!eu) return json({ erro: 'Faça login para continuar.' }, 401);
    const meu = await sha256hex(lerCookie(req));
    if (b.sair) {
      const r = await env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND token != ?').bind(eu.id, meu).run();
      cacheSessao.clear();
      if (r.meta.changes) await registrar(env, eu.id, `Saiu dos outros aparelhos (${r.meta.changes})`);
      return json({ ok: true, encerradas: r.meta.changes, outros: 0 });
    }
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM sessoes WHERE usuario_id = ? AND token != ? AND expira > ?').bind(eu.id, meu, Date.now()).first();
    return json({ ok: true, outros: n.n });
  }

  if (acao === 'excluir') {
    // a própria pessoa apaga a conta (precisa estar logada e confirmar a senha); vale também com o acesso vencido
    const eu = (await usuarioDaSessao(req, env)) || (await contaDaSessao(req, env));
    if (!eu) return json({ erro: 'Faça login para continuar.' }, 401);
    if (eu.admin) return json({ erro: 'A conta de administrador não pode ser excluída por aqui.' }, 400);
    if (!(await dentroDoLimite(env, 'sen:' + eu.id, 10, 900))) return json({ erro: 'Muitas tentativas. Espere 15 minutos.' }, 429);
    const r = await env.DB.prepare('SELECT senha FROM usuarios WHERE id = ?').bind(eu.id).first();
    if (!r || !(await conferirSenha(senha, r.senha))) return json({ erro: 'A senha não confere.' }, 400);
    await jadeSchema(env);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ?').bind(eu.id),
      env.DB.prepare('DELETE FROM tentativas WHERE chave = ?').bind('sen:' + eu.id),
      env.DB.prepare('DELETE FROM jade_whatsapp WHERE usuario_id = ?').bind(eu.id),
      env.DB.prepare('DELETE FROM dados_usuario WHERE usuario_id = ?').bind(eu.id),
      env.DB.prepare('DELETE FROM pagamentos WHERE usuario_id = ?').bind(eu.id),
      env.DB.prepare('DELETE FROM historico WHERE usuario_id = ?').bind(eu.id),
      env.DB.prepare('DELETE FROM usuarios WHERE id = ? AND admin = 0').bind(eu.id),
    ]);
    await env.DB.prepare('DELETE FROM uso_pessoa WHERE usuario_id = ?').bind(eu.id).run().catch(() => {});
    cacheSessao.clear();
    ctx.waitUntil(avisar(env, 'Conta excluída', `${eu.nome} excluiu a própria conta no Mercado Macro.`).catch(() => {}));
    return json({ ok: true }, 200, { 'Set-Cookie': cookieSessao('', 0) });
  }

  if (acao === 'esqueci') {
    if (!(await dentroDoLimite(env, 'esq:' + ip, 5, 3600))) return json({ erro: 'Muitos pedidos deste endereço. Tente mais tarde.' }, 429);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ erro: 'Digite seu e-mail.' }, 400);
    if (!(await config(env)).mail_key) return json({ erro: 'A troca de senha por e-mail ainda não está ligada. Escreva para contato@mercadomacro.com.br.' }, 400);
    // quem está com o acesso vencido ou aguardando também precisa entrar (para assinar)
    const u = await env.DB.prepare(`SELECT id, nome FROM usuarios WHERE email = ? AND status IN ('ativo', 'pendente', 'expirado')`).bind(email).first();
    // a resposta é a mesma exista ou não a conta, para ninguém descobrir quem tem cadastro
    if (u && (await dentroDoLimite(env, 'esqu:' + u.id, 3, 3600))) {
      const tok = await criarLink(env, u.id, 'senha', 1);
      ctx.waitUntil(enviarEmail(env, req, {
        para: email, nome: u.nome, assunto: 'Criar senha nova no Mercado Macro',
        paragrafos: ['Recebemos um pedido para criar uma senha nova na sua conta do Mercado Macro.'],
        botao: 'Criar senha nova', link: siteDe(req) + '/nova-senha?t=' + tok,
        nota: 'O link vale por 1 hora e só pode ser usado uma vez. Se não foi você, ignore este e-mail: sua senha continua a mesma.',
      }).catch(() => {}));
    }
    return json({ ok: true, msg: 'Se esse e-mail tiver cadastro, enviamos um link para criar uma senha nova. Ele vale por 1 hora. Não chegou? Veja o spam.' });
  }

  if (acao === 'nova-senha') {
    if (!(await dentroDoLimite(env, 'nsen:' + ip, 10, 900))) return json({ erro: 'Muitas tentativas. Espere 15 minutos.' }, 429);
    if (senha.length < 8) return json({ erro: 'A senha precisa ter pelo menos 8 caracteres.' }, 400);
    if (senha.length > 200) return json({ erro: 'Senha longa demais.' }, 400);
    const l = await lerLink(env, b.t, 'senha');
    if (!l || !['ativo', 'pendente', 'expirado'].includes(l.status)) return json({ erro: 'Este link não vale mais. Peça outro em Esqueci minha senha.' }, 400);
    await env.DB.batch([
      env.DB.prepare('UPDATE usuarios SET senha = ? WHERE id = ?').bind(await hashSenha(senha), l.id),
      env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ?').bind(l.id),
      env.DB.prepare(`DELETE FROM links_email WHERE usuario_id = ? AND tipo = 'senha'`).bind(l.id),
    ]);
    cacheSessao.clear();
    return json({ ok: true });
  }

  if (acao === 'entrar') {
    // só senhas erradas contam: 10 erros em 15 minutos bloqueiam este endereço; acertar zera a conta
    // também por conta: acertar a senha de OUTRA conta não zera os erros desta (senão dava para tentar sem parar)
    const chave = 'ent:' + ip, chaveU = 'entu:' + email;
    const agoraS = Math.floor(Date.now() / 1000);
    for (const [k, max] of [[chave, 10], [chaveU, 20]]) {
      const t = await env.DB.prepare('SELECT n, janela FROM tentativas WHERE chave = ?').bind(k).first();
      if (t && agoraS - t.janela <= 900 && t.n >= max) return json({ erro: 'Muitas senhas erradas seguidas. Espere 15 minutos.' }, 429);
    }
    const u = await env.DB.prepare('SELECT id, senha, status, admin FROM usuarios WHERE email = ?').bind(email).first();
    if (!u || !(await conferirSenha(senha, u.senha))) {
      await dentroDoLimite(env, chave, 10, 900);
      await dentroDoLimite(env, chaveU, 20, 900);
      return json({ erro: 'E-mail ou senha incorretos.' }, 401);
    }
    await env.DB.prepare('DELETE FROM tentativas WHERE chave IN (?, ?)').bind(chave, chaveU).run();
    // senha guardada com menos rodadas que ITER: refaz agora, com a senha certa em mãos
    if (Number(String(u.senha).split('$')[1]) < ITER) await env.DB.prepare('UPDATE usuarios SET senha = ? WHERE id = ?').bind(await hashSenha(senha), u.id).run();
    if (u.status === 'confirmar') return json({ erro: 'Falta confirmar seu e-mail: abra o link que enviamos quando você pediu acesso (veja também o spam). Para receber outro link, peça acesso de novo com o mesmo e-mail.' }, 403);
    // aguardando liberação ou com a validade vencida também entra, mas só vê a página de assinatura
    if (!['ativo', 'pendente', 'expirado'].includes(u.status)) return json({ erro: 'Seu acesso não está liberado.' }, 403);
    const tok = hex(crypto.getRandomValues(new Uint8Array(32)));
    const agora = Date.now(), dias = u.admin ? SESSAO_DIAS_ADMIN : SESSAO_DIAS;
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessoes WHERE expira < ?').bind(agora),
      env.DB.prepare('INSERT INTO sessoes (token, usuario_id, expira) VALUES (?, ?, ?)').bind(await sha256hex(tok), u.id, agora + dias * 864e5),
      env.DB.prepare('UPDATE usuarios SET ultimo_acesso = ? WHERE id = ?').bind(new Date().toISOString(), u.id),
    ]);
    if (!u.admin) await limitarAparelhos(env, u.id).catch(() => 0);
    return json({ ok: true }, 200, { 'Set-Cookie': cookieSessao(tok, dias * 86400) });
  }
  return json({ erro: 'Não encontrado.' }, 404);
}

/* ---------------- administração ---------------- */
async function apiAdmin(req, env, acao, eu) {
  if (acao === 'fechamento' && req.method === 'GET') {
    const [d, c] = await Promise.all([dadosFechamento(env), config(env)]);
    return json({ ...d, texto: textoFechamento(d), legenda: textoFechamento(d, true), textoCanal: textoCanalFechamento(d), modo: c.fech_modo === 'texto' ? 'texto' : 'imagem' }, 200, { 'Cache-Control': 'no-store' });
  }
  if (acao === 'abertura' && req.method === 'GET') {
    const d = await dadosAbertura(env);
    return json({ ...d, texto: textoAbertura(d), legenda: textoAbertura(d, true), textoCanal: textoCanalAbertura(d) }, 200, { 'Cache-Control': 'no-store' });
  }
  if (acao === 'resumo-semanal' && req.method === 'PUT') {
    if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
    const b = await req.json().catch(() => ({}));
    const txt = typeof b.txt === 'string' ? b.txt.replace(/\r\n/g, '\n').trim() : '';
    if (!txt) return json({ erro: 'O texto está vazio.' }, 400);
    if (txt.length > 60000) return json({ erro: 'Texto grande demais.' }, 413);
    const ts = Date.now();
    // histórico (29/11/2026): ao publicar uma semana nova, a anterior vai para resumo_semanal_hist (12 semanas no máximo).
    // Corrigir o texto da mesma semana (mesmo título) só troca o atual. Sem texto salvo no site, guarda o do arquivo que o site mostrava.
    // 29/11/2026: a mesma semana é reconhecida pelas datas do título ("Semana de 23 a 27 de novembro de 2026"), assim
    // trocar o resumo parcial pelo completo (título diferente) não manda o parcial para "Semanas anteriores"
    const tituloDe = (t) => { const l = (String(t).split('\n').find((x) => x.trim()) || '').replace(/\*/g, '').trim(); const m = l.match(/semana de .*?\d{4}/i); return (m ? m[0] : l).toLowerCase(); };
    const atualRow = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'resumo_semanal'").first().catch(() => null);
    let atual = null; try { atual = atualRow ? JSON.parse(atualRow.valor) : null; } catch (e) { atual = null; }
    if (!(atual && atual.txt) && typeof b.anterior === 'string' && b.anterior.trim() && b.anterior.length <= 60000) atual = { txt: b.anterior.replace(/\r\n/g, '\n').trim(), ts: Number(b.anteriorTs) > 0 && Number(b.anteriorTs) < ts ? Number(b.anteriorTs) : ts - 1 };
    const novo = { resumo_semanal: JSON.stringify({ txt, ts }) };
    if (atual && atual.txt && tituloDe(atual.txt) !== tituloDe(txt)) {
      const hr = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'resumo_semanal_hist'").first().catch(() => null);
      let hist = []; try { hist = hr ? JSON.parse(hr.valor) : []; } catch (e) { hist = []; }
      if (!Array.isArray(hist)) hist = [];
      hist = [{ txt: atual.txt, ts: atual.ts }, ...hist.filter((x) => x && tituloDe(x.txt) !== tituloDe(atual.txt) && tituloDe(x.txt) !== tituloDe(txt))].slice(0, 12);
      while (hist.length > 1 && JSON.stringify(hist).length > 600000) hist.pop();
      novo.resumo_semanal_hist = JSON.stringify(hist);
    }
    await salvarConfig(env, novo);
    return json({ ok: true, ts });
  }
  if (acao === 'fechamento-modo' && req.method === 'POST') {
    // como o robô das 18h manda o fechamento: 'imagem' (cartão com legenda) ou 'texto' (só a mensagem)
    if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
    const b = await req.json().catch(() => ({}));
    if (!['imagem', 'texto'].includes(b.modo)) return json({ erro: 'Modo inválido.' }, 400);
    await salvarConfig(env, { fech_modo: b.modo });
    return json({ ok: true, modo: b.modo });
  }
  if (acao === 'fechamento-texto' && req.method === 'POST') {
    if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
    const b = await req.json().catch(() => ({}));
    const t = String(b.texto || '').slice(0, 4000);
    if (!t) return json({ erro: 'Sem texto.' }, 400);
    const c = await config(env);
    const chat = b.destino === 'canal' ? c.tg_canal : c.tg_chat;
    if (!(c.tg_token && chat)) return json({ erro: b.destino === 'canal' ? 'Conecte o canal do Telegram primeiro (Ajustes, Avisos no Telegram).' : 'Conecte o Telegram primeiro.' }, 400);
    const r = await telegram(c.tg_token, 'sendMessage', { chat_id: chat, text: t, disable_web_page_preview: true, ...(b.html ? { parse_mode: 'HTML' } : {}) });
    return r.ok ? json({ ok: true }) : json({ erro: 'O Telegram não recebeu.' }, 502);
  }
  if (acao === 'fechamento-foto' && req.method === 'POST') {
    if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
    const fd = await req.formData().catch(() => null);
    const fotos = fd ? fd.getAll('foto') : [];
    if (!fotos.length || fotos.length > 4 || fotos.some((f) => !f || typeof f === 'string' || f.size > 5e6)) return json({ erro: 'Imagem inválida.' }, 400);
    const pngs = await Promise.all(fotos.map((f) => f.arrayBuffer()));
    const r = await telegramAlbum(env, pngs, fd.get('legenda'), fd.get('destino') === 'canal' ? 'canal' : '');
    return r.ok ? json({ ok: true }) : json({ erro: r.erro }, 502);
  }
  if (acao === 'comunicado') return apiComunicado(req, env, eu);
  // teste de tradução com a IA da Cloudflare (16/11/2026): 20 manchetes em inglês, dois modelos, nada é guardado
  if (acao === 'ia-uso' && req.method === 'GET') {
    const T = await import('./traducao-ia.js'); await T.tabelas(env);
    const uso = await T.usoHoje(env);
    const tot = await env.DB.prepare('SELECT COUNT(*) n FROM traducao_ia').first().catch(() => null);
    const sem = await env.DB.prepare("SELECT COALESCE(SUM(neuronios), 0) n, COALESCE(SUM(itens), 0) i FROM ia_uso WHERE dia >= date('now', '-6 day')").first().catch(() => null);
    return json({ ...uso, guardadas: tot ? tot.n : 0, semana: sem ? { neuronios: sem.n, itens: sem.i } : null, modelo: T.MODELOS[T.MODELO_PADRAO].id }, 200, { 'Cache-Control': 'no-store' });
  }
  // 29/11/2026: o Dante escolhe no admin o modelo da tradução, depois de comparar
  if (acao === 'ia-glossario') {
    const m = await import('./traducao-ia.js');
    if (req.method === 'POST') { const b = await req.json().catch(() => ({})); try { await m.salvarTermo(env, b.en, b.pt, !!b.apagar); } catch (e) { return json({ erro: e.message }, 400); } return json({ ok: true }); }
    if (req.method === 'GET') return json(await m.painelGlossario(env), 200, { 'Cache-Control': 'no-store' });
  }
  if (acao === 'ia-revisar' && req.method === 'POST') { const m = await import('./traducao-ia.js'); return json(await m.revisarTraducoes(env)); }
  if (acao === 'ia-modelo' && req.method === 'POST') {
    const { MODELOS } = await import('./traducao-ia.js');
    const b = await req.json().catch(() => ({}));
    if (!MODELOS[b.modelo] || b.modelo === 'm2m') return json({ erro: 'Modelo inválido' }, 400);
    await env.DB.prepare("INSERT INTO config (chave, valor) VALUES ('traducao_modelo', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(b.modelo).run();
    return json({ ok: true, modelo: b.modelo });
  }
  if (acao === 'ia-teste' && req.method === 'GET') { const { testeAdmin } = await import('./traducao-ia.js'); return json(await testeAdmin(env, FONTES_BR_IA), 200, { 'Cache-Control': 'no-store' }); }
  if (acao === 'ia-grupos' && req.method === 'GET') { const { testeGrupos } = await import('./grupos-ia.js'); const u = new URL(req.url); return json(await testeGrupos(env, Number(u.searchParams.get('limiar')) || undefined, Number(u.searchParams.get('horas')) || 12), 200, { 'Cache-Control': 'no-store' }); }
  if (acao === 'feeds-diag' && req.method === 'GET') { const { diagnosticoFeeds } = await import('./noticias.js'); return json({ colo: req.cf?.colo || '', feeds: await diagnosticoFeeds() }, 200, { 'Cache-Control': 'no-store' }); }
  if (acao === 'backup') { if (req.method === 'POST' && !mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403); const { apiBackupAdmin } = await import('./backup.js'); return apiBackupAdmin(req, env, json); }
  if (acao === 'campanha') { if (req.method === 'POST' && !mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403); const { apiCampanhaAdmin } = await import('./campanha.js'); return apiCampanhaAdmin(req, env, json); }
  if (acao === 'jornal') { if (req.method === 'POST' && !mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403); return apiAdminJornal(req, env, json); }
  if (acao === 'popup') { if (req.method === 'POST' && !mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403); return apiPopupAdmin(req, env, eu, json); }
  if (acao === 'boasvindas') return apiBoasVindas(req, env, eu);
  const ass = await apiAdminAssinatura(req, env, acao);
  if (ass) return ass;
  // registro do servidor de dados: pedidos que chegaram sem o passe de quem está logado (últimos 14 dias)
  if (acao === 'origens' && req.method === 'GET') {
    const desde = new Date(Date.now() - 3 * 3600000 - 29 * 864e5).toISOString().slice(0, 10);
    try {
      const r = await env.DB.prepare('SELECT dia, origem, tipo, n FROM origens WHERE dia >= ?').bind(desde).all();
      return json({ hoje: diaBrasilia(), linhas: r.results });
    } catch (e) {
      return json({ hoje: diaBrasilia(), linhas: [] }); // a tabela nasce na primeira visita contada
    }
  }
  if (acao === 'uso' && req.method === 'GET') {
    const desde = new Date(Date.now() - 3 * 3600000 - 29 * 864e5).toISOString().slice(0, 10);
    try {
      await garantirUso(env);
      const r = await env.DB.prepare('SELECT dia, aba, n, pessoas FROM uso_abas WHERE dia >= ?').bind(desde).all();
      // por assinante: hoje e ontem (a aba atual pode ter sido aberta antes da meia-noite)
      const ontem = new Date(Date.parse(diaBrasilia() + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
      await garantirAparelho(env);
      const pp = await env.DB.prepare('SELECT p.usuario_id id, u.nome, u.visto, u.aparelho, u.status, p.dia, p.aba, p.n, p.ultimo FROM uso_pessoa p JOIN usuarios u ON u.id = p.usuario_id WHERE p.dia >= ?').bind(ontem).all();
      return json({ hoje: diaBrasilia(), nomes: ABAS_USO, linhas: r.results, pessoas: pp.results });
    } catch (e) {
      return json({ hoje: diaBrasilia(), nomes: ABAS_USO, linhas: [], pessoas: [] });
    }
  }
  // perguntas feitas à Jade nos últimos 30 dias, sem nome nem conta (src/assistente.js, guardarPergunta)
  // quanto tempo cada fonte leva entre publicar e aparecer no site (últimos 7 dias, src/noticias-arquivo.js)
  if (acao === 'noticias-atraso' && req.method === 'GET') return json(await atrasoNoticias(env));
  // Ajustes (14/11/2026): situação de cada integração e das automações, sem devolver nenhuma chave
  if (acao === 'estado' && req.method === 'GET') {
    const c = await config(env);
    const dias = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 864e5) : null);
    const ult = (k) => (c[k] ? String(c[k]).replace(/^[a-z]+-/, '') : null);
    let vinculos = 0, radar7 = { inicio: 0, atendimento: 0 };
    try { vinculos = (await env.DB.prepare('SELECT COUNT(*) n FROM jade_whatsapp WHERE telefone_hash IS NOT NULL').first())?.n || 0; } catch (e) { /* tabela ainda não existe */ }
    try {
      const desde = new Date(Date.now() - 3 * 3600000 - 6 * 864e5).toISOString().slice(0, 10);
      for (const r of (await env.DB.prepare("SELECT evento, SUM(n) n FROM funil_whatsapp WHERE origem = 'radar' AND dia >= ? GROUP BY evento").bind(desde).all()).results || []) radar7[r.evento] = r.n;
    } catch (e) { /* tabela ainda não existe */ }
    return json({
      integracoes: {
        pix: { ligado: !!c.pix_chave },
        stripe: { ligado: !!c.stripe_key, webhook: !!c.stripe_whsec, desde: c.stripe_desde || null, dias: dias(c.stripe_desde), teste: /^sk_test_/.test(c.stripe_key || '') },
        email: { ligado: !!c.mail_key },
        telegram: { ligado: !!(c.tg_token && c.tg_chat), canal: c.tg_canal_nome || null },
        gemini: { ligado: !!c.gemini_key, desde: c.gemini_desde || null, modelo: c.gemini_modelo || null },
        capital: { ligado: !!(c.cap_key && c.cap_id && c.cap_pw), amb: c.cap_amb || 'demo' },
      },
      automacoes: {
        cf_abertura: c.cf_abertura === '1', cf_fechamento: c.cf_fechamento === '1', radar_wa: c.radar_wa !== 'nao',
        tg_canal_noticias: c.tg_canal_noticias !== 'nao', busca_ligada: c.busca_ligada === '1',
        canal: !!c.tg_canal, ult_abertura: ult('canal_ult_abertura'), ult_fechamento: ult('canal_ult_fechamento'),
      },
      whatsapp: { numero: '+55 11 97178-7986', link: 'https://wa.me/5511971787986?text=' + encodeURIComponent('Vim do Radar'), vinculos, radar7 },
    }, 200, { 'Cache-Control': 'no-store' });
  }
  // liga e desliga as automações (só estas chaves; nada de chave secreta por aqui)
  if (acao === 'automacao' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const MAPA = { cf_abertura: (v) => (v ? '1' : null), cf_fechamento: (v) => (v ? '1' : null), radar_wa: (v) => (v ? null : 'nao'), tg_canal_noticias: (v) => (v ? null : 'nao'), busca_ligada: (v) => (v ? '1' : null) };
    if (!MAPA[b.chave] || typeof b.ligar !== 'boolean') return json({ erro: 'Ajuste desconhecido.' }, 400);
    await salvarConfig(env, { [b.chave]: MAPA[b.chave](b.ligar) });
    return json({ ok: true });
  }
  // quem veio do canal Radar no WhatsApp, por semana (src/radar-whatsapp.js)
  if (acao === 'funil-whatsapp' && req.method === 'GET') return json(await funilRadar(env));
  // exemplo do post do Radar na conversa do administrador, sem postar em canal nenhum e sem marcar o dia
  if (acao === 'radar-teste' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const c = await config(env);
    const tipo = b.tipo === 'fechamento' ? 'fechamento' : 'abertura';
    let html;
    if (tipo === 'abertura') { const d = await dadosAbertura(env); html = textoCanalAbertura(d) || textoAbertura(d); }
    else { const d = await dadosFechamento(env); if (d.semDados) return json({ erro: 'Sem cotação do Ibovespa agora para montar o fechamento.' }, 503); html = textoCanalFechamento(d) || textoFechamento(d); }
    const ok = await rascunhoRadar(env, { tipo, html, config: c, telegram, teste: true });
    return ok ? json({ ok: true }) : json({ erro: 'Não foi possível mandar. Confira se o Telegram do administrador está conectado.' }, 502);
  }
  if (acao === 'jade-perguntas' && req.method === 'GET') {
    try {
      const r = await env.DB.prepare('SELECT quando, dia, tela, texto FROM jade_perguntas WHERE quando >= ? ORDER BY quando DESC LIMIT 1000').bind(Date.now() - 30 * 864e5).all();
      return json({ linhas: r.results });
    } catch (e) {
      return json({ linhas: [] }); // a tabela nasce na primeira pergunta
    }
  }
  if (acao === 'passe' && req.method === 'GET') {
    const desde = new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10);
    try {
      // pedidos de testes no próprio computador (127.0.0.1, localhost) não são acesso de fora: ficam só num total (16/11/2026)
      const LOCAL = "(quem LIKE '127.0.0.1%' OR quem LIKE 'localhost%' OR quem LIKE '[::1]%')";
      const r = await env.DB.prepare(`SELECT dia, rota, motivo, quem, n FROM passe_registro WHERE dia >= ? AND NOT ${LOCAL} ORDER BY dia DESC, n DESC LIMIT 500`).bind(desde).all();
      const loc = await env.DB.prepare(`SELECT COALESCE(SUM(n), 0) n FROM passe_registro WHERE dia >= ? AND ${LOCAL}`).bind(desde).first();
      return json({ linhas: r.results, locais: loc ? loc.n : 0 });
    } catch (e) {
      return json({ linhas: [] }); // a tabela nasce no primeiro pedido sem passe
    }
  }
  if (acao === 'erros-js' && req.method === 'GET') return json({ erros: await errosRecentes(env) });
  if (acao === 'usuarios' && req.method === 'GET') {
    await garantirAssinatura(env);
    await garantirDerrubadas(env);
    await garantirAparelho(env);
    const r = await env.DB.prepare(
      `SELECT u.id, u.nome, u.email, u.celular, u.status, u.admin, u.criado, u.decidido, u.ultimo_acesso, u.visto, u.aparelho, u.expira,
        COALESCE(u.plano, (SELECT p.plano FROM pagamentos p WHERE p.usuario_id = u.id AND p.status = 'aprovado' ORDER BY p.id DESC LIMIT 1)) plano,
        (SELECT COUNT(*) FROM sessoes_derrubadas d WHERE d.usuario_id = u.id AND d.quando > ?) trocas,
        (u.stripe_assinatura IS NOT NULL AND u.stripe_cancela IS NULL) renova,
        (SELECT p.forma FROM pagamentos p WHERE p.usuario_id = u.id AND p.ref LIKE 'stripe:in_%' ORDER BY p.id DESC LIMIT 1) forma_renova,
        (SELECT COUNT(*) FROM pagamentos p WHERE p.usuario_id = u.id AND p.status = 'aprovado' AND p.valor > 0) pagos
        FROM usuarios u ORDER BY u.criado DESC`).bind(Date.now() - 7 * 864e5).all();
    return json({ eu: eu.id, usuarios: r.results, alertaTrocas: ALERTA_TROCAS });
  }
  if (acao === 'decidir' && req.method === 'POST') {
    if (!mesmaOrigem(req)) return json({ erro: 'Origem não permitida.' }, 403);
    const b = await req.json().catch(() => ({}));
    const id = Number(b.id);
    if (!Number.isInteger(id) || id === eu.id) return json({ erro: 'Usuário inválido.' }, 400);
    if (b.acao === 'senha') {
      // senha provisória para quem esqueceu; o administrador repassa e a pessoa troca em Ajustes > Conta
      const senha = senhaProvisoria();
      const r = await env.DB.prepare('UPDATE usuarios SET senha = ? WHERE id = ? AND admin = 0').bind(await hashSenha(senha), id).run();
      if (!r.meta.changes) return json({ erro: 'Usuário inválido.' }, 400);
      await env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ?').bind(id).run();
      cacheSessao.clear();
      await garantirAssinatura(env);
      await registrar(env, id, 'Senha provisória criada pelo administrador');
      return json({ ok: true, senha });
    }
    const novo = { liberar: 'ativo', recusar: 'recusado', bloquear: 'bloqueado' }[b.acao];
    const agora = new Date().toISOString();
    if (b.acao === 'excluir') {
      await jadeSchema(env);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ?').bind(id),
        env.DB.prepare('DELETE FROM jade_whatsapp WHERE usuario_id = (SELECT id FROM usuarios WHERE id = ? AND admin = 0)').bind(id),
        env.DB.prepare('DELETE FROM dados_usuario WHERE usuario_id = (SELECT id FROM usuarios WHERE id = ? AND admin = 0)').bind(id),
        env.DB.prepare('DELETE FROM pagamentos WHERE usuario_id = (SELECT id FROM usuarios WHERE id = ? AND admin = 0)').bind(id),
        env.DB.prepare('DELETE FROM historico WHERE usuario_id = (SELECT id FROM usuarios WHERE id = ? AND admin = 0)').bind(id),
        env.DB.prepare('DELETE FROM usuarios WHERE id = ? AND admin = 0').bind(id),
      ]);
      await garantirLinks(env);
      await env.DB.prepare('DELETE FROM links_email WHERE usuario_id = ?').bind(id).run();
      // registros de envio (só o número da conta): as tabelas podem ainda não existir
      for (const t of ['comunicados_envios', 'boasvindas_envios', 'uso_pessoa']) await env.DB.prepare(`DELETE FROM ${t} WHERE usuario_id = ?`).bind(id).run().catch(() => {});
    } else if (novo) {
      await garantirAssinatura(env);
      const antes = await env.DB.prepare('SELECT nome, email, status, expira FROM usuarios WHERE id = ? AND admin = 0').bind(id).first();
      const q = [env.DB.prepare('UPDATE usuarios SET status = ?, decidido = ? WHERE id = ? AND admin = 0').bind(novo, agora, id)];
      // liberação grátis vale GRATIS_DIAS (1 dia desde 26/10/2026), se a conta não tiver uma validade ainda valendo
      let validade = antes && antes.expira > agora ? antes.expira : null;
      if (novo === 'ativo' && antes && antes.status !== 'ativo' && !validade) {
        validade = new Date(Date.now() + GRATIS_DIAS * 864e5).toISOString();
        q.push(env.DB.prepare(`UPDATE usuarios SET expira = ?, plano = 'cortesia' WHERE id = ? AND admin = 0`).bind(validade, id));
      }
      if (novo !== 'ativo') q.push(env.DB.prepare('DELETE FROM sessoes WHERE usuario_id = ?').bind(id));
      await env.DB.batch(q);
      cacheSessao.clear();
      await registrar(env, id, { ativo: 'Acesso liberado' + (validade ? ' até ' + new Date(validade).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : ''), recusado: 'Cadastro recusado', bloqueado: 'Acesso bloqueado' }[novo]);
      // ao liberar, avisa a pessoa por e-mail (se o envio estiver ligado em /admin)
      if (novo === 'ativo' && antes && antes.status !== 'ativo') {
        const r = await emailLiberado(env, req, antes.nome, antes.email, false, validade).catch(() => ({ ok: false }));
        return json({ ok: true, validade, email: r.ok ? 'enviado' : r.desligado ? 'desligado' : 'falhou' });
      }
    } else return json({ erro: 'Ação inválida.' }, 400);
    cacheSessao.clear();
    return json({ ok: true });
  }
  if (acao === 'avisos') {
    const c = await config(env);
    if (req.method === 'GET') {
      // robô salvo e ainda sem conversa: um código de 6 números que você manda ao robô para provar que a conversa é sua
      let codigo = null;
      if (c.tg_token && !c.tg_chat) {
        codigo = c.tg_codigo || String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
        if (!c.tg_codigo) await salvarConfig(env, { tg_codigo: codigo });
      }
      return json({ bot: c.tg_bot || null, conectado: !!(c.tg_token && c.tg_chat), codigo, canal: c.tg_canal_nome || null, canalNoticias: c.tg_canal_noticias !== 'nao' });
    }
    if (req.method !== 'POST' || !mesmaOrigem(req)) return json({ erro: 'Método não permitido.' }, 405);
    const b = await req.json().catch(() => ({}));
    if (b.acao === 'token') {
      const token = String(b.token || '').trim();
      if (!/^\d{5,15}:[\w-]{30,60}$/.test(token)) return json({ erro: 'Esse código não parece o token do BotFather. Copie a linha inteira, com os números, os dois-pontos e as letras.' }, 400);
      const me = await telegram(token, 'getMe', {});
      if (!me.ok) return json({ erro: 'O Telegram não aceitou esse token. Confira se copiou certo.' }, 400);
      // bot novo: a conversa e o canal do bot antigo deixam de valer (o canal precisa ser ligado de novo com o bot novo)
      await salvarConfig(env, { tg_token: token, tg_bot: me.result.username, tg_chat: null, tg_canal: null, tg_canal_nome: null, tg_codigo: null });
      return json({ ok: true, bot: me.result.username });
    }
    if (b.acao === 'conectar') {
      if (!c.tg_token) return json({ erro: 'Cole o token do robô primeiro.' }, 400);
      const up = await telegram(c.tg_token, 'getUpdates', { allowed_updates: ['message'] });
      // só vale a conversa que mandou o código desta página (outra pessoa que fale com o robô não é ligada)
      const msgs = (up.result || []).map((u) => u.message).filter((m) => m && m.chat && m.chat.type === 'private' && c.tg_codigo && String(m.text || '').includes(c.tg_codigo));
      if (!msgs.length) return json({ erro: 'Ainda não achei o código. No Telegram, abra @' + c.tg_bot + ', toque em Iniciar, mande o código ' + (c.tg_codigo || '') + ' e tente de novo.' }, 400);
      const chat = String(msgs[msgs.length - 1].chat.id);
      await salvarConfig(env, { tg_chat: chat, tg_codigo: null });
      await telegram(c.tg_token, 'sendMessage', { chat_id: chat, text: 'Pronto. Os avisos de cadastro novo do Mercado Macro vão chegar aqui.' });
      return json({ ok: true });
    }
    if (b.acao === 'desligar') { await salvarConfig(env, { tg_token: null, tg_bot: null, tg_chat: null, tg_canal: null, tg_canal_nome: null, tg_codigo: null }); return json({ ok: true }); }
    // canal público: o robô precisa ser administrador do canal; aceita @usuario ou o link t.me
    if (b.acao === 'canal') {
      if (!c.tg_token) return json({ erro: 'Conecte o Telegram primeiro.' }, 400);
      const m = String(b.canal || '').trim().match(/^(?:https?:\/\/)?(?:t\.me\/|@)?([A-Za-z][A-Za-z0-9_]{4,31})$/);
      if (!m) return json({ erro: 'Escreva o usuário do canal, por exemplo @mercadomacro ou t.me/mercadomacro.' }, 400);
      const ch = await telegram(c.tg_token, 'getChat', { chat_id: '@' + m[1] });
      if (!ch.ok || ch.result.type !== 'channel') return json({ erro: 'Não achei esse canal. Confira se ele é público e se o usuário está certo.' }, 400);
      const eu = await telegram(c.tg_token, 'getChatMember', { chat_id: ch.result.id, user_id: Number(String(c.tg_token).split(':')[0]) });
      if (!eu.ok || eu.result.status !== 'administrator' || eu.result.can_post_messages === false) return json({ erro: 'Achei o canal, mas o robô @' + c.tg_bot + ' ainda não é administrador com permissão de publicar. Adicione nas configurações do canal e tente de novo.' }, 400);
      await salvarConfig(env, { tg_canal: String(ch.result.id), tg_canal_nome: '@' + (ch.result.username || m[1]) });
      return json({ ok: true, canal: '@' + (ch.result.username || m[1]) });
    }
    if (b.acao === 'canal-sair') { await salvarConfig(env, { tg_canal: null, tg_canal_nome: null }); return json({ ok: true }); }
    if (b.acao === 'canal-noticias') { await salvarConfig(env, { tg_canal_noticias: b.ligar ? null : 'nao' }); return json({ ok: true }); }
    if (b.acao === 'teste') {
      if (!(c.tg_token && c.tg_chat)) return json({ erro: 'Conecte o Telegram primeiro.' }, 400);
      const ok = await avisar(env, 'Teste do Mercado Macro', 'Se chegou, os avisos de cadastro novo estão funcionando.').catch(() => false);
      if (!ok) return json({ erro: 'O Telegram não entregou o aviso. Tente conectar de novo.' }, 502);
      return json({ ok: true });
    }
    if (b.acao === 'resumo') {
      if (!(c.tg_token && c.tg_chat)) return json({ erro: 'Conecte o Telegram primeiro.' }, 400);
      const ok = await resumoSemanal(env).catch(() => false);
      if (!ok) return json({ erro: 'O Telegram não entregou o resumo. Tente de novo.' }, 502);
      return json({ ok: true });
    }
    return json({ erro: 'Ação inválida.' }, 400);
  }
  if (acao === 'email') {
    const c = await config(env);
    if (req.method === 'GET') {
      if (!c.mail_key) return json({ ligado: false });
      return json({ ligado: true, de: MAIL_DE, dominio: await dominioResend(c.mail_key) });
    }
    if (req.method !== 'POST' || !mesmaOrigem(req)) return json({ erro: 'Método não permitido.' }, 405);
    const b = await req.json().catch(() => ({}));
    if (b.acao === 'chave') {
      const chave = String(b.chave || '').trim();
      if (!/^re_[\w-]{10,80}$/.test(chave)) return json({ erro: 'Essa chave não parece do Resend. Ela começa com re_ e tem letras e números.' }, 400);
      const dom = await dominioResend(chave);
      if (dom === 'chave_invalida') return json({ erro: 'O Resend não aceitou essa chave. Confira se copiou inteira.' }, 400);
      await salvarConfig(env, { mail_key: chave });
      return json({ ok: true, dominio: dom });
    }
    if (b.acao === 'desligar') { await salvarConfig(env, { mail_key: null }); return json({ ok: true }); }
    if (b.acao === 'teste-assinatura') {
      if (!c.mail_key) return json({ erro: 'Cole a chave do Resend primeiro.' }, 400);
      const r = await emailsDeTeste(env, req, eu);
      return r.enviados === 3 ? json({ ok: true, para: eu.email }) : json({ erro: 'Foram enviados ' + r.enviados + ' de 3. O Resend respondeu: ' + (r.erro || 'erro desconhecido') + '.' }, 502);
    }
    if (b.acao === 'teste') {
      if (!c.mail_key) return json({ erro: 'Cole a chave do Resend primeiro.' }, 400);
      const r = await emailLiberado(env, req, eu.nome, eu.email, true).catch((e) => ({ ok: false, erro: String(e) }));
      return r.ok ? json({ ok: true, para: eu.email }) : json({ erro: 'O Resend não enviou: ' + (r.erro || 'erro desconhecido') + '.' }, 502);
    }
    return json({ erro: 'Ação inválida.' }, 400);
  }
  if (acao === 'assistente') return await apiAdminAssistente(req, env);
  if (acao === 'stripe') return await apiAdminStripe(req, env);
  if (acao === 'turnstile') {
    const c = await config(env);
    if (req.method === 'GET') return json(c.ts_secret && c.ts_site ? { ligado: true, site: c.ts_site } : { ligado: false });
    if (req.method !== 'POST' || !mesmaOrigem(req)) return json({ erro: 'Método não permitido.' }, 405);
    const b = await req.json().catch(() => ({}));
    if (b.acao === 'chave') {
      const site = String(b.site || '').trim(), secreta = String(b.secreta || '').trim();
      if (!/^[0-3]x[\w-]{10,100}$/.test(site)) return json({ erro: 'Cole a chave do site como aparece na Cloudflare (começa com 0x).' }, 400);
      if (!/^[0-3]x[\w-]{10,200}$/.test(secreta)) return json({ erro: 'Cole a chave secreta como aparece na Cloudflare (começa com 0x).' }, 400);
      if (site === secreta) return json({ erro: 'As duas chaves são diferentes: a do site e a secreta.' }, 400);
      // confere a chave secreta: com um código de teste qualquer, a Cloudflare responde "código inválido" (chave certa) ou "chave inválida"
      const t = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: secreta, response: 'teste' }) }).then((r) => r.json()).catch(() => null);
      if (!t) return json({ erro: 'Não foi possível falar com a Cloudflare agora. Tente de novo.' }, 502);
      if ((t['error-codes'] || []).includes('invalid-input-secret')) return json({ erro: 'A Cloudflare não aceitou a chave secreta.' }, 400);
      await salvarConfig(env, { ts_site: site, ts_secret: secreta });
      return json({ ok: true });
    }
    if (b.acao === 'desligar') { await salvarConfig(env, { ts_site: null, ts_secret: null }); return json({ ok: true }); }
    return json({ erro: 'Ação inválida.' }, 400);
  }
  if (acao === 'capital') {
    const c = await config(env);
    if (req.method === 'GET') return json(c.cap_key ? { ligado: true, login: mascarar(c.cap_id), ambiente: c.cap_amb || 'demo' } : { ligado: false });
    if (req.method !== 'POST' || !mesmaOrigem(req)) return json({ erro: 'Método não permitido.' }, 405);
    const b = await req.json().catch(() => ({}));
    if (b.acao === 'chave') {
      const cfg = { cap_key: String(b.chave || '').trim(), cap_id: String(b.login || '').trim(), cap_pw: String(b.senha || ''), cap_amb: b.ambiente === 'real' ? 'real' : 'demo' };
      if (!/^[\w-]{8,100}$/.test(cfg.cap_key)) return json({ erro: 'Cole a chave da API como aparece na Capital.com.' }, 400);
      if (!cfg.cap_id || cfg.cap_id.length > 120 || !cfg.cap_pw || cfg.cap_pw.length > 200) return json({ erro: 'Preencha o login e a senha da API.' }, 400);
      const ses = await sessaoCapital(cfg);
      if (!ses.ok) return json({ erro: 'A Capital.com não aceitou: ' + ses.erro }, 400);
      await salvarConfig(env, cfg);
      await reiniciarCapital(env);
      return json({ ok: true });
    }
    if (b.acao === 'desligar') { await salvarConfig(env, { cap_key: null, cap_id: null, cap_pw: null, cap_amb: null }); await reiniciarCapital(env); return json({ ok: true }); }
    if (b.acao === 'testar') {
      if (!c.cap_key) return json({ erro: 'Salve a chave primeiro.' }, 400);
      const ses = await sessaoCapital(c);
      if (!ses.ok) return json({ erro: 'A Capital.com não aceitou: ' + ses.erro }, 502);
      const achados = [];
      for (const termo of BUSCA_CAPITAL) {
        const r = await fetch(ses.base + '/api/v1/markets?searchTerm=' + encodeURIComponent(termo), { headers: ses.h }).catch(() => null);
        const j = r && r.ok ? await r.json().catch(() => ({})) : {};
        achados.push({ termo, itens: (j.markets || []).slice(0, 4).map((m) => ({ epic: m.epic, nome: m.instrumentName, tipo: m.instrumentType, situacao: m.marketStatus, compra: m.bid, venda: m.offer })) });
        await new Promise((ok) => setTimeout(ok, 150)); // limite da Capital: 10 pedidos por segundo
      }
      return json({ ok: true, ambiente: c.cap_amb || 'demo', achados });
    }
    return json({ erro: 'Ação inválida.' }, 400);
  }
  return json({ erro: 'Não encontrado.' }, 404);
}

/* ---------------- Capital.com (teste de cotações) ----------------
   Chave, login e senha da API ficam só no banco D1, colados em /admin, e nunca vão para o navegador:
   com eles dá para operar a conta. Por isso o recomendado é usar a conta demo. */
const BUSCA_CAPITAL = ['USD/BRL', 'EUR/BRL', 'Brazil', 'US500', 'US 30', 'US Tech 100', 'Germany 40', 'UK 100', 'France 40', 'EU Stocks 50', 'Japan 225', 'Hong Kong 50', 'Australia 200', 'Brent', 'Crude', 'Natural Gas', 'Gold', 'Silver', 'Copper', 'Iron', 'Soybean', 'Coffee', 'VIX', 'SPY', 'QQQ', 'EWZ', 'GLD'];
const mascarar = (x) => { const t = String(x || ''); const [a, d] = t.split('@'); return d ? a.slice(0, 2) + '***@' + d : t.slice(0, 2) + '***'; };
async function sessaoCapital(c) {
  const base = c.cap_amb === 'real' ? 'https://api-capital.backend-capital.com' : 'https://demo-api-capital.backend-capital.com';
  const r = await fetch(base + '/api/v1/session', {
    method: 'POST', headers: { 'X-CAP-API-KEY': c.cap_key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: c.cap_id, password: c.cap_pw, encryptedPassword: false }),
  }).catch(() => null);
  if (!r) return { ok: false, erro: 'sem resposta do servidor deles.' };
  if (!r.ok) { const j = await r.json().catch(() => ({})); return { ok: false, erro: (j.errorCode || 'HTTP ' + r.status) + '.' }; }
  const cst = r.headers.get('CST'), sec = r.headers.get('X-SECURITY-TOKEN');
  if (!cst || !sec) return { ok: false, erro: 'sessão sem os códigos de acesso.' };
  return { ok: true, base, h: { CST: cst, 'X-SECURITY-TOKEN': sec } };
}

/* ---------------- e-mail de acesso liberado (Resend) ----------------
   O administrador cria uma conta no resend.com, verifica o domínio mercadomacro.com.br lá e cola a chave em /admin.
   A chave fica só no banco D1 (nunca no código público) e não volta para o navegador. */
const MAIL_DE = 'Mercado Macro <acesso@mercadomacro.com.br>';
const MAIL_RESPONDER = 'contato@mercadomacro.com.br';
// situação do domínio no Resend: verified, pending, not_started, failed, ausente, desconhecido (chave só de envio) ou chave_invalida
async function dominioResend(chave) {
  const r = await fetch('https://api.resend.com/domains', { headers: { Authorization: 'Bearer ' + chave } }).catch(() => null);
  if (!r) return 'desconhecido';
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && /restricted/i.test(JSON.stringify(j))) return 'desconhecido';
  if (r.status === 401 || r.status === 403) return /restricted/i.test(JSON.stringify(j)) ? 'desconhecido' : 'chave_invalida';
  if (!r.ok) return 'desconhecido';
  const d = (j.data || []).find((x) => x.name === 'mercadomacro.com.br');
  return d ? d.status : 'ausente';
}
const siteDe = (req) => (new URL(req.url).origin.includes('mercadomacro.com.br') ? 'https://mercadomacro.com.br' : new URL(req.url).origin);
const escH = (x) => String(x).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// monta e manda um e-mail simples: saudação, parágrafos, um botão e uma nota
async function enviarEmail(env, req, { para, nome, assunto, paragrafos, botao, link, nota, canal }) {
  const c = await config(env);
  if (!c.mail_key) return { ok: false, desligado: true };
  const site = siteDe(req);
  const primeiro = String(nome || '').trim().split(/\s+/)[0] || 'olá';
  // convite para o canal do Telegram (passa por /telegram para contar o clique)
  const tg = canal && c.tg_canal ? site + '/telegram?de=email' : null;
  const TG = 'Abertura às 8h00, fechamento às 18h e as notícias que mexem com o mercado, de graça no nosso canal do Telegram';
  const texto = `Olá, ${primeiro}.\n\n${paragrafos.join('\n\n')}\n\n${botao}: ${link}\n\n${nota ? nota + '\n\n' : ''}${tg ? TG + ': ' + tg + '\n\n' : ''}Mercado Macro`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f2937;max-width:520px">
<p>Olá, ${escH(primeiro)}.</p>
${paragrafos.map((x) => `<p>${escH(x)}</p>`).join('\n')}
<p style="margin:22px 0"><a href="${escH(link)}" style="background:#f5b83d;color:#111;text-decoration:none;font-weight:700;padding:11px 20px;border-radius:8px;display:inline-block">${escH(botao)}</a></p>
${nota ? `<p style="color:#6b7280;font-size:13px">${escH(nota)}</p>` : ''}
${tg ? `<p style="font-size:14px;border-top:1px solid #e5e7eb;padding-top:14px">${escH(TG)}: <a href="${escH(tg)}" style="color:#1d4ed8;font-weight:700">entrar no canal</a></p>` : ''}
<p style="color:#6b7280;font-size:13px">Mercado Macro · <a href="${site}" style="color:#6b7280">mercadomacro.com.br</a></p></div>`;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + c.mail_key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: MAIL_DE, to: [para], reply_to: MAIL_RESPONDER, subject: assunto, text: texto, html }),
  });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { ok: true } : { ok: false, erro: j.message || ('HTTP ' + r.status) };
}
// fila de e-mails avulsos (30/11/2026): avisos pontuais a uma pessoa, como conta suspensa. Cada item:
// { para, nome, assunto, paragrafos: [], botao, link, nota, uid }. O resultado fica em config fila_emails_res e na linha do tempo
async function enviarFilaEmails(env) {
  const r = await env.DB.prepare("SELECT valor FROM config WHERE chave = 'fila_emails'").first().catch(() => null);
  let fila = [];
  try { fila = JSON.parse(r?.valor || '[]'); } catch (e) { fila = []; }
  if (!Array.isArray(fila) || !fila.length) return;
  await env.DB.prepare("DELETE FROM config WHERE chave = 'fila_emails'").run();
  const req = new Request('https://mercadomacro.com.br/'), res = [];
  for (const m of fila.slice(0, 20)) {
    if (!m || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(m.para || '') || !Array.isArray(m.paragrafos)) { res.push({ para: m && m.para, ok: false, erro: 'item inválido' }); continue; }
    const e = await enviarEmail(env, req, { para: m.para, nome: m.nome, assunto: String(m.assunto || 'Mercado Macro').slice(0, 120), paragrafos: m.paragrafos.map(String),
      botao: m.botao || 'Abrir o Mercado Macro', link: m.link || 'https://mercadomacro.com.br', nota: m.nota || '' }).catch((x) => ({ ok: false, erro: x.message }));
    res.push({ para: m.para, ...e });
    if (m.uid && e.ok) await env.DB.prepare('INSERT INTO historico (usuario_id, quando, texto) VALUES (?, ?, ?)').bind(m.uid, new Date().toISOString(), ('E-mail enviado: ' + (m.assunto || '')).slice(0, 300)).run().catch(() => {});
  }
  await env.DB.prepare("INSERT INTO config (chave, valor) VALUES ('fila_emails_res', ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor").bind(JSON.stringify({ ts: new Date().toISOString(), res })).run();
}
function emailLiberado(env, req, nome, email, teste = false, validade = null) {
  const ate = validade ? ' Ele vale até ' + new Date(validade).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + '; depois, é só escolher um plano em ' + siteDe(req) + '/assinar para continuar.' : '';
  return enviarEmail(env, req, {
    para: email, nome, assunto: (teste ? '[Teste] ' : '') + 'Seu acesso ao Mercado Macro foi liberado',
    paragrafos: ['Seu acesso ao Mercado Macro foi liberado. Já dá para entrar com o e-mail e a senha que você cadastrou.' + ate],
    botao: 'Entrar no Mercado Macro', link: siteDe(req) + '/entrar', canal: true,
    nota: 'Se esquecer a senha, use "Esqueci minha senha" na tela de entrar.',
  });
}

/* ---------------- links por e-mail (confirmar cadastro e criar senha nova) ----------------
   O link leva um código aleatório; no banco fica só o hash dele, com o tipo, a pessoa e a validade. Vale uma vez. */
let tabelaLinks = false;
async function garantirLinks(env) {
  if (tabelaLinks) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS links_email (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, tipo TEXT NOT NULL, expira INTEGER NOT NULL)').run();
  tabelaLinks = true;
}
async function criarLink(env, usuarioId, tipo, horas) {
  await garantirLinks(env);
  const tok = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM links_email WHERE expira < ? OR (usuario_id = ? AND tipo = ?)').bind(Date.now(), usuarioId, tipo),
    env.DB.prepare('INSERT INTO links_email (token, usuario_id, tipo, expira) VALUES (?, ?, ?, ?)').bind(await sha256hex(tok), usuarioId, tipo, Date.now() + horas * 3600e3),
  ]);
  return tok;
}
async function lerLink(env, tok, tipo) {
  if (!/^[a-f0-9]{64}$/.test(String(tok || ''))) return null;
  await garantirLinks(env);
  return env.DB.prepare(`SELECT l.token, u.id, u.nome, u.email, u.status FROM links_email l JOIN usuarios u ON u.id = l.usuario_id
    WHERE l.token = ? AND l.tipo = ? AND l.expira > ?`).bind(await sha256hex(tok), tipo, Date.now()).first();
}
async function emailConfirmar(env, req, id, nome, email) {
  const tok = await criarLink(env, id, 'confirmar', 72);
  return enviarEmail(env, req, {
    para: email, nome, assunto: 'Confirme seu e-mail no Mercado Macro',
    paragrafos: ['Recebemos seu pedido de acesso ao Mercado Macro. Para continuar, confirme que este e-mail é seu.', 'Depois de confirmar, é só entrar e escolher seu plano.'],
    botao: 'Confirmar meu e-mail', link: siteDe(req) + '/confirmar?t=' + tok,
    nota: 'O link vale por 3 dias. Se você não pediu acesso, ignore este e-mail.', canal: true,
  });
}
// página simples (mesmo visual de Minha conta) para os links do e-mail
// scripts das páginas (ver JS_TEMA): [conteúdo, quem pode baixar]
const SCRIPTS_PAGINA = () => ({
  tema: [JS_TEMA, 'todos'], esqueci: [JS_ESQUECI, 'todos'], 'nova-senha': [JS_NOVA_SENHA, 'todos'],
  conta: [JS_CONTA, 'conta'], assinar: [SCRIPT_ASSINAR, 'conta'], admin: [JS_ADMIN, 'admin'], hoje: [JS_HOJE, 'todos'], semana: [JS_SEMANA, 'todos'],
});
// testes: os scripts das páginas precisam ser JavaScript válido (um \n errado num texto quebra o /admin inteiro)
export const scriptsDasPaginas = () => Object.fromEntries(Object.entries(SCRIPTS_PAGINA()).map(([k, v]) => [k, v[0]]));
const versoesJs = new Map();
function versaoJs(js) {
  let v = versoesJs.get(js);
  if (!v) { let h = 2166136261; for (let i = 0; i < js.length; i++) { h ^= js.charCodeAt(i); h = Math.imul(h, 16777619); } v = (h >>> 0).toString(36); versoesJs.set(js, v); }
  return v;
}
async function scriptDaPagina(req, env, nome) {
  const item = Object.hasOwn(SCRIPTS_PAGINA(), nome) ? SCRIPTS_PAGINA()[nome] : null;
  if (!item) return new Response('', { status: 404 });
  const [js, quem] = item;
  if (quem !== 'todos') {
    const u = await usuarioDaSessao(req, env);
    const ok = quem === 'admin' ? !!(u && u.admin) : !!(u || (await contaDaSessao(req, env)));
    if (!ok) return new Response('', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response(js, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': (quem === 'todos' ? 'public' : 'private') + ', max-age=86400' } });
}
function paginaLink(titulo, corpo, script = '') {
  return html(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escH(titulo)} | Mercado Macro</title>
<meta name="robots" content="noindex">
<link rel="icon" type="image/png" href="/icone-mercado-macro.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${BASE_CSS}
main{max-width:420px;margin:0 auto;padding:28px 16px 48px}
header{display:flex;align-items:center;gap:12px;margin-bottom:18px}
header h1{font-size:19px;margin:0;flex:1}
a.vol{color:var(--accent-text);font-size:13px}
.caixa,form{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:18px}
.caixa p{margin:0 0 10px;color:var(--text-2);font-size:14px;line-height:1.5}.caixa p:last-child{margin:0}
label{display:block;font-size:13px;color:var(--text-2);margin:12px 0 5px}label:first-child{margin-top:0}
input{width:100%;background:var(--surface-2);border:1px solid var(--line-2);border-radius:8px;color:var(--text);padding:10px 12px;min-height:42px}
input:focus{outline:2px solid var(--accent);outline-offset:1px}
button,.bt{display:block;text-align:center;text-decoration:none;margin-top:16px;width:100%;background:var(--accent);color:var(--on-accent);border:0;border-radius:8px;padding:11px;font-weight:700;cursor:pointer;min-height:44px;font:inherit;font-weight:700}
button:disabled{opacity:.6;cursor:default}
.nota{color:var(--text-3);font-size:12.5px;margin:12px 0 0}
.msg{font-size:13px;margin:12px 0 0;min-height:1.2em}.msg.erro{color:var(--neg)}.msg.ok{color:var(--pos)}
</style></head><body><main>
<header><h1>${escH(titulo)}</h1><a class="vol" href="/entrar">Ir para Entrar</a></header>
${corpo}
</main>${script ? '<script src="/js/pg/' + script + '.js?v=' + versaoJs(SCRIPTS_PAGINA()[script][0]) + '"></script>' : ''}</body></html>`);
}
async function paginaConfirmar(req, env, ctx) {
  const t = new URL(req.url).searchParams.get('t');
  const l = await lerLink(env, t, 'confirmar');
  if (!l) return paginaLink('Link vencido', '<div class="caixa"><p>Este link não vale mais. Ele pode ter vencido ou já ter sido usado.</p><p>Se você já confirmou, é só entrar e escolher seu plano. Se não, peça acesso de novo com o mesmo e-mail para receber outro link.</p><a class="bt" href="/entrar?volta=%2Fassinar">Entrar e escolher meu plano</a></div>');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM links_email WHERE token = ?').bind(l.token),
    env.DB.prepare(`UPDATE usuarios SET status = 'pendente' WHERE id = ? AND status = 'confirmar'`).bind(l.id),
  ]);
  if (l.status === 'confirmar') ctx.waitUntil(avisar(env, 'Novo pedido de acesso', `${l.nome} pediu acesso ao Mercado Macro (e-mail confirmado).\nA pessoa vai escolher um plano; o aviso do pagamento chega aqui.`).catch(() => {}));
  return paginaLink('E-mail confirmado', '<div class="caixa"><p>Pronto, seu e-mail foi confirmado.</p><p>Agora é só entrar com seu e-mail e senha e escolher seu plano.</p>'
    + '<p>Por trás do Mercado Macro tem gente de verdade, atualizando o painel todo dia. É a assinatura que mantém o painel no ar e traz as novidades.</p>'
    + '<a class="bt" href="/entrar?volta=%2Fassinar">Escolher meu plano</a></div>');
}
const JS_ESQUECI = `(function(){var f=document.getElementById('f'),m=document.getElementById('msg');
f.addEventListener('submit',function(e){e.preventDefault();var b=f.querySelector('button');b.disabled=true;m.className='msg';m.textContent='';
fetch('/api/auth/esqueci',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:document.getElementById('em').value})})
.then(function(r){return r.json().then(function(j){if(!r.ok)throw j;return j;});})
.then(function(j){m.className='msg ok';m.textContent=j.msg;})
.catch(function(j){m.className='msg erro';m.textContent=(j&&j.erro)||'Não foi possível. Tente de novo.';})
.then(function(){b.disabled=false;});});})();`;
function paginaEsqueci() {
  return paginaLink('Esqueci minha senha', `<form id="f" novalidate>
  <label for="em">Seu e-mail</label><input id="em" type="email" autocomplete="email" required>
  <button type="submit">Enviar link para criar senha nova</button>
  <p class="msg" id="msg" role="status" aria-live="polite"></p>
</form>`, 'esqueci');
}
const JS_NOVA_SENHA = `(function(){var f=document.getElementById('f'),m=document.getElementById('msg'),t=new URLSearchParams(location.search).get('t');
function diz(ok,x){m.className='msg '+(ok?'ok':'erro');m.textContent=x;}
f.addEventListener('submit',function(e){e.preventDefault();var n=f.nova.value;
if(n.length<8)return diz(false,'A senha precisa ter pelo menos 8 caracteres.');
if(n!==f.nova2.value)return diz(false,'As duas senhas não são iguais.');
var b=f.querySelector('button');b.disabled=true;diz(true,'');
fetch('/api/auth/nova-senha',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({t:t,senha:n})})
.then(function(r){return r.json().then(function(j){if(!r.ok)throw j;});})
.then(function(){document.querySelector('main').innerHTML='<header><h1>Senha criada</h1></header><div class="caixa"><p>Sua senha nova está valendo.</p><a class="bt" href="/entrar">Entrar no Mercado Macro</a></div>';})
.catch(function(j){diz(false,(j&&j.erro)||'Não foi possível. Tente de novo.');b.disabled=false;});});})();`;
async function paginaNovaSenha(req, env) {
  const l = await lerLink(env, new URL(req.url).searchParams.get('t'), 'senha');
  if (!l) return paginaLink('Link vencido', '<div class="caixa"><p>Este link não vale mais. Ele vence em 1 hora e só pode ser usado uma vez.</p><a class="bt" href="/esqueci">Pedir outro link</a></div>');
  return paginaLink('Criar senha nova', `<form id="f" novalidate>
  <p class="nota" style="margin:0 0 4px">Conta: ${escH(l.email)}</p>
  <label for="nova">Senha nova (mínimo 8 caracteres)</label><input id="nova" type="password" autocomplete="new-password" required minlength="8">
  <label for="nova2">Repita a senha nova</label><input id="nova2" type="password" autocomplete="new-password" required minlength="8">
  <button type="submit">Salvar senha nova</button>
  <p class="msg" id="msg" role="status" aria-live="polite"></p>
  <p class="nota">Ao salvar, os aparelhos onde você estava conectado saem da conta.</p>
</form>`, 'nova-senha');
}

/* ---------------- avisos pelo Telegram ----------------
   O administrador cria um robô no @BotFather e cola o token em /admin. O token fica só no banco D1
   (nunca no código público) e não volta para o navegador. */
async function config(env) {
  const r = await env.DB.prepare('SELECT chave, valor FROM config').all();
  return Object.fromEntries(await Promise.all(r.results.map(async (x) => [x.chave, await abrir(env, x.chave, x.valor)])));
}
// chaves e senhas saem cifradas pelo cofre (src/cofre.js); o resto vai como está
async function salvarConfig(env, o) {
  const itens = await Promise.all(Object.entries(o).map(async ([k, v]) => [k, await fechar(env, k, v)]));
  await env.DB.batch(itens.map(([k, v]) => v == null
    ? env.DB.prepare('DELETE FROM config WHERE chave = ?').bind(k)
    : env.DB.prepare('INSERT OR REPLACE INTO config (chave, valor) VALUES (?, ?)').bind(k, v)));
}
async function telegram(token, metodo, corpo) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${metodo}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  return r.json().catch(() => ({ ok: false }));
}
/* ---------------- divulgação do canal público do Telegram (26/10/2026) ----------------
   Todo link do site para o canal passa por /telegram?de=<lugar>: conta o clique (tabela origens, tipo 'canal')
   e manda para um link de convite só daquele lugar, criado pelo robô do canal (createChatInviteLink).
   No Telegram (canal > Links de convite) aparece quantas pessoas entraram por cada link.
   Sem permissão para criar convites, vai para o endereço público do canal. Sem canal ligado, volta para o site. */
const LUGARES_CANAL = { cadastro: 'Tela de cadastro', email: 'E-mails do site', rodape: 'Rodapé das páginas públicas', terminal: 'Rodapé do terminal' };
let conviteFalhou = 0;
async function conviteDoCanal(env, lugar) {
  const c = await config(env);
  if (!(c.tg_token && c.tg_canal)) return null;
  const publico = c.tg_canal_nome ? 'https://t.me/' + c.tg_canal_nome.replace(/^@/, '') : null;
  const k = 'tg_conv_' + lugar, [canal, link] = String(c[k] || '').split('|');
  if (canal === c.tg_canal && link) return link;
  if (Date.now() - conviteFalhou < 3600000) return publico;
  const r = await telegram(c.tg_token, 'createChatInviteLink', { chat_id: c.tg_canal, name: ('Site: ' + LUGARES_CANAL[lugar]).slice(0, 32) }).catch(() => ({}));
  if (!(r.ok && r.result && r.result.invite_link)) { conviteFalhou = Date.now(); return publico; }
  await salvarConfig(env, { [k]: c.tg_canal + '|' + r.result.invite_link });
  return r.result.invite_link;
}
// canal "Radar Mercado Macro" no WhatsApp (14/11/2026): /radar conta o clique (por lugar) e leva ao canal
const RADAR_CANAL = 'https://whatsapp.com/channel/0029Vb9buP2CRs1jw66ZrH41';
function irParaRadar(req, env, ctx, url) {
  const lugar = LUGARES_CANAL[url.searchParams.get('de')] ? url.searchParams.get('de') : 'rodape';
  if (!ROBO.test(req.headers.get('User-Agent') || '')) contarOrigem(env, ctx, 'WhatsApp · ' + LUGARES_CANAL[lugar], 'canal');
  return new Response(null, { status: 302, headers: { Location: RADAR_CANAL, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}
async function irParaCanal(req, env, ctx, url) {
  const lugar = LUGARES_CANAL[url.searchParams.get('de')] ? url.searchParams.get('de') : 'rodape';
  const link = await conviteDoCanal(env, lugar).catch(() => null);
  if (!link) return redirect('/');
  if (!ROBO.test(req.headers.get('User-Agent') || '')) contarOrigem(env, ctx, LUGARES_CANAL[lugar], 'canal');
  return new Response(null, { status: 302, headers: { Location: link, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}
// tela "cadastro enviado": os planos (os mesmos preços de /assinar) e se o canal está ligado (o convite só aparece com canal)
async function previaCanal(env) {
  const c = await config(env);
  const planos = Object.entries(PLANOS).filter(([, p]) => !p.oculto && !p.soCartao).map(([id, p]) => ({ id, nome: p.nome, periodo: p.periodo, valor: p.valor, meses: p.meses || 0, desc: p.desc || '' }));
  return json({ canal: !!(c.tg_token && c.tg_canal), planos }, 200, { 'Cache-Control': 'public, max-age=600' });
}
/* ---------- avisos de falha ao administrador (12/11/2026) ----------
   Abertura e fechamento que falham no site avisam na hora (a reserva do GitHub chega a atrasar horas).
   Em dia útil, às 8h30 e às 18h30, confere se a postagem do dia está no canal; todo dia às 19h30, lista os robôs
   do GitHub que falharam nas últimas 24 horas (fora os testes de alterações, que não rodam no site). */
async function conferirPostagem(env, tipo) {
  const c = await config(env);
  if (!c.tg_canal) return false; // canal desligado: nada a conferir
  const dia = diaBrasilia();
  if (c['canal_ult_' + tipo] === tipo + '-' + dia) return false;
  const [md, mh, mt] = String(c.fech_motivo || '').split('|');
  const motivo = tipo === 'fechamento' && md === dia && mt ? `\nMotivo registrado às ${mh}: ${mt}.` : '';
  return avisar(env, (tipo === 'abertura' ? 'A abertura' : 'O fechamento') + ' de hoje não saiu no canal',
    `Até agora a postagem de ${dia.split('-').reverse().join('/')} não chegou ao canal do Telegram.${motivo} A reserva do GitHub pode postar mais tarde, com atraso; se preferir, mande pelo /admin.`);
}
export function resumoFalhas(runs) {
  const por = new Map();
  for (const x of runs || []) {
    if (!x || x.conclusion !== 'failure' || x.event === 'pull_request') continue;
    const l = por.get(x.name) || []; l.push(x); por.set(x.name, l);
  }
  const hora = (iso) => new Date(new Date(iso) - 3 * 3600000).toISOString().slice(11, 16).replace(':', 'h');
  return [...por].map(([n, xs]) => `• ${n}: ${xs.length} falha${xs.length > 1 ? 's' : ''} (a última às ${hora(xs[0].created_at)})`);
}
async function conferirRobos(env) {
  if (!env.GH_TOKEN) return false;
  const desde = new Date(Date.now() - 864e5).toISOString().slice(0, 19) + 'Z';
  const r = await fetch(`https://api.github.com/repos/${GH_REPO}/actions/runs?per_page=100&branch=main&status=failure&created=${encodeURIComponent('>=' + desde)}`, {
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'mercadomacro-station', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!r.ok) { console.error('conferir robôs:', r.status); return false; }
  const linhas = resumoFalhas((await r.json()).workflow_runs);
  if (!linhas.length) return false;
  return avisar(env, 'Robôs com falha nas últimas 24 horas', linhas.join('\n') + `\n\nDetalhes: https://github.com/${GH_REPO}/actions`);
}
async function avisar(env, titulo, texto) {
  const c = await config(env);
  if (!(c.tg_token && c.tg_chat)) return false;
  const r = await telegram(c.tg_token, 'sendMessage', { chat_id: c.tg_chat, text: titulo + '\n\n' + texto });
  return !!r.ok;
}

/* ---------------- aviso do vigia (GitHub Actions) ----------------
   Os robôs vigia.yml e resumo.yml mandam o texto com um token OIDC do GitHub. O token é assinado pelo GitHub
   e só vale para este repositório, ramo main e esses arquivos, então não há senha guardada em lugar nenhum. */
const GH_ISS = 'https://token.actions.githubusercontent.com';
const GH_AUD = 'mercadomacro-vigia';
const GH_REPO = 'MercadoMacro/mercadomacro.github.io';
const ROBOS_AVISO = ['vigia.yml', 'resumo.yml', 'abertura.yml']; // robôs que podem mandar mensagem no Telegram
// robôs do GitHub que buscam dados no servidor de dados: trocam o token OIDC do GitHub (audience mercadomacro-passe)
// por um passe "robo:<arquivo>" em /api/robo/passe. Nenhuma chave guardada: o GitHub assina o token.
const GH_AUD_PASSE = 'mercadomacro-passe';
const ROBOS_PASSE = ['vigia.yml', 'historico.yml', 'vitrine.yml', 'semanal.yml'];
async function passeDoRobo(req, env) {
  if (req.method !== 'POST') return json({ erro: 'Método não permitido.' }, 405);
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const quem = await tokenDoGitHub(tok, GH_AUD_PASSE, ROBOS_PASSE).catch(() => null);
  if (!quem) return json({ erro: 'Não autorizado.' }, 401);
  const arq = (String(quem.workflow_ref || '').match(/workflows\/([\w.-]+)\.yml@/) || [])[1] || 'robo';
  return emitirPasse(env, { id: 'robo:' + arq });
}
let jwksCache = null; // { chaves, ate }
const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function tokenDoGitHub(tok, aud = GH_AUD, robos = ROBOS_AVISO) {
  const [h, p, sig] = String(tok).split('.');
  if (!h || !p || !sig) return null;
  const cab = JSON.parse(new TextDecoder().decode(b64url(h)));
  const dados = JSON.parse(new TextDecoder().decode(b64url(p)));
  if (cab.alg !== 'RS256') return null;
  if (!jwksCache || jwksCache.ate < Date.now()) {
    const r = await fetch(GH_ISS + '/.well-known/jwks');
    jwksCache = { chaves: (await r.json()).keys || [], ate: Date.now() + 3600e3 };
  }
  const jwk = jwksCache.chaves.find((k) => k.kid === cab.kid);
  // chave desconhecida: busca de novo no máximo uma vez por minuto (um token falso não força downloads seguidos)
  if (!jwk) { if (jwksCache.ate - 3600e3 < Date.now() - 60e3) jwksCache.ate = 0; return null; }
  const chave = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', chave, b64url(sig), new TextEncoder().encode(h + '.' + p));
  const agora = Date.now() / 1000;
  if (!ok || dados.iss !== GH_ISS || dados.aud !== aud || dados.repository !== GH_REPO || dados.ref !== 'refs/heads/main'
    || !robos.some((w) => String(dados.workflow_ref || '').startsWith(GH_REPO + '/.github/workflows/' + w + '@')) || !(dados.exp > agora) || (dados.nbf && dados.nbf > agora + 60)) return null;
  return dados;
}
async function avisoDoVigia(req, env) {
  if (req.method !== 'POST') return json({ erro: 'Método não permitido.' }, 405);
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const quem = await tokenDoGitHub(tok).catch(() => null);
  if (!quem) return json({ erro: 'Não autorizado.' }, 401);
  const b = await req.json().catch(() => ({}));
  // o canal público só recebe o fechamento e a abertura (nunca os alertas do vigia)
  const canal = b.canal === true && !String(quem.workflow_ref || '').includes('/vigia.yml@');
  const cfg = await config(env);
  if (canal && !cfg.tg_canal) return json({ ok: true, pulado: 'sem canal' });
  // chave do dia (ex.: fechamento-2026-10-22): o canal recebe cada postagem uma vez só, mesmo que o robô rode de novo
  const chave = canal && /^[a-z]{3,20}-\d{4}-\d{2}-\d{2}$/.test(String(b.chave || '')) ? String(b.chave) : null;
  const ck = chave ? 'canal_ult_' + chave.split('-')[0] : null;
  if (ck && cfg[ck] === chave) return json({ ok: true, pulado: 'já postado' });
  // 02/12/2026: o GitHub rodou um agendamento atrasado do resumo às 13h31 e o fechamento do dia foi para o canal
  // no meio do pregão. O fechamento de hoje só entra no canal das 17h50 em diante (horário de Brasília).
  if (chave && foraDaHoraDoFechamento(chave)) return json({ ok: true, pulado: 'antes das 17h50' });
  // 10/12/2026: o GitHub rodou à 0h21 um agendamento atrasado da abertura do dia anterior; ela entrou no canal de
  // madrugada e travou a das 8h (que achou que já tinha saído). A abertura só entra no canal das 7h30 às 10h30.
  if (chave && foraDaHoraDaAbertura(chave)) return json({ ok: true, pulado: 'fora da janela da abertura (7h30 às 10h30)' });
  const feito = async (r) => { if (ck && r.ok) await salvarConfig(env, { [ck]: chave }); return r; };
  const fotos = b.fotos || (b.foto ? [b.foto] : null);
  if (fotos) {
    // cartões em PNG (base64) com a legenda
    let pngs;
    try { pngs = fotos.slice(0, 4).map((f) => Uint8Array.from(atob(String(f)), (ch) => ch.charCodeAt(0))); } catch (e) { return json({ erro: 'Imagem inválida.' }, 400); }
    if (pngs.some((p) => p.length > 5e6)) return json({ erro: 'Imagem grande demais.' }, 413);
    const r = await feito(await telegramAlbum(env, pngs, b.texto, canal ? 'canal' : ''));
    return r.ok ? json({ ok: true }) : json({ erro: r.erro }, 502);
  }
  const texto = String(b.texto || '').slice(0, 4000);
  if (!texto) return json({ erro: 'Sem texto.' }, 400);
  const c = cfg;
  const chat = canal ? c.tg_canal : c.tg_chat;
  if (!(c.tg_token && chat)) return json({ erro: 'Telegram não conectado.' }, 409);
  const r = await feito(await telegram(c.tg_token, 'sendMessage', { chat_id: chat, text: texto, disable_web_page_preview: true, ...(b.html ? { parse_mode: 'HTML' } : {}) }));
  return r.ok ? json({ ok: true }) : json({ erro: 'Telegram recusou.' }, 502);
}

// Robôs de dados disparados pelo relógio do site, na hora marcada (horário UTC, dias da semana em UTC como no cron).
// Antes ficavam no agendador do GitHub, que atrasava de 2 a 8 horas (11/11/2026: Fed das 11h10 rodou às 18h39).
// Cada robô guarda no próprio arquivo só uma passagem de reserva por dia, para o caso de o disparo falhar.
const ROBOS_HORA = [
  ['balancos-br.yml', '1-5', ['10:00', '23:30']], ['balancos-br.yml', '6', ['12:00']],
  ['bce.yml', '1-5', ['10:30', '16:30']],
  ['bea.yml', '1-5', ['14:00', '21:00']],
  ['comex.yml', '1-5', ['13:15', '21:15']],
  ['copom.yml', '1-5', ['13:45', '16:45', '19:45', '22:45']], ['copom.yml', '2-6', ['01:45']],
  ['curva.yml', '1-5', ['23:30']], ['curva.yml', '2-6', ['01:45']],
  ['fed.yml', '1-5', ['11:15', '16:15', '21:30']], ['fed.yml', '2-6', ['01:30']],
  ['fluxo.yml', '1-5', ['08:30', '10:30', '11:00', '12:30', '14:30', '17:15', '19:15', '21:30', '23:30']],
  ['historico.yml', '1-5', ['22:30']],
  // relatório semanal (/semana): sexta depois do histórico; sábado de manhã como reserva
  ['semanal.yml', '5', ['23:15']], ['semanal.yml', '6', ['12:15']],
  ['leiloes.yml', '1-5', ['11:15', '17:30', '18:30']],
  ['posicoes.yml', '5', ['21:00']], ['posicoes.yml', '1-6', ['12:00']],
  ['proventos.yml', '1-5', ['10:00', '22:00']],
];
export function robosDaHora(quando) {
  const hm = String(quando.getUTCHours()).padStart(2, '0') + ':' + String(quando.getUTCMinutes()).padStart(2, '0'), d = quando.getUTCDay();
  const noDia = (dias) => { const [a, b] = dias.split('-').map(Number); return b === undefined ? d === a : d >= a && d <= b; };
  return [...new Set(ROBOS_HORA.filter(([, dias, horas]) => noDia(dias) && horas.includes(hm)).map(([arq]) => arq))];
}

// precisa do segredo GH_TOKEN no worker (token do GitHub só com Actions: leitura e escrita neste repositório).
// Sem ele, fica valendo só o agendador do próprio GitHub.
export function foraDaHoraDoFechamento(chave, agora = Date.now()) {
  const m = /^fechamento-(\d{4}-\d{2}-\d{2})$/.exec(String(chave || '')); if (!m) return false;
  const br = new Date(agora - 3 * 3600000);
  return m[1] === br.toISOString().slice(0, 10) && br.getUTCHours() * 60 + br.getUTCMinutes() < 17 * 60 + 50;
}
export function foraDaHoraDaAbertura(chave, agora = Date.now()) {
  if (!/^abertura-\d{4}-\d{2}-\d{2}$/.test(String(chave || ''))) return false;
  const br = new Date(agora - 3 * 3600000), min = br.getUTCHours() * 60 + br.getUTCMinutes();
  return min < 7 * 60 + 30 || min > 10 * 60 + 30;
}
async function dispararFechamento(env) { return dispararRobo(env, 'resumo.yml', { site: true }); }
async function dispararRobo(env, arquivo, inputs) {
  if (!env.GH_TOKEN) return;
  try {
    const r = await fetch(`https://api.github.com/repos/${GH_REPO}/actions/workflows/${arquivo}/dispatches`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.GH_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'mercadomacro-station', 'X-GitHub-Api-Version': '2022-11-28' },
      body: JSON.stringify({ ref: 'main', inputs }),
    });
    if (r.status !== 204) console.error('disparo de ' + arquivo + ':', r.status, await r.text());
  } catch (e) { console.error('disparo de ' + arquivo + ':', e.message); }
}
/* ---------- abertura e fechamento feitos dentro da Cloudflare (sem fila do GitHub) ----------
   Ligados por chave em config: cf_abertura = '1' e cf_fechamento = '1'. Desligados, tudo segue pelo GitHub.
   Se o envio pelo site falhar ou passar de 60 s, dispara o robô do GitHub como reserva e registra o erro (Workers Logs).
   Sem duplicar: o fechamento grava fech_ult (data) depois do envio ao administrador, e o robô resumo.yml
   pula quando /api/robo/fechamento responde jaEnviado; no canal valem as chaves do dia (canal_ult_abertura,
   canal_ult_fechamento), as mesmas que /api/vigia confere para o GitHub. */
function comLimite(p, ms, nome) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(nome + ': passou de ' + ms / 1000 + ' s')), ms); })]).finally(() => clearTimeout(t));
}
async function aberturaNoSite(env) {
  const c = await config(env);
  if (c.cf_abertura !== '1') return dispararRobo(env, 'abertura.yml', { site: true });
  try { await comLimite(enviarAberturaNoSite(env, c), 60000, 'abertura'); }
  catch (e) {
    console.error('abertura pelo site falhou, vai pela reserva do GitHub:', e.message);
    await dispararRobo(env, 'abertura.yml', { site: true });
    await avisar(env, 'Abertura: o site não conseguiu postar', `Erro: ${e.message}.\nO robô do GitHub foi acionado como reserva, mas ele costuma atrasar. Às 8h30 eu confiro se saiu no canal.`).catch(() => {});
  }
}
async function enviarAberturaNoSite(env, c) {
  if (!(c.tg_token && c.tg_canal)) { console.log('abertura: canal público não está ligado em /admin'); return; }
  const d = await dadosAbertura(env);
  if (feriadoB3(d.data)) { console.log('abertura: feriado na B3'); return; }
  const chave = 'abertura-' + d.data;
  if (c.canal_ult_abertura === chave) { console.log('abertura: já postada hoje'); return; }
  const tc = textoCanalAbertura(d);
  const r = await telegram(c.tg_token, 'sendMessage', { chat_id: c.tg_canal, text: String(tc || textoAbertura(d)).slice(0, 4000), disable_web_page_preview: true, ...(tc ? { parse_mode: 'HTML' } : {}) });
  if (!r.ok) throw new Error('Telegram recusou a abertura: ' + (r.description || 'sem detalhe'));
  await salvarConfig(env, { canal_ult_abertura: chave });
  console.log('abertura postada pelo site:', chave);
  // o mesmo texto, no formato do WhatsApp, para o administrador colar no canal Radar (src/radar-whatsapp.js)
  try { const k = await rascunhoRadar(env, { tipo: 'abertura', html: tc || textoAbertura(d), config: c, telegram }); if (k) await salvarConfig(env, { radar_ult_abertura: k }); }
  catch (e) { console.error('rascunho do Radar (abertura):', e.message); }
}
async function dadosDoCartao(env, c) {
  const d = await dadosFechamento(env);
  return { ...d, texto: textoFechamento(d), legenda: textoFechamento(d, true), textoCanal: textoCanalFechamento(d), modo: c.fech_modo === 'texto' ? 'texto' : 'imagem' };
}
async function fechamentoNoSite(env, ultima = false) {
  const c = await config(env);
  if (c.cf_fechamento !== '1') return ultima ? null : dispararFechamento(env);
  try { await comLimite(enviarFechamentoNoSite(env, c), 60000, 'fechamento'); }
  catch (e) {
    await motivoFechamento(env, 'erro: ' + e.message);
    // 14/12/2026: a das 18h que falha só registra; a das 18h15 tenta de novo e, se falhar, chama a reserva e avisa
    if (!ultima) { console.error('fechamento das 18h falhou, tenta de novo às 18h15:', e.message); return; }
    console.error('fechamento pelo site falhou, vai pela reserva do GitHub:', e.message);
    await dispararFechamento(env);
    await avisar(env, 'Fechamento: o site não conseguiu enviar', `Erro: ${e.message}.\nO robô do GitHub foi acionado como reserva (tenta de novo às 18h40, 19h30 e 20h30). Às 18h30 eu confiro se saiu no canal.`).catch(() => {});
  }
}
// 14/12/2026: guarda por que o fechamento do dia não saiu (aparece no aviso das 18h30)
async function motivoFechamento(env, txt) {
  try { await salvarConfig(env, { fech_motivo: diaBrasilia() + '|' + new Date(Date.now() - 3 * 3600000).toISOString().slice(11, 16) + '|' + String(txt).slice(0, 200) }); } catch (e) { /* só registro */ }
}
async function enviarFechamentoNoSite(env, c) {
  const dados = await dadosDoCartao(env, c);
  // sem cotação do Ibovespa não dá para saber se houve pregão: o GitHub tenta de novo nas repescagens
  if (dados.semDados) throw new Error('sem cotação do Ibovespa agora');
  if (!dados.pregao) { console.log('fechamento: sem pregão hoje (' + dados.data + ')'); await motivoFechamento(env, 'o site entendeu que não houve pregão em ' + dados.data); return; }
  if (c.fech_ult === dados.data) { console.log('fechamento: já mandado hoje'); return; }
  if (!(c.tg_token && c.tg_chat)) throw new Error('Telegram do administrador não conectado');
  let r;
  if (dados.modo === 'texto') r = await telegram(c.tg_token, 'sendMessage', { chat_id: c.tg_chat, text: dados.texto, disable_web_page_preview: true });
  else {
    // foto falhou: não manda só texto, deixa a reserva do GitHub tentar a foto
    const t0 = Date.now();
    const png = await fotografarFechamento(env, dados);
    console.log('foto do fechamento:', Math.round(png.length / 1024), 'KB em', Date.now() - t0, 'ms');
    r = await telegramFoto(env, png, dados.legenda, '');
  }
  if (!r.ok) throw new Error('Telegram recusou o fechamento: ' + (r.erro || r.description || 'sem detalhe'));
  await salvarConfig(env, { fech_ult: dados.data });
  console.log('fechamento mandado pelo site:', dados.data);
  // canal público: só texto, uma vez por dia; falha aqui não chama a reserva (o administrador já recebeu)
  const chave = 'fechamento-' + dados.data;
  if (c.tg_canal && c.canal_ult_fechamento !== chave) {
    try {
      const rc = await telegram(c.tg_token, 'sendMessage', { chat_id: c.tg_canal, text: String(dados.textoCanal || dados.texto).slice(0, 4000), disable_web_page_preview: true, ...(dados.textoCanal ? { parse_mode: 'HTML' } : {}) });
      if (rc.ok) await salvarConfig(env, { canal_ult_fechamento: chave });
      else console.error('fechamento no canal recusado:', rc.description || 'sem detalhe');
    } catch (e) { console.error('fechamento no canal falhou:', e.message); }
  }
  // o mesmo texto, no formato do WhatsApp, para o administrador colar no canal Radar (src/radar-whatsapp.js)
  try { const k = await rascunhoRadar(env, { tipo: 'fechamento', html: dados.textoCanal || dados.texto, config: c, telegram }); if (k) await salvarConfig(env, { radar_ult_fechamento: k }); }
  catch (e) { console.error('rascunho do Radar (fechamento):', e.message); }
}
// só para teste (robô teste-foto-cloudflare.yml): devolve a foto do cartão tirada pelo navegador da Cloudflare, sem mandar nada
async function roboFechamentoFoto(req, env) {
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  // só o robô de teste pode pedir a foto; ele não está em ROBOS_AVISO, então não consegue mandar nada no Telegram
  if (!(await tokenDoGitHub(tok, GH_AUD, ['teste-foto-cloudflare.yml']).catch(() => null))) return json({ erro: 'Não autorizado.' }, 401);
  const t0 = Date.now();
  const png = await fotografarFechamento(env, await dadosDoCartao(env, await config(env)));
  return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'X-Tempo-Ms': String(Date.now() - t0) } });
}
/* ---------- busca inteligente da Jade (worker mercadomacro-busca, AI Search) ----------
   noticias_hist guarda as manchetes que passam pelo terminal (a cada 15 min), e o worker da busca manda um arquivo
   por dia para o índice. A Jade só busca com busca_ligada = '1' em config, e cada mês tem no máximo busca_limite
   buscas (padrão 2000; 1.000 grátis por mês, depois US$ 0,75 por mil): no limite, a Jade responde sem a busca. */
// fontes em português (o resto é traduzido); a mesma lista do terminal (site/app.js, NEWS_BR)
const FONTES_BR_IA = ['Valor Econômico', 'InfoMoney', 'Investing.com BR', 'ADVFN BR', 'Notícia Brasil', 'BeInCrypto BR', 'Cointelegraph BR', 'Google News', 'Money Times', 'InvestNews', 'Valor Investe', 'Bloomberg Línea', 'Suno', 'BMC News', 'Invezz', 'Notícias Agrícolas', 'Folha', 'O Antagonista', 'Poder360', 'G1 Política', 'Agência Brasil'];
async function guardarNoticias(env, ctx) {
  const { lista } = await noticiasCache(ctx, { env });
  if (lista && lista.length) await arquivarNoticias(env, lista, 'lista'); // src/noticias-arquivo.js (só grava as novas)
  // 13/12/2026: uma leitura do Financial Juice a cada 15 min, mesmo sem ninguém no Ao Vivo, para medir o bloqueio (429)
  try { const { sondarFj, tirarContagem } = await import('./noticias.js'); await sondarFj(); await gravarContagem(env, tirarContagem()); } catch (e) { console.error('sonda FJ:', e.message); }
  // guarda 180 dias (o índice da busca mantém os arquivos de cada dia)
  if (new Date().getUTCHours() === 4 && new Date().getUTCMinutes() < 15) await limparArquivo(env);
}
async function buscaConteudo(env, pergunta, onde, teste = false) {
  if (!env.BUSCA) return { erro: 'busca não configurada' };
  const c = await config(env);
  if (!teste && c.busca_ligada !== '1') return { erro: 'a busca nas aulas e no histórico não está ligada; responda com o que sabe ou use a ferramenta noticias' };
  const mes = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
  const [m, n] = String(c.busca_uso || '').split(':');
  const usadas = m === mes ? Number(n) || 0 : 0, limite = Number(c.busca_limite) || 2000;
  if (usadas >= limite) return { erro: 'limite de buscas do mês atingido; responda com o que sabe ou use a ferramenta noticias' };
  const r = await env.BUSCA.fetch('https://busca/buscar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: pergunta, onde: onde === 'aulas' || (teste && onde === 'tudo') ? onde : 'noticias', max: 5 }) });
  const j = await r.json().catch(() => ({ erro: 'resposta inválida da busca' }));
  await salvarConfig(env, { busca_uso: mes + ':' + (usadas + (j.buscas || 1)) }).catch(() => {});
  if (j.erro) return { erro: j.erro };
  if (!j.trechos?.length) return { resultado: 'nada encontrado nas aulas nem no histórico de notícias' };
  return { trechos: j.trechos.map((t) => ({ origem: t.indice === 'aulas' ? 'Aula da aba Educação' : 'Histórico de notícias', arquivo: t.arquivo, relevancia: t.nota, texto: t.texto })) };
}
// só para teste (robô teste-busca.yml): sincroniza, mostra a situação dos índices ou faz uma busca, sem passar pela Jade
async function roboBuscaTeste(req, env) {
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!(await tokenDoGitHub(tok, GH_AUD, ['teste-busca.yml']).catch(() => null))) return json({ erro: 'Não autorizado.' }, 401);
  if (!env.BUSCA) return json({ erro: 'sem binding BUSCA' }, 500);
  const u = new URL(req.url), acao = u.searchParams.get('acao') || 'situacao';
  if (acao === 'buscar') return json(await buscaConteudo(env, u.searchParams.get('q') || '', u.searchParams.get('onde') || 'tudo', true));
  if (acao === 'guardar') { await guardarNoticias(env, { waitUntil: () => {} }); const r = await env.DB.prepare('SELECT dia, COUNT(*) n FROM noticias_hist GROUP BY dia ORDER BY dia DESC LIMIT 5').all(); return json(r.results); }
  const r = await env.BUSCA.fetch('https://busca/' + (acao === 'sincronizar' ? 'sincronizar' : 'situacao'), { method: acao === 'sincronizar' ? 'POST' : 'GET' });
  return new Response(await r.text(), { status: r.status, headers: { 'Content-Type': 'application/json' } });
}
async function roboFechamento(req, env) {
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!(await tokenDoGitHub(tok).catch(() => null))) return json({ erro: 'Não autorizado.' }, 401);
  const [d, c] = await Promise.all([dadosFechamento(env), config(env)]);
  await salvarFechamento(env, d).catch(() => {}); // também vira página pública
  return json({ ...d, texto: textoFechamento(d), legenda: textoFechamento(d, true), textoCanal: textoCanalFechamento(d), modo: c.fech_modo === 'texto' ? 'texto' : 'imagem', jaEnviado: c.fech_ult === d.data }, 200, { 'Cache-Control': 'no-store' });
}

// notícias em tempo real no canal público: só as de impacto alto ou crítico, de fontes em português,
// publicadas há menos de 45 minutos, das 7h às 22h de Brasília; no máximo 2 entregues e 3 tentativas por rodada,
// 2 por hora e 20 por dia, sem repetir link nem assunto (tabela canal_noticias). Liga e desliga em /admin (config tg_canal_noticias).
// Seleção: fica de fora matéria educativa ou de opinião/expectativa, e o título precisa trazer um fato
// (número ou verbo de acontecimento), não só uma palavra forte como "Selic" ou "balanço".
// Entrega: a linha nasce 'reservada' e vira 'enviada' só com o ok do Telegram; reserva sem confirmação há mais de
// 10 minutos (rodada interrompida) é solta e a notícia volta. Recusa da própria mensagem (400) vira 'falhou' e não
// ocupa vaga; erro de permissão (401/403/404) pausa o canal por 1 hora e avisa o administrador; 429, Telegram fora
// do ar ou demora acima de 10 segundos soltam a reserva e pausam pelo retry_after (config tg_canal_pausa).
const CANAL_EDUCATIVO = /\?|^(como|por que|porque|o que|quanto|qual|quais|onde|quando|vale a pena|entenda|aprenda|saiba|veja|confira|descubra|guia|tutorial)\b|\b(dicas?|passo a passo|guia|aprenda|entenda|tire suas duvidas|para iniciantes|como investir|como funciona|vale a pena|quanto rende|melhores (investimentos|acoes|fundos|ativos|cdbs?|fiis)|onde investir|o que e|o que sao)\b/;
const CANAL_OPINIAO = /\b(pode|podem|poderia|poderiam|deve|devem|deveria|deveriam|o que esperar|expectativa|expectativas|projeta|projetam|projecao|preve|preveem|previsao|analistas?|analise|opiniao|coluna|artigo|perspectiva|perspectivas|cenario|tendencia|estrategia|recomenda|recomendacao|carteira recomendada|previa|agenda|em foco|no radar|fique de olho)\b/;
const CANAL_FATO = /\d|\b(eleva|elevou|corta|cortou|mantem|manteve|reduz|reduziu|aprova|aprovou|anuncia|anunciou|divulga|divulgou|decide|decidiu|decisao|confirma|confirmou|renuncia|renunciou|demite|demitiu|nomeia|compra|comprou|vende|vendeu|adquire|adquiriu|fecha|fechou|sobe|subiu|cai|caiu|dispara|disparou|despenca|despencou|recua|recuou|avanca|avancou|registra|registrou|atinge|atingiu|supera|superou|surpreende|rebaixa|rebaixou|suspende|suspendeu|proibe|sanciona|sancionou|veta|vetou|tarifa|tarifas|ataque|ataca|guerra|cessar-fogo|acordo|default|calote|falencia|recuperacao judicial|lucro|prejuizo|receita|dividendos|jcp|recompra|oferta|ipo|fusao|investigacao|prisao|preso|morre|morreu|renunci)\b/;
const CANAL_SOBE = /\b(eleva|elevam|elevou|sobe|sobem|subiu|alta|altas|aumenta|aumentam|aumentou|amplia|acelera|acelerou|dispara|disparou|salta|saltou|avanca|avancou|ganha|ganhou|cresce|cresceu|recorde|maxima)\b/;
const CANAL_DESCE = /\b(reduz|reduzem|reduziu|corta|cortam|cortou|corte|cai|caem|caiu|queda|baixa|baixas|diminui|diminuiu|recua|recuam|recuou|desacelera|desacelerou|despenca|despencou|tomba|tombou|perde|perdeu|encolhe|encolheu|minima)\b/;
const CANAL_VAZIAS = new Set('para pela pelo pelos pelas como com sem sobre entre apos ante ate desde que diz dizem afirma segundo apos mais menos muito ainda este esta isso essa esse seus suas dele dela nesta neste numa num uma uns umas the and'.split(' '));
const CANAL_TRAVA = 10 * 60000; // reserva sem confirmação depois disso = rodada interrompida
async function noticiasNoCanal(env, ctx) {
  const c = await config(env);
  if (!(c.tg_token && c.tg_canal) || c.tg_canal_noticias === 'nao') return;
  const agora = Date.now();
  if (+c.tg_canal_pausa > agora) return;
  const hora = new Date(agora - 3 * 3600000).getUTCHours();
  if (hora < 7 || hora >= 22) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS canal_noticias (link TEXT PRIMARY KEY, titulo TEXT NOT NULL, quando INTEGER NOT NULL)').run();
  // coluna do estado da entrega (as linhas de antes já tinham sido entregues)
  await env.DB.prepare("ALTER TABLE canal_noticias ADD COLUMN estado TEXT NOT NULL DEFAULT 'enviada'").run().catch(() => {});
  await env.DB.prepare("DELETE FROM canal_noticias WHERE estado = 'reservada' AND quando < ?").bind(agora - CANAL_TRAVA).run();
  const { lista } = await noticiasCache(ctx, { env });
  const norm = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const cands = (lista || []).filter((n) => {
    if (!(n && n.titulo && /^https?:\/\//i.test(n.link || '') && FONTES_PT.has(n.fonte))) return false;
    if (!(n.nivel === 'CRITICO' || n.nivel === 'ALTO') || !(+n.data >= agora - 45 * 60000)) return false;
    const t = norm(n.titulo);
    return !CANAL_EDUCATIVO.test(t) && !CANAL_OPINIAO.test(t) && CANAL_FATO.test(t);
  }).sort((a, b) => (b.finalScore - a.finalScore) || (b.data - a.data));
  if (!cands.length) return;
  const ja = (await env.DB.prepare('SELECT link, titulo, quando, estado FROM canal_noticias WHERE quando > ?').bind(agora - 86400000).all()).results || [];
  const hojeIni = Date.parse(new Date(agora - 3 * 3600000).toISOString().slice(0, 10) + 'T03:00:00Z');
  // assunto: radicais das palavras (sem as vazias), números e direção (sobe/desce) do título
  const assunto = (t) => {
    const s = norm(t);
    const sobe = CANAL_SOBE.test(s), desce = CANAL_DESCE.test(s);
    return {
      w: new Set(s.split(/[^a-z0-9]+/).filter((x) => x.length > 2 && !/^\d/.test(x) && !CANAL_VAZIAS.has(x)).map((x) => x.slice(0, 5))),
      sujeito: (s.match(/[a-z]{3,}/) || [''])[0].slice(0, 5),
      num: new Set((s.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.'))),
      dir: sobe === desce ? 0 : (sobe ? 1 : -1),
    };
  };
  const links = new Set(ja.map((x) => x.link));
  const vistos = ja.filter((x) => x.estado !== 'falhou').map((x) => assunto(x.titulo));
  // mesma notícia: números diferentes ou direção oposta é notícia nova; senão, mesmas palavras (Jaccard >= 0,5,
  // ou, com o mesmo sujeito, 75% do título menor ou os mesmos números com duas palavras em comum
  const parecida = (a) => vistos.some((e) => {
    if (a.dir && e.dir && a.dir !== e.dir) return false;
    const nums = a.num.size && e.num.size;
    if (nums && [...a.num].some((x) => !e.num.has(x))) return false;
    let k = 0; for (const x of a.w) if (e.w.has(x)) k++;
    const menor = Math.min(a.w.size, e.w.size), uniao = a.w.size + e.w.size - k;
    return (uniao && k / uniao >= 0.5) || (a.sujeito === e.sujeito && ((menor >= 3 && k / menor >= 0.75) || (nums && k >= 2)));
  });
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const conta = "(SELECT COUNT(*) FROM canal_noticias WHERE quando >= ? AND estado IN ('enviada', 'reservada'))";
  // vagas espalhadas no dia: no máximo 2 por hora cheia de Brasília, para não gastar as 20 de manhã
  const horaIni = agora - (agora % 3600000);
  let postadas = 0, tentativas = 0;
  for (const n of cands) {
    if (postadas >= 2 || tentativas >= 3) break;
    const a = assunto(n.titulo);
    if (links.has(n.link) || parecida(a)) continue;
    // reserva num INSERT só, que também confere o teto de 20 do dia: duas rodadas ao mesmo tempo não passam de 20
    const ins = await env.DB.prepare(`INSERT OR IGNORE INTO canal_noticias (link, titulo, quando, estado) SELECT ?, ?, ?, 'reservada' WHERE ${conta} < 20 AND ${conta} < 2`)
      .bind(n.link, n.titulo, agora, hojeIni, horaIni).run();
    if (!ins.meta || !ins.meta.changes) {
      const t = await env.DB.prepare(`SELECT ${conta} AS d, ${conta} AS h`).bind(hojeIni, horaIni).first();
      if (t && (t.d >= 20 || t.h >= 2)) break;
      continue;
    }
    tentativas++;
    links.add(n.link);
    const veiculo = (n.fonte === 'Google News' ? n.veiculo : n.fonte) || '';
    const r = await fetch(`https://api.telegram.org/bot${c.tg_token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        chat_id: c.tg_canal, parse_mode: 'HTML',
        text: `<b>${esc(n.titulo.trim())}</b>\n\n${veiculo ? esc(veiculo) + ' · ' : ''}<a href="${esc(n.link)}">Ler a notícia</a>\n\nMercado Macro | <a href="https://mercadomacro.com.br">mercadomacro.com.br</a>`,
        link_preview_options: { url: n.link, prefer_large_media: true },
      }),
    }).then((x) => x.json()).catch((e) => ({ ok: false, description: String(e) }));
    if (r && r.ok) {
      await env.DB.prepare("UPDATE canal_noticias SET estado = 'enviada' WHERE link = ?").bind(n.link).run();
      vistos.push(a);
      postadas++;
      continue;
    }
    console.error('canal recusou a notícia:', JSON.stringify(r).slice(0, 200));
    const cod = (r && +r.error_code) || 0;
    if (cod === 400) {
      // problema desta mensagem: não volta e não ocupa vaga do dia
      await env.DB.prepare("UPDATE canal_noticias SET estado = 'falhou' WHERE link = ?").bind(n.link).run();
      continue;
    }
    await env.DB.prepare('DELETE FROM canal_noticias WHERE link = ?').bind(n.link).run();
    if (cod === 401 || cod === 403 || cod === 404) {
      // o bot perdeu acesso ao canal: nenhuma notícia sai até alguém resolver; tenta de novo em 1 hora
      await salvarConfig(env, { tg_canal_pausa: String(agora + 3600000) });
      await avisar(env, 'Canal do Telegram recusou as notícias', `O Telegram respondeu "${String((r && r.description) || cod).slice(0, 150)}". Confira se o bot ainda é administrador do canal com permissão de publicar. As notícias ficam paradas por 1 hora e o robô tenta de novo.`).catch(() => {});
      break;
    }
    // limite (429), Telegram fora do ar, rede ou demora: a notícia volta na próxima rodada
    const espera = r && r.parameters && +r.parameters.retry_after;
    if (espera > 0) await salvarConfig(env, { tg_canal_pausa: String(agora + espera * 1000) });
    break;
  }
  await env.DB.prepare('DELETE FROM canal_noticias WHERE quando < ?').bind(agora - 7 * 86400000).run();
}
async function roboAbertura(req, env) {
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!(await tokenDoGitHub(tok).catch(() => null))) return json({ erro: 'Não autorizado.' }, 401);
  const [d, c] = await Promise.all([dadosAbertura(env), config(env)]);
  return json({ ...d, texto: textoAbertura(d), legenda: textoAbertura(d, true), textoCanal: textoCanalAbertura(d), canal: !!c.tg_canal, feriado: feriadoB3(d.data) }, 200, { 'Cache-Control': 'no-store' });
}

/* ---------------- utilidades ---------------- */
function senhaProvisoria() {
  const A = 'abcdefghjkmnpqrstuvwxyz23456789'; // sem letras e números que se confundem (l, 1, o, 0, i)
  const v = crypto.getRandomValues(new Uint8Array(10));
  const s = [...v].map((x) => A[x % A.length]).join('');
  return s.slice(0, 5) + '-' + s.slice(5);
}
async function dentroDoLimite(env, chave, max, seg) {
  const agora = Math.floor(Date.now() / 1000);
  const r = await env.DB.prepare('SELECT n, janela FROM tentativas WHERE chave = ?').bind(chave).first();
  if (!r || agora - r.janela > seg) {
    // registros de limite (alguns guardam IP) não passam de um dia, como diz a página /privacidade
    await env.DB.batch([
      env.DB.prepare('DELETE FROM tentativas WHERE janela < ?').bind(agora - 86400),
      env.DB.prepare('INSERT OR REPLACE INTO tentativas (chave, n, janela) VALUES (?, 1, ?)').bind(chave, agora)]);
    return true;
  }
  if (r.n >= max) return false;
  await env.DB.prepare('UPDATE tentativas SET n = n + 1 WHERE chave = ?').bind(chave).run();
  return true;
}
function mesmaOrigem(req) {
  const o = req.headers.get('Origin');
  return !o || o === new URL(req.url).origin;
}
function navegacao(req) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const modo = req.headers.get('Sec-Fetch-Mode');
  if (modo === 'navigate' || (req.headers.get('Accept') || '').includes('text/html')) return true;
  // robôs de busca (Google na "inspeção de URL", curl...) nem sempre mandam esses cabeçalhos: endereço de página
  // (sem extensão de arquivo e fora de /api/) também conta como abrir uma página
  const p = new URL(req.url).pathname;
  return !modo && !p.startsWith('/api/') && !/\.[a-z0-9]+$/i.test(p);
}
const hex = (a) => [...a].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (a) => btoa(String.fromCharCode(...a));
const deb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/* Cabeçalhos de proteção em todas as respostas (auditoria de 12/11/2026). Cada rota pode ter posto os seus antes
   (moldura, Referrer-Policy): aqui só entra o que faltar. Conexões ao vivo (WebSocket, 101) passam sem mexer. */
const PROTECAO = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  // microfone só para a voz da Jade no próprio site (robo-extras.js); câmera, localização e afins desligados
  'Permissions-Policy': 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)',
};
function protegerResposta(r) {
  if (!r || r.status === 101 || r.webSocket) return r;
  const out = new Response(r.body, r);
  for (const [k, v] of Object.entries(PROTECAO)) if (!out.headers.has(k)) out.headers.set(k, v);
  // regra de scripts (src/csp.js). 26/11/2026: passou de "só avisar" para BLOQUEAR, em todas as páginas HTML.
  // O aviso para /api/csp segue só em 1 de cada 10 páginas (16/11: cada página gerava vários avisos).
  // append, não set: a página pode já ter um Content-Security-Policy só com frame-ancestors, e os dois valem juntos.
  // Para voltar ao modo só avisar: trocar 'Content-Security-Policy' por 'Content-Security-Policy-Report-Only' e usar CSP_COM_AVISO.
  if ((out.headers.get('Content-Type') || '').includes('text/html') && !/script-src/.test(out.headers.get('Content-Security-Policy') || '')) out.headers.append('Content-Security-Policy', Math.random() < CSP_AMOSTRA ? CSP_COM_AVISO : CSP_VALENDO);
  return out;
}
const CSP_AMOSTRA = 0.1;
// notícia da lista sem o texto completo: fica o primeiro parágrafo (até 320 letras) e o aviso rp (texto parcial)
export function noticiaLeve(n) {
  const r = String(n.resumo || '');
  if (r.length <= 360) return n;
  const p1 = r.split('\n\n')[0].slice(0, 320);
  return { ...n, resumo: p1, rp: 1 };
}
// Turnstile: true = pessoa, false = recusado, null = a Cloudflare não respondeu (aí o cadastro segue, com os outros limites)
async function conferirTurnstile(secreta, token, ip) {
  token = String(token || '');
  if (!token || token.length > 2048) return false;
  const corpo = new URLSearchParams({ secret: secreta, response: token });
  if (ip && ip !== 'local') corpo.set('remoteip', ip);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: corpo });
    if (!r.ok) return null;
    const j = await r.json();
    if (j.success) return true;
    const erros = j['error-codes'] || [];
    return erros.includes('internal-error') ? null : false;
  } catch (e) { return null; }
}
async function sha256hex(s) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
}
async function pbkdf2(senha, sal, iter) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iter }, k, 256));
}
async function hashSenha(senha) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(sal)}$${b64(await pbkdf2(senha, sal, ITER))}`;
}
async function conferirSenha(senha, guardado) {
  const [tipo, it, sal, h] = String(guardado).split('$');
  if (tipo !== 'pbkdf2') return false;
  const a = await pbkdf2(senha, deb64(sal), Number(it)), b = deb64(h);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
// 30/11/2026: e-mails temporários (caixas descartáveis) usados para repetir as 48 horas grátis
const DOMINIOS_TEMPORARIOS = new Set(('tuamaeaquelaursa.com mailinator.com guerrillamail.com guerrillamail.net sharklasers.com grr.la yopmail.com yopmail.net '
  + 'temp-mail.org tempmail.com tempmail.net tempmailo.com 10minutemail.com 10minutemail.net 20minutemail.com minutemail.com dispostable.com '
  + 'getnada.com nada.email mailnesia.com maildrop.cc trashmail.com trashmail.de throwawaymail.com fakeinbox.com mohmal.com emailondeck.com '
  + 'mailcatch.com mintemail.com spamgourmet.com tempr.email discard.email 33mail.com burnermail.io inboxkitten.com mail.tm mail.gw '
  + 'emailfake.com fakemail.net mytemp.email tempinbox.com moakt.com tmail.ws tmpmail.org tmpmail.net linshiyouxiang.net '
  + 'emailtemporario.com.br emailtemporario.com tempemail.com.br email-temporario.com 1secmail.com 1secmail.net 1secmail.org esiix.com wwjmp.com').split(' '));
function emailTemporario(email) {
  const d = String(email || '').toLowerCase().split('@')[1] || '';
  return [...DOMINIOS_TEMPORARIOS].some((t) => d === t || d.endsWith('.' + t));
}
function json(o, status = 200, extra = {}) {
  return new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });
}
function html(s) {
  return new Response(s, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' } });
}
const ANTIGOS = {
  'termo/politica': '/privacidade', 'termo/termos': '/privacidade', 'termo/contato': '/', 'termo/sobre': '/',
  'contato': '/', 'obrigado': '/', 'analises': '/', 'terminal-news': '/', 'opcoes2': '/', 'api': '/',
  'indicadores': '/indicadores-hoje', 'calculadoras': '/calculadora-renda-fixa', 'calculadoras/calculadoras': '/calculadora-renda-fixa',
  'relatorios': '/',
};
function enderecoAntigo(p) {
  const k = p.replace(/^\/+|\/+$/g, '').replace(/\.html$/, '');
  const d = ANTIGOS[k];
  return d ? 'https://mercadomacro.com.br' + d : null;
}

function redirect(to) {
  return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store' } });
}
// a tela de entrada é a vitrine (station/site/vitrine/index.html)
// gráfico de 5 dias para a vitrine quando o do dia está parado (o dólar fica sem negócio à noite)
const SERIE_OK = new Set(['^BVSP', 'BRL=X', '^GSPC', 'BTC-USD', 'BZ=F', 'GC=F', 'EURBRL=X', 'DX-Y.NYB', 'ETH-USD']);
async function serieCincoDias(req, ctx) {
  const s = new URL(req.url).searchParams.get('s') || '';
  if (!SERIE_OK.has(s)) return json({ erro: 'Símbolo inválido.' }, 400);
  const chave = new Request('https://cache.local/serie5d?s=' + encodeURIComponent(s));
  const hit = await caches.default.match(chave);
  if (hit) return hit;
  try {
    const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?interval=30m&range=5d', { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const c = ((j.chart?.result?.[0]?.indicators?.quote?.[0]?.close) || []).filter((v) => v != null);
    if (c.length < 2) throw new Error('sem dados');
    const out = new Response(JSON.stringify({ c }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
    ctx.waitUntil(caches.default.put(chave, out.clone()));
    return out;
  } catch (e) { return json({ erro: 'Fonte indisponível.' }, 502); }
}

// curva prefixada do Tesouro para a vitrine (30/11/2026): só o último dia e o de um mês antes, em vez do arquivo inteiro (400 KB)
async function curvaResumo(ctx) {
  const chave = new Request('https://cache.local/curva-resumo-v4');
  const hit = await caches.default.match(chave);
  if (hit) return hit;
  try {
    const r = await fetch('https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/historico/curva.json', { cf: { cacheTtl: 3600, cacheEverything: true } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = (await r.json()).dias || {}, ks = Object.keys(d).sort();
    if (!ks.length) throw new Error('vazio');
    const pre = (k) => (d[k] || []).filter((x) => /Prefixado/.test(x[0])).map((x) => [Number(String(x[2]).slice(-4)), x[1]]).sort((a, b) => a[0] - b[0]).filter((x, i, l) => !i || x[0] !== l[i - 1][0]);
    // 25/12/2026: dia com a curva incompleta (24/12, véspera de Natal, o Tesouro mostrou só 3 prefixados) fica de fora:
    // vale o último dia com pelo menos 5 vencimentos
    const cheios = ks.filter((k) => pre(k).length >= 5);
    const hoje = cheios[cheios.length - 1] || ks[ks.length - 1], alvo = new Date(Date.parse(hoje) - 30 * 864e5).toISOString().slice(0, 10);
    const mes = cheios.filter((k) => k <= alvo).pop() || ks.filter((k) => k <= alvo).pop();
    const br = (k) => k ? k.slice(8, 10) + '/' + k.slice(5, 7) : null;
    const out = new Response(JSON.stringify({ hoje: pre(hoje), mes: mes ? pre(mes) : [], dataHoje: br(hoje), dataMes: br(mes) }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=1800' } });
    ctx.waitUntil(caches.default.put(chave, out.clone()));
    return out;
  } catch (e) { return json({ erro: 'Fonte indisponível.' }, 502); }
}

// 30/11/2026: notícias explicadas da vitrine. Lê a lista que o terminal já monta (com o "Por que importa", os
// efeitos e o tema que a IA gerou para os assinantes); aqui não chama a IA. As 3 mais fortes das últimas 12 horas,
// um assunto por cartão, em português. Guardada 5 minutos na borda.
export function escolherExplicadas(lista, agora = Date.now(), max = 3) {
  const NIV = { CRITICO: 3, ALTO: 2, MEDIO: 1 };
  const porGrupo = new Map();
  for (const n of lista || []) {
    if (!(n && n.porque && n.titulo && +n.data >= agora - 12 * 3600e3 && (n.tituloPt || FONTES_PT.has(n.fonte)))) continue;
    const g = n.grupo || n.id;
    const e = porGrupo.get(g) || { itens: [], fontes: new Set() };
    e.itens.push(n); e.fontes.add(n.fonte === 'Google News' ? n.veiculo || n.fonte : n.fonte);
    porGrupo.set(g, e);
  }
  const nota = (e) => Math.max(...e.itens.map((n) => NIV[n.nivel] || 0)) * 3 + Math.min(e.fontes.size, 6) + (e.itens.some((n) => (n.efeitos || []).length) ? 2 : 0)
    - Math.max(0, (agora - Math.max(...e.itens.map((n) => +n.data))) / 3600e3 - 2) * 0.4;
  return [...porGrupo.values()].sort((a, b) => nota(b) - nota(a)).slice(0, max).map((e) => {
    // título: o mais recente em português de fonte brasileira; senão, o traduzido mais recente
    const n = e.itens.slice().sort((a, b) => (FONTES_PT.has(b.fonte) - FONTES_PT.has(a.fonte)) || (b.data - a.data))[0];
    const com = e.itens.find((x) => (x.efeitos || []).length) || n;
    return {
      titulo: String(FONTES_PT.has(n.fonte) ? n.titulo : n.tituloPt).replace(/^FinancialJuice:\s*/i, '').trim().slice(0, 160), fonte: ((n.fonte === 'Google News' ? n.veiculo : n.fonte) || '').slice(0, 40), link: /^https:\/\//.test(n.link || '') ? n.link : '',
      data: Math.max(...e.itens.map((x) => +x.data)), traduzido: !FONTES_PT.has(n.fonte), fontes: e.fontes.size,
      nivel: e.itens.some((x) => x.nivel === 'CRITICO') ? 'critico' : e.itens.some((x) => x.nivel === 'ALTO') ? 'alto' : '',
      tema: com.tema || '', porque: n.porque, efeitos: com.efeitos || [],
    };
  });
}
async function explicadasVitrine(ctx) {
  const chave = new Request('https://cache.local/explicadas-v1');
  const hit = await caches.default.match(chave);
  if (hit) return hit;
  let itens = [];
  // só a lista guardada: a vitrine não lê os feeds nem dispara tradução ou IA
  try { itens = escolherExplicadas(await noticiasSoCache()); } catch (e) { itens = []; }
  const out = new Response(JSON.stringify({ itens, gerado: Date.now() }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
  if (itens.length) ctx.waitUntil(caches.default.put(chave, out.clone()));
  return out;
}

// destino do ?volta= só vale se continuar neste site ("/\\x", "/<tab>/x" e parecidos viram outro site no navegador)
function voltaSegura(v, base) {
  try {
    const o = new URL(base).origin, d = new URL(String(v || ''), o);
    if (!/^\/(?![\/\\])/.test(String(v || '')) || /[\u0000-\u001f\\]/.test(String(v)) || d.origin !== o) return '/';
    return d.pathname + d.search + d.hash;
  } catch (_) { return '/'; }
}

// 30/11/2026: a vitrine nova (site/vitrine/nova.html) é a página inicial e a de entrar; a antiga (index.html) fica guardada para voltar se preciso
async function paginaEntrar(req, env, jaSemLogin) {
  if (!jaSemLogin) {
    // já logado (ativo ou com o acesso vencido): vai direto para onde o link pedia (ex.: botão Ver os planos do e-mail)
    const v = new URL(req.url).searchParams.get('volta') || '';
    const destino = voltaSegura(v, req.url);
    if (await usuarioDaSessao(req, env)) return redirect(destino);
    if (destino !== '/' && (await contaDaSessao(req, env))) return redirect(destino);
  }
  const r = await env.ASSETS.fetch(new Request(new URL('/vitrine/nova', req.url)));
  let corpo = await r.text();
  corpo = corpo.replace('<!--ROBOTS-->', 'index, follow, max-image-preview:large');
  // o estilo vai dentro da página: o navegador desenha sem esperar outro arquivo
  const m = corpo.match(/<link rel="stylesheet" href="(\/vitrine\/(?:vitrine|nova)\.css[^"]*)">/);
  if (m) {
    const css = await env.ASSETS.fetch(new Request(new URL(m[1], req.url)));
    if (css.ok) { const texto = await css.text(); corpo = corpo.replace(m[0], () => '<style>' + texto + '</style>'); }
  }
  // planos, menor preço por mês e perguntas frequentes (15/11/2026), com o cartão ligado ou não
  const cartao = await stripeLigado(env).catch(() => false);
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const faq = perguntasVitrine(cartao);
  const cfgTs = await config(env).catch(() => ({}));
  corpo = corpo.replace('<!--TURNSTILE-->', () => (cfgTs.ts_secret && cfgTs.ts_site ? `<div class="vt-ts" id="c-ts" data-chave="${esc(cfgTs.ts_site)}"></div>` : ''));
  corpo = corpo.replace('<!--PLANOS-->', () => planosVitrine(cartao, true))
    .replaceAll('<!--APARTIR-->', () => menorPorMes(cartao)) // 25/12/2026: também nos botões (Assinar a partir de R$ 9,90)
    .replace('<!--PORDIA-->', () => menorPorDia(cartao))
    .replace('<!--FAQ-->', () => faq.map(([p, r], i) => `      <details${i ? '' : ' open'}><summary>${esc(p)}</summary><p>${esc(r)}</p></details>`).join('\n'))
    .replace('<!--FAQ_LD-->', () => JSON.stringify({ '@type': 'FAQPage', mainEntity: faq.map(([p, r]) => ({ '@type': 'Question', name: p, acceptedAnswer: { '@type': 'Answer', text: r } })) }).replace(/</g, '\\u003c'));
  return new Response(corpo, { status: r.status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY' } });
}

// /planos: preços (do mesmo PLANOS de assinatura.js), pagamento, cancelamento e reembolso; pública (o Stripe confere)
async function paginaPlanos(req, env) {
  const r = await env.ASSETS.fetch(new Request(new URL('/vitrine/termos', req.url)));
  const cartao = await stripeLigado(env).catch(() => false);
  let corpo = (await r.text()).replace('<!--PLANOS-->', () => planosVitrine(cartao));
  // 13/12/2026: /termos abria igual a /planos (mesmo título e endereço oficial); agora tem título e endereço próprios
  if (new URL(req.url).pathname.replace(/\/$/, '') === '/termos') corpo = corpo
    .replace('<title>Planos e preços do terminal financeiro | Mercado Macro</title>', '<title>Termos de uso, cancelamento e reembolso | Mercado Macro</title>')
    .replace('<meta name="description" content="Compare os planos do terminal financeiro Mercado Macro.', '<meta name="description" content="Termos de uso do Mercado Macro: planos, pagamento, cancelamento, reembolso e uso da conta.')
    .replace('<link rel="canonical" href="https://mercadomacro.com.br/planos">', '<link rel="canonical" href="https://mercadomacro.com.br/termos">')
    .replace('<h1>Planos e preços do Mercado Macro</h1>', '<h1>Termos de uso e planos do Mercado Macro</h1>');
  return new Response(corpo, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY' } });
}

// páginas públicas fixas da pasta vitrine (privacidade e erro)
async function paginaFixa(req, env, caminho, status) {
  const r = await env.ASSETS.fetch(new Request(new URL(caminho, req.url), { headers: req.headers }));
  const out = new Response(r.body, { status, headers: r.headers });
  out.headers.set('Cache-Control', 'no-cache');
  out.headers.set('X-Frame-Options', 'DENY');
  return out;
}
async function existeArquivo(req, env) {
  const r = await env.ASSETS.fetch(new Request(req.url, { method: 'HEAD' }));
  return r.status !== 404;
}

function texto(s, tipo) {
  return new Response(s, { headers: { 'Content-Type': tipo + '; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
// sinais de conteúdo (16/11/2026, pedido do Dante): pode aparecer em buscas e em respostas de IA (com link), mas o
// conteúdo não pode ser usado para treinar modelos de IA. Formato da Content Signals Policy (contentsignals.org).
const ROBOTS = `# Sinais de conteúdo: search = aparecer em buscas; ai-input = ser usado para responder perguntas em IA;
# ai-train = ser usado para treinar ou ajustar modelos de IA. yes = permitido, no = não permitido.
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/
Disallow: /admin
Disallow: /conta
Disallow: /telegram

Sitemap: https://mercadomacro.com.br/sitemap.xml
Sitemap: https://mercadomacro.com.br/jornal/sitemap-news.xml
`;
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://mercadomacro.com.br/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>
  <url><loc>https://mercadomacro.com.br/calculadora-renda-fixa</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>
  <url><loc>https://mercadomacro.com.br/calculadora-juros-compostos</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>
  <url><loc>https://mercadomacro.com.br/calculadora-aposentadoria</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>
  <url><loc>https://mercadomacro.com.br/indicadores-hoje</loc><changefreq>daily</changefreq><priority>0.8</priority></url>
  <url><loc>https://mercadomacro.com.br/dolar-hoje</loc><changefreq>hourly</changefreq><priority>0.9</priority></url>
  <url><loc>https://mercadomacro.com.br/ibovespa-hoje</loc><changefreq>hourly</changefreq><priority>0.9</priority></url>
  <url><loc>https://mercadomacro.com.br/selic-e-cdi-hoje</loc><changefreq>daily</changefreq><priority>0.8</priority></url>
  <url><loc>https://mercadomacro.com.br/jornal/sobre</loc><changefreq>monthly</changefreq><priority>0.4</priority></url>
  <url><loc>https://mercadomacro.com.br/planos</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>
  <url><loc>https://mercadomacro.com.br/termos</loc><changefreq>yearly</changefreq><priority>0.3</priority></url>
  <url><loc>https://mercadomacro.com.br/privacidade</loc><changefreq>yearly</changefreq><priority>0.3</priority></url>
  <url><loc>https://mercadomacro.com.br/fechamento-do-mercado</loc><changefreq>daily</changefreq><priority>0.9</priority></url>
  <url><loc>https://mercadomacro.com.br/balanca-comercial</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>
</urlset>
`;
// sitemap com uma página por fechamento guardado
async function sitemap(env) {
  const dias = await diasParaSitemap(env);
  const jor = await slugsParaSitemap(env);
  const sem = await semanasParaSitemap();
  // o jornal entra no sitemap quando tiver a primeira matéria publicada
  return SITEMAP.replace('</urlset>', (jor.length ? '  <url><loc>https://mercadomacro.com.br/jornal</loc><changefreq>hourly</changefreq><priority>0.9</priority></url>\n' : '') + jor.map((m) => `  <url><loc>https://mercadomacro.com.br/jornal/${m.slug}</loc><lastmod>${new Date(m.atualizado || m.publicado).toISOString().slice(0, 10)}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>\n`).join('') + sem.map((d, i) => `  <url><loc>https://mercadomacro.com.br/semana/${d}</loc><changefreq>${i ? 'never' : 'weekly'}</changefreq><priority>${i ? '0.5' : '0.8'}</priority></url>\n`).join('') + [...new Set(dias.map((d) => d.slice(0, 7)))].map((m, i) => `  <url><loc>https://mercadomacro.com.br/fechamento-do-mercado/${m}</loc><lastmod>${dias.find((d) => d.startsWith(m))}</lastmod><changefreq>${i ? 'monthly' : 'daily'}</changefreq><priority>0.7</priority></url>\n`).join('') + dias.map((d) => `  <url><loc>https://mercadomacro.com.br/fechamento-do-mercado/${d}</loc><lastmod>${d}</lastmod><changefreq>never</changefreq><priority>0.6</priority></url>\n`).join('') + '</urlset>');
}

/* ---------------- páginas ---------------- */
const BASE_CSS = `
html[data-tema=dark]{--bg:#070b14;--surface:#0e1524;--surface-2:#121a2b;--line:#1c2740;--line-2:#24304d;--text:#e6ecf5;--text-2:#a8b3c7;--text-3:#8591a8;--accent:#f0b90b;--accent-text:#f0b90b;--on-accent:#111;--pos:#16c784;--neg:#ff6b73;color-scheme:dark}
html[data-tema=light]{--bg:#f5f7fb;--surface:#fff;--surface-2:#f7f9fc;--line:#dfe5ee;--line-2:#cfd7e3;--text:#0b1220;--text-2:#4a5568;--text-3:#5f6a7d;--accent:#b8860b;--accent-text:#7a5a00;--on-accent:#111;--pos:#0b7a4f;--neg:#c0262f;color-scheme:light}
:root{--bg:#070b14;--surface:#0e1524;--surface-2:#121a2b;--line:#1c2740;--line-2:#24304d;--text:#e6ecf5;--text-2:#a8b3c7;--text-3:#8591a8;--accent:#f0b90b;--accent-text:#f0b90b;--on-accent:#111;--pos:#16c784;--neg:#ff6b73;color-scheme:dark}
@media (prefers-color-scheme: light){:root{--bg:#f5f7fb;--surface:#fff;--surface-2:#f7f9fc;--line:#dfe5ee;--line-2:#cfd7e3;--text:#0b1220;--text-2:#4a5568;--text-3:#5f6a7d;--accent:#b8860b;--accent-text:#7a5a00;--on-accent:#111;--pos:#0b7a4f;--neg:#c0262f;color-scheme:light}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--text);font:14px/1.5 Inter,system-ui,-apple-system,sans-serif}
button,input{font:inherit}
.msg{font-size:13px;margin:12px 0 0;min-height:1.2em}
.msg.erro{color:var(--neg)}.msg.ok{color:var(--pos)}
`;

/* Scripts das páginas montadas aqui (22/11/2026, regra de scripts/CSP etapa 2): saíram de dentro do HTML para
   arquivos servidos em /js/pg/<nome>.js (scriptDaPagina), porque a regra passa a bloquear script escrito dentro da
   página. O conteúdo é o mesmo de antes. */
const JS_TEMA = "try{var t=localStorage.getItem('trader_theme');if(t==='dark'||t==='light')document.documentElement.dataset.tema=t;}catch(e){}";
const JS_ADMIN = `(function(){
  var raiz = document.getElementById('raiz'), msg = document.getElementById('msg'), eu = 0;
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function data(s){ if (!s) return '—'; var d = new Date(s); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function dia(s){ return s ? new Date(s).toLocaleDateString('pt-BR') : '—'; }
  function reais(c){ return 'R$ ' + (c / 100).toFixed(2).replace('.', ','); }
  function post(u, corpo){ return fetch(u, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }).then(function(r){ return r.json().then(function(j){ if (!r.ok) throw j; return j; }); }); }
  var EMAIL = { enviado: ' A pessoa recebeu um e-mail avisando.', falhou: ' O e-mail de aviso não foi enviado; avise a pessoa por outro meio.', desligado: ' (E-mail desligado: avise a pessoa por outro meio.)' };
  var BT = {
    pendente: [['acesso','Liberar com plano',''],['recusar','Recusar',''],['excluir','Excluir','del']],
    ativo: [['acesso','Acesso',''],['senha','Nova senha',''],['bloquear','Bloquear',''],['excluir','Excluir','del']],
    expirado: [['acesso','Renovar','lib'],['excluir','Excluir','del']],
    recusado: [['acesso','Liberar com plano',''],['excluir','Excluir','del']],
    bloqueado: [['liberar','Liberar de novo','lib'],['acesso','Liberar com plano',''],['excluir','Excluir','del']],
    confirmar: [['liberar','Liberar mesmo assim','lib'],['acesso','Liberar com plano',''],['excluir','Excluir','del']]
  };
  var US = [], PG = [], ORF = [], MES = null, filtro = 'todos', ALERTA = 4;
  var SIT = { pendente: 'Sem plano', ativo: 'Liberado', expirado: 'Vencido', confirmar: 'Sem confirmar e-mail', recusado: 'Recusado', bloqueado: 'Bloqueado' };
  var semAc = function(t){ return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
  var agora = function(){ return new Date().toISOString(); };
  var em7 = function(u){ return u.status === 'ativo' && !u.admin && u.expira && u.expira > agora() && u.expira <= new Date(Date.now() + 7 * 864e5).toISOString(); };
  // online: o site aberto renova o passe a cada ~8 min; sem sinal há 10 min, a pessoa saiu
  function online(u){ return !!u.visto && Date.parse(u.visto) > Date.now() - 10 * 60000; }
  // celular, tablet ou computador (do último sinal do site aberto)
  function aparelho(a){ var m = { celular: ['📱', 'Celular'], tablet: ['📱', 'Tablet'], computador: ['💻', 'Computador'] }[a]; return m ? '<span title="' + m[1] + '">' + m[0] + ' ' + m[1] + '</span>' : '<span style="color:var(--text-3)">—</span>'; }
  function ultimo(u){ var a = u.ultimo_acesso || '', b = u.visto || ''; return (a > b ? a : b) || null; }
  var FILTROS = [
    ['todos', 'Todos', function(){ return true; }],
    ['online', 'Online agora', function(u){ return online(u) && !u.admin; }],
    ['pendente', 'Sem plano', function(u){ return u.status === 'pendente'; }],
    ['ativo', 'Liberados', function(u){ return u.status === 'ativo' && !u.admin; }],
    ['vence', 'Vencem em 7 dias', em7],
    ['expirado', 'Vencidos', function(u){ return u.status === 'expirado'; }],
    ['confirmar', 'Sem confirmar', function(u){ return u.status === 'confirmar'; }],
    ['fora', 'Recusados e bloqueados', function(u){ return u.status === 'recusado' || u.status === 'bloqueado'; }]
  ];
  // botão principal de cada situação; o resto fica no menu (...)
  var PRINCIPAL = { pendente: ['acesso'], ativo: ['acesso'], expirado: ['acesso'], confirmar: ['liberar'], recusado: ['acesso'], bloqueado: ['liberar'] };
  function botoes(u, zapPrincipal){
    if (u.id === eu || u.admin) return '';
    var todos = (BT[u.status] || []).slice(), pri = (PRINCIPAL[u.status] || []).slice();
    // WhatsApp entra antes de Excluir; nas listas de "precisa de você" e "vencem" fica à vista
    if (u.celular) { todos.splice(todos.length - 1, 0, ['zap', 'WhatsApp', '']); if (zapPrincipal) pri.push('zap'); }
    todos.splice(todos.length - 1, 0, ['hist', 'Histórico', '']);
    var at = function(b, menu){ return '<button type="button" class="' + (menu ? (b[2] === 'del' ? 'del' : '') : 'b ' + b[2]) + '" data-id="' + u.id + '" data-a="' + b[0] + '" data-n="' + esc(u.nome) + '">' + b[1] + '</button>'; };
    var resto = todos.filter(function(b){ return pri.indexOf(b[0]) < 0; });
    return '<span class="bx">' + todos.filter(function(b){ return pri.indexOf(b[0]) >= 0; }).map(function(b){ return at(b); }).join('')
      + (resto.length ? '<details class="mais"><summary aria-label="Mais ações">&middot;&middot;&middot;</summary><div class="menu">' + resto.map(function(b){ return at(b, true); }).join('') + '</div></details>' : '') + '</span>';
  }
  function validade(u){
    if (u.admin) return '—';
    if (u.status === 'expirado') return 'venceu ' + dia(u.expira);
    if (u.status !== 'ativo') return '—';
    if (!u.expira) return 'sem validade';
    return '<span class="' + (em7(u) ? 'venc' : '') + '">até ' + dia(u.expira) + '</span>';
  }
  var NOMEP = { basico: 'Básico', completo: 'Completo', cortesia: 'Cortesia', gratis: 'Grátis 48h', degustacao: 'Degustação', mensal: 'Mensal', trimestral: 'Trimestral', semestral: 'Semestral', anual: 'Anual', sem: 'Sem validade', data: 'Data definida' };
  function plano(u){
    if (u.admin) return '—';
    if (u.plano) return NOMEP[u.plano] || u.plano;
    return u.status === 'ativo' && !u.expira ? 'Sem validade' : '—';
  }
  // ordem escolhida clicando no título da coluna (1 = crescente, -1 = decrescente); vazio fica sempre embaixo
  var ORD = { c: '', d: 1 };
  var COLS = [['nome', 'Pessoa', 1], ['sit', 'Situação', 1], ['plano', 'Plano', 1], ['val', 'Validade', -1], ['acesso', 'Último acesso', -1], ['criado', 'Cadastro', -1]];
  function valorOrd(u, c){
    if (c === 'nome') return semAc(u.nome || '');
    if (c === 'sit') return u.admin ? 'administrador' : semAc(SIT[u.status] || u.status || '');
    if (c === 'plano') { var p = plano(u); return p === '—' ? null : semAc(p); }
    if (c === 'val') return u.admin || (u.status !== 'ativo' && u.status !== 'expirado') ? null : (u.expira || (u.status === 'ativo' ? '9999' : null));
    if (c === 'acesso') return ultimo(u);
    if (c === 'criado') return u.criado || null;
    return null;
  }
  function pessoas(){
    var q = semAc(document.getElementById('busca').value.trim());
    var f = (FILTROS.filter(function(x){ return x[0] === filtro; })[0] || FILTROS[0])[2];
    var ordem = { pendente: 0, confirmar: 1, expirado: 2, ativo: 3, recusado: 4, bloqueado: 5 };
    var lista = US.filter(f).filter(function(u){ return !q || semAc(u.nome + ' ' + u.email).indexOf(q) >= 0; })
      .sort(function(a, b){ return (ordem[a.status] - ordem[b.status]) || (a.criado < b.criado ? 1 : -1); });
    if (ORD.c) lista.sort(function(a, b){
      var x = valorOrd(a, ORD.c), y = valorOrd(b, ORD.c);
      if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
      return x < y ? -ORD.d : x > y ? ORD.d : 0;
    });
    document.getElementById('chips').innerHTML = FILTROS.map(function(x){ return '<button type="button" data-f="' + x[0] + '" aria-pressed="' + (filtro === x[0]) + '">' + x[1] + '<i>' + US.filter(x[2]).length + '</i></button>'; }).join('');
    raiz.innerHTML = lista.length ? '<table class="t"><thead><tr>' + COLS.map(function(c){ var on = ORD.c === c[0]; return '<th' + (on ? ' aria-sort="' + (ORD.d > 0 ? 'ascending' : 'descending') + '"' : '') + '><button type="button" class="ord' + (on ? ' on' : '') + '" data-o="' + c[0] + '">' + c[1] + '<i>' + (on ? (ORD.d > 0 ? '&#9650;' : '&#9660;') : '&#8597;') + '</i></button></th>'; }).join('') + '<th></th></tr></thead><tbody>'
      + lista.map(function(u){
        return '<tr><td class="p"><div class="pp"><span class="av' + (online(u) ? ' on' : '') + '" aria-hidden="true">' + esc(iniciais(u.nome)) + '</span><div><button type="button" class="nm" data-h="' + u.id + '">' + esc(u.nome) + '</button><span>' + esc(u.email) + '</span>' + (u.celular ? '<span class="cel">' + celFmt(u.celular) + '</span>' : '') + '</div></div></td>'
          + '<td><span class="pill ' + (u.admin ? 'admin' : u.status) + '">' + (u.admin ? 'Administrador' : SIT[u.status] || u.status) + '</span></td>'
          + '<td class="c" data-r="Plano">' + plano(u) + '</td><td class="c" data-r="Validade">' + validade(u) + '</td><td class="c" data-r="Último acesso">' + (online(u) ? '<span class="onl">online agora' + (u.aparelho ? ' · ' + (u.aparelho === 'computador' ? '💻' : '📱') + ' ' + u.aparelho : '') + '</span>' : data(ultimo(u))) + '</td><td class="c" data-r="Cadastro">' + dia(u.criado) + '</td>'
          + '<td class="ac">' + botoes(u) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="vazio">Ninguém ' + (q ? 'com essa busca' : 'nesta lista') + '.</p>';
    document.getElementById('nota-pessoas').textContent = US.some(function(u){ return u.status === 'confirmar'; }) ? 'Quem está "Sem confirmar e-mail" pediu acesso mas não clicou no link de confirmação; some sozinho depois de 7 dias.' : '';
  }
  function geral(){
    var pend = US.filter(function(u){ return u.status === 'pendente'; }), env = PG.filter(function(p){ return p.status === 'enviado'; });
    var lib = US.filter(function(u){ return u.status === 'ativo' && !u.admin; }), venc = US.filter(em7).sort(function(a, b){ return a.expira < b.expira ? -1 : 1; });
    var rec = MES ? MES.total : 0, nrec = MES ? MES.n : 0;
    var novos = US.filter(function(u){ return u.criado > new Date(Date.now() - 7 * 864e5).toISOString(); }).length;
    var k = function(ir, rot, val, nota, alerta){ return '<button type="button" class="kpi' + (alerta ? ' alerta' : '') + '" data-ir="' + ir + '"><small>' + rot + '</small><strong' + (String(val).length > 6 ? ' class="lg"' : '') + '>' + val + '</strong><em>' + nota + '</em></button>'; };
    var onl = US.filter(function(u){ return online(u) && !u.admin; });
    document.getElementById('kpis').innerHTML = k('pessoas:online', 'Online agora', onl.length, onl.length ? onl.slice(0, 2).map(function(u){ return esc(u.nome.split(' ')[0]); }).join(', ') + (onl.length > 2 ? ' e mais ' + (onl.length - 2) : '') : 'ninguém agora')
      + k('pessoas:pendente', 'Pediram acesso', pend.length, 'ainda sem plano')
      + k('pagamentos', 'Pagamentos para conferir', env.length + ORF.length, ORF.length ? ORF.length + ' no cartão sem conta' : env.length ? 'comprovantes novos' : 'tudo conferido', env.length + ORF.length)
      + k('pessoas:ativo', 'Com acesso liberado', lib.length, lib.filter(function(u){ return !u.expira; }).length + ' sem validade')
      + k('pessoas:vence', 'Vencem em 7 dias', venc.length, venc.length ? 'toque para ver' : 'nenhum')
      + k('pagamentos', 'Recebido no mês', MES ? reais(rec) : '—', nrec + ' aprovado(s)')
      + k('pessoas:todos', 'Cadastros na semana', novos, US.length + ' no total');
    // desde 26/10/2026 não há liberação grátis: quem pede acesso escolhe um plano, e aqui fica só o Pix para conferir
    // contas que trocam muito de aparelho (o 3º login derruba o mais antigo): possível senha dividida
    var dividem = US.filter(function(u){ return (u.trocas || 0) >= ALERTA; }).sort(function(a, b){ return b.trocas - a.trocas; });
    document.getElementById('acao').innerHTML = env.length || dividem.length || ORF.length ? '<div class="lista">'
      + ORF.map(function(x){ return '<div class="u"><div class="q"><div class="n">Pago no cartão, sem conta</div><div class="d">' + esc(x.email || 'sem e-mail') + ' · ' + esc(x.nome_plano) + ' ' + reais(x.valor) + ' · ' + data(x.criado) + '</div></div><div class="bts"><button type="button" class="lib" data-ir="pagamentos">Resolver</button></div></div>'; }).join('')
      + env.map(function(p){ return '<div class="u"><div class="q"><div class="n">' + esc(p.nome) + '</div><div class="d">Comprovante · ' + esc(p.nome_plano) + ' ' + reais(p.valor) + ' · ' + data(p.enviado) + '</div></div><div class="bts"><button type="button" class="lib" data-ir="pagamentos">Conferir</button></div></div>'; }).join('')
      + dividem.map(function(u){ return '<div class="u"><div class="q"><button type="button" class="nm n" data-h="' + u.id + '">' + esc(u.nome) + '</button><div class="d">Possível senha dividida · ' + u.trocas + ' trocas de aparelho em 7 dias</div></div><div class="bts"><button type="button" class="lib" data-h="' + u.id + '">Ver histórico</button></div></div>'; }).join('')
      + '</div>'
      : '<p class="vazio">Nenhum Pix para conferir e nenhuma conta suspeita de senha dividida. Tudo em dia.</p>';
    // 23/11/2026: separados em teste grátis, assinantes que precisam renovar e quem renova sozinho (não precisa de mensagem)
    function linhaV(u){ return '<div class="u"><div class="q"><button type="button" class="nm n" data-h="' + u.id + '">' + esc(u.nome) + '</button><div class="d">' + (u.renova ? 'Renova sozinho ' + (u.forma_renova === 'pix-auto' ? 'no Pix Automático' : 'no cartão') + ' em ' : 'Vence ') + dia(u.expira) + ' · ' + esc(NOMEP[u.plano] || u.plano || 'sem plano') + '</div></div><div class="bts">' + (u.renova ? '' : botoes(u, true)) + '</div></div>'; }
    var vTeste = venc.filter(function(u){ return !u.renova && (u.plano === 'gratis' || u.plano === 'cortesia' || u.plano === 'degustacao'); });
    var vAuto = venc.filter(function(u){ return u.renova; });
    var vAss = venc.filter(function(u){ return !u.renova && vTeste.indexOf(u) < 0; });
    function blocoV(t, l, dica){ return l.length ? '<h3 class="vg">' + t + ' <span>' + l.length + (dica ? ' · ' + dica : '') + '</span></h3><div class="lista">' + l.map(linhaV).join('') + '</div>' : ''; }
    document.getElementById('venc').innerHTML = venc.length
      ? blocoV('Teste grátis e cortesia', vTeste, 'o WhatsApp abre com convite para assinar') + blocoV('Assinantes que precisam renovar', vAss, 'o WhatsApp abre com lembrete de renovação') + blocoV('Renovam sozinhos', vAuto, 'não precisa mandar mensagem')
      : '<p class="vazio">Ninguém vence nos próximos 7 dias.</p>';
    document.getElementById('cnt-pessoas').textContent = '';
    document.getElementById('cnt-pag').textContent = env.length || '';
  }
  var MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  function funil(){
    fetch('/api/admin/numeros', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      // meses antes do primeiro movimento ficam de fora
      var ms = j.meses.slice(); while (ms.length > 1 && !ms[0].cadastros && !ms[0].pagamentos) ms.shift();
      var conv = j.liberados ? Math.round(100 * j.pagantes / j.liberados) + '%' : '—';
      var max = Math.max.apply(null, j.meses.map(function(m){ return m.receita; }).concat([1]));
      document.getElementById('funil').innerHTML = '<div class="fun">'
        + '<div><small>Já tiveram acesso</small><strong>' + j.liberados + '</strong><em>liberados ou vencidos</em></div>'
        + '<div><small>Já pagaram</small><strong>' + j.pagantes + '</strong><em>' + conv + ' de quem teve acesso</em></div>'
        + '<div><small>Assinantes agora</small><strong>' + j.assinantes + '</strong><em>pagaram e estão com acesso</em></div>'
        + '<div><small>Receita total</small><strong>' + reais(j.receita) + '</strong><em>desde o início</em></div></div>'
        + '<div class="mmw"><table class="mm"><thead><tr><th>Mês</th><th>Cadastros</th><th title="Pessoas que pagaram pela primeira vez">1º pag.</th><th title="Pagamentos aprovados">Pagos</th><th>Receita</th></tr></thead><tbody>'
        + ms.slice().reverse().map(function(m){
          var x = m.mes.split('-');
          return '<tr><td>' + MESES[+x[1] - 1] + '/' + x[0].slice(2) + '</td><td>' + m.cadastros + '</td><td>' + m.novos_pagantes + '</td><td>' + m.pagamentos + '</td><td class="rc"><span class="bar" style="width:' + Math.round(60 * m.receita / max) + '%"></span>' + reais(m.receita) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }).catch(function(){ document.getElementById('funil').innerHTML = '<p class="vazio">Não foi possível carregar os números.</p>'; });
  }
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('[data-radar-teste]'); if (!b) return;
    var m = document.getElementById('radar-teste-msg'); b.disabled = true; m.textContent = 'Montando…';
    fetch('/api/admin/radar-teste', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tipo: b.dataset.radarTeste }) })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw new Error(j.erro || 'falhou'); }); })
      .then(function(){ m.textContent = 'Mandado. Veja no Telegram (Avisos Mercado Macro).'; })
      .catch(function(err){ m.textContent = err.message; })
      .finally(function(){ b.disabled = false; });
  });
  function radarWa(){
    var raiz = document.getElementById('radar-wa');
    fetch('/api/admin/funil-whatsapp', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(l){
      if (!l.length) { raiz.innerHTML = '<p class="vazio">Ainda ninguém veio do Radar. Os números aparecem aqui assim que alguém mandar "Vim do Radar" ou abrir o site pelo link do post.</p>'; return; }
      var c = function(v){ return '<td class="c" style="text-align:right">' + (v || 0).toLocaleString('pt-BR') + '</td>'; };
      raiz.innerHTML = '<table class="t"><thead><tr><th>Semana de</th><th style="text-align:right">Conversas</th><th style="text-align:right">Pediram atendimento</th><th style="text-align:right">Links de planos</th><th style="text-align:right">Visitas</th><th style="text-align:right">Pedidos de acesso</th></tr></thead><tbody>' + l.map(function(x){
        return '<tr><td>' + x.semana.slice(8, 10) + '/' + x.semana.slice(5, 7) + '</td>' + c(x.inicio) + c(x.atendimento) + c(x.planos) + c(x.visita) + c(x.cadastro) + '</tr>';
      }).join('') + '</tbody></table>';
    }).catch(function(){ raiz.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  function origens(){
    var raiz = document.getElementById('origens');
    fetch('/api/admin/origens', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var hoje = j.hoje, d7 = new Date(Date.parse(hoje + 'T12:00:00Z') - 6 * 864e5).toISOString().slice(0, 10), T = {}, TG = {};
      (j.linhas || []).forEach(function(l){
        if (l.tipo === 'canal') { var t = TG[l.origem] || (TG[l.origem] = { s: 0, m: 0 }); t.m += l.n; if (l.dia >= d7) t.s += l.n; return; }
        var o = T[l.origem] || (T[l.origem] = { o: l.origem, h: 0, s: 0, m: 0, c: 0, c7: 0 });
        if (l.tipo === 'cadastro') { o.c += l.n; if (l.dia >= d7) o.c7 += l.n; return; }
        o.m += l.n; if (l.dia >= d7) o.s += l.n; if (l.dia === hoje) o.h += l.n;
      });
      var L = Object.keys(T).map(function(k){ return T[k]; }).sort(function(a, b){ return b.s - a.s || b.m - a.m || b.c - a.c; });
      var max = Math.max.apply(null, L.map(function(o){ return o.s; }).concat([1])), f = function(v){ return v ? v.toLocaleString('pt-BR') : '<span style="color:var(--text-3)">0</span>'; };
      raiz.innerHTML = (!L.length ? '<p class="vazio">Ainda nenhuma visita contada.</p>' : '<div class="mmw"><table class="mm"><thead><tr><th>Origem</th><th>Hoje</th><th>7 dias</th><th class="x30">30 dias</th><th title="Pedidos de acesso nos últimos 7 dias">Pedidos 7d</th><th class="x30" title="Pedidos de acesso nos últimos 30 dias">Pedidos 30d</th></tr></thead><tbody>'
        + L.map(function(o){ return '<tr><td>' + esc(o.o) + '</td><td>' + f(o.h) + '</td><td class="rc"><span class="bar" style="width:' + Math.round(50 * o.s / max) + '%"></span>' + f(o.s) + '</td><td class="x30">' + f(o.m) + '</td><td>' + f(o.c7) + '</td><td class="x30">' + f(o.c) + '</td></tr>'; }).join('')
        + '</tbody></table></div>') + canal();
      function canal(){
        var k = Object.keys(TG);
        return '<h2 style="margin-top:22px">Cliques nos convites dos canais (Telegram e WhatsApp)</h2>' + (k.length ? '<div class="mmw"><table class="mm"><thead><tr><th>Onde clicou</th><th>7 dias</th><th>30 dias</th></tr></thead><tbody>'
          + k.sort(function(a, b){ return TG[b].m - TG[a].m; }).map(function(n){ return '<tr><td>' + esc(/^WhatsApp · /.test(n) ? n : 'Telegram · ' + n) + '</td><td>' + f(TG[n].s) + '</td><td>' + f(TG[n].m) + '</td></tr>'; }).join('') + '</tbody></table></div>'
          : '<p class="vazio" style="text-align:left">Nenhum clique ainda.</p>')
          + '<p class="vazio" style="text-align:left;margin-top:8px;font-size:13px">Quantos entraram de fato aparece no próprio Telegram: no canal, Links de convite, um link para cada lugar (nome começa com "Site:").</p>';
      }
    }).catch(function(){ raiz.innerHTML = '<p class="vazio">Não foi possível carregar as origens.</p>'; });
  }
  function uso(){
    var raiz = document.getElementById('uso');
    fetch('/api/admin/uso', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var hoje = j.hoje, d7 = new Date(Date.parse(hoje + 'T12:00:00Z') - 6 * 864e5).toISOString().slice(0, 10), T = {};
      Object.keys(j.nomes || {}).forEach(function(k){ T[k] = { o: j.nomes[k], h: 0, s: 0, m: 0, p7: 0, p: 0 }; });
      (j.linhas || []).forEach(function(l){
        var o = T[l.aba]; if (!o) return;
        o.m += l.n; o.p += l.pessoas; if (l.dia >= d7) { o.s += l.n; o.p7 += l.pessoas; } if (l.dia === hoje) o.h += l.n;
      });
      var L = Object.keys(T).map(function(k){ return T[k]; }).sort(function(a, b){ return b.s - a.s || b.m - a.m; });
      var tot = L.reduce(function(a, o){ return a + o.s; }, 0);
      var max = Math.max.apply(null, L.map(function(o){ return o.s; }).concat([1])), f = function(v){ return v ? v.toLocaleString('pt-BR') : '<span style="color:var(--text-3)">0</span>'; };
      raiz.innerHTML = !(j.linhas || []).length ? '<p class="vazio">Ainda nenhuma aba contada. Os números aparecem conforme os assinantes usam o terminal.</p>'
        : '<div class="mmw"><table class="mm"><thead><tr><th>Aba</th><th>Hoje</th><th>7 dias</th><th title="Parte de todas as aberturas dos últimos 7 dias">% 7d</th><th class="x30">30 dias</th><th title="Aparelhos por dia, somados nos últimos 7 dias">Pessoas 7d</th><th class="x30">Pessoas 30d</th></tr></thead><tbody>'
        + L.map(function(o){ return '<tr><td>' + esc(o.o) + '</td><td>' + f(o.h) + '</td><td class="rc"><span class="bar" style="width:' + Math.round(50 * o.s / max) + '%"></span>' + f(o.s) + '</td><td>' + (tot ? Math.round(100 * o.s / tot) + '%' : '—') + '</td><td class="x30">' + f(o.m) + '</td><td>' + f(o.p7) + '</td><td class="x30">' + f(o.p) + '</td></tr>'; }).join('')
        + '</tbody></table></div>';
      pessoasUso(j);
    }).catch(function(){ raiz.innerHTML = '<p class="vazio">Não foi possível carregar o uso das abas.</p>'; document.getElementById('uso-pessoas').innerHTML = ''; });
  }
  setInterval(function(){ if (!document.hidden) uso(); }, 60000);
  // quem está no site agora e em qual aba, e quantas vezes cada um abriu cada aba hoje
  function pessoasUso(j){
    var raiz = document.getElementById('uso-pessoas'), P = {}, nomes = j.nomes || {};
    (j.pessoas || []).forEach(function(l){
      var p = P[l.id] || (P[l.id] = { nome: l.nome, visto: l.visto, aparelho: l.aparelho, status: l.status, aba: null, ult: '', abas: {}, tot: 0 });
      if (l.ultimo > p.ult) { p.ult = l.ultimo; p.aba = l.aba; }
      if (l.dia === j.hoje) { p.abas[l.aba] = (p.abas[l.aba] || 0) + l.n; p.tot += l.n; }
    });
    var L = Object.keys(P).map(function(k){ return P[k]; }).filter(function(p){ return p.tot || online(p); });
    L.sort(function(a, b){ return (online(b) - online(a)) || (b.ult > a.ult ? 1 : -1); });
    var quando = function(iso){ var m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'agora' : m < 60 ? 'há ' + m + ' min' : 'às ' + new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); };
    var no = L.filter(online).length;
    raiz.innerHTML = !L.length ? '<p class="vazio">Ninguém abriu o terminal hoje ainda.</p>'
      : '<p class="vazio" style="text-align:left;margin:0 0 8px;font-size:13px"><b>' + no + '</b> ' + (no === 1 ? 'pessoa no site agora' : 'pessoas no site agora') + ' · ' + L.length + ' usaram hoje</p>'
      + '<div class="mmw"><table class="mm lista-cel"><thead><tr><th>Assinante</th><th>Aparelho</th><th>Está em</th><th>Aberturas hoje</th><th>Abas que abriu hoje</th></tr></thead><tbody>'
      + L.map(function(p){
          var on = online(p), ab = Object.keys(p.abas).sort(function(a, b){ return p.abas[b] - p.abas[a]; });
          return '<tr><td data-l="Assinante"><span class="v">' + esc(p.nome) + (p.status === 'bloqueado' || p.status === 'recusado' ? ' <span style="color:var(--neg,#ef4444);font-size:12px">(' + (p.status === 'bloqueado' ? 'bloqueado' : 'recusado') + ', sem acesso)</span>' : '') + '</span></td><td data-l="Aparelho"><span class="v">' + aparelho(p.aparelho) + '</span></td><td data-l="Está em"><span class="v">' + (on ? '<span style="color:var(--pos,#16c784)">●</span> <b>' + esc(nomes[p.aba] || p.aba || '—') + '</b>' : '<span style="color:var(--text-3)">saiu · última: ' + esc(nomes[p.aba] || '—') + ' ' + quando(p.ult) + '</span>') + '</span></td><td data-l="Aberturas hoje"><span class="v">' + (p.tot || 0) + '</span></td><td data-l="Abas hoje"><span class="v">'
            + (ab.length ? ab.map(function(a){ return esc(nomes[a] || a) + ' <b>' + p.abas[a] + '</b>'; }).join(' · ') : '—') + '</span></td></tr>';
        }).join('') + '</tbody></table></div>';
  }
  // hora no cabeçalho e botão Atualizar
  // Ajustes: selos de cada integração, automações (liga/desliga) e cartão do WhatsApp
  function selo(id, cor, txt){ var el = document.querySelector('[data-selo="' + id + '"]'); if (el) { el.className = 'selo ' + cor; el.textContent = txt; } }
  var AUTO = [
    ['cf_abertura', 'Abertura postada pelo site', 'Em dia útil, o site posta a abertura no canal do Telegram. Desligado, quem posta é o robô do GitHub, que costuma atrasar.', 'ult_abertura'],
    ['cf_fechamento', 'Fechamento enviado pelo site', 'Em dia útil, às 18h, o site fotografa o cartão do fechamento e manda. Desligado, vai pelo robô do GitHub.', 'ult_fechamento'],
    ['radar_wa', 'Rascunho do Radar no WhatsApp', 'A abertura e o fechamento chegam no seu Telegram já no formato do WhatsApp, para colar no canal Radar.'],
    ['tg_canal_noticias', 'Notícias de alto impacto no canal do Telegram', 'Até 2 por hora e 20 por dia, sem repetir assunto.', null, 'canal'],
    ['busca_ligada', 'Busca inteligente da Jade', 'A Jade procura nas aulas e no histórico de notícias. Até 1.000 buscas por mês são grátis; acima disso, a Cloudflare cobra à parte.'],
  ];
  function estado(){
    var au = document.getElementById('automacoes'), wa = document.getElementById('whatsapp-cfg');
    fetch('/api/admin/estado', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var I = j.integracoes, A = j.automacoes, W = j.whatsapp;
      var dm = function(iso){ return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; };
      selo('pix', I.pix.ligado ? 'ok' : 'off', I.pix.ligado ? 'Ligado' : 'Não configurado');
      if (!I.stripe.ligado) selo('stripe', 'off', 'Não configurado');
      else if (I.stripe.teste) selo('stripe', 'at', 'Modo de teste');
      else if (!I.stripe.webhook) selo('stripe', 'at', 'Sem aviso de pagamento');
      else if (I.stripe.dias != null && I.stripe.dias >= 90) selo('stripe', 'at', 'Chave de ' + dm(I.stripe.desde) + ': hora de trocar');
      else selo('stripe', 'ok', 'Conectado' + (I.stripe.desde ? ' · chave de ' + dm(I.stripe.desde) + ' (há ' + I.stripe.dias + ' d)' : ''));
      selo('email', I.email.ligado ? 'ok' : 'off', I.email.ligado ? 'Ligado' : 'Não configurado');
      selo('avisos', I.telegram.ligado ? 'ok' : 'off', I.telegram.ligado ? 'Ligado' + (I.telegram.canal ? ' · canal ' + I.telegram.canal : '') : 'Não configurado');
      selo('assistente', I.gemini.ligado ? 'ok' : 'off', I.gemini.ligado ? 'Ligado' + (I.gemini.modelo ? ' · ' + I.gemini.modelo : '') : 'Não configurado');
      selo('capital', I.capital.ligado ? 'ok' : 'off', I.capital.ligado ? 'Ligado · conta ' + (I.capital.amb === 'real' ? 'real' : 'demo') : 'Não configurado');
      selo('aparelhos', 'ok', 'Administrador');
      selo('whatsapp', 'ok', 'API oficial');
      au.innerHTML = '<div class="tgl-l">' + AUTO.map(function(a){
        var on = !!A[a[0]], bloq = a[4] && !A[a[4]];
        var extra = a[3] && A[a[3]] ? ' Último envio: ' + dm(A[a[3]]) + '.' : '';
        return '<label class="tgl' + (bloq ? ' bloq' : '') + '"><span class="tx"><b>' + a[1] + '</b><small>' + a[2] + extra + (bloq ? ' Ligue o canal no cartão Avisos no Telegram primeiro.' : '') + '</small></span>'
          + '<input type="checkbox" role="switch" data-auto="' + a[0] + '"' + (on && !bloq ? ' checked' : '') + (bloq ? ' disabled' : '') + '><span class="sw" aria-hidden="true"></span></label>';
      }).join('') + '</div><p class="vazio" id="auto-msg" role="status" style="margin-top:8px;font-size:12.5px"></p>';
      wa.innerHTML = '<div class="kv"><div><small>Número da Jade</small><b>' + esc(W.numero) + '</b></div><div><small>Watchlists ligadas</small><b>' + W.vinculos + '</b></div><div><small>Vieram do Radar (7 dias)</small><b>' + (W.radar7.inicio || 0) + '</b></div><div><small>Pediram atendimento (7 dias)</small><b>' + (W.radar7.atendimento || 0) + '</b></div></div>'
        + '<p class="vazio" style="margin:12px 0 6px;font-size:12.5px">Link "Vim do Radar" (vai no fim de cada post do canal):</p>'
        + '<div class="linha" style="margin:0"><span class="cod" style="font-size:12.5px">' + esc(W.link) + '</span><button type="button" class="b" id="wa-copiar">Copiar</button></div>'
        + '<p class="vazio" style="margin:12px 0 0;font-size:12.5px">Quem digita SIM QUERO faz a Jade ficar em silêncio por 24 horas e chega um aviso no seu Telegram. A resposta é pela caixa de entrada do número comercial. Para religar a Jade, a pessoa manda "Voltar".</p>';
    }).catch(function(){ au.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  document.addEventListener('change', function(e){
    var t = e.target; if (!t.matches || !t.matches('[data-auto]')) return;
    var m = document.getElementById('auto-msg'); t.disabled = true;
    fetch('/api/admin/automacao', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chave: t.dataset.auto, ligar: t.checked }) })
      .then(function(r){ if (!r.ok) throw r; if (m) m.textContent = 'Salvo.'; })
      .catch(function(){ t.checked = !t.checked; if (m) m.textContent = 'Não foi possível salvar. Tente de novo.'; })
      .finally(function(){ t.disabled = false; });
  });
  document.addEventListener('click', function(e){
    if (!e.target.closest || !e.target.closest('#wa-copiar')) return;
    var b = e.target.closest('#wa-copiar'), cod = b.previousElementSibling;
    (navigator.clipboard ? navigator.clipboard.writeText(cod.textContent) : Promise.reject()).then(function(){ b.textContent = 'Copiado'; setTimeout(function(){ b.textContent = 'Copiar'; }, 1500); }).catch(function(){});
  });
  function relogio(){ var el = document.getElementById('agora'); if (el) el.textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); }
  document.getElementById('recarregar').addEventListener('click', function(){ var b = this; b.disabled = true; carregar(); setTimeout(function(){ b.disabled = false; }, 1200); });
  function carregar(){
    relogio();
    funil(); origens(); radarWa(); uso();
    fetch('/api/admin/usuarios', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      eu = j.eu; US = j.usuarios; ALERTA = j.alertaTrocas || 4;
      // validade já passou mas o robô diário ainda não marcou: mostra como vencido (o acesso já está cortado)
      US.forEach(function(u){ if (u.status === 'ativo' && !u.admin && u.expira && u.expira <= agora()) u.status = 'expirado'; });
      pessoas(); geral();
    }).catch(function(){ raiz.innerHTML = '<p class="vazio">Não foi possível carregar os cadastros.</p>'; });
  }
  // abas (lembradas no endereço: /admin#pessoas)
  var SUBT = { geral: 'Resumo de cadastros, pagamentos e visitas.', pessoas: 'Todos os cadastros, com plano, validade e ações.', pagamentos: 'Cartão e Pix pelo Stripe entram sozinhos. Só o Pix manual (com comprovante) precisa da sua conferência.', comunicado: 'Pop-up de novidades no site, e-mail de boas-vindas e comunicados por e-mail.', jornal: 'Matérias do Jornal Mercado Macro: só vão ao ar depois do seu Aprovar.', passe: 'Pedidos ao servidor de dados sem o passe de login.', jade: 'O que os assinantes perguntam à Jade, sem nome nem conta.', atraso: 'Quanto tempo cada fonte de notícias leva para aparecer no site.', ajustes: 'Automações, WhatsApp e as integrações: Pix, cartão, Telegram, e-mail, assistente e Capital.com.' };
  function iniciais(n){ var p = String(n || '?').trim().split(/\\s+/); return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase(); }
  function aba(n, f){
    if (!document.querySelector('[data-p="' + n + '"]')) n = 'geral';
    document.querySelectorAll('[data-p]').forEach(function(x){ x.hidden = x.dataset.p !== n; });
    document.querySelectorAll('.abas button').forEach(function(x){ x.setAttribute('aria-selected', x.dataset.aba === n); if (x.dataset.aba === n && x.scrollIntoView) x.scrollIntoView({ block: 'nearest', inline: 'center' }); });
    var bt = document.querySelector('.abas button[data-aba="' + n + '"] .rot');
    document.getElementById('tit').textContent = bt ? bt.textContent : '';
    var mr = document.getElementById('menu-rot'); if (mr) mr.textContent = bt ? bt.textContent : '';
    menuAbas(false);
    document.getElementById('sub').textContent = SUBT[n] || '';
    if (f) { filtro = f; pessoas(); }
    if (n === 'passe') passe();
    if (n === 'jade') jade();
    if (n === 'jornal') jornalAdm();
    if (n === 'atraso') atraso();
    if (n === 'ajustes') estado();
    if (location.hash.slice(1) !== n) history.replaceState(null, '', '#' + n);
  }
  var JADE = [];
  function jadeLista(){
    var tab = document.getElementById('jade-tab'), q = (document.getElementById('jade-busca').value || '').trim().toLowerCase();
    var L = q ? JADE.filter(function(l){ return (l.texto + ' ' + l.tela).toLowerCase().indexOf(q) >= 0; }) : JADE;
    if (!JADE.length) { tab.innerHTML = '<p class="vazio">Nenhuma pergunta nos últimos 30 dias.</p>'; return; }
    if (!L.length) { tab.innerHTML = '<p class="vazio">Nenhuma pergunta com esse filtro.</p>'; return; }
    tab.innerHTML = '<table class="t"><thead><tr><th>Quando</th><th>Pergunta</th><th>Tela</th></tr></thead><tbody>' + L.slice(0, 500).map(function(l){
      var d = new Date(l.quando);
      return '<tr><td class="c" data-r="Quando">' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '</td><td data-r="Pergunta">' + esc(l.texto) + '</td><td class="c" data-r="Tela">' + esc(l.tela || '—') + '</td></tr>';
    }).join('') + '</tbody></table>';
  }
  function jade(){
    var tab = document.getElementById('jade-tab'), res = document.getElementById('jade-res');
    fetch('/api/admin/jade-perguntas', { credentials: 'same-origin' }).then(function(r){ return r.json(); }).then(function(j){
      JADE = j.linhas || [];
      var hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10), sete = new Date(Date.now() - 3 * 3600000 - 6 * 864e5).toISOString().slice(0, 10);
      var n = function(f){ return JADE.filter(f).length.toLocaleString('pt-BR'); };
      res.innerHTML = [['Hoje', n(function(l){ return l.dia === hoje; })], ['Últimos 7 dias', n(function(l){ return l.dia >= sete; })], ['Últimos 30 dias', JADE.length.toLocaleString('pt-BR')]]
        .map(function(k){ return '<div class="kpi" style="cursor:default"><small>' + k[0] + '</small><strong>' + k[1] + '</strong></div>'; }).join('');
      jadeLista();
    }).catch(function(){ tab.innerHTML = '<p class="vazio">Não foi possível carregar as perguntas.</p>'; });
  }
  document.getElementById('jade-busca').addEventListener('input', jadeLista);
  function tempo(ms){ var s = Math.round(ms / 1000); if (s < 60) return s + ' s'; var m = Math.round(s / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
  function atraso(){
    var tab = document.getElementById('atraso-tab'), res = document.getElementById('atraso-res');
    fetch('/api/admin/noticias-atraso', { credentials: 'same-origin' }).then(function(r){ return r.json(); }).then(function(j){
      var F = j.fontes || [];
      res.innerHTML = [['Notícias guardadas (7 dias)', (j.semana || 0).toLocaleString('pt-BR')], ['Fontes medidas', F.length]]
        .map(function(k){ return '<div class="kpi" style="cursor:default"><small>' + k[0] + '</small><strong>' + k[1] + '</strong></div>'; }).join('');
      var L = j.leituras || [];
      var lt = L.length ? '<h3 style="margin:18px 0 6px;font-size:14px">Leituras das fontes rápidas (7 dias)</h3><p class="vazio" style="text-align:left;margin:0 0 8px;font-size:12.5px">Quantas vezes o site conseguiu ler cada fonte. <b>Limite</b> é quando a fonte respondeu que recebeu pedidos demais (HTTP 429): nessas horas as manchetes dela chegam atrasadas.</p><table class="t"><thead><tr><th>Fonte</th><th style="text-align:right">Deram certo</th><th style="text-align:right">Limite</th><th style="text-align:right">Erro</th></tr></thead><tbody>' + L.map(function(l){ var tot = (l.ok || 0) + (l.limite || 0) + (l.erro || 0); return '<tr><td data-r="Fonte">' + esc(l.fonte) + '</td><td class="c" data-r="Deram certo" style="text-align:right">' + (tot ? Math.round(l.ok / tot * 100) : 0) + '% de ' + tot.toLocaleString('pt-BR') + '</td><td class="c" data-r="Limite" style="text-align:right">' + (l.limite || 0).toLocaleString('pt-BR') + '</td><td class="c" data-r="Erro" style="text-align:right">' + (l.erro || 0).toLocaleString('pt-BR') + '</td></tr>'; }).join('') + '</tbody></table>' : '';
      if (!F.length) { tab.innerHTML = '<p class="vazio">Ainda sem medição: ela começa a contar quando alguém fica com o site aberto.</p>' + lt; return; }
      tab.innerHTML = '<table class="t"><thead><tr><th>Fonte</th><th style="text-align:right">Típico</th><th style="text-align:right">Nas piores</th><th style="text-align:right">Em até 2 min</th><th style="text-align:right">Notícias</th></tr></thead><tbody>' + F.map(function(l){
        return '<tr><td data-r="Fonte">' + esc(l.fonte) + '</td><td class="c" data-r="Típico" style="text-align:right">' + tempo(l.mediana) + '</td><td class="c" data-r="Nas piores" style="text-align:right">' + tempo(l.p90) + '</td><td class="c" data-r="Em até 2 min" style="text-align:right">' + Math.round(l.ate2min * 100) + '%</td><td class="c" data-r="Notícias" style="text-align:right">' + l.n.toLocaleString('pt-BR') + '</td></tr>';
      }).join('') + '</tbody></table>' + lt;
    }).catch(function(){ tab.innerHTML = '<p class="vazio">Não foi possível carregar a medição.</p>'; });
  }
  function passe(){
    var tab = document.getElementById('passe-tab'), res = document.getElementById('passe-res');
    fetch('/api/admin/passe', { credentials: 'same-origin' }).then(function(r){ return r.json(); }).then(function(j){
      var L = j.linhas || [], hoje = new Date(), sete = new Date(hoje.getTime() - 6 * 864e5).toISOString().slice(0, 10), soma = {};
      L.forEach(function(l){ if (l.dia >= sete) soma[l.motivo] = (soma[l.motivo] || 0) + l.n; });
      var nomes = { faltou: 'Sem passe', invalido: 'Passe falso', vencido: 'Passe vencido', vitrine: 'Páginas públicas', 'sem-chave': 'Sem conferir' };
      res.innerHTML = Object.keys(nomes).filter(function(k){ return soma[k]; }).map(function(k){ return '<div class="kpi" style="cursor:default"><small>' + nomes[k] + '</small><strong>' + soma[k].toLocaleString('pt-BR') + '</strong><em>últimos 7 dias</em></div>'; }).join('');
      var nota = j.locais ? '<p class="d" style="margin:0 0 10px">Fora da conta: ' + j.locais.toLocaleString('pt-BR') + ' pedidos de testes do site no próprio computador (127.0.0.1), nos últimos 14 dias.</p>' : '';
      if (!L.length) { tab.innerHTML = nota + '<p class="vazio">Nenhum pedido sem passe nos últimos 14 dias.</p>'; return; }
      tab.innerHTML = nota + '<table class="t"><thead><tr><th>Dia</th><th>Rota</th><th>Motivo</th><th>De onde</th><th style="text-align:right">Vezes</th></tr></thead><tbody>' + L.map(function(l){
        return '<tr><td class="c" data-r="Dia">' + esc(l.dia.split('-').reverse().join('/')) + '</td><td data-r="Rota">' + esc(l.rota) + '</td><td class="c" data-r="Motivo">' + esc(l.motivo) + '</td><td class="c" data-r="De onde">' + esc(l.quem) + '</td><td class="c" data-r="Vezes" style="text-align:right">' + l.n.toLocaleString('pt-BR') + '</td></tr>';
      }).join('') + '</tbody></table>';
    }).catch(function(){ tab.innerHTML = '<p class="vazio">Não foi possível carregar o registro.</p>'; });
  }
  // celular (14/11/2026): o menu de abas abre por cima, agrupado como no computador
  function menuAbas(abrir){
    var app = document.querySelector('.app'), b = document.getElementById('menu-abas'), f = document.getElementById('menu-fundo');
    if (!app || !b) return;
    app.classList.toggle('menu-on', !!abrir); b.setAttribute('aria-expanded', abrir ? 'true' : 'false'); f.hidden = !abrir;
  }
  document.getElementById('menu-abas').addEventListener('click', function(){ menuAbas(!document.querySelector('.app').classList.contains('menu-on')); });
  document.getElementById('menu-fundo').addEventListener('click', function(){ menuAbas(false); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') menuAbas(false); });
  document.getElementById('recarregar-cel').addEventListener('click', function(){ document.getElementById('recarregar').click(); });
  // soma das pendências (cadastros + pagamentos) ao lado do nome da aba
  setInterval(function(){
    var n = 0; ['cnt-pessoas', 'cnt-pag'].forEach(function(id){ var el = document.getElementById(id); n += parseInt(el && el.textContent, 10) || 0; });
    var mc = document.getElementById('menu-cnt'); if (mc && mc.textContent !== (n ? String(n) : '')) mc.textContent = n ? String(n) : '';
  }, 1500);
  document.querySelector('.abas').addEventListener('click', function(e){ var b = e.target.closest('button[data-aba]'); if (b) aba(b.dataset.aba); });
  document.getElementById('chips').addEventListener('click', function(e){ var b = e.target.closest('button[data-f]'); if (b) { filtro = b.dataset.f; pessoas(); } });
  raiz.addEventListener('click', function(e){
    var b = e.target.closest('button[data-o]'); if (!b) return;
    var c = b.dataset.o, def = COLS.filter(function(x){ return x[0] === c; })[0][2];
    if (ORD.c !== c) ORD = { c: c, d: def }; else if (ORD.d === def) ORD.d = -def; else ORD = { c: '', d: 1 };
    pessoas();
  });
  document.getElementById('busca').addEventListener('input', pessoas);
  // o navegador preenche a busca sozinho (o gerenciador de senhas acha que é o campo de e-mail das caixas de chave,
  // e ao recarregar a página ele devolve o que estava digitado): começa sempre vazia, a não ser que você esteja digitando nela
  (function(){
    var bq = document.getElementById('busca');
    // só aceita texto depois que você toca nela: campo somente leitura o navegador não preenche
    ['focus', 'pointerdown', 'keydown'].forEach(function(ev){ bq.addEventListener(ev, function(){ bq.removeAttribute('readonly'); }); });
    function limpa(){ if (bq.value && document.activeElement !== bq) { bq.value = ''; pessoas(); } }
    [0, 400, 1200, 2500].forEach(function(t){ setTimeout(limpa, t); });
    window.addEventListener('pageshow', limpa);
  })();
  document.querySelector('main').addEventListener('click', function(e){
    var b = e.target.closest('[data-ir]'); if (!b) return;
    var x = b.dataset.ir.split(':'); aba(x[0], x[1]); window.scrollTo(0, 0);
  });
  // fecha o menu (...) ao clicar fora
  document.addEventListener('click', function(e){ document.querySelectorAll('details.mais[open]').forEach(function(d){ if (!d.contains(e.target)) d.open = false; }); });
  aba(location.hash.slice(1) || 'geral');
  // link com #aba dentro do próprio admin (ou o endereço trocado à mão) também troca de aba (16/11/2026)
  window.addEventListener('hashchange', function(){ var h = location.hash.slice(1); if (h && document.querySelector('.abas button[data-aba="' + h + '"]')) aba(h); });
  document.querySelector('main').addEventListener('click', function(ev){
    var b = ev.target.closest('button[data-a]'); if (!b) return;
    var dm = b.closest('details'); if (dm) dm.open = false;
    var a = b.dataset.a;
    if (a === 'senha') return novaSenha(b);
    if (a === 'acesso') return abrirAcesso(+b.dataset.id);
    if (a === 'zap') return zap(+b.dataset.id);
    if (a === 'hist') return abrirHistorico(+b.dataset.id);
    if ((a === 'excluir' || a === 'bloquear') && !confirm((a === 'excluir' ? 'Excluir de vez o cadastro de ' + b.dataset.n + '? Nome, e-mail e senha são apagados e não dá para desfazer.' : 'Bloquear o acesso de ' + b.dataset.n + '?'))) return;
    b.disabled = true;
    fetch('/api/admin/decidir', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: +b.dataset.id, acao: a }) })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw j; return j; }); })
      .then(function(j){ msg.className = 'msg ok'; msg.textContent = { liberar: 'Acesso liberado para ', recusar: 'Cadastro recusado: ', bloquear: 'Acesso bloqueado: ', excluir: 'Cadastro excluído: ' }[a] + b.dataset.n + (j && j.validade ? ' até ' + dia(j.validade) : '') + '.' + (j && j.email === 'enviado' ? EMAIL.enviado : j && j.email === 'falhou' ? EMAIL.falhou : ''); carregar(); })
      .catch(function(j){ msg.className = 'msg erro'; msg.textContent = (j && j.erro) || 'Não foi possível. Tente de novo.'; b.disabled = false; });
  });
  // janela "Acesso": define o plano/validade de uma pessoa
  var OPC = [
    ['cortesia', 'Cortesia', '1 dia grátis', 0, { dias: 1 }],
    ['basico', 'Básico', '1 mês (Mesa, Notícias, Educação)', 990, { meses: 1 }],
    ['completo', 'Completo', '1 mês (tudo)', 2490, { meses: 1 }],
    ['mensal', 'Mensal antigo', '1 mês', 2490, { meses: 1 }],
    ['semestral', 'Semestral', '6 meses', 13900, { meses: 6 }],
    ['anual', 'Anual', '12 meses', 24990, { meses: 12 }],
    ['sem', 'Sem validade', 'não vence', 0, null],
    ['data', 'Até uma data', 'você escolhe o dia', 0, null]
  ];
  var dlg = document.getElementById('dlg-acesso'), AU = null, AT = 'cortesia';
  // dias da cortesia: você escolhe (1 a 30); o último número usado fica lembrado neste navegador
  function diasCortesia(){ var n = Math.round(+document.getElementById('ac-dias').value); return n >= 1 && n <= 30 ? n : 1; }
  function ajustarCortesia(){ var n = diasCortesia(), o = OPC[0]; o[2] = n + (n === 1 ? ' dia grátis' : ' dias grátis'); o[4] = { dias: n }; }
  try { var cdl = +localStorage.getItem('mm_cortesia_dias'); if (cdl >= 1 && cdl <= 30) document.getElementById('ac-dias').value = cdl; } catch (e) {}
  ajustarCortesia();
  function somar(base, per){ var d = new Date(base), n = d.getUTCDate(); if (per.dias) d.setTime(d.getTime() + per.dias * 864e5); else { d.setUTCMonth(d.getUTCMonth() + per.meses); if (d.getUTCDate() !== n) d.setUTCDate(0); } return d.toISOString(); }
  function vigente(u){ return u.status === 'ativo' && u.expira && u.expira > agora(); }
  function abrirAcesso(id){
    AU = US.filter(function(u){ return u.id === id; })[0]; if (!AU) return;
    AT = AU.status === 'ativo' && AU.plano && AU.plano !== 'cortesia' && AU.plano !== 'sem' && AU.plano !== 'data' ? AU.plano : AU.status === 'ativo' ? 'completo' : 'cortesia';
    // plano que não está na janela (grátis 48h, trimestral antigo): começa no mensal (antes travava e a janela não abria)
    if (!OPC.some(function(o){ return o[0] === AT; })) AT = 'completo';
    document.getElementById('ac-t').textContent = AU.nome;
    document.getElementById('ac-e').textContent = AU.email;
    document.getElementById('ac-hoje').textContent = 'Situação: ' + (SIT[AU.status] || AU.status) + (AU.plano ? ' · ' + (NOMEP[AU.plano] || AU.plano) : '') + ' · ' + (AU.status === 'ativo' ? (AU.expira ? 'vale até ' + dia(AU.expira) : 'sem validade') : AU.status === 'expirado' ? 'venceu ' + dia(AU.expira) : 'sem acesso');
    document.getElementById('ac-ini').hidden = !vigente(AU);
    document.getElementById('ac-somar-d').textContent = vigente(AU) ? dia(AU.expira) : '';
    document.querySelector('input[name=ac-ini][value=hoje]').checked = true;
    document.getElementById('ac-pago').checked = false;
    document.getElementById('ac-data').value = '';
    document.getElementById('ac-msg').textContent = '';
    desenharAcesso();
    dlg.showModal();
  }
  function desenharAcesso(){
    var somarIni = vigente(AU) && document.querySelector('input[name=ac-ini]:checked').value === 'somar';
    var base = somarIni ? AU.expira : agora();
    document.getElementById('ac-opc').innerHTML = OPC.map(function(o){
      var ate = o[4] ? 'até ' + dia(somar(base, o[4])) : o[0] === 'sem' ? 'não vence' : 'escolha abaixo';
      return '<button type="button" class="op" data-t="' + o[0] + '" aria-pressed="' + (AT === o[0]) + '"><b>' + o[1] + '</b><strong>' + (o[3] ? reais(o[3]) : o[0] === 'cortesia' ? 'Grátis' : '—') + '</strong><span>' + o[2] + '</span><em>' + ate + '</em></button>';
    }).join('');
    var o = OPC.filter(function(x){ return x[0] === AT; })[0];
    document.getElementById('ac-dt').hidden = AT !== 'data';
    document.getElementById('ac-cd').hidden = AT !== 'cortesia';
    document.getElementById('ac-ini').style.display = (vigente(AU) && o[4]) ? '' : 'none';
    document.getElementById('ac-pg').hidden = !o[3];
    document.getElementById('ac-pg-v').textContent = o[3] ? reais(o[3]) : '';
  }
  dlg.addEventListener('click', function(e){
    var op = e.target.closest('.op'); if (op) { AT = op.dataset.t; desenharAcesso(); return; }
    if (e.target === dlg || e.target.closest('[data-fechar]')) dlg.close();
  });
  dlg.addEventListener('change', function(e){ if (e.target.name === 'ac-ini') desenharAcesso(); });
  document.getElementById('ac-dias').addEventListener('input', function(){ ajustarCortesia(); desenharAcesso(); try { localStorage.setItem('mm_cortesia_dias', diasCortesia()); } catch (e) {} });
  document.getElementById('ac-salvar').addEventListener('click', function(){
    var b = this, m = document.getElementById('ac-msg');
    var corpo = { id: AU.id, tipo: AT, inicio: document.querySelector('input[name=ac-ini]:checked').value, dias: diasCortesia(), pago: document.getElementById('ac-pago').checked && !document.getElementById('ac-pg').hidden, ate: document.getElementById('ac-data').value };
    if (AT === 'data' && !corpo.ate) { m.textContent = 'Escolha a data.'; return; }
    if (AT === 'sem' && !confirm('Deixar o acesso de ' + AU.nome + ' sem data para terminar?')) return;
    b.disabled = true; m.textContent = '';
    post('/api/admin/acesso', corpo).then(function(j){
      dlg.close(); msg.className = 'msg ok';
      msg.textContent = AU.nome + ': ' + (NOMEP[AT] || AT) + (AT === 'cortesia' ? ' de ' + corpo.dias + (corpo.dias === 1 ? ' dia' : ' dias') : '') + ', ' + (j.expira ? 'acesso até ' + dia(j.expira) : 'acesso sem validade') + '.' + (corpo.pago ? ' Pagamento registrado em Recebido no mês.' : '') + (EMAIL[j.email] || '');
      carregar(); if (corpo.pago) pagamentos();
    }).catch(function(j){ m.textContent = (j && j.erro) || 'Não foi possível. Tente de novo.'; }).then(function(){ b.disabled = false; });
  });
  // celular 5511912345678 -> (11) 91234-5678
  function celFmt(c){ var s = String(c || ''); if (s && !/^55\d{10,11}$/.test(s)) return '+' + s; var d = s.slice(2); return d.length === 11 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7) : d.length === 10 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6) : c; }
  // WhatsApp com a mensagem pronta conforme a situação da pessoa
  function zap(id){
    var u = US.filter(function(x){ return x.id === id; })[0]; if (!u || !u.celular) return;
    var n = String(u.nome).split(' ')[0], site = 'https://mercadomacro.com.br/assinar', t;
    if (u.status === 'expirado') t = 'Oi, ' + n + '! Aqui é o Dante, do Mercado Macro. Seu acesso terminou' + (u.expira ? ' em ' + dia(u.expira) : '') + '. Seus dados e listas continuam guardados. Para voltar, é só escolher um plano em ' + site + ' (no Pix Automático sai por R$ 19,90 por mês e renova sozinho).';
    else if (u.status === 'ativo' && u.expira && (u.plano === 'gratis' || u.plano === 'cortesia' || u.plano === 'degustacao')) {
      // teste grátis/cortesia (23/11/2026): boas-vindas no começo, convite para assinar perto do fim
      var falta = Date.parse(u.expira) - Date.now();
      t = falta > 30 * 3600000
        ? 'Oi, ' + n + '! Aqui é o Dante, do Mercado Macro. Vi que você começou o teste, seja bem-vindo!\\n\\nFiquei curioso: o que te fez testar o Mercado Macro? Pergunto porque estou sempre melhorando o terminal, e saber o que você procura me ajuda muito.\\n\\nUma dica: deixa a aba Notícias aberta durante o pregão. Ela traz as manchetes traduzidas na hora, com o porquê de cada uma importar.'
        : 'Oi, ' + n + ', tudo bem? Aqui é o Dante, do Mercado Macro. Seu teste termina ' + (falta < 0 ? 'hoje' : 'em ' + dia(u.expira)) + '.\\n\\nSe quiser continuar, o plano mensal sai por R$ 19,90 no cartão ou no Pix Automático, e dá para cancelar quando quiser: ' + site + '\\n\\nE se algo não te agradou, me conta? Sua opinião ajuda muito a melhorar o terminal.';
    }
    else if (u.status === 'ativo' && u.expira) t = 'Oi, ' + n + '! Aqui é o Dante, do Mercado Macro. Seu acesso vai até ' + dia(u.expira) + '. Para continuar sem interrupção, é só renovar em ' + site + ' (se renovar antes, o novo período começa depois dessa data). Uma novidade: agora dá para assinar no Pix Automático, por R$ 19,90 por mês, e ele renova sozinho.';
    else if (u.status === 'pendente' || u.status === 'confirmar') t = 'Oi, ' + n + '! Aqui é do Mercado Macro. Recebemos seu pedido de acesso. Para entrar agora, é só escolher um plano em ' + site;
    else t = 'Oi, ' + n + '! Aqui é do Mercado Macro.';
    window.open('https://wa.me/' + u.celular + '?text=' + encodeURIComponent(t), '_blank', 'noopener');
  }
  // histórico da pessoa
  var dh = document.getElementById('dlg-hist');
  var STP = { aguardando: 'aguardando comprovante', enviado: 'comprovante para conferir', aprovado: 'aprovado', recusado: 'recusado', vencido: 'pedido vencido' };
  function abrirHistorico(id){
    var hs = document.getElementById('hs');
    hs.innerHTML = '<p class="vazio">Carregando…</p>'; dh.showModal();
    fetch('/api/admin/historico?id=' + id, { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var u = j.usuario, ev = [];
      ev.push({ q: u.criado, t: 'Pediu acesso (cadastro)' });
      // 30/11/2026: usava só o último login (ultimo_acesso); quem continua logado aparecia parado no dia do login. Agora o mais recente entre login e uso (visto)
      if (ultimo(u)) ev.push({ q: ultimo(u), t: 'Último acesso ao site' });
      j.pagamentos.forEach(function(p){
        ev.push({ q: p.criado, t: 'Gerou o Pix do plano ' + esc(p.nome_plano) + ' (' + reais(p.valor) + ')' + (p.enviado ? '' : ' · ' + (STP[p.status] || p.status)), c: 'pg' });
      });
      j.historico.forEach(function(h){ ev.push({ q: h.quando, t: esc(h.texto), c: /^Pagamento|comprovante/.test(h.texto) ? 'pg' : 'adm' }); });
      ev.sort(function(a, b){ return a.q < b.q ? 1 : -1; });
      var vis = US.filter(function(x){ return x.id === id; })[0] || u;
      hs.innerHTML = '<div class="dl-top"><div><h3 id="hs-t">' + esc(u.nome) + '</h3><p class="e">' + esc(u.email) + (u.celular ? ' · ' + celFmt(u.celular) : '') + '</p></div><button type="button" class="x" data-fechar aria-label="Fechar">&times;</button></div>'
        + '<div class="hs-dados"><div><small>Situação</small><b>' + (u.admin ? 'Administrador' : SIT[vis.status] || vis.status) + '</b></div><div><small>Plano</small><b>' + plano(vis) + '</b></div><div><small>Validade</small><b>' + validade(vis) + '</b></div><div><small>Pagou no total</small><b>' + reais(j.pagamentos.filter(function(p){ return p.status === 'aprovado'; }).reduce(function(a, p){ return a + p.valor; }, 0)) + '</b></div></div>'
        + '<div class="hs-bts">' + botoes(vis, true) + '</div>'
        + '<h2>Linha do tempo</h2><ul class="linha-t">' + ev.map(function(e){ return '<li class="' + (e.c || '') + '"><time>' + data(e.q) + '</time>' + e.t + '</li>'; }).join('') + '</ul>'
        + '<p class="vazio" style="margin-top:6px;font-size:12px">O que o administrador fez aparece a partir de 21/10/2026.</p>';
    }).catch(function(){ hs.innerHTML = '<p class="vazio">Não foi possível carregar o histórico.</p><div class="dl-ac"><button type="button" class="b" data-fechar>Fechar</button></div>'; });
  }
  dh.addEventListener('click', function(e){
    if (e.target === dh || e.target.closest('[data-fechar]')) return dh.close();
    var b = e.target.closest('button[data-a]');
    if (b && b.dataset.a !== 'zap' && b.dataset.a !== 'hist') dh.close();
  });
  document.querySelector('main').addEventListener('click', function(e){ var b = e.target.closest('button[data-h]'); if (b) abrirHistorico(+b.dataset.h); });
  // planilhas (CSV com ; e vírgula decimal, abre direto no Excel em português)
  function baixarCsv(nome, cab, linhas){
    // valor que começa com = + - @ tab ou CR vira texto (o Excel não executa como fórmula)
    var q = function(v){ v = v === null || v === undefined ? '' : String(v); if (/^[=+\\-@\\t\\r]/.test(v)) v = "'" + v; return /[;"\\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var txt = '\ufeff' + [cab].concat(linhas).map(function(l){ return l.map(q).join(';'); }).join('\\r\\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
    a.download = nome + '-' + agora().slice(0, 10) + '.csv'; document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  var num = function(c){ return (c / 100).toFixed(2).replace('.', ','); };
  document.getElementById('csv-pessoas').addEventListener('click', function(){
    baixarCsv('pessoas', ['Nome', 'E-mail', 'Celular', 'Situação', 'Plano', 'Válido até', 'Cadastro', 'Último acesso'], US.filter(function(u){ return !u.admin; }).map(function(u){
      return [u.nome, u.email, u.celular ? celFmt(u.celular) : '', SIT[u.status] || u.status, plano(u), u.expira ? dia(u.expira) : (u.status === 'ativo' ? 'sem validade' : ''), dia(u.criado), ultimo(u) ? data(ultimo(u)) : ''];
    }));
  });
  document.getElementById('csv-pags').addEventListener('click', function(){
    var b = this; b.disabled = true;
    fetch('/api/admin/pagamentos?todos=1', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      baixarCsv('pagamentos', ['Pedido', 'Nome', 'E-mail', 'Plano', 'Valor (R$)', 'Situação', 'Criado', 'Comprovante enviado', 'Decidido', 'Válido até'], j.pagamentos.map(function(p){
        return ['MM' + String(p.id).padStart(6, '0'), p.nome, p.email, p.nome_plano, num(p.valor), STP[p.status] || p.status, data(p.criado), p.enviado ? data(p.enviado) : '', p.decidido ? data(p.decidido) : '', p.validade ? dia(p.validade) : ''];
      }));
    }).catch(function(){ msg.className = 'msg erro'; msg.textContent = 'Não foi possível baixar a planilha.'; }).then(function(){ b.disabled = false; });
  });
  var prov = document.getElementById('prov');
  function novaSenha(b){
    if (!confirm('Criar uma senha nova para ' + b.dataset.n + '? A senha atual dessa pessoa deixa de funcionar.')) return;
    b.disabled = true;
    fetch('/api/admin/decidir', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: +b.dataset.id, acao: 'senha' }) })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw j; return j; }); })
      .then(function(j){
        msg.textContent = '';
        prov.innerHTML = '<div class="caixa prov"><p>Senha nova de <b>' + esc(b.dataset.n) + '</b>:</p>'
          + '<div class="linha"><span class="cod" id="cod">' + esc(j.senha) + '</span><button type="button" id="copiar">Copiar</button><button type="button" id="fechar">Fechar</button></div>'
          + '<p>Mande para a pessoa. Ela entra com essa senha e troca em Ajustes, Conta, Trocar senha. A senha só aparece agora; se perder, é só gerar outra.</p></div>';
        document.getElementById('copiar').onclick = function(){ var t = this; (navigator.clipboard ? navigator.clipboard.writeText(j.senha) : Promise.reject()).then(function(){ t.textContent = 'Copiada'; }, function(){ t.textContent = 'Selecione e copie'; }); };
        document.getElementById('fechar').onclick = function(){ prov.innerHTML = ''; };
        prov.scrollIntoView({ block: 'nearest' });
        b.disabled = false;
      })
      .catch(function(j){ msg.className = 'msg erro'; msg.textContent = (j && j.erro) || 'Não foi possível. Tente de novo.'; b.disabled = false; });
  }

  var av = document.getElementById('avisos');
  function postAviso(corpo){
    return fetch('/api/admin/avisos', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw j; return j; }); });
  }
  function avisos(){
    fetch('/api/admin/avisos', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
      var h;
      if (j.conectado) {
        h = '<div class="caixa"><p>Ligado. Quando alguém pedir acesso, chega uma mensagem no seu Telegram pelo robô <b>@' + esc(j.bot) + '</b>.</p>'
          + '<div class="linha"><button type="button" id="av-teste" style="' + bt + '">Enviar aviso de teste</button><a href="/abertura" style="' + bt + ';text-decoration:none;display:inline-block">Abertura do mercado (imagem)</a><a href="/fechamento" style="' + bt + ';text-decoration:none;display:inline-block">Fechamento do mercado (imagem)</a><button type="button" id="av-resumo" style="' + bt + '">Enviar resumo da semana agora</button><button type="button" id="av-off" style="' + bt + '">Desligar</button></div><p class="d" style="margin:8px 0 0">O fechamento do mercado chega sozinho em dia de pregão às 18h; o resumo da semana, toda segunda às 8h.</p>'
          + '<p style="margin:14px 0 6px"><b>Canal público (divulgação)</b></p>'
          + (j.canal
            ? '<p class="d" style="margin:0 0 8px">Ligado em <a href="https://t.me/' + encodeURIComponent(j.canal.slice(1)) + '" target="_blank" rel="noopener" style="color:var(--accent-text)">' + esc(j.canal) + '</a>. Em dia útil o robô posta sozinho a abertura do mercado (8h00) e o fechamento (18h), com o link do site.</p>'
              + '<label class="d" style="display:flex;gap:8px;align-items:flex-start;margin:0 0 10px"><input type="checkbox" id="av-canal-not"' + (j.canalNoticias ? ' checked' : '') + ' style="margin-top:3px"><span>Postar também as notícias de alto impacto em tempo real (fontes em português, das 7h às 22h, no máximo 2 a cada 15 minutos e 20 por dia, sem repetir assunto).</span></label>'
              + '<div class="linha"><button type="button" id="av-canal-sair" style="' + bt + '">Desligar o canal</button></div>'
            : '<ol style="margin:0 0 8px"><li>No Telegram, crie um canal <b>público</b> (por exemplo, Mercado Macro).</li><li>Nas configurações do canal, em Administradores, adicione o robô <b>@' + esc(j.bot) + '</b>.</li><li>Escreva aqui o usuário do canal:</li></ol>'
              + '<div class="linha"><input id="av-canal" autocomplete="off" spellcheck="false" placeholder="@mercadomacro" style="flex:1;min-width:180px;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:8px 10px;min-height:36px"><button type="button" id="av-canal-ok" style="' + bt + '">Conectar canal</button></div>')
          + '</div>';
      } else if (j.bot) {
        h = '<div class="caixa"><p>Robô <b>@' + esc(j.bot) + '</b> encontrado. Falta um passo:</p><ol>'
          + '<li>No Telegram, abra <a href="https://t.me/' + encodeURIComponent(j.bot) + '" target="_blank" rel="noopener" style="color:var(--accent-text)">@' + esc(j.bot) + '</a> e toque em <b>Iniciar</b>.</li>'
          + '<li>Mande para o robô este código: <b style="font-size:16px;letter-spacing:.12em">' + esc(j.codigo || '') + '</b></li>'
          + '<li>Volte aqui e toque em Conectar. Só a conversa que mandou o código recebe os avisos.</li></ol>'
          + '<div class="linha"><button type="button" id="av-con" style="' + bt + '">Conectar</button><button type="button" id="av-off" style="' + bt + '">Usar outro robô</button></div></div>';
      } else {
        h = '<div class="caixa"><p>Receba uma mensagem no Telegram sempre que alguém pedir acesso. Para ligar:</p><ol>'
          + '<li>No Telegram, abra <a href="https://t.me/BotFather" target="_blank" rel="noopener" style="color:var(--accent-text)">@BotFather</a> e mande <b>/newbot</b>.</li>'
          + '<li>Ele pede um nome (por exemplo, Avisos Mercado Macro) e depois um usuário terminado em bot (por exemplo, avisos_mercadomacro_bot).</li>'
          + '<li>Ele responde com um token, uma linha parecida com 1234567890:AAH... Copie e cole aqui:</li></ol>'
          + '<div class="linha"><input id="av-token" aria-label="Token do robô do Telegram" autocomplete="off" spellcheck="false" placeholder="cole o token aqui" style="flex:1;min-width:220px;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:8px 10px;min-height:36px"><button type="button" id="av-salvar" style="' + bt + '">Salvar</button></div>'
          + '<p>O token fica guardado só no servidor do site e não aparece de novo nesta página.</p></div>';
      }
      av.innerHTML = h + '<p class="msg" id="av-msg"></p>';
      var am = document.getElementById('av-msg');
      function diz(ok, t){ am.className = 'msg ' + (ok ? 'ok' : 'erro'); am.textContent = t; }
      function acao(corpo, bt, depois){ if (bt) bt.disabled = true; diz(true, 'Aguarde…');
        postAviso(corpo).then(function(){ diz(true, ''); depois(); }, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); }).then(function(){ if (bt) bt.disabled = false; }); }
      var el;
      if ((el = document.getElementById('av-salvar'))) el.onclick = function(){ acao({ acao: 'token', token: document.getElementById('av-token').value }, this, avisos); };
      if ((el = document.getElementById('av-con'))) el.onclick = function(){ acao({ acao: 'conectar' }, this, avisos); };
      if ((el = document.getElementById('av-off'))) el.onclick = function(){ if (confirm('Desligar os avisos pelo Telegram?')) acao({ acao: 'desligar' }, this, avisos); };
      if ((el = document.getElementById('av-resumo'))) el.onclick = function(){ acao({ acao: 'resumo' }, this, function(){ diz(true, 'Resumo enviado. Confira o Telegram.'); }); };
      if ((el = document.getElementById('av-canal-ok'))) el.onclick = function(){ acao({ acao: 'canal', canal: document.getElementById('av-canal').value }, this, avisos); };
      if ((el = document.getElementById('av-canal-not'))) el.onchange = function(){ var on = this.checked; acao({ acao: 'canal-noticias', ligar: on }, null, function(){ diz(true, on ? 'Notícias no canal ligadas.' : 'Notícias no canal desligadas.'); }); };
      if ((el = document.getElementById('av-canal-sair'))) el.onclick = function(){ if (confirm('Parar de postar no canal público?')) acao({ acao: 'canal-sair' }, this, avisos); };
      if ((el = document.getElementById('av-teste'))) el.onclick = function(){ acao({ acao: 'teste' }, this, function(){ diz(true, 'Aviso enviado. Confira o Telegram.'); }); };
    }).catch(function(){ av.innerHTML = '<p class="vazio">Não foi possível carregar os avisos.</p>'; });
  }
  var em = document.getElementById('email');
  var ESTADO = { verified: 'verificado', pending: 'aguardando verificação', not_started: 'ainda não verificado', failed: 'falhou a verificação', ausente: 'não adicionado no Resend', desconhecido: 'não consegui consultar (chave só de envio)' };
  function postEmail(corpo){
    return fetch('/api/admin/email', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw j; return j; }); });
  }
  function email(){
    fetch('/api/admin/email', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
      var h;
      if (j.ligado) {
        var okDom = j.dominio === 'verified' || j.dominio === 'desconhecido';
        h = '<div class="caixa"><p>Ligado. Quando você toca em Liberar, a pessoa recebe um e-mail de <b>' + esc(j.de) + '</b> avisando que o acesso foi liberado, com o link para entrar.</p>'
          + '<p>Domínio mercadomacro.com.br no Resend: <b>' + esc(ESTADO[j.dominio] || j.dominio) + '</b>.' + (okDom ? '' : ' Enquanto o domínio não estiver verificado, o Resend não entrega os e-mails. No resend.com, abra Domains, mercadomacro.com.br, e use a configuração automática com a Cloudflare.') + '</p>'
          + '<div class="linha"><button type="button" id="em-teste" style="' + bt + '">Enviar e-mail de teste para mim</button><button type="button" id="em-ass" style="' + bt + '">Testar e-mails da assinatura</button><button type="button" id="em-off" style="' + bt + '">Desligar</button></div></div>';
      } else {
        h = '<div class="caixa"><p>Mande um e-mail automático para a pessoa quando você liberar o acesso. Para ligar:</p><ol>'
          + '<li>Crie uma conta grátis em <a href="https://resend.com/signup" target="_blank" rel="noopener" style="color:var(--accent-text)">resend.com</a>.</li>'
          + '<li>Em <b>Domains</b>, adicione <b>mercadomacro.com.br</b> e escolha a configuração automática com a Cloudflare (ela cria os registros de DNS sozinha).</li>'
          + '<li>Em <b>API Keys</b>, crie uma chave (pode ser só de envio). Ela começa com re_. Copie e cole aqui:</li></ol>'
          + '<div class="linha"><input id="em-chave" autocomplete="off" spellcheck="false" placeholder="cole a chave re_..." style="flex:1;min-width:220px;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:8px 10px;min-height:36px"><button type="button" id="em-salvar" style="' + bt + '">Salvar</button></div>'
          + '<p>A chave fica guardada só no servidor do site e não aparece de novo nesta página.</p></div>';
      }
      em.innerHTML = h + '<p class="msg" id="em-msg"></p>';
      var m = document.getElementById('em-msg');
      function diz(ok, t){ m.className = 'msg ' + (ok ? 'ok' : 'erro'); m.textContent = t; }
      function acao(corpo, b, depois){ if (b) b.disabled = true; diz(true, 'Aguarde…');
        postEmail(corpo).then(function(r){ diz(true, ''); depois(r); }, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); }).then(function(){ if (b) b.disabled = false; }); }
      var el;
      if ((el = document.getElementById('em-salvar'))) el.onclick = function(){ acao({ acao: 'chave', chave: document.getElementById('em-chave').value }, this, email); };
      if ((el = document.getElementById('em-off'))) el.onclick = function(){ if (confirm('Desligar o e-mail de acesso liberado?')) acao({ acao: 'desligar' }, this, email); };
      if ((el = document.getElementById('em-ass'))) el.onclick = function(){ acao({ acao: 'teste-assinatura' }, this, function(r){ diz(true, 'Enviados 3 e-mails para ' + r.para + ': vence em 3 dias, acesso terminou e pagamento confirmado. Confira a caixa de entrada (e o spam).'); }); };
      if ((el = document.getElementById('em-teste'))) el.onclick = function(){ acao({ acao: 'teste' }, this, function(r){ diz(true, 'E-mail de teste enviado para ' + r.para + '. Confira a caixa de entrada (e o spam).'); }); };
    }).catch(function(){ em.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  var ia = document.getElementById('assistente');
  function assistente(){
    fetch('/api/admin/assistente', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
      var inp = 'flex:1;min-width:200px;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:8px 10px;min-height:36px';
      ia.innerHTML = (j.ligado
        ? '<div class="caixa"><p>Ligado' + (j.desde ? ' desde ' + data(j.desde) : '') + '. Quem está logado vê o botão Assistente e pode fazer 25 perguntas por dia; você não tem limite.' + (j.modelo ? ' Modelo em uso: ' + esc(j.modelo) + '.' : '') + ' O botão Testar mede quanto cada modelo demora.</p><div class="linha"><button type="button" id="ia-testar" style="' + bt + '">Testar</button><button type="button" id="ia-off" style="' + bt + '">Desligar e apagar a chave</button></div><div id="ia-res"></div></div>'
        : '<div class="caixa"><p>Cole a chave da API do Gemini (Google AI Studio, botão "Get API key"). Na faixa grátis o Google limita os pedidos por dia e pode usar as conversas para melhorar os produtos dele; a página de privacidade avisa isso.</p>'
          + '<div class="linha"><input id="ia-chave" aria-label="Chave da API do Gemini" type="text" data-segredo autocomplete="off" spellcheck="false" placeholder="chave da API do Gemini" style="' + inp + '"><button type="button" id="ia-salvar" style="' + bt + '">Salvar e conferir</button></div>'
          + '<p>Fica guardada só no servidor do site e não aparece de novo nesta página.</p></div>') + '<p class="msg" id="ia-msg"></p>';
      var m = document.getElementById('ia-msg');
      function diz(ok, t){ m.className = 'msg ' + (ok ? 'ok' : 'erro'); m.textContent = t; }
      function acao(corpo, b, depois){ if (b) b.disabled = true; diz(true, 'Aguarde…');
        fetch('/api/admin/assistente', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
          .then(function(r){ return r.json().then(function(x){ if (!r.ok) throw x; return x; }); })
          .then(function(r){ diz(true, ''); depois(r); }, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); }).then(function(){ if (b) b.disabled = false; }); }
      var el;
      if ((el = document.getElementById('ia-salvar'))) el.onclick = function(){ acao({ acao: 'chave', chave: document.getElementById('ia-chave').value }, this, assistente); };
      if ((el = document.getElementById('ia-off'))) el.onclick = function(){ if (confirm('Desligar o assistente e apagar a chave do Gemini?')) acao({ acao: 'desligar' }, this, assistente); };
      if ((el = document.getElementById('ia-testar'))) el.onclick = function(){ acao({ acao: 'testar' }, this, function(r){
        var res = document.getElementById('ia-res');
        res.innerHTML = '<p style="margin-top:10px">Pergunta de teste: "Em uma frase: o que é a taxa Selic?"</p><table style="width:100%;border-collapse:collapse;font-size:13px"><tr><th style="text-align:left;padding:6px 4px">Modelo</th><th style="text-align:right;padding:6px 4px">Tempo</th><th style="text-align:left;padding:6px 4px">Resultado</th><th></th></tr>'
          + r.resultados.map(function(x){
            var usado = x.modelo === r.preferido;
            return '<tr style="border-top:1px solid var(--line-2)"><td style="padding:6px 4px;white-space:nowrap">' + esc(x.modelo) + '</td><td style="padding:6px 4px;text-align:right;white-space:nowrap">' + (x.ms / 1000).toFixed(1).replace('.', ',') + ' s</td><td style="padding:6px 4px">' + (x.ok ? esc(x.resposta) : '<span style="color:var(--down)">' + esc(x.erro) + '</span>') + '</td><td style="padding:6px 4px;white-space:nowrap">'
              + (usado ? '<b>em uso</b>' : x.ok ? '<button type="button" data-preferir="' + esc(x.modelo) + '" style="' + bt + '">Usar este</button>' : '') + '</td></tr>';
          }).join('') + '</table>';
        res.querySelectorAll('[data-preferir]').forEach(function(bb){ bb.onclick = function(){ acao({ acao: 'preferir', modelo: bb.getAttribute('data-preferir') }, bb, function(){ diz(true, 'Pronto: o assistente usa ' + bb.getAttribute('data-preferir') + ' primeiro.'); document.getElementById('ia-testar').click(); }); }; });
      }); };
    }).catch(function(){ ia.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  var st = document.getElementById('stripe');
  function stripeBox(){
    fetch('/api/admin/stripe', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
      var inp = 'flex:1;min-width:200px;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:8px 10px;min-height:36px';
      st.innerHTML = (j.ligado
        ? '<div class="caixa"><p>Ligado' + (j.desde ? ' desde ' + data(j.desde) : '') + ', <b>' + (j.modo === 'real' ? 'modo real' : 'modo de teste (nenhum cartão é cobrado de verdade)') + '</b>. Em /assinar: cartão com renovação automática (mensal, semestral e anual)' + (j.pixStripe ? ', Pix Automático (renova sozinho, mesmo preço do cartão) e Pix de pagamento único (1 mês e 6 meses), tudo aprovado sozinho' : '; o Pix pelo Stripe está desligado, então o Pix usa o QR Code manual abaixo') + '.</p>'
          + '<p>Renovação automática ativa: <b>' + j.assinantes + '</b> (' + (j.assinantes - (j.pixAuto || 0)) + ' no cartão, ' + (j.pixAuto || 0) + ' no Pix Automático).</p>'
          + (j.ultimoErro && j.ultimoErro.msg ? '<p class="d">Último erro do Stripe no Pix (' + data(j.ultimoErro.quando) + '): ' + esc(j.ultimoErro.msg) + '</p>' : '')
          + '<div class="linha"><input id="st-chave" aria-label="Trocar a chave do Stripe" type="text" data-segredo autocomplete="off" spellcheck="false" placeholder="trocar a chave (sk_live_...)" style="' + inp + '"><button type="button" id="st-salvar" style="' + bt + '">Trocar</button><button type="button" id="st-off" style="' + bt + '">Desligar</button></div></div>'
        : '<div class="caixa"><p>Cole a chave secreta do Stripe (no painel do Stripe: Desenvolvedores, Chaves de API, "Chave secreta", começa com sk_live_ ou sk_test_ para testar). O site confere a chave e cria sozinho o aviso de pagamentos (webhook).</p>'
          + '<div class="linha"><input id="st-chave" aria-label="Chave secreta do Stripe" type="text" data-segredo autocomplete="off" spellcheck="false" placeholder="sk_live_..." style="' + inp + '"><button type="button" id="st-salvar" style="' + bt + '">Salvar e conferir</button></div>'
          + '<p>Fica guardada só no servidor do site e não aparece de novo nesta página.</p></div>') + '<p class="msg" id="st-msg"></p>';
      var m = document.getElementById('st-msg');
      function diz(ok, t){ m.className = 'msg ' + (ok ? 'ok' : 'erro'); m.textContent = t; }
      function acao(corpo, b){ if (b) b.disabled = true; diz(true, 'Aguarde…');
        fetch('/api/admin/stripe', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
          .then(function(r){ return r.json().then(function(x){ if (!r.ok) throw x; return x; }); })
          .then(function(){ stripeBox(); }, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); if (b) b.disabled = false; }); }
      var el;
      if ((el = document.getElementById('st-salvar'))) el.onclick = function(){ acao({ acao: 'chave', chave: document.getElementById('st-chave').value }, this); };
      if ((el = document.getElementById('st-off'))) el.onclick = function(){ if (confirm('Desligar o pagamento com cartão? Quem já assina continua sendo cobrado pelo Stripe, mas o site deixa de receber os avisos.')) acao({ acao: 'desligar' }, this); };
    }).catch(function(){ st.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  var cp = document.getElementById('capital');
  function postCap(corpo){
    return fetch('/api/admin/capital', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw j; return j; }); });
  }
  function capital(){
    fetch('/api/admin/capital', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
      var inp = 'flex:1;min-width:200px;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:8px 10px;min-height:36px';
      var h;
      if (j.ligado) {
        h = '<div class="caixa"><p>Chave salva (login ' + esc(j.login) + ', conta ' + (j.ambiente === 'real' ? '<b>real</b>' : 'demo') + '). O botão abaixo mostra quais ativos a Capital.com tem e o preço agora. Nada aparece no site ainda.</p>'
          + '<div class="linha"><button type="button" id="cp-testar" style="' + bt + '">Testar</button><button type="button" id="cp-off" style="' + bt + '">Apagar chave</button></div><div id="cp-res"></div></div>';
      } else {
        h = '<div class="caixa"><p>Para testar as cotações da Capital.com. Na Capital.com, em Configurações, API, gere uma chave com uma <b>senha personalizada</b> (diferente da senha da conta). Use de preferência a <b>conta demo</b>: com esses dados dá para operar a conta.</p>'
          + '<div class="linha"><input id="cp-chave" aria-label="Chave da API da Capital.com" autocomplete="off" spellcheck="false" placeholder="chave da API" style="' + inp + '"></div>'
          + '<div class="linha"><input id="cp-login" aria-label="E-mail de login da Capital.com" autocomplete="off" spellcheck="false" placeholder="e-mail de login da Capital.com" style="' + inp + '"></div>'
          + '<div class="linha"><input id="cp-senha" aria-label="Senha personalizada da API" type="text" data-segredo autocomplete="off" spellcheck="false" placeholder="senha personalizada da API" style="' + inp + '"></div>'
          + '<div class="linha"><select id="cp-amb" aria-label="Ambiente da conta Capital.com" style="' + inp + ';flex:0 0 auto"><option value="demo">Conta demo (recomendado)</option><option value="real">Conta real</option></select><button type="button" id="cp-salvar" style="' + bt + '">Salvar e conferir</button></div>'
          + '<p>Fica guardado só no servidor do site e não aparece de novo nesta página.</p></div>';
      }
      cp.innerHTML = h + '<p class="msg" id="cp-msg"></p>';
      var m = document.getElementById('cp-msg');
      function diz(ok, t){ m.className = 'msg ' + (ok ? 'ok' : 'erro'); m.textContent = t; }
      function acao(corpo, b, depois){ if (b) b.disabled = true; diz(true, 'Aguarde…');
        postCap(corpo).then(function(r){ diz(true, ''); depois(r); }, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); }).then(function(){ if (b) b.disabled = false; }); }
      var el;
      if ((el = document.getElementById('cp-salvar'))) el.onclick = function(){
        var amb = document.getElementById('cp-amb').value;
        if (amb === 'real' && !confirm('Usar a conta REAL? Com esses dados dá para operar a conta. A conta demo é mais segura para isso.')) return;
        acao({ acao: 'chave', chave: document.getElementById('cp-chave').value, login: document.getElementById('cp-login').value, senha: document.getElementById('cp-senha').value, ambiente: amb }, this, capital); };
      if ((el = document.getElementById('cp-off'))) el.onclick = function(){ if (confirm('Apagar a chave da Capital.com do servidor?')) acao({ acao: 'desligar' }, this, capital); };
      if ((el = document.getElementById('cp-testar'))) el.onclick = function(){ acao({ acao: 'testar' }, this, function(r){
        var t = '<table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-top:10px"><tr style="color:var(--text-3);text-align:left"><th>Busca</th><th>Ativo (código)</th><th>Situação</th><th style="text-align:right">Compra / venda</th></tr>';
        r.achados.forEach(function(a){
          if (!a.itens.length) t += '<tr><td>' + esc(a.termo) + '</td><td colspan="3" style="color:var(--text-3)">não encontrado</td></tr>';
          a.itens.forEach(function(x, i){ t += '<tr style="border-top:1px solid var(--line)"><td>' + (i ? '' : esc(a.termo)) + '</td><td>' + esc(x.nome) + ' <span style="color:var(--text-3)">(' + esc(x.epic) + ')</span></td><td>' + esc(x.situacao || '—') + '</td><td style="text-align:right">' + (x.compra == null ? '—' : esc(x.compra) + ' / ' + esc(x.venda)) + '</td></tr>'; });
        });
        document.getElementById('cp-res').innerHTML = t + '</table>';
      }); };
    }).catch(function(){ cp.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  var pg = document.getElementById('pags');
  function pagamentos(){
    // faturas pagas no cartão que não acharam a conta (04/11/2026): vêm do /api/admin/stripe
    var orf = fetch('/api/admin/stripe', { credentials: 'same-origin' }).then(function(r){ return r.ok ? r.json() : {}; }).then(function(x){ return x.orfas || []; }, function(){ return []; });
    fetch('/api/admin/pagamentos', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){ return orf.then(function(o){ ORF = o; return j; }); }).then(function(j){
      PG = j.pagamentos; MES = j.mes || null; geral();
      var abertos = j.pagamentos.filter(function(p){ return p.status === 'enviado'; }), feitos = j.pagamentos.filter(function(p){ return p.status !== 'enviado'; });
      var linha = function(p){
        return '<div class="u"><div class="q"><div class="n">' + esc(p.nome) + ' · ' + esc(p.nome_plano) + ' ' + reais(p.valor) + '</div><div class="e">' + esc(p.email) + '</div>'
          + '<div class="d">Pedido MM' + String(p.id).padStart(6, '0') + (p.pix_stripe ? ' · pago no Pix (Stripe)' : p.pix_auto ? ' · pago no Pix Automático (Stripe)' : p.cartao ? ' · pago no cartão (Stripe)' : p.enviado ? ' · comprovante enviado ' + data(p.enviado) : ' · registrado por você') + (p.status === 'aprovado' ? ' · aprovado, vale até ' + dia(p.validade) : p.status === 'recusado' ? ' · não confirmado' : '') + '</div></div>'
          + '<div class="bts">' + (p.tem_arq ? '<a href="/api/admin/comprovante?id=' + p.id + '" target="_blank" rel="noopener"><button type="button">Ver comprovante</button></a>' : '')
          + (p.status === 'enviado' ? '<button type="button" class="lib" data-pg="aprovar" data-id="' + p.id + '" data-n="' + esc(p.nome) + '">Aprovar</button><button type="button" data-pg="recusar" data-id="' + p.id + '" data-n="' + esc(p.nome) + '">Recusar</button>' : '') + '</div></div>';
      };
      var inpO = 'flex:1;min-width:180px;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:7px 10px;min-height:36px';
      var orfasH = ORF.length ? '<h2>Pagos no cartão sem conta<b>' + ORF.length + '</b></h2><p class="d" style="margin:0 0 8px">O Stripe recebeu, mas o site não achou a conta. Escreva o e-mail da conta certa e clique em Ligar: o acesso é liberado na hora e as próximas renovações já caem na conta.</p><div class="lista">'
        + ORF.map(function(x){ return '<div class="u"><div class="q"><div class="n">' + esc(x.nome_plano) + ' ' + reais(x.valor) + ' · ' + data(x.criado) + '</div><div class="e">E-mail no Stripe: ' + esc(x.email || '—') + '</div>'
          + '<div class="linha" style="margin-top:6px"><input data-orf-email="' + x.id + '" type="email" aria-label="E-mail da conta" placeholder="e-mail da conta no site" value="' + esc(x.email || '') + '" style="' + inpO + '"></div></div>'
          + '<div class="bts"><button type="button" class="lib" data-orf="ligar" data-id="' + x.id + '">Ligar e liberar</button><button type="button" data-orf="ignorar" data-id="' + x.id + '">Ignorar</button></div></div>'; }).join('') + '</div>' : '';
      pg.innerHTML = orfasH + '<h2>Pagamentos para conferir<b>' + abertos.length + '</b></h2><div class="lista">' + (abertos.length ? abertos.map(linha).join('') : '<p class="vazio">Nenhum comprovante de Pix manual para conferir. Pagamentos pelo Stripe (cartão, Pix e Pix Automático) são aprovados sozinhos e aparecem na lista abaixo.</p>') + '</div>'
        + (feitos.length ? '<details style="margin-top:8px"><summary style="cursor:pointer;color:var(--text-3);font-size:12.5px">Decididos nos últimos 60 dias (' + feitos.length + ')</summary><div class="lista" style="margin-top:8px">' + feitos.map(linha).join('') + '</div></details>' : '');
    }).catch(function(){ pg.innerHTML = '<p class="vazio">Não foi possível carregar os pagamentos.</p>'; });
  }
  pg.addEventListener('click', function(ev){
    var o = ev.target.closest('button[data-orf]');
    if (o) {
      var ac = o.dataset.orf, em = (pg.querySelector('[data-orf-email="' + o.dataset.id + '"]') || {}).value || '';
      if (!confirm(ac === 'ligar' ? 'Ligar este pagamento à conta ' + em + ' e liberar o acesso?' : 'Ignorar este pagamento? Use só se ele já foi resolvido de outro jeito (por exemplo, reembolsado no Stripe).')) return;
      o.disabled = true;
      post('/api/admin/stripe', { acao: ac, id: +o.dataset.id, email: em }).then(function(j){
        msg.className = 'msg ok'; msg.textContent = ac === 'ligar' ? (j.repetido ? 'Esse pagamento já estava na conta de ' + j.nome + '.' : 'Pronto: ' + j.nome + ' tem acesso até ' + dia(j.validade) + '.') : 'Pagamento ignorado.';
        if (j.stripeFalhou) { msg.className = 'msg erro'; msg.textContent += ' Mas o Stripe não aceitou a marcação da conta na assinatura: as próximas renovações podem voltar para esta lista, e aí é só ligar de novo.'; }
        pagamentos(); carregar();
      }).catch(function(j){ msg.className = 'msg erro'; msg.textContent = (j && j.erro) || 'Não foi possível. Tente de novo.'; o.disabled = false; });
      return;
    }
    var b = ev.target.closest('button[data-pg]'); if (!b) return;
    var a = b.dataset.pg;
    if (!confirm((a === 'aprovar' ? 'Aprovar o pagamento de ' : 'Recusar o pagamento de ') + b.dataset.n + '?' + (a === 'aprovar' ? ' Confira antes se o valor entrou na sua conta.' : ''))) return;
    b.disabled = true;
    post('/api/admin/pagamentos', { id: +b.dataset.id, acao: a }).then(function(j){
      msg.className = 'msg ok'; msg.textContent = (a === 'aprovar' ? 'Pagamento aprovado: ' + b.dataset.n + ' tem acesso até ' + dia(j.validade) + '.' : 'Pagamento recusado.') + (EMAIL[j.email] || '');
      pagamentos(); carregar();
    }).catch(function(j){ msg.className = 'msg erro'; msg.textContent = (j && j.erro) || 'Não foi possível. Tente de novo.'; b.disabled = false; });
  });
  var px = document.getElementById('pix');
  function pix(){
    fetch('/api/admin/pix', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
      var inp = 'flex:1;min-width:200px;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:8px 10px;min-height:36px';
      var h = '<div class="caixa">' + (j.chave ? '<p>Pix manual ligado, na chave <b>' + esc(j.chave) + '</b> (' + esc(j.nome) + ', ' + esc(j.cidade) + '). Com o Pix pelo Stripe ligado (quadro Cartão e Pix), quem assina paga pelo Stripe e o acesso libera sozinho; este QR Code na sua chave fica de reserva, para quando o Stripe não estiver disponível, e o comprovante cai em Pagamentos para você conferir.</p><p class="d">Preços: Pix único 1 mês R$ 24,90 e 6 meses R$ 139,00. Cartão e Pix Automático (renovam sozinhos): R$ 19,90 por mês, R$ 99,90 por 6 meses e R$ 179,90 por 12 meses. 48 horas grátis para quem nunca usou nem assinou; degustação de 7 dias por R$ 4,99 para quem nunca pagou.</p>' + (j.alterada ? '<p class="d">Última troca da chave: ' + data(j.alterada) + '. Toda troca avisa no seu Telegram.</p>' : '') + '<p>Para trocar, preencha de novo:</p>'
          : '<p>Para as pessoas pagarem a assinatura pelo Pix, preencha a chave que vai receber e o nome e a cidade como aparecem no seu banco. Celular: escreva com +55 ou com o DDD entre parênteses.</p>')
        + '<div class="linha"><input id="px-chave" aria-label="Chave Pix" autocomplete="off" spellcheck="false" placeholder="chave Pix" style="' + inp + '"></div>'
        + '<div class="linha"><input id="px-nome" aria-label="Nome de quem recebe" autocomplete="off" placeholder="nome de quem recebe" maxlength="25" style="' + inp + '"><input id="px-cidade" aria-label="Cidade de quem recebe" autocomplete="off" placeholder="cidade" maxlength="15" style="' + inp + ';flex:0 1 160px;min-width:120px"></div>'
        + '<div class="linha"><button type="button" id="px-salvar" style="' + bt + '">Salvar</button>' + (j.chave ? '<button type="button" id="px-off" style="' + bt + '">Desligar o Pix</button>' : '') + '</div></div>';
      px.innerHTML = h + '<p class="msg" id="px-msg"></p>';
      var m = document.getElementById('px-msg');
      function diz(ok, t){ m.className = 'msg ' + (ok ? 'ok' : 'erro'); m.textContent = t; }
      document.getElementById('px-salvar').onclick = function(){ var b = this; b.disabled = true;
        post('/api/admin/pix', { chave: document.getElementById('px-chave').value, nome: document.getElementById('px-nome').value, cidade: document.getElementById('px-cidade').value })
          .then(function(){ pix(); }, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); b.disabled = false; }); };
      var off = document.getElementById('px-off');
      if (off) off.onclick = function(){ if (confirm('Desligar o pagamento por Pix? A página de assinatura deixa de mostrar o QR Code.')) post('/api/admin/pix', { acao: 'desligar' }).then(pix); };
    }).catch(function(){ px.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  var cm = document.getElementById('com');
  // pop-up de novidades (15/11/2026): escrever, ver a prévia, publicar, ligar e desligar, e os números
  var ABAS_POP = [['', 'Sem botão'], ['tab:market-panel', 'Aba Mercado'], ['tab:mesa-panel', 'Aba Mesa'], ['tab:news-panel', 'Aba Notícias'], ['tab:watch-panel', 'Aba Watchlist'],
    ['tab:calendar-panel', 'Aba Calendário'], ['tab:analysis-panel', 'Aba Macro e Fluxo'], ['tab:fund-panel', 'Aba Fundamentos'], ['tab:indicators-panel', 'Aba Indicadores'],
    ['tab:weekly-panel', 'Aba Resumo semanal'], ['tab:heatmap-panel', 'Aba Mapa de Calor'], ['tab:edu-panel', 'Aba Educação'], ['link', 'Outro endereço…']];
  function popTexto(t){ // **negrito**, linhas com "- " viram lista, linha em branco separa parágrafos
    var linhas = esc(t).replace(/\\*\\*(.+?)\\*\\*/g, '<b>$1</b>').split('\\n'), out = '', lista = false;
    linhas.forEach(function(l){
      if (/^\\s*[-•]\\s+/.test(l)) { if (!lista) { out += '<ul>'; lista = true; } out += '<li>' + l.replace(/^\\s*[-•]\\s+/, '') + '</li>'; return; }
      if (lista) { out += '</ul>'; lista = false; }
      out += l.trim() ? '<p>' + l + '</p>' : '';
    });
    return out + (lista ? '</ul>' : '');
  }
  function popPrevia(d){
    var f = document.createElement('div'); f.className = 'pop-fundo';
    f.innerHTML = '<div class="pop-card" role="dialog" aria-modal="true"><button type="button" class="pop-x" aria-label="Fechar prévia">✕</button><span class="pop-tag">✨ Novidade no site</span><h3>' + esc(d.titulo || 'Título') + '</h3><div class="pop-tx">' + popTexto(d.texto || 'Texto do aviso.') + '</div><div class="pop-bts">'
      + (d.botao ? '<button type="button" class="pop-b1">' + esc(d.botao) + '</button>' : '') + '<button type="button" class="pop-b2">Entendi</button></div><p class="pop-nota">Prévia: é assim que o assinante vê.</p></div>';
    // fecha no ✕, nos botões, tocando fora ou no Esc (15/11/2026: com texto longo no celular não havia como sair)
    function sai(){ f.remove(); document.removeEventListener('keydown', tecla); }
    function tecla(e){ if (e.key === 'Escape') sai(); }
    f.addEventListener('click', function(e){ if (e.target === f || (e.target.closest && e.target.closest('button'))) sai(); });
    document.addEventListener('keydown', tecla);
    document.body.appendChild(f);
  }
  function popupAdm(){
    var el = document.getElementById('pop'); if (!el) return;
    fetch('/api/admin/popup', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var p = j.popup || {}, st = j.stats || {};
      var alvoSel = !p.alvo ? '' : /^tab:/.test(p.alvo) ? p.alvo : 'link';
      // passou da data de "Mostrar até": não aparece mais para ninguém (16/11/2026)
      var encerrado = !!(p.ate && Date.now() > Date.parse(p.ate + 'T23:59:59-03:00'));
      el.innerHTML = '<div class="caixa pop-adm">'
        + (p.id ? '<div class="pop-status"><span class="selo ' + (p.ligado && !encerrado ? 'ok' : 'off') + '">' + (encerrado ? 'Encerrado' : p.ligado ? 'No ar' : 'Desligado') + '</span>'
          + '<span>Viram: <b>' + (st.mostrou || 0) + '</b> · Fecharam: <b>' + (st.fechou || 0) + '</b> · Clicaram no botão: <b>' + (st.clicou || 0) + '</b></span>'
          + '<span class="d">Publicado em ' + new Date(p.criado).toLocaleDateString('pt-BR') + (p.ate ? ' · mostra até ' + p.ate.split('-').reverse().join('/') : '') + '</span></div>' : '')
        + '<label class="pc">Título<input id="pp-tit" maxlength="90" value="' + esc(p.titulo || '') + '" placeholder="Ex.: Notícias agora traduzidas na hora"></label>'
        + '<label class="pc">Texto<textarea id="pp-tx" maxlength="1500" rows="6" placeholder="O que mudou, em poucas linhas.&#10;- Use um traço no começo da linha para fazer uma lista&#10;- **Duas estrelas** deixam em negrito">' + esc(p.texto || '') + '</textarea></label>'
        + '<div class="pc2"><label class="pc">Botão (opcional)<input id="pp-bt" maxlength="32" value="' + esc(p.botao || '') + '" placeholder="Ex.: Ver as notícias"></label>'
        + '<label class="pc">O botão leva para<select id="pp-al">' + ABAS_POP.map(function(a){ return '<option value="' + a[0] + '"' + (a[0] === alvoSel ? ' selected' : '') + '>' + a[1] + '</option>'; }).join('') + '</select></label></div>'
        + '<label class="pc" id="pp-lk-l"' + (alvoSel === 'link' ? '' : ' hidden') + '>Endereço<input id="pp-lk" value="' + esc(alvoSel === 'link' ? p.alvo : '') + '" placeholder="/planos ou https://…"></label>'
        + '<div class="pc2"><label class="pc">Quem vê<select id="pp-pub"><option value="todos">Todos que entram no terminal</option><option value="assinantes"' + (p.publico === 'assinantes' ? ' selected' : '') + '>Só assinantes (sem quem está no teste)</option><option value="teste"' + (p.publico === 'teste' ? ' selected' : '') + '>Só quem está no teste grátis</option></select></label>'
        + '<label class="pc">Mostrar até (opcional)<input type="date" id="pp-ate" value="' + esc(p.ate || '') + '"></label></div>'
        + '<div class="linha" style="margin-top:12px"><button type="button" class="b" id="pp-prev">Ver prévia</button>'
        + '<button type="button" class="b pri" id="pp-pub-nova">' + (p.id ? 'Publicar como novidade nova' : 'Publicar') + '</button>'
        + (p.id ? '<button type="button" class="b" id="pp-corr">Salvar correção</button><button type="button" class="b" id="pp-lig">' + (p.ligado ? 'Tirar do ar' : 'Pôr no ar de novo') + '</button><button type="button" class="b" id="pp-rever">Ver no site</button>' : '') + '</div>'
        + '<p class="d" style="margin:8px 0 0">"Publicar como novidade nova" mostra para todo mundo de novo. "Salvar correção" só arruma o texto, sem mostrar de novo a quem já viu. "Ver no site" mostra o aviso para você na próxima vez que abrir o terminal.</p>'
        + '<p class="msg" id="pp-msg"></p></div>';
      var m = document.getElementById('pp-msg');
      function diz(ok, t){ m.className = 'msg ' + (ok ? 'ok' : 'erro'); m.textContent = t; }
      function dados(){
        var al = document.getElementById('pp-al').value;
        return { titulo: document.getElementById('pp-tit').value, texto: document.getElementById('pp-tx').value, botao: document.getElementById('pp-bt').value,
          alvo: al === 'link' ? document.getElementById('pp-lk').value : al, publico: document.getElementById('pp-pub').value, ate: document.getElementById('pp-ate').value };
      }
      document.getElementById('pp-al').onchange = function(){ document.getElementById('pp-lk-l').hidden = this.value !== 'link'; };
      document.getElementById('pp-prev').onclick = function(){ popPrevia(dados()); };
      function salvar(nova){
        var d = dados(); d.acao = 'salvar'; d.nova = nova; d.ligado = nova ? true : !!p.ligado;
        if (nova && p.id && !confirm('Publicar como novidade nova? Todo mundo vai ver o aviso de novo, uma vez.')) return;
        post('/api/admin/popup', d).then(function(){
          popupAdm();
          setTimeout(function(){ var mm = document.getElementById('pp-msg'); if (mm) { mm.className = 'msg ok'; mm.textContent = nova ? 'Publicado. Quem entrar no terminal vai ver o aviso.' : 'Correção salva.'; } }, 400);
        }, function(e){ diz(false, (e && e.erro) || 'Não foi possível salvar.'); });
      }
      document.getElementById('pp-pub-nova').onclick = function(){ salvar(true); };
      var c = document.getElementById('pp-corr'); if (c) c.onclick = function(){ salvar(false); };
      var lg = document.getElementById('pp-lig'); if (lg) lg.onclick = function(){ post('/api/admin/popup', { acao: 'ligar', ligado: !p.ligado }).then(popupAdm, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); }); };
      var rv = document.getElementById('pp-rever'); if (rv) rv.onclick = function(){ post('/api/admin/popup', { acao: 'rever' }).then(function(){ diz(true, 'Pronto. Abra o terminal (ou recarregue) para ver o aviso.'); }, function(){ diz(false, 'Não foi possível.'); }); };
    }).catch(function(){ el.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  /* Jornal Mercado Macro (22/11/2026): rascunhos da IA, editar, aprovar, recusar, tirar do ar; chave liga/desliga */
  function leiturasHtml(l){
    if (!l || !l.materias || !l.materias.length) return '<div class="caixa" style="margin-bottom:16px"><p style="margin:0;font-weight:700">Leituras (7 dias)</p><p class="d" style="margin:4px 0 0">Ainda sem leituras contadas. A contagem por matéria e origem começou em 25/11/2026.</p></div>';
    var tot = 0; Object.keys(l.origens).forEach(function(k){ tot += l.origens[k]; });
    var orig = Object.keys(l.origens).sort(function(a, b){ return l.origens[b] - l.origens[a]; }).map(function(k){ return '<span style="display:inline-block;margin:0 6px 6px 0;padding:3px 9px;border:1px solid var(--line-2);border-radius:20px;font-size:12px">' + esc(k) + ' <b>' + l.origens[k] + '</b></span>'; }).join('');
    var linhas = l.materias.map(function(m){ var o = Object.keys(m.origens).sort(function(a, b){ return m.origens[b] - m.origens[a]; }).map(function(k){ return esc(k) + ' ' + m.origens[k]; }).join(' · ');
      return '<tr><td style="padding:6px 8px 6px 0">' + (m.slug === '(capa)' ? esc(m.titulo) : '<a href="/jornal/' + esc(m.slug) + '" target="_blank" rel="noopener" style="color:var(--text)">' + esc(m.titulo) + '</a>') + (m.tipo ? ' <span class="d">· ' + esc(m.tipo) + '</span>' : '') + '<div class="d" style="font-size:12px">' + o + '</div></td><td style="text-align:right;font-weight:700;padding:6px 0">' + m.total + '</td></tr>'; }).join('');
    var dias = (l.dias || []).map(function(d){ return esc(d.dia.slice(8, 10) + '/' + d.dia.slice(5, 7)) + ': <b>' + d.n + '</b>'; }).join(' · ');
    return '<div class="caixa" style="margin-bottom:16px"><p style="margin:0 0 6px;font-weight:700">Leituras (7 dias): ' + tot + '</p>'
      + '<p class="d" style="margin:0 0 8px">Cada abertura de página conta uma vez (não são pessoas únicas). Por dia: ' + dias + '</p>'
      + '<div style="margin-bottom:6px">' + orig + '</div>'
      + '<table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr><th style="text-align:left" class="d">Mais lidas</th><th style="text-align:right" class="d">Leituras</th></tr></thead><tbody>' + linhas + '</tbody></table></div>';
  }
  function jornalAdm(){
    var raiz = document.getElementById('jor');
    var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
    var pri = bt + ';background:var(--accent);color:var(--on-accent);border-color:transparent';
    var inp = 'width:100%;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:8px 10px;font:inherit';
    fetch('/api/admin/jornal', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var rasc = j.materias.filter(function(m){ return m.status === 'rascunho'; });
      var pub = j.materias.filter(function(m){ return m.status === 'publicada'; });
      var c = document.getElementById('cnt-jor'); if (c) c.textContent = rasc.length ? String(rasc.length) : '';
      function cartao(m){
        var st = { rascunho: 'para aprovar', publicada: 'publicada', recusada: 'recusada', vencida: 'perdeu a hora' }[m.status] || m.status;
        return '<div class="caixa" data-id="' + m.id + '" style="margin-bottom:12px">'
          + '<p class="d" style="margin:0 0 4px">' + esc(m.tipoNome) + ' · ' + esc(m.secao) + ' · ' + st + ' · ' + data(new Date(m.publicado || m.criado).toISOString()) + '</p>'
          + '<p style="margin:0 0 4px;font-weight:700;font-size:16px">' + esc(m.titulo) + '</p><p class="d" style="margin:0 0 10px">' + esc(m.linha_fina) + '</p>'
          + '<div class="linha" style="flex-wrap:wrap;gap:8px">'
          + (m.status === 'publicada' ? '<a href="/jornal/' + esc(m.slug) + '" target="_blank" rel="noopener" style="' + bt + ';text-decoration:none">Ver no ar</a>' : '<a href="/api/admin/jornal?previa=' + m.id + '" target="_blank" rel="noopener" style="' + bt + ';text-decoration:none">Ver prévia</a>')
          + '<button type="button" data-ed style="' + bt + '">Editar</button>'
          + (m.status === 'rascunho' ? '<button type="button" data-ap style="' + pri + '">Aprovar e publicar</button><button type="button" data-rc style="' + bt + '">Recusar</button>' : '')
          + (m.status === 'publicada' ? '<button type="button" data-tira style="' + bt + '">Tirar do ar</button>' : '')
          + '</div><div data-form hidden style="margin-top:10px"></div></div>';
      }
      raiz.innerHTML = '<div class="caixa" style="margin-bottom:16px"><p style="margin:0 0 8px">Jornal <b>' + (j.ligado ? 'ligado' : 'desligado') + '</b>. ' + (j.ligado ? 'Nos dias úteis a IA escreve às 8h15 (abertura), 12h30 e 15h30 (assunto do dia) e 18h45 (fechamento). Cada matéria espera o seu Aprovar e você recebe um aviso no Telegram.' : 'Nada é gerado sozinho. As matérias já publicadas continuam no ar.') + ' Publicadas: <b>' + j.publicadas + '</b> · <a href="/jornal" target="_blank" rel="noopener" style="color:var(--accent-text)">abrir o jornal</a></p>'
        + '<div class="linha" style="flex-wrap:wrap;gap:8px"><button type="button" id="jor-lig" style="' + (j.ligado ? bt : pri) + '">' + (j.ligado ? 'Desligar o jornal' : 'Ligar o jornal') + '</button>'
        + '<span class="d" style="align-self:center">Gerar agora:</span><button type="button" data-gera="abertura" style="' + bt + '">Abertura</button><button type="button" data-gera="tema" style="' + bt + '">Assunto do dia</button><button type="button" data-gera="politica" style="' + bt + '">Política</button><button type="button" data-gera="fechamento" style="' + bt + '">Fechamento</button></div>'
        + '<p class="msg" id="jor-msg" role="status"></p>'
        + ((j.rodadas || []).length ? '<details style="margin-top:8px"><summary class="d" style="cursor:pointer">Últimas rodadas automáticas</summary><ul class="d" style="margin:6px 0 0;padding-left:18px">' + j.rodadas.map(function(x){ return '<li>' + esc(new Date(x.quando).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) + ' · ' + esc((j.tipos || {})[x.tipo] || x.tipo) + ' · ' + (x.ok ? 'gerou: ' + esc(x.titulo || '') : '<span style="color:var(--neg)">não gerou: ' + esc(x.erro || '') + '</span>') + '</li>'; }).join('') + '</ul></details>' : '')
        + '</div>'
        + leiturasHtml(j.leituras)
        + '<h2>Para aprovar<b>' + rasc.length + '</b></h2>' + (rasc.length ? rasc.map(cartao).join('') : '<p class="vazio">Nenhuma matéria esperando.</p>')
        + '<h2 style="margin-top:22px">Publicadas</h2>' + (pub.length ? pub.map(cartao).join('') : '<p class="vazio">Nenhuma ainda.</p>');
      var msg = document.getElementById('jor-msg');
      function diz(ok, t){ msg.className = 'msg ' + (ok ? 'ok' : 'erro'); msg.textContent = t; }
      function erro(e){ diz(false, (e && e.erro) || 'Não foi possível.'); }
      document.getElementById('jor-lig').onclick = function(){ post('/api/admin/jornal', { acao: 'ligar', ligado: !j.ligado }).then(jornalAdm, erro); };
      raiz.querySelectorAll('[data-gera]').forEach(function(b){ b.onclick = function(){
        b.disabled = true; diz(true, 'A IA está escrevendo… leva até 1 minuto.');
        post('/api/admin/jornal', { acao: 'gerar', tipo: b.dataset.gera }).then(function(r){ jornalAdm(); var t = 0, iv = setInterval(function(){ var mm = document.getElementById('jor-msg'), cx = r && r.id ? document.querySelector('[data-id="' + r.id + '"]') : null; if (mm && (cx || ++t > 20)) { clearInterval(iv); mm.className = 'msg ok'; mm.textContent = 'Rascunho pronto' + (r && r.titulo ? ': ' + r.titulo : '') + '. Está mais abaixo, esperando o seu Aprovar.'; if (cx) { cx.scrollIntoView({ behavior: 'smooth', block: 'center' }); cx.style.outline = '2px solid #b8860b'; setTimeout(function(){ cx.style.outline = ''; }, 4000); } } else if (++t > 20) clearInterval(iv); }, 250); }, function(e){ b.disabled = false; erro(e); });
      }; });
      raiz.querySelectorAll('[data-id]').forEach(function(cx){
        var id = Number(cx.dataset.id), m = j.materias.filter(function(x){ return x.id === id; })[0];
        var ap = cx.querySelector('[data-ap]'), rc = cx.querySelector('[data-rc]'), ti = cx.querySelector('[data-tira]'), ed = cx.querySelector('[data-ed]'), fm = cx.querySelector('[data-form]');
        if (ap) ap.onclick = function(){ ap.disabled = true; post('/api/admin/jornal', { acao: 'aprovar', id: id }).then(function(r){ jornalAdm(); setTimeout(function(){ var mm = document.getElementById('jor-msg'); if (mm) { mm.className = 'msg ok'; mm.textContent = 'Publicada: ' + r.link; } }, 300); }, erro); };
        if (rc) rc.onclick = function(){ post('/api/admin/jornal', { acao: 'recusar', id: id }).then(jornalAdm, erro); };
        if (ti) ti.onclick = function(){ if (confirm('Tirar esta matéria do ar?')) post('/api/admin/jornal', { acao: 'despublicar', id: id }).then(jornalAdm, erro); };
        ed.onclick = function(){
          if (!fm.hidden) { fm.hidden = true; return; }
          fm.hidden = false;
          fm.innerHTML = '<label class="d">Seção</label><select data-f="secao" style="' + inp + ';margin:4px 0 8px">' + j.secoes.map(function(x){ return '<option' + (x === m.secao ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>'
            + '<label class="d">Título</label><input data-f="titulo" maxlength="120" style="' + inp + ';margin:4px 0 8px" value="' + esc(m.titulo) + '">'
            + '<label class="d">Linha fina</label><textarea data-f="linha_fina" rows="2" maxlength="260" style="' + inp + ';margin:4px 0 8px">' + esc(m.linha_fina) + '</textarea>'
            + '<label class="d">Texto (um parágrafo por bloco, com uma linha em branco entre eles)</label><textarea data-f="corpo" rows="14" style="' + inp + ';margin:4px 0 8px;line-height:1.5">' + esc(m.corpo.join('\\n\\n')) + '</textarea>'
            + '<button type="button" data-salva style="' + pri + '">Salvar alterações</button>';
          fm.querySelector('[data-salva]').onclick = function(){
            var v = function(k){ return fm.querySelector('[data-f="' + k + '"]').value; };
            post('/api/admin/jornal', { acao: 'editar', id: id, secao: v('secao'), titulo: v('titulo'), linha_fina: v('linha_fina'), corpo: v('corpo') }).then(function(){ jornalAdm(); }, erro);
          };
        };
      });
    }).catch(function(){ raiz.innerHTML = '<p class="vazio">Não foi possível carregar o jornal.</p>'; });
  }
  function comunicado(){
    fetch('/api/admin/comunicado', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
      cm.innerHTML = '<div class="caixa"><p>Assunto: <b>' + esc(j.assunto) + '</b></p>'
        + '<p>Vai para quem tem cadastro confirmado (fora você): <b>' + j.total + '</b> pessoas. Já enviados: <b>' + j.enviados + '</b>. Faltam: <b>' + j.pendentes + '</b>.' + (j.sairam ? ' Pediram para não receber: ' + j.sairam + '.' : '') + '</p>'
        + (j.ligado ? '' : '<p>Ligue o e-mail (Resend) abaixo para poder enviar.</p>')
        + '<div class="linha"><a href="/api/admin/comunicado?previa=1" target="_blank" rel="noopener" style="' + bt + ';text-decoration:none;display:inline-block">Ver o e-mail</a><button type="button" id="cm-teste" style="' + bt + '">Enviar teste para mim</button>'
        + (j.pendentes ? '<button type="button" id="cm-enviar" style="' + bt + ';background:var(--accent);color:var(--on-accent);border-color:transparent">Enviar para ' + j.pendentes + ' pessoas</button>' : '') + '</div>'
        + '<p class="d" style="margin:8px 0 0">Cada pessoa recebe uma vez só. O e-mail tem um link para parar de receber novidades.</p></div><p class="msg" id="cm-msg"></p>';
      var m = document.getElementById('cm-msg');
      function diz(ok, t){ m.className = 'msg ' + (ok ? 'ok' : 'erro'); m.textContent = t; }
      document.getElementById('cm-teste').onclick = function(){ var b = this; b.disabled = true; diz(true, 'Enviando…');
        post('/api/admin/comunicado', { acao: 'teste' }).then(function(r){ diz(true, 'Teste enviado para ' + r.para + '. Confira a caixa de entrada (e o spam).'); }, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); }).then(function(){ b.disabled = false; }); };
      var en = document.getElementById('cm-enviar');
      if (en) en.onclick = function(){
        if (!confirm('Enviar o comunicado para ' + j.pendentes + ' pessoas agora? Não dá para desfazer.')) return;
        en.disabled = true; diz(true, 'Enviando… pode levar alguns segundos.');
        post('/api/admin/comunicado', { acao: 'enviar' }).then(function(r){
          comunicado();
          setTimeout(function(){ var mm = document.getElementById('cm-msg'); mm.className = 'msg ' + (r.falhas ? 'erro' : 'ok'); mm.textContent = 'Enviados agora: ' + r.enviados_agora + '.' + (r.falhas ? ' Falharam ' + r.falhas + ' (' + (r.erro || '') + '); toque em Enviar de novo para tentar só esses.' : '') + (r.pendentes && !r.falhas ? ' Ainda faltam ' + r.pendentes + ': toque em Enviar de novo.' : ''); }, 400);
        }, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); en.disabled = false; });
      };
    }).catch(function(){ cm.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  comunicado();
  popupAdm();
  // IA da Cloudflare (16/11/2026): quanto a tradução das notícias gastou hoje da cota grátis, com o limitador
  function iaAdm(){
    var el = document.getElementById('ia-cf'); if (!el) return;
    fetch('/api/admin/ia-uso', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var pct = Math.min(100, Math.round(j.neuronios / j.limite * 100));
      var sb = document.querySelector('[data-selo="ia"]');
      if (sb) { sb.className = 'selo ' + (j.neuronios >= j.limite ? 'off' : 'ok'); sb.textContent = j.neuronios >= j.limite ? 'Limite do dia atingido' : 'Ligada'; }
      el.innerHTML = '<p class="d" style="margin:0 0 10px">As notícias em inglês são traduzidas uma vez no servidor e todo assinante já recebe em português. Limite: <b>' + j.limite.toLocaleString('pt-BR') + '</b> neurônios por dia. Até 10.000 é grátis; acima disso a Cloudflare cobra US$ 0,011 a cada 1.000 (no teto, ≈ US$ 0,11 por dia). Passou do limite, o aparelho de cada pessoa traduz como antes.</p>'
        + '<div style="height:8px;border-radius:5px;background:var(--surface-2);overflow:hidden;margin:0 0 6px"><i style="display:block;height:100%;width:' + pct + '%;background:' + (pct >= 90 ? 'var(--erro,#ef4444)' : 'var(--accent)') + '"></i></div>'
        + '<p style="margin:0 0 4px">Hoje: <b>' + j.neuronios.toLocaleString('pt-BR') + '</b> de ' + j.limite.toLocaleString('pt-BR') + ' neurônios (' + pct + '%) · <b>' + j.itens + '</b> notícias traduzidas</p>'
        + (j.semana ? '<p class="d" style="margin:0">Últimos 7 dias: ' + Number(j.semana.neuronios).toLocaleString('pt-BR') + ' neurônios, ' + j.semana.itens + ' notícias. Guardadas agora: ' + j.guardadas + '. Custo extra de hoje: ' + (j.neuronios > 10000 ? '≈ US$ ' + ((j.neuronios - 10000) * 0.011 / 1000).toFixed(3) : 'nenhum (dentro dos 10.000 grátis)') + '.</p>' : '');
    }).catch(function(){ el.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  iaAdm();
  // comparação de modelos de tradução (29/11/2026): as mesmas notícias em cada modelo, com o gasto; o botão escolhe o modelo
  function iaComparar(){
    var el = document.getElementById('ia-cf'); if (!el) return;
    var caixa = document.createElement('div'); caixa.style.marginTop = '12px';
    caixa.innerHTML = '<button type="button" class="bt" id="ia-cmp">Comparar modelos de tradução</button><div id="ia-cmp-res"></div>';
    el.parentNode.insertBefore(caixa, el.nextSibling);
    var e = function(t){ return String(t == null ? '' : t).replace(/[&<>"]/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    document.getElementById('ia-cmp').addEventListener('click', function(){
      var out = document.getElementById('ia-cmp-res'), bt = this; bt.disabled = true;
      out.innerHTML = '<p class="d">Traduzindo as mesmas notícias em cada modelo. Leva uns 30 a 60 segundos…</p>';
      fetch('/api/admin/ia-teste', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
        bt.disabled = false;
        var ms = Object.keys(j.res);
        var h = '<p class="d" style="margin:10px 0">Modelo em uso: <b>' + e((j.res[j.atual] || {}).nome || j.atual) + '</b>. Média: ' + j.porDia + ' notícias por dia. Cota grátis: 10.000 neurônios por dia; acima disso a Cloudflare cobra US$ 0,011 a cada 1.000.</p>';
        h += '<div style="display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin:0 0 12px">' + ms.map(function(m){ var x = j.res[m];
          var extra = x.porDia ? Math.max(0, x.porDia - 10000) : 0;
          return '<div style="border:1px solid var(--border);border-radius:8px;padding:10px"><b>' + e(x.nome) + '</b>' + (x.erro ? '<p class="d" style="color:var(--erro,#ef4444)">Erro: ' + e(x.erro) + '</p>'
            : '<p class="d" style="margin:4px 0">≈ ' + x.porDia.toLocaleString('pt-BR') + ' neurônios por dia · ' + (extra ? '≈ US$ ' + (extra * 0.011 / 1000 * 30).toFixed(2) + ' por mês além da cota' : 'dentro da cota grátis') + ' · ' + (x.ms / 1000).toFixed(1) + ' s</p>'
            + (m === j.atual ? '<span class="d">Em uso</span>' : '<button type="button" class="bt" data-usar="' + e(m) + '">Usar este</button>')) + '</div>'; }).join('') + '</div>';
        h += j.originais.map(function(o, i){ return '<div style="border-top:1px solid var(--border);padding:8px 0"><p style="margin:0 0 4px"><b>' + e(o) + '</b> <span class="d">' + e(j.fontes[i]) + '</span></p>'
          + ms.filter(function(m){ return !j.res[m].erro; }).map(function(m){ return '<p style="margin:2px 0"><span class="d">' + e(j.res[m].nome.split(' (')[0]) + ':</span> ' + e(j.res[m].titulos[i]) + '</p>'; }).join('') + '</div>'; }).join('');
        out.innerHTML = h;
        out.querySelectorAll('[data-usar]').forEach(function(b){ b.addEventListener('click', function(){
          var m = b.getAttribute('data-usar'); b.disabled = true;
          fetch('/api/admin/ia-modelo', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modelo: m }) })
            .then(function(r){ if (!r.ok) throw r; b.outerHTML = '<span class="d">Em uso a partir das próximas notícias</span>'; }).catch(function(){ b.disabled = false; b.textContent = 'Falhou, tente de novo'; });
        }); });
      }).catch(function(){ bt.disabled = false; out.innerHTML = '<p class="vazio">O teste falhou. Tente de novo em um minuto.</p>'; });
    });
  }
  iaComparar();
  // glossário que cresce sozinho (29/11/2026): o que a revisão aprendeu, o que o Dante pôs, e a memória de manchetes
  function iaGlossario(){
    var el = document.getElementById('ia-cf'); if (!el) return;
    var cx = document.createElement('details'); cx.style.marginTop = '12px';
    cx.innerHTML = '<summary style="cursor:pointer;font-weight:600">Glossário e revisão automática</summary><div id="ia-gl"><p class="d">Carregando…</p></div>';
    el.parentNode.appendChild(cx);
    var e = function(t){ return String(t == null ? '' : t).replace(/[&<>"]/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    function carregar(){
      fetch('/api/admin/ia-glossario', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
        var box = document.getElementById('ia-gl');
        var orig = { auto: 'aprendido', dante: 'seu', base: 'base' };
        box.innerHTML = '<p class="d" style="margin:8px 0">Funciona sozinho: a cada hora um modelo maior revê as traduções suspeitas e uma amostra das outras, corrige e ensina termos novos (um termo aprendido passa a valer na segunda vez). Últimos 7 dias: <b>' + j.revisao.revisadas + '</b> revisadas, <b>' + j.revisao.corrigidas + '</b> corrigidas. Memória de manchetes: <b>' + j.memoria.formatos + '</b> formatos, usados <b>' + (j.memoria.usos || 0) + '</b> vezes sem gastar IA.</p>'
          + '<p class="d" style="margin:0 0 6px">Se quiser, adicione um termo (opcional):</p><div style="display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px"><input id="gl-en" placeholder="em inglês" style="flex:1;min-width:120px"><input id="gl-pt" placeholder="em português" style="flex:1;min-width:120px"><button type="button" id="gl-add" style="width:auto;margin:0;padding:8px 14px">Adicionar</button></div>'
          + (j.termos.length ? '<table style="width:100%;font-size:13px;border-collapse:collapse">' + j.termos.map(function(t){ return '<tr style="border-top:1px solid var(--border)"><td style="padding:4px">' + e(t.en) + '</td><td style="padding:4px">' + e(t.pt) + '</td><td class="d" style="padding:4px">' + e(orig[t.origem] || t.origem) + (t.origem === 'auto' ? ' (' + t.vezes + 'x' + (t.vezes < 2 ? ', ainda não vale' : '') + ')' : '') + '</td><td style="padding:4px;text-align:right"><a href="#" data-apagar="' + e(t.en) + '">apagar</a></td></tr>'; }).join('') + '</table>' : '<p class="d">Nenhum termo ainda. A revisão automática vai preenchendo.</p>');
        document.getElementById('gl-add').addEventListener('click', function(){
          var en = document.getElementById('gl-en').value, pt = document.getElementById('gl-pt').value; if (!en.trim() || !pt.trim()) return;
          fetch('/api/admin/ia-glossario', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ en: en, pt: pt }) }).then(carregar);
        });
        box.querySelectorAll('[data-apagar]').forEach(function(a){ a.addEventListener('click', function(ev){ ev.preventDefault();
          fetch('/api/admin/ia-glossario', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ en: a.getAttribute('data-apagar'), apagar: true }) }).then(carregar);
        }); });
      }).catch(function(){ document.getElementById('ia-gl').innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
    }
    cx.addEventListener('toggle', function(){ if (cx.open) carregar(); });
  }
  iaGlossario();
  // proteção do cadastro contra robôs (Turnstile, 16/11/2026): as duas chaves são coladas aqui pelo Dante
  function tsAdm(){
    var el = document.getElementById('ts-adm'); if (!el) return;
    var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
    var inp = 'flex:1;min-width:200px;background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:8px 10px;min-height:36px';
    fetch('/api/admin/turnstile', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var sb = document.querySelector('[data-selo="ts"]');
      if (sb) { sb.className = 'selo ' + (j.ligado ? 'ok' : 'off'); sb.textContent = j.ligado ? 'Ligada' : 'Desligada'; }
      el.innerHTML = (j.ligado
        ? '<div class="caixa"><p>Ligada. Quem cria conta na página inicial passa por uma verificação da Cloudflare (quase sempre invisível). Robôs são recusados. Chave do site: ' + esc(j.site) + '.</p><div class="linha"><button type="button" id="ts-off" style="' + bt + '">Desligar e apagar as chaves</button></div></div>'
        : '<div class="caixa"><p>Na Cloudflare, em Turnstile, abra o widget do mercadomacro.com.br e copie as duas chaves: a <b>chave do site</b> e a <b>chave secreta</b>. O site confere a chave secreta antes de ligar.</p>'
          + '<div class="linha"><input id="ts-site" aria-label="Chave do site do Turnstile" autocomplete="off" spellcheck="false" placeholder="chave do site (0x...)" style="' + inp + '"></div>'
          + '<div class="linha"><input id="ts-sec" aria-label="Chave secreta do Turnstile" type="text" data-segredo autocomplete="off" spellcheck="false" placeholder="chave secreta (0x...)" style="' + inp + '"><button type="button" id="ts-salvar" style="' + bt + '">Salvar e ligar</button></div>'
          + '<p>A chave secreta fica guardada só no servidor do site e não aparece de novo nesta página.</p></div>') + '<p class="msg" id="ts-msg"></p>';
      var m = document.getElementById('ts-msg');
      function diz(ok, t){ m.className = 'msg ' + (ok ? 'ok' : 'erro'); m.textContent = t; }
      function acao(corpo, b){ if (b) b.disabled = true; diz(true, 'Aguarde…');
        fetch('/api/admin/turnstile', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
          .then(function(r){ return r.json().then(function(x){ if (!r.ok) throw x; return x; }); })
          .then(function(){ tsAdm(); }, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); if (b) b.disabled = false; }); }
      var x;
      if ((x = document.getElementById('ts-salvar'))) x.onclick = function(){ acao({ acao: 'chave', site: document.getElementById('ts-site').value, secreta: document.getElementById('ts-sec').value }, this); };
      if ((x = document.getElementById('ts-off'))) x.onclick = function(){ if (confirm('Desligar a proteção do cadastro?')) acao({ acao: 'desligar' }, this); };
    }).catch(function(){ el.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  tsAdm();
  // cópia diária do banco no R2 (16/11/2026): últimas cópias, baixar e fazer uma agora
  function bkAdm(){
    var el = document.getElementById('bk-adm'); if (!el) return;
    var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
    function mb(b){ return (b / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB'; }
    fetch('/api/admin/backup', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var sb = document.querySelector('[data-selo="bk"]');
      var ult = j.ultimas && j.ultimas[0], ok = ult && (Date.now() - Date.parse(ult.quando)) < 30 * 3600000;
      if (sb) { sb.className = 'selo ' + (ok ? 'ok' : 'off'); sb.textContent = !j.ligado ? 'Desligada' : ok ? 'Em dia' : 'Sem cópia recente'; }
      if (!j.ligado) { el.innerHTML = '<p class="vazio">O R2 não está ligado neste servidor.</p>'; return; }
      var h = '<p class="d" style="margin:0 0 10px">Todo dia às 3h15 o banco inteiro (cadastros, pagamentos, configurações, histórico) vai para um arquivo compactado no R2, fechado e sem link público. Ficam as cópias dos últimos ' + j.dias + ' dias. Guardado agora: ' + j.quantas + ' cópias, ' + mb(j.total) + ' (a cota grátis é 10.000 MB).</p>';
      if (j.ultimas.length) {
        h += '<table style="width:100%;border-collapse:collapse;font-size:12.5px"><tr style="color:var(--text-3);text-align:left"><th>Dia</th><th>Tamanho</th><th>Linhas</th><th></th></tr>';
        j.ultimas.forEach(function(x){ h += '<tr style="border-top:1px solid var(--line)"><td>' + esc(x.chave.slice(3, 13).split('-').reverse().join('/')) + '</td><td>' + mb(x.bytes) + '</td><td>' + (x.linhas || 0).toLocaleString('pt-BR') + '</td><td style="text-align:right"><a href="/api/admin/backup?baixar=' + encodeURIComponent(x.chave) + '">Baixar</a></td></tr>'; });
        h += '</table>';
      } else h += '<p class="vazio">Nenhuma cópia ainda. A primeira sai hoje às 3h15, ou clique abaixo.</p>';
      el.innerHTML = h + '<div class="linha" style="margin-top:10px"><button type="button" id="bk-agora" style="' + bt + '">Fazer uma cópia agora</button></div><p class="msg" id="bk-msg"></p>';
      document.getElementById('bk-agora').onclick = function(){
        var b = this, m = document.getElementById('bk-msg'); b.disabled = true; m.className = 'msg ok'; m.textContent = 'Copiando…';
        fetch('/api/admin/backup', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'agora' }) })
          .then(function(r){ return r.json().then(function(x){ if (!r.ok) throw x; return x; }); })
          .then(function(x){ bkAdm(); }, function(e){ m.className = 'msg erro'; m.textContent = (e && e.erro) || 'Não foi possível.'; b.disabled = false; });
      };
    }).catch(function(){ el.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  bkAdm();
  // campanha no WhatsApp (16/11/2026): nome, número e um botão que abre o WhatsApp com a mensagem pronta
  function campanha(){
    var el = document.getElementById('camp'); if (!el) return;
    fetch('/api/admin/campanha', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      if (j.encerrada) { el.innerHTML = '<div class="caixa camp"><p class="camp-top"><b>' + esc(j.campanha.titulo) + '</b> terminou em ' + esc(j.campanha.ate) + '.</p><p class="d" style="margin:6px 0 0">Nenhuma campanha ativa agora. Para começar outra, é só pedir.</p></div>'; return; }
      var ps = j.pessoas || [], gs = j.grupos || {};
      var com = ps.filter(function(p){ return p.numero; }), feitos = com.filter(function(p){ return p.enviado; }).length;
      var semCel = ps.filter(function(p){ return !p.numero; });
      var h = '<div class="caixa camp"><p class="camp-top"><b>' + esc(j.campanha.titulo) + '</b> · até ' + esc(j.campanha.ate) + ' · enviadas <b>' + feitos + '</b> de ' + com.length + '</p>';
      Object.keys(gs).forEach(function(k){
        var lista = com.filter(function(p){ return p.grupo === k; }); if (!lista.length) return;
        h += '<h3 class="camp-g">' + esc(gs[k].nome) + ' <span>' + esc(gs[k].dica) + ' · ' + lista.length + '</span></h3><ul class="camp-l">';
        lista.forEach(function(p){
          var n = p.numero, tel = '+' + n.slice(0, 2) + ' ' + n.slice(2, 4) + ' ' + n.slice(4, n.length - 4) + '-' + n.slice(n.length - 4);
          var sit = p.ativo ? 'vence ' + p.expira.split('-').reverse().join('/') : 'vencido';
          h += '<li class="' + (p.enviado ? 'ok' : '') + '"><div class="camp-p"><b>' + esc(p.nome) + '</b><span>' + esc(tel) + ' · ' + sit + (p.ultimo ? ' · último acesso ' + p.ultimo.split('-').reverse().join('/') : '') + '</span></div>'
            + (p.enviado ? '<span class="camp-feito">Enviada</span><button type="button" class="b camp-des" data-id="' + p.id + '">Desfazer</button>'
              : '<a class="b pri camp-env" target="_blank" rel="noopener" data-id="' + p.id + '" href="' + esc(p.link) + '">Enviar no WhatsApp</a>') + '</li>';
        });
        h += '</ul>';
      });
      if (semCel.length) h += '<p class="d camp-sem">Sem celular cadastrado (' + semCel.length + '): ' + semCel.map(function(p){ return esc(p.nome); }).join(', ') + '. Para essas pessoas, só por e-mail.</p>';
      if (!ps.length) h += '<p class="vazio">Ninguém na lista agora.</p>';
      el.innerHTML = h + '</div>';
      el.querySelectorAll('.camp-env').forEach(function(a){ a.addEventListener('click', function(){ post('/api/admin/campanha', { acao: 'enviado', id: Number(a.dataset.id) }).then(function(){ setTimeout(campanha, 600); }, function(){}); }); });
      el.querySelectorAll('.camp-des').forEach(function(b){ b.addEventListener('click', function(){ post('/api/admin/campanha', { acao: 'desmarcar', id: Number(b.dataset.id) }).then(campanha, function(){}); }); });
    }).catch(function(){ el.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  campanha();
  // erros de JavaScript no navegador de quem usa o terminal (24/11/2026, src/erros-js.js)
  function errosJs(){
    var el = document.getElementById('errosjs'); if (!el) return;
    fetch('/api/admin/erros-js', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var l = j.erros || [];
      el.innerHTML = l.length ? '<p class="d" style="margin:0 0 8px">Erros que aconteceram no navegador de quem usa o terminal. Sem nome nem conta. Se algo aparecer aqui, vale pedir a correção.</p><div class="lista">' + l.map(function(x){ return '<div class="u"><div class="q"><div class="n">' + esc(x.msg) + '</div><div class="d">' + esc(x.arquivo || 'sem arquivo') + (x.linha ? ':' + x.linha : '') + ' · ' + x.n + (x.n === 1 ? ' vez' : ' vezes') + ' em ' + x.dias + (x.dias === 1 ? ' dia' : ' dias') + ' · último ' + esc(String(x.ultimo).split('-').reverse().join('/')) + (x.aba ? ' · aba ' + esc(x.aba) : '') + (x.aparelho ? ' · ' + esc(x.aparelho) : '') + '</div></div></div>'; }).join('') + '</div>'
        : '<p class="vazio">Nenhum erro nos últimos 7 dias.</p>';
    }).catch(function(){ el.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  errosJs();
  // e-mail de boas-vindas (src/boasvindas.js): texto editável, envio sozinho no primeiro pagamento e para quem já pagou
  function boasVindas(){
    var raiz = document.getElementById('bv');
    fetch('/api/admin/boasvindas', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
      var cx = 'width:100%;background:var(--surface-2);border:1px solid var(--line-2);border-radius:8px;color:var(--text);padding:10px 12px;font:inherit;font-size:14px';
      raiz.innerHTML = '<div class="caixa">'
        + '<p>Vai uma vez para cada pessoa. No primeiro pagamento aprovado ele sai sozinho, no lugar do e-mail de pagamento confirmado, com o plano e a validade no topo.</p>'
        + '<label style="display:flex;gap:8px;align-items:center;margin:0 0 12px;cursor:pointer"><input type="checkbox" id="bv-auto"' + (j.auto ? ' checked' : '') + '> Mandar sozinho no primeiro pagamento</label>'
        + '<label for="bv-assunto" class="d" style="display:block;margin:0 0 4px">Assunto</label><input id="bv-assunto" style="' + cx + '" maxlength="150" value="' + esc(j.assunto) + '">'
        + '<label for="bv-texto" class="d" style="display:block;margin:12px 0 4px">Texto ({nome} vira o primeiro nome; linha começando com "- " vira item de lista)</label><textarea id="bv-texto" rows="16" style="' + cx + ';line-height:1.5;resize:vertical">' + esc(j.texto) + '</textarea>'
        + '<div class="linha" style="margin-top:10px"><button type="button" id="bv-salvar" style="' + bt + '">Salvar texto</button>' + (j.padrao ? '' : '<button type="button" id="bv-padrao" style="' + bt + '">Voltar ao texto original</button>') + '<a href="/api/admin/boasvindas?previa=1" target="_blank" rel="noopener" style="' + bt + ';text-decoration:none;display:inline-block">Ver o e-mail</a><button type="button" id="bv-teste" style="' + bt + '">Enviar teste para mim</button>'
        + (j.faltam ? '<button type="button" id="bv-enviar" style="' + bt + ';background:var(--accent);color:var(--on-accent);border-color:transparent">Enviar para ' + j.faltam + ' que já pagaram</button>' : '') + '</div>'
        + '<p class="d" style="margin:8px 0 0">Já pagaram: <b>' + j.pagaram + '</b> pessoas. Ainda não receberam: <b>' + j.faltam + '</b>.' + (j.ligado ? '' : ' Ligue o e-mail (Resend) em Ajustes para poder enviar.') + ' Salve o texto antes de ver ou enviar.</p></div><p class="msg" id="bv-msg"></p>';
      var m = document.getElementById('bv-msg');
      function diz(ok, t){ m.className = 'msg ' + (ok ? 'ok' : 'erro'); m.textContent = t; }
      function faz(corpo, b, ok){ b.disabled = true; diz(true, 'Aguarde…'); post('/api/admin/boasvindas', corpo).then(ok, function(e){ diz(false, (e && e.erro) || 'Não foi possível.'); }).then(function(){ b.disabled = false; }); }
      document.getElementById('bv-auto').onchange = function(){ var c = this; post('/api/admin/boasvindas', { acao: 'auto', ligar: c.checked }).then(function(){ diz(true, c.checked ? 'Ligado: as boas-vindas saem sozinhas no primeiro pagamento.' : 'Desligado: no primeiro pagamento vai só o e-mail de pagamento confirmado.'); }, function(){ c.checked = !c.checked; diz(false, 'Não foi possível.'); }); };
      document.getElementById('bv-salvar').onclick = function(){ faz({ acao: 'salvar', assunto: document.getElementById('bv-assunto').value, texto: document.getElementById('bv-texto').value }, this, function(){ boasVindas(); setTimeout(function(){ var mm = document.getElementById('bv-msg'); mm.className = 'msg ok'; mm.textContent = 'Texto salvo.'; }, 300); }); };
      var pd = document.getElementById('bv-padrao');
      if (pd) pd.onclick = function(){ if (confirm('Voltar ao texto original? O seu texto será apagado.')) faz({ acao: 'padrao' }, this, function(){ boasVindas(); }); };
      document.getElementById('bv-teste').onclick = function(){ faz({ acao: 'teste' }, this, function(r){ diz(true, 'Teste enviado para ' + r.para + '. Confira a caixa de entrada (e o spam).'); }); };
      var en = document.getElementById('bv-enviar');
      if (en) en.onclick = function(){
        if (!confirm('Enviar as boas-vindas para ' + j.faltam + ' pessoas que já pagaram? Não dá para desfazer.')) return;
        faz({ acao: 'enviar' }, en, function(r){ boasVindas(); setTimeout(function(){ var mm = document.getElementById('bv-msg'); mm.className = 'msg ' + (r.falhas ? 'erro' : 'ok'); mm.textContent = 'Enviados agora: ' + r.enviados_agora + '.' + (r.falhas ? ' Falharam ' + r.falhas + ' (' + (r.erro || '') + '); toque em Enviar de novo.' : '') + (r.faltam && !r.falhas ? ' Ainda faltam ' + r.faltam + ': toque em Enviar de novo.' : ''); }, 300); });
      };
    }).catch(function(){ raiz.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  // aparelhos com a conta do administrador aberta (a sessão do admin vale 30 dias)
  function aparelhos(){
    var ap = document.getElementById('aparelhos');
    var bt = 'border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px';
    post('/api/auth/aparelhos', { ler: 1 }).then(function(j){
      ap.innerHTML = '<div class="caixa"><p>' + (j.outros ? 'Além deste, sua conta está aberta em <b>' + j.outros + (j.outros === 1 ? ' outro aparelho' : ' outros aparelhos') + '</b>.' : 'Sua conta está aberta só neste aparelho.') + ' Cada entrada do administrador vale 30 dias.</p>'
        + (j.outros ? '<div class="linha"><button type="button" id="ap-sair" style="' + bt + '">Sair dos outros aparelhos</button></div>' : '')
        + '<p class="d" style="margin:8px 0 0">Para trocar a senha, use <a href="/conta" style="color:var(--accent-text)">Minha conta</a>.</p></div><p class="msg" id="ap-msg"></p>';
      var b = document.getElementById('ap-sair');
      if (b) b.onclick = function(){
        if (!confirm('Sair da conta em todos os outros aparelhos? Este continua conectado.')) return;
        b.disabled = true;
        post('/api/auth/aparelhos', { sair: 1 }).then(function(r){ aparelhos(); setTimeout(function(){ var m = document.getElementById('ap-msg'); m.className = 'msg ok'; m.textContent = r.encerradas + (r.encerradas === 1 ? ' aparelho desconectado.' : ' aparelhos desconectados.'); }, 300); },
          function(e){ b.disabled = false; var m = document.getElementById('ap-msg'); m.className = 'msg erro'; m.textContent = (e && e.erro) || 'Não foi possível.'; });
      };
    }).catch(function(){ ap.innerHTML = '<p class="vazio">Não foi possível carregar.</p>'; });
  }
  boasVindas();
  pix();
  aparelhos();
  pagamentos();
  capital();
  assistente();
  stripeBox();
  email();
  avisos();
  carregar();
  // atualiza sozinho a cada minuto (quem está online), sem mexer se houver janela, menu ou busca em uso
  setInterval(function(){
    if (document.hidden || document.querySelector('dialog[open], details.mais[open]') || document.activeElement === document.getElementById('busca')) return;
    fetch('/api/admin/usuarios', { credentials: 'same-origin' }).then(function(r){ if (!r.ok) throw r; return r.json(); }).then(function(j){
      US = j.usuarios; ALERTA = j.alertaTrocas || 4;
      US.forEach(function(u){ if (u.status === 'ativo' && !u.admin && u.expira && u.expira <= agora()) u.status = 'expirado'; });
      pessoas(); geral();
    }).catch(function(){});
  }, 60000);
})();`;
const PAGINA_ADMIN = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Administração | Mercado Macro</title>
<script src="/js/pg/tema.js?v=${versaoJs(JS_TEMA)}"></script>
<meta name="robots" content="noindex">
<link rel="icon" type="image/png" href="/icone-mercado-macro.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${BASE_CSS}
[data-segredo]{-webkit-text-security:disc;text-security:disc}
main{max-width:1180px;margin:0 auto;padding:0 20px 56px}
.top{display:flex;align-items:center;gap:14px;padding:18px 0 12px}
.marca{flex:1;display:flex;align-items:baseline;gap:10px;min-width:0}
.marca b{white-space:nowrap;font-size:13px;letter-spacing:.22em;font-weight:700;color:var(--text)}
.marca span{font-size:13px;color:var(--text-3)}
a.vol{color:var(--accent-text);font-size:13px;white-space:nowrap}
.abas{position:sticky;top:0;z-index:5;display:flex;gap:2px;overflow-x:auto;background:var(--bg);border-bottom:1px solid var(--line);margin:0 -20px 18px;padding:0 20px;scrollbar-width:none}
.abas::-webkit-scrollbar{display:none}
@media (max-width:760px){.abas{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 36px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 36px),transparent)}}
.abas button{background:none;border:0;border-bottom:2px solid transparent;color:var(--text-2);padding:12px 14px;font-weight:600;font-size:14px;cursor:pointer;white-space:nowrap;display:flex;align-items:center;gap:7px}
.abas button[aria-selected=true]{color:var(--text);border-bottom-color:var(--accent)}
.abas button:hover{color:var(--text)}
.cnt{background:var(--accent);color:var(--on-accent);border-radius:10px;font-size:11px;font-weight:700;padding:1px 7px;line-height:1.5}
.cnt:empty{display:none}
#msg{position:sticky;top:48px;z-index:4;margin:0 0 10px}
#msg:empty{display:none}
#msg.ok,#msg.erro{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:9px 12px}
h2{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--text-3);margin:22px 0 10px;font-weight:700}
h2 b{color:var(--text);background:var(--surface-2);border:1px solid var(--line);border-radius:10px;padding:1px 8px;margin-left:6px;letter-spacing:0}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.kpi{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;text-align:left;color:var(--text);cursor:pointer;font:inherit}
.kpi:hover{border-color:var(--line-2)}
.kpi.alerta{border-color:var(--accent)}
.kpi small{display:block;color:var(--text-3);font-size:12px;margin-bottom:6px}
.kpi strong{font-size:26px;font-weight:700;letter-spacing:-.01em}
.kpi em{display:block;font-style:normal;color:var(--text-3);font-size:12px;margin-top:4px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:0 24px}
.lista{display:grid;gap:8px}
.u{display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.u .q{flex:1;min-width:180px}
.u .n{font-weight:600}.u .e{color:var(--text-2);font-size:13px;word-break:break-all}.u .d{color:var(--text-3);font-size:12px}
.u .bts{display:flex;gap:6px;flex-wrap:wrap}
button.b{border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:6px 11px;cursor:pointer;font-weight:600;font-size:13px;min-height:34px;white-space:nowrap}
.u button,.caixa button{border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);border-radius:7px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:13px;min-height:36px}
button.lib,.u button.lib{background:var(--accent);color:var(--on-accent);border-color:transparent}
button.del,.u button.del{color:var(--neg)}
.ferr{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:0 0 12px}
.ferr input{flex:1;min-width:220px;background:var(--surface);border:1px solid var(--line-2);border-radius:8px;color:var(--text);padding:9px 12px;min-height:40px}
.chips{display:flex;gap:6px;flex-wrap:wrap}
.chips button{white-space:nowrap;flex:none;border:1px solid var(--line-2);background:var(--surface);color:var(--text-2);border-radius:20px;padding:6px 12px;font-size:13px;font-weight:600;cursor:pointer}
.chips button[aria-pressed=true]{background:var(--surface-2);color:var(--text);border-color:var(--accent)}
.chips i{font-style:normal;color:var(--text-3);margin-left:5px;font-weight:500}
table.t{width:100%;border-collapse:separate;border-spacing:0;background:var(--surface);border:1px solid var(--line);border-radius:12px}
.t th:first-child{border-top-left-radius:11px}.t th:last-child{border-top-right-radius:11px}
.t th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-3);font-weight:700;text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);background:var(--surface-2)}
.t th .ord{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:5px;font:inherit;letter-spacing:inherit;text-transform:inherit;color:inherit}.t th .ord:hover,.t th .ord.on{color:var(--text)}.t th .ord i{font-style:normal;font-size:9px;opacity:.45}.t th .ord.on i{opacity:1;color:var(--accent,var(--text))}.t th .ord:focus-visible{outline:2px solid var(--accent,#888);outline-offset:2px;border-radius:3px}
.t td{padding:10px 14px;border-bottom:1px solid var(--line);font-size:13px;vertical-align:middle}
.t tr:last-child td{border-bottom:0}
.t td.p b{display:block;font-size:14px}.t td.p span{color:var(--text-2);word-break:break-all}
.t td.c{color:var(--text-2);white-space:nowrap}
.t td.ac{text-align:right;white-space:nowrap}
.t td.ac .bx{display:inline-flex;gap:6px;align-items:center}
.pill{display:inline-block;font-size:11.5px;font-weight:700;border-radius:20px;padding:2px 9px;border:1px solid currentColor;white-space:nowrap}
.pill.pendente{color:var(--accent-text)}.pill.ativo{color:var(--pos)}.pill.expirado,.pill.bloqueado,.pill.recusado{color:var(--neg)}.pill.confirmar,.pill.admin{color:var(--text-3)}
.venc{color:var(--accent-text);font-weight:600}
details.mais{position:relative;display:inline-block}
details.mais summary{list-style:none;cursor:pointer;border:1px solid var(--line-2);background:var(--surface-2);border-radius:7px;padding:6px 10px;font-weight:700;min-height:34px;display:flex;align-items:center}
details.mais summary::-webkit-details-marker{display:none}
details.mais[open] .menu{display:flex}
.menu{display:none;position:absolute;right:0;top:calc(100% + 4px);z-index:6;flex-direction:column;min-width:170px;background:var(--surface);border:1px solid var(--line-2);border-radius:9px;padding:5px;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.menu button{background:none;border:0;color:var(--text);text-align:left;padding:8px 10px;border-radius:6px;cursor:pointer;font-weight:500;font-size:13px}
.menu button:hover{background:var(--surface-2)}
.menu button.del{color:var(--neg)}
.tag{font-size:11px;border:1px solid var(--line-2);border-radius:10px;padding:1px 8px;color:var(--text-2)}
.vazio{color:var(--text-3);font-size:13px;margin:0}
.caixa{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:0 0 8px}
.caixa p{margin:0 0 8px;color:var(--text-2);font-size:13px}.caixa p:last-child{margin-bottom:0}
.caixa b{color:var(--text)}
.prov{border-color:var(--accent)}
.cod{font:600 18px/1.3 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;color:var(--text);background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;padding:6px 10px;display:inline-block;word-break:break-all;user-select:all}
.linha{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}
.cfg{display:grid;grid-template-columns:1fr 1fr;gap:0 24px;align-items:start}
.cfg>div>h2:first-child{margin-top:4px}
ol{margin:6px 0 0;padding-left:20px;color:var(--text-2);font-size:13px}
[data-p][hidden]{display:none}
button.nm{background:none;border:0;padding:0;color:var(--text);font:inherit;font-weight:600;font-size:14px;cursor:pointer;text-align:left;display:block}
button.nm:hover{color:var(--accent-text);text-decoration:underline}
.t td.p .cel{display:block;color:var(--text-3);font-size:12px}
dialog#dlg-hist{border:1px solid var(--line-2);border-radius:14px;background:var(--surface);color:var(--text);padding:0;width:min(640px,calc(100vw - 24px));max-height:calc(100vh - 24px)}
dialog#dlg-hist::backdrop{background:rgba(3,6,12,.6)}
.hs-dados{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin:12px 0}
.hs-dados div{background:var(--surface-2);border:1px solid var(--line);border-radius:8px;padding:8px 10px}
.hs-dados small{display:block;color:var(--text-3);font-size:11.5px}.hs-dados b{font-size:13px}
.hs-bts{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 6px}
.linha-t{list-style:none;margin:0;padding:0;border-left:2px solid var(--line-2)}
.linha-t li{position:relative;padding:0 0 12px 16px;font-size:13px}
.linha-t li::before{content:"";position:absolute;left:-6px;top:4px;width:10px;height:10px;border-radius:50%;background:var(--surface);border:2px solid var(--line-2)}
.linha-t li.pg::before{border-color:var(--pos)}.linha-t li.adm::before{border-color:var(--accent)}
.linha-t time{display:block;color:var(--text-3);font-size:11.5px}
#hs .menu{left:0;right:auto}
#hs .menu button[data-a=hist]{display:none}
.fun{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:10px}
.fun div{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.fun small{display:block;color:var(--text-3);font-size:12px}.fun strong{font-size:22px}.fun em{display:block;font-style:normal;color:var(--text-3);font-size:12px}
.mm{width:100%;border-collapse:separate;border-spacing:0;background:var(--surface);border:1px solid var(--line);border-radius:12px;font-size:13px}
.mm th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-3);text-align:right;padding:9px 12px;border-bottom:1px solid var(--line)}
.mm th:first-child,.mm td:first-child{text-align:left}
.mm td{padding:8px 12px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
.mm tr:last-child td{border-bottom:0}
.mm .bar{display:inline-block;height:8px;border-radius:4px;background:var(--accent);vertical-align:middle;margin-right:8px;min-width:2px}
.mm td.rc{width:38%}
.mmw{overflow-x:auto}
@media (max-width:820px){.fun{grid-template-columns:1fr 1fr}.mm td.rc .bar{display:none}.mm td.rc{width:auto}.mm th,.mm td{padding:8px 6px}.mm th{letter-spacing:0;font-size:10px}.mm .x30{display:none}}
dialog#dlg-acesso{border:1px solid var(--line-2);border-radius:14px;background:var(--surface);color:var(--text);padding:0;width:min(640px,calc(100vw - 24px));max-height:calc(100vh - 24px)}
dialog#dlg-acesso::backdrop{background:rgba(3,6,12,.6)}
.dl{padding:20px}
.dl-top{display:flex;gap:12px;align-items:flex-start}.dl-top>div{flex:1;min-width:0}
.dl h3{margin:0;font-size:18px}.dl .e{margin:2px 0 0;color:var(--text-2);font-size:13px;word-break:break-all}
.dl .x{background:none;border:0;color:var(--text-2);font-size:24px;line-height:1;cursor:pointer;padding:0 4px}
.dl .hoje{margin:12px 0;font-size:13px;color:var(--text-2);background:var(--surface-2);border:1px solid var(--line);border-radius:8px;padding:8px 10px}
.ops{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
.op{display:flex;flex-direction:column;gap:2px;text-align:left;padding:10px 12px;border:1px solid var(--line-2);border-radius:10px;background:var(--surface-2);color:var(--text);cursor:pointer;font:inherit}
.op[aria-pressed=true]{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.op b{font-size:13px}.op strong{font-size:17px}.op span{font-size:11.5px;color:var(--text-3)}.op em{font-style:normal;font-size:12px;color:var(--accent-text);font-weight:600;margin-top:2px}
.lin{margin:12px 0 0;font-size:13px;color:var(--text-2);border:0;padding:0;display:flex;gap:14px;flex-wrap:wrap;align-items:center}
.lin legend{float:left;margin-right:4px;color:var(--text-3);padding:0}
.lin input[type=date]{background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:6px 8px;margin-left:6px;color-scheme:dark light}
.lin.pg{display:block;background:var(--surface-2);border:1px solid var(--line);border-radius:8px;padding:9px 10px;line-height:1.45}
.lin[hidden]{display:none}
.am{color:var(--neg);font-size:13px;margin:10px 0 0}.am:empty{display:none}
.dl-ac{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
@media (max-width:820px){
  .grid2,.cfg{grid-template-columns:1fr}
  table.t,.t tbody,.t tr,.t td{display:block;width:100%}
  .t thead{display:none}
  table.t{background:none;border:0;border-radius:0}
  .t tr{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:8px}
  .t td{border:0;padding:3px 0}
  .t td.ac{text-align:left;padding-top:8px}
  .t td.c[data-r]::before{content:attr(data-r) ": ";color:var(--text-3)}
  .menu{left:0;right:auto}
  .marca span{display:none}
  .chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -20px;padding:0 20px}
  .ferr input{min-width:0;width:100%}
}
/* visual 2026-10-30: barra lateral no computador, cartões e tabela mais limpos */
.app{max-width:1180px;margin:0 auto;padding:0 20px}
.lado{display:contents}
main{max-width:none;margin:0;padding:0 0 56px}
.marca img{display:none;border-radius:8px}
.ic{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.abas .ic{display:none}
a.vol{display:inline-flex;align-items:center;gap:4px;text-decoration:none}
a.vol .ic{width:15px;height:15px}
a.vol:hover{text-decoration:underline}
.cab{margin:4px 0 16px}
.cab h1{margin:0;font-size:22px;font-weight:700;letter-spacing:-.01em}
.cab p{margin:2px 0 0;color:var(--text-3);font-size:13px}
.kpi,.fun div,.u,.caixa,table.t,.mm{box-shadow:0 1px 2px rgba(0,0,0,.12)}
.kpi{border-radius:14px;padding:16px 18px;transition:border-color .15s,transform .15s,box-shadow .15s}
.kpi:hover{transform:translateY(-1px);box-shadow:0 6px 18px rgba(0,0,0,.18)}
.kpi:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.kpi strong{font-size:clamp(22px,1.8vw,28px);white-space:nowrap;font-variant-numeric:tabular-nums}
.kpi.alerta{border-color:var(--accent);background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 9%,var(--surface)),var(--surface))}
.fun div{border-radius:14px;padding:14px 16px}.fun strong{font-variant-numeric:tabular-nums}
.u,.caixa{border-radius:12px}
.caixa{padding:16px 18px}
h2{margin:26px 0 10px}
button.b,.u button,.caixa button,details.mais summary{border-radius:8px;transition:border-color .15s,background .15s,filter .15s}
button.b:hover,.u button:hover,.caixa button:hover,details.mais summary:hover{border-color:var(--text-3)}
button.lib:hover,.u button.lib:hover{filter:brightness(1.07);border-color:transparent}
button:focus-visible,summary:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ferr input{border-radius:10px;min-height:42px}
.ferr input:focus,.caixa input:focus,.caixa select:focus,.caixa textarea:focus{outline:0;border-color:var(--accent)}
.chips button{transition:border-color .15s,color .15s}.chips button:hover{color:var(--text)}
table.t{border-radius:14px}
.t th:first-child{border-top-left-radius:13px}.t th:last-child{border-top-right-radius:13px}
.t td{padding:11px 14px}
.t tbody tr:hover td{background:color-mix(in srgb,var(--surface-2) 80%,transparent)}
.t td.c{font-variant-numeric:tabular-nums}
.av{position:relative}.av.on::after{content:"";position:absolute;right:-1px;bottom:-1px;width:10px;height:10px;border-radius:50%;background:var(--pos);border:2px solid var(--surface)}
.onl{color:var(--pos);font-weight:600;white-space:nowrap}.onl::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--pos);margin-right:6px;vertical-align:1px}
.kpi em{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kpi strong.lg{font-size:clamp(18px,1.45vw,26px)}
.pp{display:flex;gap:11px;align-items:center;min-width:0}.pp>div{min-width:0}
.av{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;flex:none;font-size:12px;font-weight:700;letter-spacing:.02em;color:var(--accent-text);background:color-mix(in srgb,var(--accent) 15%,var(--surface-2));border:1px solid color-mix(in srgb,var(--accent) 30%,transparent)}
.pill{border:0;background:color-mix(in srgb,currentColor 13%,transparent);padding:3px 10px 3px 8px}
.pill::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:currentColor;margin-right:6px;vertical-align:1px}
.menu{border-radius:11px;box-shadow:0 14px 34px rgba(0,0,0,.35)}
dialog#dlg-hist,dialog#dlg-acesso{border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,.45)}
dialog#dlg-hist::backdrop,dialog#dlg-acesso::backdrop{backdrop-filter:blur(2px)}
.lin input[type=number]{background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;color:var(--text);padding:6px 8px;margin-left:6px}
@media (max-width:820px){
  .t td{padding:3px 0}
  .t tbody tr:hover td{background:none}
  .t td.p{padding-bottom:6px}
}
@media (min-width:1000px){
  .app{display:grid;grid-template-columns:236px minmax(0,1fr);max-width:none;padding:0;min-height:100vh;background:linear-gradient(90deg,var(--surface) 235px,var(--line) 235px 236px,transparent 236px)}
  .lado{display:flex;flex-direction:column;position:sticky;top:0;height:100vh;overflow-y:auto;padding:20px 12px 16px}
  .top{display:contents}
  .marca{order:0;flex:none;display:grid;grid-template-columns:30px 1fr;column-gap:10px;align-items:center;padding:0 8px 18px;border-bottom:1px solid var(--line)}
  .marca img{display:block;grid-row:span 2}
  .marca b{font-size:12px;letter-spacing:.2em}
  .marca span{font-size:12px;line-height:1.2}
  .abas{order:1;position:static;flex-direction:column;gap:2px;margin:14px 0 0;padding:0;border:0;background:none;overflow:visible}
  .abas button{border:0;border-radius:9px;padding:9px 12px;font-size:14px;font-weight:500;gap:11px;width:100%;text-align:left;color:var(--text-2)}
  .abas button:hover{background:var(--surface-2);color:var(--text)}
  .abas button[aria-selected=true]{background:color-mix(in srgb,var(--accent) 12%,var(--surface-2));color:var(--text);font-weight:600;box-shadow:inset 3px 0 0 var(--accent)}
  .abas button[aria-selected=true] .ic{color:var(--accent-text)}
  .abas .ic{display:block}
  .abas .cnt{margin-left:auto}
  a.vol{order:2;margin-top:auto;padding:10px 12px;border-top:1px solid var(--line);color:var(--text-2);font-size:13px}
  a.vol:hover{color:var(--text)}
  main{padding:30px 40px 64px;max-width:1280px;width:100%}
  .cab{margin:0 0 20px}
  .cab h1{font-size:26px}
  #msg{top:12px}
}
/* Ajustes 2026-11-14: automações, cartão do WhatsApp, selos de situação e grade sem buracos */
.cfg-top{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:16px;align-items:start}
.cfg-top .painel{margin:0}
.cfg-tit{margin:26px 0 0}
.cfg2{columns:2 380px;column-gap:16px;margin-top:4px}
.cfg2 .painel{break-inside:avoid;display:block;margin:12px 0 4px}
.painel .caixa{background:transparent;border:0;box-shadow:none;padding:0;margin:0 0 10px}
.painel .caixa:last-child{margin-bottom:0}
.selo{margin-left:auto;font-size:11.5px;font-weight:700;border-radius:20px;padding:3px 10px 3px 8px;white-space:nowrap;background:color-mix(in srgb,currentColor 13%,transparent)}
.selo:empty{display:none}
.selo::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:currentColor;margin-right:6px;vertical-align:1px}
.selo.ok{color:var(--pos)}.selo.at{color:var(--accent-text)}.selo.off{color:var(--text-3)}
.tgl-l{display:flex;flex-direction:column}
.tgl{display:flex;align-items:center;gap:14px;padding:11px 0;border-top:1px solid var(--line);cursor:pointer}
.tgl:first-child{border-top:0;padding-top:2px}
.tgl .tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.tgl .tx b{font-size:13.5px;font-weight:600}
.tgl .tx small{color:var(--text-3);font-size:12.5px;line-height:1.45}
.tgl input{position:absolute;opacity:0;width:1px;height:1px}
.tgl .sw{flex:none;width:38px;height:22px;border-radius:12px;background:var(--line-2);position:relative;transition:background .15s}
.tgl .sw::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .15s;box-shadow:0 1px 2px rgba(0,0,0,.3)}
.tgl input:checked+.sw{background:var(--pos)}
.tgl input:checked+.sw::after{transform:translateX(16px)}
.tgl input:focus-visible+.sw{outline:2px solid var(--accent);outline-offset:2px}
.tgl.bloq{opacity:.55;cursor:not-allowed}
.kv{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.kv div{background:var(--surface-2);border:1px solid var(--line);border-radius:10px;padding:9px 12px}
.kv small{display:block;color:var(--text-3);font-size:11.5px}.kv b{font-size:15px;font-variant-numeric:tabular-nums}
@media (max-width:900px){.cfg-top{grid-template-columns:1fr}}
/* visual 2026-11-14 (pedido do Dante: "deixe profissional"): grupos no menu, cabeçalho com hora e Atualizar,
   seções da Visão geral em cartões com título, subtítulo e "Como ler" recolhido no lugar dos textos longos */
h2{font-size:15px;letter-spacing:0;text-transform:none;color:var(--text);font-weight:600;margin:28px 0 12px}
h2 b{font-size:12px;font-weight:700}
.grp{display:none}
.cab{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap}
.cab-ac{display:flex;align-items:center;gap:10px}
.cab-ac .b{display:inline-flex;align-items:center;gap:6px}
.cab-ac .ic{width:15px;height:15px}
.agora{color:var(--text-3);font-size:12.5px;font-variant-numeric:tabular-nums;white-space:nowrap}
.painel{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px 18px 18px;margin:16px 0 0;box-shadow:0 1px 2px rgba(0,0,0,.12)}
.painel>header{display:flex;align-items:baseline;gap:4px 12px;flex-wrap:wrap;margin:0 0 12px}
.painel>header h2{margin:0}
.painel .ph{color:var(--text-3);font-size:12.5px}
.painel>header .info{margin-left:auto}
.info summary{list-style:none;cursor:pointer;color:var(--text-3);font-size:12px;font-weight:600;border:1px solid var(--line-2);border-radius:20px;padding:2px 10px}
.info summary::-webkit-details-marker{display:none}
.info summary::before{content:"i";display:inline-grid;place-items:center;width:14px;height:14px;border-radius:50%;border:1px solid currentColor;font:700 9px/1 Georgia,serif;margin-right:6px;vertical-align:-2px}
.info summary:hover,.info[open] summary{color:var(--text);border-color:var(--text-3)}
.info p{flex-basis:100%;margin:10px 0 0;color:var(--text-2);font-size:13px;line-height:1.55;background:var(--surface-2);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.painel>header .info[open]{flex-basis:100%;margin-left:0}
.painel table.t,.painel .mm{box-shadow:none;background:transparent}
.painel .mm{border-color:var(--line)}
.painel .vazio{text-align:left}
.painel h2:not(:first-child){margin:20px 0 10px;font-size:14px;color:var(--text-2)}
.grid2.cards{gap:16px;margin-top:2px}
.grid2.cards .painel{margin:16px 0 0}
.nota-topo{text-align:left;margin:0 0 14px;font-size:13px;line-height:1.55;background:var(--surface);border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:10px;padding:10px 14px;color:var(--text-2)}
.kpi small{text-transform:none;letter-spacing:0;font-weight:500}
@media (min-width:1000px){
  .grp{display:block;margin:16px 12px 4px;font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--text-3)}
  .abas .grp:first-child{margin-top:4px}
  .cab{margin:0 0 22px}
}
.kpi{display:flex;flex-direction:column;justify-content:flex-start;align-items:stretch}
.kpi small{line-height:18px;min-height:36px;display:flex;align-items:flex-end}
@media (max-width:820px){
  .kpi small{min-height:0}
  .painel .ferr .b{white-space:normal;text-align:left;flex:1 1 100%}
  .painel{padding:14px;border-radius:12px}
  .painel table.t .t tr{background:var(--surface-2)}
  .cab-ac{width:100%;justify-content:space-between}
}
/* pop-up de novidades: formulário no admin e prévia (15/11/2026) */
/* campanha no WhatsApp (16/11/2026) */
.camp-top{margin:0 0 6px;font-size:13.5px;color:var(--text-2)}
.vg{font-size:13.5px;margin:12px 0 6px}.vg:first-child{margin-top:0}.vg span{font-weight:400;color:var(--text-3);font-size:12px}
.camp-g{font-size:14px;margin:18px 0 8px}.camp-g span{font-weight:400;color:var(--text-3);font-size:12.5px}
.camp-l{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.camp-l li{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--surface-2)}
.camp-l li.ok{opacity:.55}
.camp-p{flex:1;min-width:180px;display:flex;flex-direction:column;gap:2px}.camp-p span{font-size:12.5px;color:var(--text-3)}
.camp-l .b{text-decoration:none;white-space:nowrap}
.camp-env{display:inline-flex;align-items:center;justify-content:center;padding:8px 16px;min-height:36px;border-radius:8px;font-size:13px;border:1px solid transparent;background:#25d366!important;color:#0b2b17!important;border-color:transparent!important;font-weight:700}
.camp-feito{font-size:12.5px;color:var(--ok,#22c55e);font-weight:600}
.camp-sem{margin:14px 0 0}
@media (max-width:600px){.camp-l .b{flex:1;text-align:center}}
.pop-adm .pc{display:flex;flex-direction:column;gap:5px;font-size:12.5px;color:var(--text-3);margin:0 0 10px;flex:1;min-width:0}
.pop-adm .pc[hidden]{display:none}
.pop-adm .pc input,.pop-adm .pc textarea,.pop-adm .pc select{font:inherit;font-size:14px;color:var(--text);background:var(--surface-2);border:1px solid var(--line-2);border-radius:8px;padding:9px 11px;min-height:40px;width:100%;box-sizing:border-box;color-scheme:dark light}
.pop-adm .pc textarea{resize:vertical;line-height:1.5}
.pop-adm .pc2{display:flex;gap:12px;flex-wrap:wrap}.pop-adm .pc2 .pc{min-width:200px}
.pop-adm .b.pri{background:var(--accent);color:var(--on-accent);border-color:transparent}
.pop-status{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;font-size:13px;margin:0 0 14px;padding:0 0 12px;border-bottom:1px solid var(--line)}
.pop-status .selo{margin-left:0}.pop-status .d{color:var(--text-3)}
.pop-fundo{position:fixed;inset:0;z-index:100;background:rgba(2,6,23,.6);display:grid;place-items:center;padding:16px;backdrop-filter:blur(3px)}
.pop-card{position:relative;width:100%;max-width:440px;max-height:calc(100dvh - 32px);overflow-y:auto;overscroll-behavior:contain;background:var(--surface);border:1px solid var(--line-2);border-radius:18px;padding:22px 22px 0;box-shadow:0 24px 60px rgba(0,0,0,.45);color:var(--text)}
.pop-x{position:absolute;top:12px;right:12px;width:36px;height:36px;border-radius:50%;border:1px solid var(--line-2);background:var(--surface-2);color:var(--text);font-size:15px;cursor:pointer;z-index:2}
.pop-tag{display:inline-block;font-size:11.5px;font-weight:700;letter-spacing:.04em;color:var(--accent-text);background:color-mix(in srgb,var(--accent) 14%,transparent);border-radius:20px;padding:4px 10px}
.pop-card h3{font-size:19px;margin:12px 0 8px;line-height:1.3;padding-right:40px}
.pop-tx{font-size:14.5px;line-height:1.55;color:var(--text-2)}.pop-tx p{margin:0 0 8px}.pop-tx ul{margin:0 0 8px;padding-left:20px}.pop-tx li{margin:3px 0}
.pop-bts{display:flex;gap:8px;justify-content:flex-end;margin-top:16px;flex-wrap:wrap;position:sticky;bottom:0;background:var(--surface);padding:12px 0 16px;border-top:1px solid var(--line)}
.pop-bts button{font:inherit;font-weight:600;font-size:14px;border-radius:10px;padding:10px 16px;min-height:42px;cursor:pointer;border:1px solid var(--line-2);background:var(--surface-2);color:var(--text)}
.pop-bts .pop-b1{background:var(--accent);color:var(--on-accent);border-color:transparent}
.pop-nota{font-size:11.5px;color:var(--text-3);margin:0 0 14px;text-align:center}
/* celular 14/11/2026: barra fixa com o menu de abas e o Atualizar, números compactos, tabelas em lista */
.barra-cel,.menu-fundo{display:none}
@media (max-width:999px){
  .abas{display:none}
  .barra-cel{display:flex;gap:8px;align-items:center;position:sticky;top:0;z-index:20;background:var(--bg);margin:0 -20px 16px;padding:8px 20px;border-bottom:1px solid var(--line)}
  #menu-abas{flex:1;min-width:0;display:flex;align-items:center;gap:10px;min-height:42px;padding:0 12px;border:1px solid var(--line-2);border-radius:10px;background:var(--surface);color:var(--text);font:inherit;font-size:15px;font-weight:600;cursor:pointer;text-align:left}
  #menu-abas #menu-rot{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #menu-abas .ic{width:18px;height:18px;flex:none}
  #menu-abas .seta{transition:transform .15s}
  .menu-on #menu-abas .seta{transform:rotate(180deg)}
  #menu-cnt:empty{display:none}
  #recarregar-cel{min-height:42px;min-width:44px;justify-content:center}
  .menu-on .abas{display:flex;flex-direction:column;gap:2px;position:fixed;top:62px;left:12px;right:12px;margin:0;max-height:calc(100vh - 80px);overflow-y:auto;z-index:40;background:var(--surface);border:1px solid var(--line-2);border-radius:14px;padding:8px;box-shadow:0 18px 40px rgba(0,0,0,.45);-webkit-mask-image:none;mask-image:none}
  .menu-on .abas .grp{display:block;margin:12px 10px 4px;font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--text-3)}
  .menu-on .abas .grp:first-child{margin-top:4px}
  .menu-on .abas button{border:0;border-radius:9px;padding:12px;width:100%;gap:12px;font-weight:500}
  .menu-on .abas button[aria-selected=true]{background:color-mix(in srgb,var(--accent) 12%,var(--surface-2));box-shadow:inset 3px 0 0 var(--accent);font-weight:600}
  .menu-on .abas .ic{display:block;width:18px;height:18px}
  .menu-on .abas .cnt{margin-left:auto}
  .menu-fundo:not([hidden]){display:block;position:fixed;inset:0;z-index:35;background:rgba(0,0,0,.45)}
  .cab-ac #recarregar{display:none}
}
@media (max-width:760px){
  #kpis{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
  #kpis .kpi{padding:10px;border-radius:11px}
  #kpis .kpi small{font-size:11px;line-height:1.3;margin-bottom:4px;min-height:28px;align-items:flex-start}
  #kpis .kpi strong{font-size:20px}
  #kpis .kpi strong.lg{font-size:15px}
  #kpis .kpi em{font-size:10.5px;line-height:1.3;white-space:normal}
  /* 15/11/2026: o texto quebra linha em vez de vazar (antes, linha comprida empurrava o cartão para fora) */
  .mmw:has(> table.lista-cel){overflow:visible}
  table.lista-cel{min-width:0;border:0;background:transparent}
  table.lista-cel,table.lista-cel tbody,table.lista-cel tr{display:block;width:100%;max-width:100%}
  table.lista-cel thead{display:none}
  table.lista-cel tr{border:1px solid var(--line);border-radius:10px;padding:8px 12px;margin:0 0 8px;background:var(--surface-2)}
  table.lista-cel td{border:0;padding:3px 0;display:flex;gap:12px;justify-content:space-between;align-items:baseline;width:100%;white-space:normal;text-align:right}
  table.lista-cel td::before{content:attr(data-l);color:var(--text-3);font-size:12px;flex:none}
  table.lista-cel td .v{min-width:0;overflow-wrap:anywhere;text-align:right}
  table.lista-cel td:first-child{font-weight:600;text-align:left;font-size:14px}
  table.lista-cel td:first-child .v{text-align:left}
  table.lista-cel td:first-child::before{display:none}
}
</style></head><body><div class="app"><aside class="lado">
<header class="top"><div class="marca"><img src="/icone-mercado-macro.png" alt="" width="30" height="30"><b>MERCADO MACRO</b><span>Administração</span></div><a class="vol" href="/"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>Voltar ao site</a></header>
<nav class="abas" role="tablist" aria-label="Seções">
  <div class="grp" aria-hidden="true">Negócio</div>
  <button type="button" role="tab" data-aba="geral" aria-selected="true"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg><span class="rot">Visão geral</span></button>
  <button type="button" role="tab" data-aba="pessoas" aria-selected="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.6.8 2.6 2.5 3 5.2"/></svg><span class="rot">Pessoas</span> <span class="cnt" id="cnt-pessoas"></span></button>
  <button type="button" role="tab" data-aba="pagamentos" aria-selected="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/></svg><span class="rot">Pagamentos</span> <span class="cnt" id="cnt-pag"></span></button>
  <div class="grp" aria-hidden="true">Comunicação</div>
  <button type="button" role="tab" data-aba="comunicado" aria-selected="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/></svg><span class="rot">Novidades e e-mails</span></button>
  <button type="button" role="tab" data-aba="jornal" aria-selected="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="15" height="16" rx="1.5"/><path d="M18 8h3v10a2 2 0 0 1-2 2H6M7 8h7M7 12h7M7 16h4"/></svg><span class="rot">Jornal</span> <span class="cnt" id="cnt-jor"></span></button>
  <div class="grp" aria-hidden="true">Monitoramento</div>
  <button type="button" role="tab" data-aba="passe" aria-selected="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6z"/><path d="M12 9v4M12 16h.01"/></svg><span class="rot">Acessos sem passe</span></button>
  <button type="button" role="tab" data-aba="jade" aria-selected="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg><span class="rot">Perguntas à Jade</span></button>
  <button type="button" role="tab" data-aba="atraso" aria-selected="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg><span class="rot">Atraso das notícias</span></button>
  <div class="grp" aria-hidden="true">Sistema</div>
  <button type="button" role="tab" data-aba="ajustes" aria-selected="false"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg><span class="rot">Ajustes</span></button>
</nav>
<div class="barra-cel"><button type="button" id="menu-abas" aria-expanded="false" aria-haspopup="true"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span id="menu-rot">Visão geral</span><span class="cnt" id="menu-cnt"></span><svg class="ic seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button><button type="button" class="b" id="recarregar-cel" aria-label="Atualizar"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg></button></div>
<div class="menu-fundo" id="menu-fundo" hidden></div>
</aside><main>
<div class="cab"><div><h1 id="tit">Visão geral</h1><p id="sub"></p></div><div class="cab-ac"><span id="agora" class="agora"></span><button type="button" class="b" id="recarregar" title="Buscar os números de novo"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>Atualizar</button></div></div>
<p class="msg" id="msg" role="status" aria-live="polite"></p>
<div id="prov"></div>
<section data-p="geral">
  <div class="kpis" id="kpis"></div>
  <div class="grid2 cards">
    <section class="painel"><header><h2>Precisa de você</h2></header><div id="acao"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>Erros no site (7 dias)</h2></header><div id="errosjs"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>Vencem nos próximos 7 dias</h2></header><div id="venc"><p class="vazio">Carregando…</p></div></section>
  </div>
  <section class="painel"><header><h2>Mês a mês</h2><span class="ph">Cadastros, primeiros pagamentos e receita</span></header><div id="funil"><p class="vazio">Carregando…</p></div></section>
  <section class="painel"><header><h2>De onde vêm os visitantes</h2><span class="ph">Visitas e pedidos de acesso por origem</span><details class="info"><summary>Como ler</summary><p>Visitas à vitrine e às páginas públicas, e pedidos de acesso, pelo site que mandou a pessoa. Só o nome do site é guardado, sem IP e sem ligar a ninguém. <b>Direto ou app</b>: digitou o endereço, usou um favorito ou abriu o link num app que não informa a origem (o WhatsApp costuma cair aqui). Para saber de um link seu, acrescente <b>?origem=nome</b> ao endereço. Contando desde 26/10/2026.</p></details></header><div id="origens"><p class="vazio">Carregando…</p></div></section>
  <section class="painel"><header><h2>Radar no WhatsApp</h2><span class="ph">Quem veio do canal, por semana</span><details class="info"><summary>Como ler</summary><p>Quem veio do canal Radar Mercado Macro, por semana. <b>Conversas</b>: mandaram "Vim do Radar" para a Jade. <b>Pediram atendimento</b>: digitaram SIM QUERO depois. <b>Links de planos</b>: a Jade mandou o link dos planos. <b>Visitas</b> e <b>pedidos de acesso</b>: chegaram ao site pelo link do post.</p></details></header>
    <div id="radar-wa"><p class="vazio">Carregando…</p></div>
    <div class="ferr" style="margin:12px 0 0"><button type="button" class="b" data-radar-teste="abertura">Mandar exemplo da abertura para o meu Telegram</button><button type="button" class="b" data-radar-teste="fechamento">Mandar exemplo do fechamento</button><span class="vazio" id="radar-teste-msg" style="font-size:12.5px"></span></div>
  </section>
  <section class="painel"><header><h2>Assinantes hoje</h2><span class="ph">Quem está no site, em qual aba e em que aparelho</span><details class="info"><summary>Como ler</summary><p>Cada vez que um assinante abre uma aba do terminal, soma 1. <b>Está em</b>: a última aba que a pessoa abriu, com o ponto verde quando ela está com o site aberto (atualiza a cada minuto). <b>Pessoas</b>: quantos aparelhos abriram a aba pelo menos uma vez no dia, somando os dias. Os seus cliques de administrador não contam. O detalhe por pessoa fica guardado 90 dias. Contando desde 04/11/2026.</p></details></header><div id="uso-pessoas"><p class="vazio">Carregando…</p></div></section>
  <section class="painel"><header><h2>Abas mais usadas</h2><span class="ph">Aberturas por aba: hoje, 7 e 30 dias</span></header><div id="uso"><p class="vazio">Carregando…</p></div></section>
</section>
<section data-p="pessoas" hidden>
  <div class="ferr"><input id="busca" type="search" name="filtro-pessoas" placeholder="Buscar por nome ou e-mail" autocomplete="off" data-lpignore="true" data-1p-ignore readonly aria-label="Buscar pessoa"><div class="chips" id="chips"></div><button type="button" class="b" id="csv-pessoas">Baixar planilha</button></div>
  <div id="raiz"><p class="vazio">Carregando…</p></div>
  <p class="vazio" id="nota-pessoas" style="margin-top:10px;font-size:12px"></p>
</section>
<section data-p="pagamentos" hidden><div class="ferr" style="justify-content:flex-end"><button type="button" class="b" id="csv-pags">Baixar planilha de pagamentos</button></div><div id="pags"><p class="vazio">Carregando…</p></div></section>
<section data-p="comunicado" hidden><h2>Campanha no WhatsApp</h2><p class="d" style="margin:-4px 0 10px">Toque em Enviar: o WhatsApp abre com o nome e a mensagem prontos, e você só confirma o envio.</p><div id="camp"><p class="vazio">Carregando…</p></div><h2 style="margin-top:26px">Pop-up de novidades no site</h2><p class="d" style="margin:-4px 0 10px">Um aviso que aparece uma vez para cada pessoa ao entrar no terminal, em qualquer aparelho.</p><div id="pop"><p class="vazio">Carregando…</p></div><h2 style="margin-top:26px">E-mail de boas-vindas para quem assinou</h2><div id="bv"><p class="vazio">Carregando…</p></div><h2>Comunicado de novidades</h2><div id="com"><p class="vazio">Carregando…</p></div></section>
<section data-p="jornal" hidden><div id="jor"><p class="vazio">Carregando…</p></div></section>
<section data-p="jade" hidden>
  <p class="vazio nota-topo">Mostra os últimos 30 dias. E-mails e números longos (CPF, telefone, conta) já chegam trocados por [e-mail] e [número]. Suas próprias perguntas não entram. Cada pergunta fica 90 dias e depois é apagada.</p>
  <div class="kpis" id="jade-res" style="margin-bottom:14px"></div>
  <div class="ferr"><input id="jade-busca" type="search" placeholder="Filtrar perguntas" autocomplete="off" aria-label="Filtrar perguntas"></div>
  <div id="jade-tab"><p class="vazio">Carregando…</p></div>
</section>
<section data-p="atraso" hidden>
  <p class="vazio nota-topo">Quanto tempo cada fonte leva entre publicar (horário do feed) e aparecer no site, nos últimos 7 dias. Só conta o que o site viu ao vivo (com alguém conectado), porque fora disso a leitura é a cada 15 minutos. <b>Típico</b> é a mediana (metade chega mais rápido que isso); <b>Nas piores</b> é o tempo que 90% não passam.</p>
  <div class="kpis" id="atraso-res" style="margin-bottom:14px"></div>
  <div id="atraso-tab"><p class="vazio">Carregando…</p></div>
</section>
<section data-p="passe" hidden>
  <h2>Pedidos ao servidor de dados sem o passe de login</h2>
  <p class="vazio nota-topo">Por enquanto o servidor só anota (não bloqueia). Mostra os últimos 14 dias, sem IP. <b>faltou</b>: chegou sem passe · <b>invalido</b>: passe falso · <b>vencido</b>: passe velho · <b>vitrine</b>: páginas públicas · <b>sem-chave</b>: o servidor não conseguiu conferir. Em "De onde", <b>navegador</b> é alguém num navegador, <b>script</b> é programa ou robô de fora e <b>robo:</b> são os nossos robôs do GitHub.</p>
  <div class="kpis" id="passe-res" style="margin-bottom:14px"></div>
  <div id="passe-tab"><p class="vazio">Carregando…</p></div>
</section>
<section data-p="ajustes" hidden>
  <div class="cfg-top">
    <section class="painel"><header><h2>Automações</h2><span class="ph">O que o site faz sozinho</span></header><div id="automacoes"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>WhatsApp (Jade)</h2><span class="selo" data-selo="whatsapp"></span></header><div id="whatsapp-cfg"><p class="vazio">Carregando…</p></div></section>
  </div>
  <h2 class="cfg-tit">Integrações</h2>
  <div class="cfg2">
    <section class="painel"><header><h2>Pix manual (reserva)</h2><span class="selo" data-selo="pix"></span></header><div id="pix"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>Cartão e Pix (Stripe)</h2><span class="selo" data-selo="stripe"></span></header><div id="stripe"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>Avisos no Telegram</h2><span class="selo" data-selo="avisos"></span></header><div id="avisos"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>E-mail (Resend)</h2><span class="selo" data-selo="email"></span></header><div id="email"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>Assistente (Google Gemini)</h2><span class="selo" data-selo="assistente"></span></header><div id="assistente"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>IA da Cloudflare (tradução)</h2><span class="selo" data-selo="ia"></span></header><div id="ia-cf"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>Cópia do banco (R2)</h2><span class="selo" data-selo="bk"></span></header><div id="bk-adm"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>Proteção do cadastro (Turnstile)</h2><span class="selo" data-selo="ts"></span></header><div id="ts-adm"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>Capital.com (cotações ao vivo)</h2><span class="selo" data-selo="capital"></span></header><div id="capital"><p class="vazio">Carregando…</p></div></section>
    <section class="painel"><header><h2>Sua conta de administrador</h2><span class="selo" data-selo="aparelhos"></span></header><div id="aparelhos"><p class="vazio">Carregando…</p></div></section>
  </div>
</section>
<dialog id="dlg-hist" aria-labelledby="hs-t"><div class="dl" id="hs"></div></dialog>
<dialog id="dlg-acesso" aria-labelledby="ac-t">
  <div class="dl">
    <div class="dl-top"><div><h3 id="ac-t"></h3><p id="ac-e" class="e"></p></div><button type="button" class="x" data-fechar aria-label="Fechar">&times;</button></div>
    <p id="ac-hoje" class="hoje"></p>
    <div class="ops" id="ac-opc"></div>
    <div id="ac-dt" class="lin" hidden><label>Vale até <input type="date" id="ac-data"></label></div>
    <div id="ac-cd" class="lin" hidden><label>Dias de cortesia <input type="number" id="ac-dias" min="1" max="30" step="1" value="1" inputmode="numeric" style="width:84px"></label></div>
    <fieldset id="ac-ini" class="lin"><legend>Começa</legend>
      <label><input type="radio" name="ac-ini" value="hoje" checked> hoje</label>
      <label><input type="radio" name="ac-ini" value="somar"> depois de <span id="ac-somar-d"></span> (soma ao que já tem)</label>
    </fieldset>
    <label id="ac-pg" class="lin pg" hidden><input type="checkbox" id="ac-pago"> Recebi <span id="ac-pg-v"></span> por fora: contar em "Recebido no mês" e mandar o e-mail de pagamento confirmado</label>
    <p id="ac-msg" class="am" role="alert"></p>
    <div class="dl-ac"><button type="button" class="b" data-fechar>Cancelar</button><button type="button" class="b lib" id="ac-salvar">Salvar</button></div>
  </div>
</dialog>
</main></div>
<script src="/js/pg/admin.js?v=${versaoJs(JS_ADMIN)}"></script></body></html>`;

const JS_CONTA = `(function(){
  var f = document.getElementById('f'), msg = document.getElementById('msg');
  function diz(ok, t){ msg.className = 'msg ' + (ok ? 'ok' : 'erro'); msg.textContent = t; }
  f.addEventListener('submit', function(e){
    e.preventDefault();
    var atual = f.atual.value, nova = f.nova.value;
    if (!atual) return diz(false, 'Digite a senha atual.');
    if (nova.length < 8) return diz(false, 'A senha nova precisa ter pelo menos 8 caracteres.');
    if (nova !== f.nova2.value) return diz(false, 'As duas senhas novas não são iguais.');
    var b = f.querySelector('button'); b.disabled = true; diz(true, '');
    fetch('/api/auth/senha', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ atual: atual, nova: nova }) })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw j; }); })
      .then(function(){ f.reset(); diz(true, 'Senha trocada. Use a nova senha da próxima vez que entrar.'); })
      .catch(function(j){ diz(false, (j && j.erro) || 'Não foi possível. Tente de novo.'); })
      .then(function(){ b.disabled = false; });
  });
  var fc = document.getElementById('fc'), mc = document.getElementById('msgc');
  function cel(c){ var s = String(c || ''); if (s && !/^55\d{10,11}$/.test(s)) return '+' + s; var d = s.slice(2); return d.length === 11 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7) : d.length === 10 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6) : ''; }
  function pc(corpo){ return fetch('/api/auth/celular', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }).then(function(r){ return r.json().then(function(j){ if (!r.ok) throw j; return j; }); }); }
  pc({ ler: 1 }).then(function(j){ fc.cel.value = cel(j.celular); }).catch(function(){});
  fc.addEventListener('submit', function(e){
    e.preventDefault();
    var b = fc.querySelector('button'); b.disabled = true; mc.textContent = '';
    pc({ celular: fc.cel.value }).then(function(j){ fc.cel.value = cel(j.celular); mc.className = 'msg ok'; mc.textContent = j.celular ? 'Celular salvo.' : 'Celular apagado.'; })
      .catch(function(j){ mc.className = 'msg erro'; mc.textContent = (j && j.erro) || 'Não foi possível. Tente de novo.'; }).then(function(){ b.disabled = false; });
  });
  var fx = document.getElementById('fx'), mx = document.getElementById('msgx');
  fx.addEventListener('submit', function(e){
    e.preventDefault();
    var s = fx.sx.value;
    if (!s) { mx.className = 'msg erro'; mx.textContent = 'Digite sua senha.'; return; }
    if (!confirm('Excluir sua conta de vez? Não dá para desfazer.')) return;
    var b = fx.querySelector('button'); b.disabled = true; mx.textContent = '';
    fetch('/api/auth/excluir', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: s }) })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw j; }); })
      .then(function(){ document.querySelector('main').innerHTML = '<h1>Conta excluída</h1><p class="nota">Seus dados foram apagados. Obrigado por ter usado o Mercado Macro.</p><p class="nota"><a href="/">Ir para o início</a></p>'; })
      .catch(function(j){ mx.className = 'msg erro'; mx.textContent = (j && j.erro) || 'Não foi possível. Tente de novo.'; b.disabled = false; });
  });
})();`;
const PAGINA_CONTA = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Minha conta | Mercado Macro</title>
<script src="/js/pg/tema.js?v=${versaoJs(JS_TEMA)}"></script>
<meta name="robots" content="noindex">
<link rel="icon" type="image/png" href="/icone-mercado-macro.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${BASE_CSS}
main{max-width:420px;margin:0 auto;padding:28px 16px 48px}
header{display:flex;align-items:center;gap:12px;margin-bottom:18px}
header h1{font-size:19px;margin:0;flex:1}
a.vol{color:var(--accent-text);font-size:13px}
form{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:18px}
label{display:block;font-size:13px;color:var(--text-2);margin:12px 0 5px}label:first-child{margin-top:0}
input{width:100%;background:var(--surface-2);border:1px solid var(--line-2);border-radius:8px;color:var(--text);padding:10px 12px;min-height:42px}
input:focus{outline:2px solid var(--accent);outline-offset:1px}
button{margin-top:16px;width:100%;background:var(--accent);color:var(--on-accent);border:0;border-radius:8px;padding:11px;font-weight:700;cursor:pointer;min-height:44px}
button:disabled{opacity:.6;cursor:default}
.nota{color:var(--text-3);font-size:12.5px;margin:12px 0 0}
h2{font-size:15px;margin:22px 0 10px}
.nota a{color:var(--text-2)}
button.del{background:transparent;color:var(--neg);border:1px solid var(--neg)}
</style></head><body><main>
<header><h1>Minha conta</h1><a class="vol" href="/">Voltar ao site</a></header>
<h2>Celular (opcional)</h2>
<form id="fc" novalidate>
  <label for="cel">Celular com DDD, para avisos sobre seu acesso pelo WhatsApp (de fora do Brasil, comece com + e o código do país)</label><input id="cel" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(11) 91234-5678" maxlength="20">
  <button type="submit">Salvar celular</button>
  <p class="msg" id="msgc" role="status" aria-live="polite"></p>
  <p class="nota">Usado só para avisar sobre o vencimento e a renovação do acesso. Deixe em branco e salve para apagar.</p>
</form>
<h2>Jade no WhatsApp</h2>
<form id="jade-whatsapp">
  <p class="nota">Autorize a Jade a consultar sua watchlist pelo WhatsApp. O código de uso único vale por cinco minutos.</p>
  <button type="submit">Gerar código de vínculo</button>
  <button type="button" id="jade-desvincular">Desvincular WhatsApp</button>
  <p class="msg" id="jade-status" role="status"></p>
  <a id="jade-abrir" hidden target="_blank" rel="noopener noreferrer">Abrir WhatsApp e enviar o código</a>
</form>
<script src="/jade-whatsapp-account.js" defer></script>
<h2>Trocar senha</h2>
<form id="f" novalidate>
  <label for="atual">Senha atual</label><input id="atual" type="password" autocomplete="current-password" required>
  <label for="nova">Senha nova (mínimo 8 caracteres)</label><input id="nova" type="password" autocomplete="new-password" required minlength="8">
  <label for="nova2">Repita a senha nova</label><input id="nova2" type="password" autocomplete="new-password" required minlength="8">
  <button type="submit">Salvar senha nova</button>
  <p class="msg" id="msg" role="status" aria-live="polite"></p>
  <p class="nota">Ao trocar, os outros aparelhos onde você estava conectado saem da conta. Este continua conectado.</p>
</form>
<h2>Excluir minha conta</h2>
<form id="fx" novalidate>
  <p class="nota" style="margin-top:0">Apaga de vez seu nome, e-mail e senha do Mercado Macro e desconecta todos os aparelhos. Não dá para desfazer. Os ajustes guardados neste navegador não são afetados. Veja a <a href="/privacidade">política de privacidade</a>.</p>
  <label for="sx">Digite sua senha para confirmar</label><input id="sx" type="password" autocomplete="current-password" required>
  <button type="submit" class="del">Excluir minha conta</button>
  <p class="msg" id="msgx" role="status" aria-live="polite"></p>
</form>
</main>
<script src="/js/pg/conta.js?v=${versaoJs(JS_CONTA)}"></script></body></html>`;

// o módulo da assinatura usa estas utilidades (o arquivo principal do worker só pode exportar o handler)
ligarAssistente({ json, mesmaOrigem, config, salvarConfig, dentroDoLimite });
ligarJornal({ listaNoticias, dadosAbertura, dadosFechamento, avisar });
ligarStripe({ json, mesmaOrigem, config, salvarConfig, avisar, limparCacheSessao, dentroDoLimite });
// 19/11/2026: perguntar = mensagem que o robô do WhatsApp não entendeu, respondida pelo Gemini com os dados do site
ligarJade({ avisar, perguntar: (env, texto, ctx) => perguntaWhatsApp(env, texto, {
  api: (rota) => servidorDados(env, rota), noticias: async () => (await noticiasCache(ctx || { waitUntil() {} }, { rapida: true, env })).lista, fluxo: fluxoEstrangeiro,
  busca: (pergunta, onde) => buscaConteudo(env, pergunta, onde), arquivo: (desde, termo) => arquivoParaJade(env, desde, termo),
}) });
ligarAssinatura({ json, html, mesmaOrigem, config, salvarConfig, enviarEmail, avisar, escH, BASE_CSS, lerCookie, sha256hex, limparCacheSessao, emailLiberado, dentroDoLimite, situacaoCartao, pixStripeDisponivel });
ligarComunicado({ json, html, mesmaOrigem, config, sha256hex });
ligarBoasVindas({ json, html, mesmaOrigem, config, salvarConfig });
