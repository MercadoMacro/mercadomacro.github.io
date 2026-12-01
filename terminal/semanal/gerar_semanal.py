#!/usr/bin/env python3
"""Relatório semanal do Mercado Macro (roda pelo .github/workflows/semanal.yml, sexta à noite).

Grava terminal/semanal/AAAA-MM-DD.json (a data é a sexta, ou o último pregão da semana) e semanal/index.json.
O site monta a página /semana/AAAA-MM-DD com estes números (gráficos) e o texto do Resumo semanal.

Regra do painel: nada inventado. O que uma fonte não trouxer fica de fora do arquivo, e a página diz que faltou.
Fontes: Worker de dados (Yahoo e calendário), e os arquivos que outros robôs já gravam no repositório:
historico/curva.json (Tesouro Direto), fluxo/fluxo.json (B3) e fundamentos/index.json (setores, CVM).
Uso: python3 gerar_semanal.py [pasta_terminal] [AAAA-MM-DD]
"""
import json, os, sys, time, urllib.parse, urllib.request
from datetime import date, datetime, timedelta, timezone

RAIZ = sys.argv[1] if len(sys.argv) > 1 else 'terminal'
PEDIDO = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else ''
PASTA = os.path.join(RAIZ, 'semanal')
API = 'https://shrill-meadow-89c1.danilo-nillo.workers.dev'
ORIGEM = 'https://station.danilo-nillo.workers.dev'
UA = 'Mozilla/5.0 (compatible; MercadoMacro-Semanal/1.0)'
BRT = timezone(timedelta(hours=-3))
faltou = []

# ações do Ibovespa acompanhadas (a carteira muda a cada quadrimestre; símbolo que o Yahoo não tiver fica de fora)
ACOES = ('ABEV3 ALOS3 ASAI3 AURE3 AXIA3 AXIA6 AZZA3 B3SA3 BBAS3 BBDC3 BBDC4 BBSE3 BEEF3 BPAC11 BRAP4 BRAV3 BRKM5 CMIG4 CMIN3 '
         'COGN3 CPFE3 CPLE3 CSAN3 CSMG3 CSNA3 CURY3 CXSE3 CYRE3 DIRR3 EGIE3 EMBJ3 ENEV3 ENGI11 EQTL3 FLRY3 GGBR4 GOAU4 '
         'HAPV3 HYPE3 IGTI11 IRBR3 ISAE4 ITSA4 ITUB4 KLBN11 LREN3 MBRF3 MGLU3 MOTV3 MRVE3 MULT3 NATU3 PCAR3 PETR3 PETR4 '
         'POMO4 PRIO3 PSSA3 RADL3 RAIL3 RAIZ4 RDOR3 RECV3 RENT3 SANB11 SBSP3 SLCE3 SMFT3 SMTO3 STBP3 SUZB3 TAEE11 TEND3 '
         'TIMS3 TOTS3 UGPA3 USIM5 VALE3 VAMO3 VBBR3 VIVA3 VIVT3 WEGE3 YDUQ3').split()
# bolsas do mundo e a moeda de cada uma (para a variação em dólares)
BOLSAS = [('^BVSP', 'Ibovespa (Brasil)', 'BRL=X', True), ('^NDX', 'Nasdaq-100 (EUA)', None, False), ('^GSPC', 'S&P 500 (EUA)', None, False),
          ('^DJI', 'Dow Jones (EUA)', None, False), ('^STOXX50E', 'Euro Stoxx 50 (Europa)', 'EURUSD=X', False),
          ('^GDAXI', 'DAX (Alemanha)', 'EURUSD=X', False), ('^FTSE', 'FTSE 100 (Reino Unido)', 'GBPUSD=X', False),
          ('^N225', 'Nikkei 225 (Japão)', 'JPY=X', True), ('000300.SS', 'CSI 300 (China)', 'CNY=X', True), ('^HSI', 'Hang Seng (Hong Kong)', 'HKD=X', True)]
# tabela "Mercados na semana" (01/12/2026, padrão Bloomberg): fechamento e variação na semana, no mês e no ano.
# Juros dos Treasuries (^FVX e ^TNX, em %) variam em pontos-base; o resto em %.
MERCADOS = [('^BVSP', 'Ibovespa', 'bolsa', 0), ('IFIX.SA', 'IFIX', 'bolsa', 0), ('^GSPC', 'S&P 500', 'bolsa', 2), ('^IXIC', 'Nasdaq', 'bolsa', 2),
            ('^DJI', 'Dow Jones', 'bolsa', 2), ('^STOXX50E', 'Euro Stoxx 50', 'bolsa', 2), ('^N225', 'Nikkei 225', 'bolsa', 0),
            ('^HSI', 'Hang Seng', 'bolsa', 0), ('BRL=X', 'Dólar (R$)', 'moeda', 4), ('EURBRL=X', 'Euro (R$)', 'moeda', 4),
            ('DX-Y.NYB', 'DXY (dólar global)', 'moeda', 2), ('^FVX', 'Treasury 5 anos (%)', 'juros', 2), ('^TNX', 'Treasury 10 anos (%)', 'juros', 2),
            ('BZ=F', 'Petróleo Brent (US$)', 'commod', 2), ('GC=F', 'Ouro (US$)', 'commod', 0), ('BTC-USD', 'Bitcoin (US$)', 'commod', 0)]
# moeda com True = cotada como "moeda local por 1 dólar" (divide); False = "dólares por 1 unidade" (multiplica)


_passe = {'v': '', 'ate': 0}


def passe_robo():
    if _passe['v'] and time.time() < _passe['ate']:
        return _passe['v']
    u, t = os.environ.get('ACTIONS_ID_TOKEN_REQUEST_URL'), os.environ.get('ACTIONS_ID_TOKEN_REQUEST_TOKEN')
    if not u or not t:
        return ''
    try:
        req = urllib.request.Request(u + '&audience=mercadomacro-passe', headers={'Authorization': 'bearer ' + t, 'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=20) as r:
            oidc = json.loads(r.read())['value']
        req = urllib.request.Request('https://mercadomacro.com.br/api/robo/passe', data=b'', method='POST',
                                     headers={'Authorization': 'Bearer ' + oidc, 'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=20) as r:
            _passe['v'] = json.loads(r.read()).get('passe', '')
            _passe['ate'] = time.time() + 7 * 60
    except Exception as e:
        print('sem passe do robô:', e)
    return _passe['v']


def baixa(rota, tempo=90):
    url = API + rota
    p = passe_robo()
    if p:
        url += ('&' if '?' in url else '?') + 'mmp=' + urllib.parse.quote(p, safe='')
    h = {'User-Agent': UA, 'Accept': 'application/json', 'Origin': ORIGEM, 'X-MM-Robo': 'semanal'}
    with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=tempo) as r:
        return json.loads(r.read())


def le(caminho, padrao):
    try:
        with open(os.path.join(RAIZ, caminho), encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return padrao


def historico(simbolos, faixa='1mo'):
    """fechamentos diários: {simbolo: [(AAAA-MM-DD, fechamento), ...]}; em lotes de 40 (limite do Worker)"""
    out = {}
    for i in range(0, len(simbolos), 40):
        lote = simbolos[i:i + 40]
        try:
            j = baixa('/history?r=' + faixa + '&symbols=' + urllib.parse.quote(','.join(lote), safe=','))
        except Exception as e:
            faltou.append(f'histórico ({faixa}): {e}')
            continue
        for s, v in j.items():
            if not isinstance(v, dict) or v.get('error') or not v.get('c'):
                continue
            off = v.get('off', 0)
            serie = {}
            for t, c in zip(v['t'], v['c']):
                serie[datetime.fromtimestamp(t + off, timezone.utc).date().isoformat()] = c
            out[s] = sorted(serie.items())
    return out


def ate(serie, dia):
    """último fechamento até o dia (inclusive)"""
    x = [c for d, c in serie if d <= dia]
    return x[-1] if x else None


def antes(serie, dia):
    """último fechamento antes do dia: a base da semana de cada ativo (no feriado de um país vale o pregão anterior dele)"""
    x = [c for d, c in serie if d < dia]
    return x[-1] if x else None


OFICIAL = {}


def com_oficial(hist):
    """troca os fechamentos pelos que o terminal registrou (historico/fechamentos.json), quando houver"""
    for s, serie in list(hist.items()):
        of = OFICIAL.get(s)
        if of:
            d = dict(serie)
            d.update(of)
            hist[s] = sorted(d.items())
    return hist


def r1(v, n=2):
    return None if v is None else round(v, n)


def main():
    # 1) a semana: o último pregão do Ibovespa até a data pedida (ou hoje)
    limite = PEDIDO or datetime.now(BRT).date().isoformat()
    OFICIAL.update({k: dict(v) for k, v in (le('historico/fechamentos.json', {}).get('s') or {}).items()})
    ib = com_oficial(historico(['^BVSP'], '1mo')).get('^BVSP') or []
    dias = [d for d, _ in ib if d <= limite]
    if not dias:
        print('sem fechamentos do Ibovespa; nada gravado'); sys.exit(1)
    fim = dias[-1]
    seg = (date.fromisoformat(fim) - timedelta(days=date.fromisoformat(fim).weekday())).isoformat()
    semana = [d for d in dias if seg <= d <= fim]
    base = max([d for d in dias if d < seg] or [None]) if any(d < seg for d in dias) else None
    if not base:
        print('sem o fechamento anterior à semana; nada gravado'); sys.exit(1)
    rel = {'semana': [seg, fim], 'dias': semana, 'base': base, 'gerado': datetime.now(timezone.utc).isoformat(timespec='seconds')}

    # 2) ações do Ibovespa: variação da semana, melhores e piores, e por setor (média simples das ações acompanhadas)
    h = com_oficial(historico([a + '.SA' for a in ACOES], '1mo'))
    var = {}
    for a in ACOES:
        s = h.get(a + '.SA')
        if not s:
            continue
        v0, v1 = antes(s, seg), ate(s, fim)
        if v0 and v1 and ate(s, seg) is not None and any(d >= seg for d, _ in s):
            var[a] = (v1 / v0 - 1) * 100
    if len(var) < 30:
        faltou.append(f'ações: só {len(var)} com dados')
    ordem = sorted(var.items(), key=lambda x: -x[1])
    rel['acoes'] = {'n': len(var), 'melhores': [[a, r1(v)] for a, v in ordem[:10]], 'piores': [[a, r1(v)] for a, v in ordem[-10:]]}
    idx = le('fundamentos/index.json', {}).get('empresas', [])
    setor_de = {t: e.get('setor') for e in idx for t in e.get('tickers', []) if e.get('setor')}
    grupos = {}
    for a, v in var.items():
        if setor_de.get(a):
            grupos.setdefault(setor_de[a], []).append(v)
    rel['setores'] = sorted([[s, r1(sum(v) / len(v)), len(v)] for s, v in grupos.items() if len(v) >= 2], key=lambda x: -x[1])

    # 3) bolsas do mundo em dólares, Ibovespa longo (semanal desde 2023) e dólar dia a dia
    simb = sorted({b[0] for b in BOLSAS} | {b[2] for b in BOLSAS if b[2]})
    hb = com_oficial(historico(simb, '1mo'))
    mundo = []
    for s, nome, moeda, divide in BOLSAS:
        x = hb.get(s)
        if not x:
            continue
        p0, p1 = antes(x, seg), ate(x, fim)
        if not p0 or not p1:
            continue
        local = p1 / p0
        if moeda:
            m = hb.get(moeda)
            m0, m1 = (antes(m, seg), ate(m, fim)) if m else (None, None)
            if not m0 or not m1:
                continue
            usd = local * (m0 / m1 if divide else m1 / m0)
        else:
            usd = local
        mundo.append([nome, r1((usd - 1) * 100), r1((local - 1) * 100)])
    rel['mundo'] = sorted(mundo, key=lambda x: -x[1])
    p0, p1 = ate(ib, base), ate(ib, fim)
    rel['ibov'] = {'v': r1(p1, 0), 'sem': r1((p1 / p0 - 1) * 100)}
    brl = hb.get('BRL=X') or []
    if brl:
        d0, d1 = antes(brl, seg), ate(brl, fim)
        b0 = max(d for d, _ in brl if d < seg and date.fromisoformat(d).weekday() < 5)
        rel['dolar'] = {'v': r1(d1, 4), 'sem': r1((d1 / d0 - 1) * 100), 'serie': [[d, r1(c, 4)] for d, c in brl if b0 <= d <= fim and date.fromisoformat(d).weekday() < 5]}
        usd = [x for x in rel['mundo'] if x[0].startswith('Ibovespa')]
        if usd:
            rel['ibov']['usd'] = usd[0][1]
    longo = historico(['^BVSP'], '5y').get('^BVSP') or []
    rel['ibov']['longo'] = [[d, r1(c, 0)] for d, c in longo if d >= '2023-01-01']
    if rel['ibov']['longo'] and rel['ibov']['longo'][-1][0] < fim:
        rel['ibov']['longo'].append([fim, r1(p1, 0)])

    # 3b) tabela de mercados: semana (base = último pregão antes da segunda), mês e ano (último pregão do mês/ano anterior)
    hm = com_oficial(historico([m[0] for m in MERCADOS], '1y'))
    ini_mes, ini_ano = fim[:7] + '-01', fim[:4] + '-01-01'
    tab = []
    for simb, nome, tipo, casas in MERCADOS:
        x = hm.get(simb)
        if not x:
            continue
        v1 = ate(x, fim)
        if v1 is None or not any(seg <= d <= fim for d, _ in x):
            continue
        def varia(v0):
            if not v0:
                return None
            return r1((v1 - v0) * 100, 0) if tipo == 'juros' else r1((v1 / v0 - 1) * 100)
        tab.append([nome, tipo, r1(v1, casas), varia(antes(x, seg)), varia(antes(x, ini_mes)), varia(antes(x, ini_ano))])
    if len(tab) < 8:
        faltou.append(f'tabela de mercados: só {len(tab)} ativos')
    rel['mercados'] = tab

    # 3c) empresas da semana (01/12/2026): balanços entregues à CVM na semana, proventos aprovados na semana e
    # data com nesta semana e na seguinte (último dia para ter direito). Arquivos dos robôs da CVM e da B3.
    ag_b = le('balancos-br/agenda.json', {})
    emp_b = ag_b.get('empresas', {})
    ibov = set(ACOES)
    bal = []
    for d in ag_b.get('divulgados', []):
        if not (seg <= str(d.get('data', '')) <= fim):
            continue
        e = emp_b.get(str(d.get('cvm'))) or {}
        res = d.get('res') or {}
        if not e.get('tickers') or res.get('luc') is None:
            continue
        bal.append({'tk': e['tickers'][-1], 'nome': e.get('nome', ''), 'tri': d.get('tri'), 'data': d['data'], 'per': res.get('per'),
                    'rec': res.get('rec'), 'rec_a': res.get('rec_a'), 'luc': res.get('luc'), 'luc_a': res.get('luc_a'),
                    'ibov': any(t in ibov for t in e['tickers'])})
    bal.sort(key=lambda x: (not x['ibov'], -abs(x['luc'] or 0)))
    pv = le('proventos/agenda.json', {}).get('eventos', [])
    prox_ini = (date.fromisoformat(seg) + timedelta(days=7)).isoformat()
    prox_fim = (date.fromisoformat(seg) + timedelta(days=11)).isoformat()
    def junta(lista):
        vistos, out = set(), []
        for e in sorted(lista, key=lambda e: (e.get('tk', '')[:4] not in {a[:4] for a in ibov}, e.get('com') or '', e.get('tk', ''))):
            k = (e.get('emp'), e.get('tipo'), e.get('valor'), e.get('com'))
            if k in vistos:
                continue
            vistos.add(k)
            out.append({'tk': e.get('tk'), 'tipo': e.get('tipo'), 'valor': e.get('valor'), 'com': e.get('com'), 'pag': e.get('pag'), 'ibov': e.get('tk') in ibov})
        return out
    rel['empresas'] = {
        'balancos': bal[:12], 'n_balancos': len(bal),
        'aprovados': junta([e for e in pv if seg <= (e.get('aprov') or '') <= fim])[:12],
        'datacom': junta([e for e in pv if seg <= (e.get('com') or '') <= prox_fim])[:15],
    }

    # 4) curva do Tesouro: Prefixados e IPCA+ (sem juros semestrais) no fim da semana, uma semana e um mês antes
    cv = le('historico/curva.json', {}).get('dias', {})
    dc = sorted(d for d in cv if d <= fim)

    def curva_de(d):
        pts = {'pre': [], 'ipca': []}
        for nome, taxa, venc in cv.get(d, []):
            if 'Semestrais' in nome:
                continue
            k = 'pre' if 'Prefixado' in nome else 'ipca' if 'IPCA+' in nome else None
            if k and taxa is not None:
                dd, mm, aa = venc.split('/')
                pts[k].append([f'{aa}-{mm}-{dd}', taxa])
        return {k: sorted(v) for k, v in pts.items()}
    if dc:
        alvo_sem = max([d for d in dc if d < seg] or [dc[0]])
        um_mes = (date.fromisoformat(fim) - timedelta(days=30)).isoformat()
        alvo_mes = max([d for d in dc if d <= um_mes] or [dc[0]])
        rel['curva'] = {'datas': [dc[-1], alvo_sem, alvo_mes], 'atual': curva_de(dc[-1]), 'semana': curva_de(alvo_sem), 'mes': curva_de(alvo_mes)}
    else:
        faltou.append('curva do Tesouro')

    # 5) fluxo na B3 por tipo de investidor (R$ milhões): 5 semanas, 12 meses e acumulado do ano
    fx = le('fluxo/fluxo.json', {})
    tipos = ['estrangeiro', 'institucional', 'if', 'pf', 'outros']
    if fx.get('dias'):
        sem = {}
        for d in fx['dias']:
            dd = date.fromisoformat(d['data'])
            sx = (dd + timedelta(days=4 - dd.weekday())).isoformat()   # sexta daquela semana
            for t in tipos:
                sem.setdefault(sx, {}).setdefault(t, 0)
                sem[sx][t] += (d['tipos'].get(t) or {}).get('saldo', 0) or 0
        ult = sorted(k for k in sem if k <= (date.fromisoformat(fim) + timedelta(days=4 - date.fromisoformat(fim).weekday())).isoformat())[-5:]
        ultimo_dia = max(d['data'] for d in fx['dias'] if d['data'] <= fim) if any(d['data'] <= fim for d in fx['dias']) else None
        meses = sorted(fx.get('meses', {}))[-12:]
        ano = fim[:4]
        # acumulado do ano: soma dos saldos mensais (fim de cada mês) e, no mês corrente, dia a dia
        serie_ano, soma = [[f'{int(ano) - 1}-12-31'] + [0] * len(tipos)], [0.0] * len(tipos)
        for m in sorted(k for k in fx.get('meses', {}) if k.startswith(ano) and k < fim[:7]):
            soma = [soma[i] + ((fx['meses'][m]['tipos'].get(t) or {}).get('saldo', 0) or 0) / 1e6 for i, t in enumerate(tipos)]
            fim_mes = (date.fromisoformat(m + '-01') + timedelta(days=32)).replace(day=1) - timedelta(days=1)
            serie_ano.append([fim_mes.isoformat()] + [r1(v, 2) for v in soma])
        for d in sorted((x for x in fx['dias'] if x['data'][:7] == fim[:7] and x['data'] <= fim), key=lambda x: x['data']):
            soma = [soma[i] + ((d['tipos'].get(t) or {}).get('saldo', 0) or 0) / 1e6 for i, t in enumerate(tipos)]
            serie_ano.append([d['data']] + [r1(v, 2) for v in soma])
        rel['fluxo'] = {'ate': ultimo_dia, 'tipos': tipos,
                        'semanas': [[k] + [r1(sem[k][t] / 1e3, 0) for t in tipos] for k in ult],
                        'meses': [[m] + [r1(fx['meses'][m]['tipos'][t]['saldo'] / 1e6, 1) for t in tipos] for m in meses],
                        'ano': serie_ano}
    else:
        faltou.append('fluxo da B3')

    # 6) agenda da semana seguinte (alto impacto: Brasil, EUA, Zona do Euro, China)
    try:
        cal = baixa('/calendar')
        prox = (date.fromisoformat(seg) + timedelta(days=7)).isoformat()
        for espera in (30, 60, 90):
            if any(str(e.get('date', ''))[:10] >= prox for e in (cal if isinstance(cal, list) else [])):
                break
            time.sleep(espera)   # a lista guardada ainda era a da semana que passou; o servidor atualiza em segundo plano
            cal = baixa('/calendar')
        prox_seg = date.fromisoformat(seg) + timedelta(days=7)
        lista = cal if isinstance(cal, list) else []
        datas = sorted(str(e.get('date', ''))[:10] for e in lista)
        print(f"agenda: {len(lista)} eventos de {datas[0] if datas else '-'} a {datas[-1] if datas else '-'}; "
              f"impactos {sorted({str(e.get('impact')) for e in lista})}; países {sorted({str(e.get('country')) for e in lista})}"
              + ('' if isinstance(cal, list) else f'; resposta: {str(cal)[:200]}'))
        janela = {(prox_seg + timedelta(days=i)).isoformat() for i in range(5)}
        ev = []
        for e in cal if isinstance(cal, list) else []:
            try:
                d = datetime.fromisoformat(str(e.get('date')).replace('Z', '+00:00')).astimezone(BRT)
            except Exception:
                continue
            imp = str(e.get('impact', '')).lower()
            if d.date().isoformat() in janela and e.get('country') in ('BRL', 'USD', 'EUR', 'CNY') and (imp == 'high' or (imp == 'medium' and e.get('country') == 'BRL')):
                ev.append([d.date().isoformat(), d.strftime('%H:%M'), e.get('country'), e.get('title'),
                           str(e.get('forecast') or '')[:14], str(e.get('previous') or '')[:14], 'alto' if imp == 'high' else 'medio'])
        if not ev:   # rodada anterior da mesma semana já tinha a agenda: mantém
            ant = le(f'semanal/{fim}.json', {}).get('agenda') or {}
            if ant.get('semana', [None])[0] == prox_seg.isoformat() and ant.get('eventos'):
                ev = ant['eventos']
        if not ev:
            faltou.append('agenda: nenhum evento de alto impacto encontrado para a próxima semana')
        rel['agenda'] = {'semana': [prox_seg.isoformat(), (prox_seg + timedelta(days=4)).isoformat()], 'eventos': sorted(ev)[:40]}
    except Exception as e:
        faltou.append(f'agenda: {e}')

    rel['faltou'] = faltou
    os.makedirs(PASTA, exist_ok=True)
    with open(os.path.join(PASTA, fim + '.json'), 'w', encoding='utf-8') as f:
        json.dump(rel, f, ensure_ascii=False, separators=(',', ':'))
    lista = sorted({fim} | set(le('semanal/index.json', {}).get('semanas', [])), reverse=True)[:200]
    with open(os.path.join(PASTA, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump({'semanas': lista, 'gerado': rel['gerado']}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'semanal/{fim}.json gravado; {len(var)} ações; faltou: {faltou or "nada"}')


if __name__ == '__main__':
    main()
