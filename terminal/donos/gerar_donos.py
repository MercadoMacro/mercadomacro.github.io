#!/usr/bin/env python3
"""Quem é dono: os principais acionistas de cada empresa da B3, do Formulário de Referência (FRE) da CVM.

Fonte: CVM, Dados Abertos, FRE (itens "posição acionária" e "distribuição de capital"), licença ODbL.
Pedido do Dante, 31/12/2026.

Regras (para não distorcer):
- vale o formulário mais recente de cada empresa (maior data de referência e, nela, a maior versão);
- só os acionistas diretos (linhas sem "acionista relacionado"; as outras descrevem quem é dono do acionista);
- "Outros" e "Ações Tesouraria" ficam fora da lista de nomes, mas a tesouraria aparece no resumo;
- a mudança compara com o formulário de data de referência anterior da mesma empresa (em pontos percentuais);
- CPF e CNPJ dos acionistas servem só para casar os nomes entre formulários e nunca são gravados;
- só empresas com ação negociada (as que estão em terminal/fundamentos/index.json).

Uso: python3 terminal/donos/gerar_donos.py terminal/donos terminal/fundamentos/index.json
Grava donos.json.
"""
import csv, io, json, os, sys, time, urllib.request, zipfile
from collections import defaultdict
from datetime import datetime, timezone

PASTA = sys.argv[1] if len(sys.argv) > 1 else 'donos'
FUND = sys.argv[2] if len(sys.argv) > 2 else None
BASE = 'https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/FRE/DADOS'
UA = {'User-Agent': 'Mozilla/5.0 (compatible; MercadoMacro/1.0; +https://mercadomacro.com.br)'}
MAX_NOMES = 10


def baixar(url, tentativas=4):
    for i in range(tentativas):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
                return r.read()
        except Exception as e:
            if i == tentativas - 1:
                raise
            print('  de novo:', url, e)
            time.sleep(5 * (i + 1))


def csv_do_zip(z, nome):
    with z.open(nome) as f:
        return list(csv.DictReader(io.TextIOWrapper(f, encoding='latin1'), delimiter=';'))


def num(s):
    try:
        return float(str(s).replace(',', '.'))
    except Exception:
        return None


def p2(v):
    return None if v is None else round(v, 2)


def chave_pessoa(r):
    doc = ''.join(c for c in (r.get('CPF_CNPJ_Acionista') or '') if c.isdigit())
    return doc or (r.get('Acionista') or '').strip().lower()


def main():
    hoje = datetime.now(timezone.utc)
    fund = {}
    if FUND and os.path.exists(FUND):
        for e in json.load(open(FUND, encoding='utf-8')).get('empresas', []):
            fund[str(e.get('cvm'))] = e
    print('empresas com ação negociada:', len(fund))

    docs = {}        # ID_Documento -> (cnpj, data_ref, versao, cvm)
    posicao = defaultdict(list)   # ID_Documento -> linhas diretas
    distrib = {}     # ID_Documento -> linha de distribuição de capital
    for ano in (hoje.year, hoje.year - 1, hoje.year - 2):
        try:
            z = zipfile.ZipFile(io.BytesIO(baixar(f'{BASE}/fre_cia_aberta_{ano}.zip')))
        except Exception as e:
            print('FRE', ano, 'indisponível:', e)
            continue
        for r in csv_do_zip(z, f'fre_cia_aberta_{ano}.csv'):
            docs[r['ID_DOC']] = (r['CNPJ_CIA'], r['DT_REFER'], int(r['VERSAO'] or 0), str(int(r['CD_CVM'] or 0)))
        for r in csv_do_zip(z, f'fre_cia_aberta_posicao_acionaria_{ano}.csv'):
            if (r.get('ID_Acionista_Relacionado') or '').strip():
                continue
            posicao[r['ID_Documento']].append(r)
        for r in csv_do_zip(z, f'fre_cia_aberta_distribuicao_capital_{ano}.csv'):
            distrib[r['ID_Documento']] = r
        print('FRE', ano, 'lido')

    # por empresa: a maior versão de cada data de referência, em ordem
    por_emp = defaultdict(dict)   # cvm -> data_ref -> (versao, id_doc)
    for idd, (cnpj, ref, ver, cvm) in docs.items():
        if cvm not in fund or idd not in posicao:
            continue
        atual = por_emp[cvm].get(ref)
        if not atual or ver > atual[0]:
            por_emp[cvm][ref] = (ver, idd)

    saida = {}
    for cvm, refs in por_emp.items():
        datas = sorted(refs)
        idd = refs[datas[-1]][1]
        ant = refs[datas[-2]][1] if len(datas) > 1 else None
        antes = {}
        if ant:
            for r in posicao[ant]:
                antes[chave_pessoa(r)] = num(r.get('Percentual_Total_Acoes_Circulacao'))
        tesouraria = 0.0
        nomes = []
        for r in posicao[idd]:
            nome = (r.get('Acionista') or '').strip()
            tot = num(r.get('Percentual_Total_Acoes_Circulacao')) or 0.0
            if nome.lower().startswith('ações tesouraria') or nome.lower().startswith('acoes tesouraria'):
                tesouraria += tot
                continue
            if nome.lower() == 'outros' or tot <= 0:
                continue
            k = chave_pessoa(r)
            delta = None
            if ant:
                delta = tot - (antes.get(k) or 0.0)
            nomes.append({
                'n': nome[:90],
                'tp': (r.get('Tipo_Pessoa_Acionista') or '').strip()[:2],
                'on': p2(num(r.get('Percentual_Acao_Ordinaria_Circulacao'))),
                'pn': p2(num(r.get('Percentual_Acao_Preferencial_Circulacao'))),
                't': p2(tot),
                'c': 1 if r.get('Acionista_Controlador') == 'S' else 0,
                'a': 1 if r.get('Participante_Acordo_Acionistas') == 'S' else 0,
                'x': 1 if r.get('Residente_Exterior') == 'S' else 0,
                'd': p2(delta) if delta is not None and abs(delta) >= 0.01 else (0 if ant else None),
                'novo': 1 if ant and k not in antes else 0,
            })
        nomes.sort(key=lambda a: -a['t'])
        saiu = []
        if ant:
            atuais = {chave_pessoa(r) for r in posicao[idd]}
            for r in posicao[ant]:
                nm = (r.get('Acionista') or '').strip()
                v = num(r.get('Percentual_Total_Acoes_Circulacao')) or 0
                if nm.lower() in ('outros',) or nm.lower().startswith('ações tesouraria') or v < 1:
                    continue
                if chave_pessoa(r) not in atuais:
                    saiu.append({'n': nm[:90], 't': p2(v)})
        d = distrib.get(idd) or {}
        e = fund[cvm]
        saida[cvm] = {
            'nome': e.get('nome'), 'tk': e.get('tickers') or [],
            'ref': datas[-1], 'ref_ant': datas[-2] if ant else None,
            'ff': p2(num(d.get('Percentual_Total_Acoes_Circulacao'))),
            'ff_on': p2(num(d.get('Percentual_Acoes_Ordinarias_Circulacao'))),
            'ff_pn': p2(num(d.get('Percentual_Acoes_Preferenciais_Circulacao'))),
            'qpf': int(num(d.get('Quantidade_Acionistas_PF')) or 0) or None,
            'qpj': int(num(d.get('Quantidade_Acionistas_PJ')) or 0) or None,
            'qin': int(num(d.get('Quantidade_Acionistas_Investidores_Institucionais')) or 0) or None,
            'tes': p2(tesouraria) if tesouraria else 0,
            'a': nomes[:MAX_NOMES],
            'mais': max(0, len(nomes) - MAX_NOMES),
            'saiu': sorted(saiu, key=lambda a: -a['t'])[:5],
        }
    os.makedirs(PASTA, exist_ok=True)
    out = {'gerado': hoje.strftime('%Y-%m-%dT%H:%M:%SZ'), 'fonte': 'CVM Dados Abertos, Formulário de Referência, licença ODbL',
           'unidade': '% do total de ações', 'empresas': saida}
    with open(os.path.join(PASTA, 'donos.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('empresas gravadas:', len(saida))


if __name__ == '__main__':
    main()
