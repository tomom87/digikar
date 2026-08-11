#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
外来EF/Kファイルの月次サマリを作る。

    python3 ef_summary.py 202607 [--password $EF_ZIP_PASSWORD] [--out レポート.md]

設計上の約束（変更しないこと）:
  * 出力に患者識別情報を一切含めない。
      - データ識別番号・生年月日・カナ氏名は読み込んでも出力しない
      - 出力するのは件数・点数・診療行為名称などの集計値だけ
    → この出力ならクラウドに上げてよい。EF/Kの生ファイルは上げない。
  * Kファイル（生成用データファイル）は施設コード/データ識別番号/受診年月日/
    カナ氏名/性別/生年月日 の6項目で、**カナ氏名を含む**。
    本スクリプトはKファイルの中身を読まず、行数の確認だけ行う。

想定の置き場所:
    <Receipt>/receipt_YYYYMM/efk/  に zip か、展開済みの Eg_*/Fg_*/Kg_* がある
"""

import argparse
import collections
import io
import json
import os
import sys
import zipfile

# データ区分（医科点数表の診療識別）
DATA_KUBUN = {
    '11': '初診', '12': '再診', '13': '医学管理', '14': '在宅',
    '21': '内服', '22': '屯服', '23': '外用', '24': '調剤', '25': '処方',
    '26': '麻毒', '27': '調基',
    '30': '注射（皮下・筋肉内）', '31': '注射（静脈内）', '32': '注射（その他）',
    '33': '注射（その他2）',
    '40': '処置', '50': '手術', '54': '麻酔', '60': '検査', '70': '画像診断',
    '80': 'その他', '90': '入院',
    'SY': '傷病名',
}

# Eファイル(25列) / Fファイル(19列) の 0-based インデックス
E_PATIENT, E_BIRTH, E_DATE, E_KUBUN, E_NAME, E_TEN = 1, 2, 3, 4, 9, 10
F_PATIENT, F_BIRTH, F_NAME = 1, 2, 10


def read_table(raw, sep='\t'):
    text = raw.decode('cp932', errors='replace')
    return [l.split(sep) for l in text.splitlines() if l.strip()]


def load(efk_dir, password=None):
    """zip があれば展開せずメモリ上で読む。無ければ展開済みファイルを読む。"""
    files = {}

    zips = sorted(f for f in os.listdir(efk_dir) if f.lower().endswith('.zip'))
    for zn in zips:
        try:
            with zipfile.ZipFile(os.path.join(efk_dir, zn)) as z:
                pwd = password.encode() if password else None
                for info in z.infolist():
                    base = os.path.basename(info.filename)
                    if not base:
                        continue
                    head = base[:2].upper()
                    if head.startswith('E'):
                        files.setdefault('E', z.read(info, pwd=pwd))
                    elif head.startswith('F'):
                        files.setdefault('F', z.read(info, pwd=pwd))
                    elif head.startswith('K'):
                        files.setdefault('K', z.read(info, pwd=pwd))
        except RuntimeError as e:
            print('  ! zip を開けません（パスワード違い？）: %s / %s' % (zn, e), file=sys.stderr)
        except NotImplementedError as e:
            print('  ! この zip の暗号方式には未対応です: %s / %s' % (zn, e), file=sys.stderr)

    for n in sorted(os.listdir(efk_dir)):
        p = os.path.join(efk_dir, n)
        if not os.path.isfile(p) or n.lower().endswith('.zip'):
            continue
        head = n[:1].upper()
        if head == 'E':
            files.setdefault('E', open(p, 'rb').read())
        elif head == 'F':
            files.setdefault('F', open(p, 'rb').read())
        elif head == 'K':
            files.setdefault('K', open(p, 'rb').read())

    return files


def to_int(s):
    try:
        return int(s)
    except (TypeError, ValueError):
        return 0


def build(ym, files):
    E = read_table(files['E']) if 'E' in files else []
    F = read_table(files['F']) if 'F' in files else []
    k_lines = len(read_table(files['K'], ',')) if 'K' in files else 0

    if not E:
        raise SystemExit('Eファイルが見つかりません。')

    out = io.StringIO()
    w = out.write

    patients = set(r[E_PATIENT] for r in E)
    days = sorted(set(r[E_DATE] for r in E if not r[E_DATE].endswith('00')))
    total_ten = sum(to_int(r[E_TEN]) for r in E)

    w('# 外来EF 月次サマリ %s-%s\n\n' % (ym[:4], ym[4:]))
    w('患者識別情報は含まない。この出力はそのまま共有・分析に使ってよい。\n\n')
    w('## 概況\n\n')
    w('| 項目 | 値 |\n|---|---|\n')
    w('| 施設コード | %s |\n' % E[0][0])
    w('| 実患者数 | %d 人 |\n' % len(patients))
    w('| 診療日 | %s 〜 %s（%d日） |\n' % (days[0], days[-1], len(days)) if days else '')
    w('| Eレコード / Fレコード | %d / %d |\n' % (len(E), len(F)))
    w('| Kファイル行数 | %d（中身は読まない：カナ氏名を含むため） |\n' % k_lines)
    w('| E列11の点数合計 | %s 点 |\n\n' % format(total_ten, ','))

    w('## データ区分別\n\n| 区分 | 名称 | レコード数 | 点数合計 |\n|---|---|---:|---:|\n')
    cnt = collections.Counter()
    ten = collections.Counter()
    for r in E:
        cnt[r[E_KUBUN]] += 1
        ten[r[E_KUBUN]] += to_int(r[E_TEN])
    for k, c in sorted(cnt.items(), key=lambda x: -ten[x[0]]):
        w('| %s | %s | %d | %s |\n' % (k, DATA_KUBUN.get(k, '?'), c, format(ten[k], ',')))
    w('\n')

    agg = collections.Counter()
    num = collections.Counter()
    pts = collections.defaultdict(set)
    for r in E:
        nm = r[E_NAME]
        agg[nm] += to_int(r[E_TEN])
        num[nm] += 1
        pts[nm].add(r[E_PATIENT])

    w('## 診療行為 点数上位40\n\n| 点数合計 | 件数 | 実患者数 | 診療行為 |\n|---:|---:|---:|---|\n')
    for nm, v in agg.most_common(40):
        w('| %s | %d | %d | %s |\n' % (format(v, ','), num[nm], len(pts[nm]), nm))
    w('\n')

    w('## 算定回数の多い診療行為 上位40（点数の大小によらず）\n\n')
    w('| 件数 | 実患者数 | 点数合計 | 診療行為 |\n|---:|---:|---:|---|\n')
    for nm, c in num.most_common(40):
        w('| %d | %d | %s | %s |\n' % (c, len(pts[nm]), format(agg[nm], ','), nm))
    w('\n')

    # 傷病名（SY区分）は病名マスタ由来で患者を特定しない。疾患構成の把握に使う。
    sy = collections.Counter()
    syp = collections.defaultdict(set)
    for r in E:
        if r[E_KUBUN] == 'SY':
            sy[r[E_NAME]] += 1
            syp[r[E_NAME]].add(r[E_PATIENT])
    if sy:
        w('## 傷病名 上位40（実患者数順）\n\n| 実患者数 | 傷病名 |\n|---:|---|\n')
        for nm, s in sorted(syp.items(), key=lambda x: -len(x[1]))[:40]:
            w('| %d | %s |\n' % (len(s), nm))
        w('\n')

    return out.getvalue()


def build_metrics(ym, files):
    """月次レポート用の指標。患者識別情報は含めない。"""
    E = read_table(files['E'])
    patients = set(r[E_PATIENT] for r in E)
    days = sorted(set(r[E_DATE] for r in E if not r[E_DATE].endswith('00')))

    def n(name_exact=None, contains=None):
        c = 0
        for r in E:
            nm = r[E_NAME]
            if (name_exact and nm == name_exact) or (contains and contains in nm):
                c += 1
        return c

    ten_koui = sum(to_int(r[E_TEN]) for r in E)
    ten_yaku = sum(to_int(r[11]) for r in E)
    ten_zai = sum(to_int(r[12]) for r in E)

    shoshin = n(name_exact='初診料')
    saishin = n(name_exact='再診料')
    houmon = n(contains='在宅患者訪問診療料')
    oshin = n(name_exact='往診料')

    return {
        'ym': '%s-%s' % (ym[:4], ym[4:]),
        'source': 'EF（保険診療のみ。自費は含まない）',
        'facility_code': E[0][0],
        'unique_patients': len(patients),
        'clinic_days': len(days),
        'first_date': days[0] if days else None,
        'last_date': days[-1] if days else None,
        'shoshin_count': shoshin,
        'saishin_count': saishin,
        'gairai_visits': shoshin + saishin,
        'houmon_count': houmon,
        'oshin_count': oshin,
        'ten_koui': ten_koui,
        'ten_yakuzai': ten_yaku,
        'ten_zairyo': ten_zai,
        'ten_total': ten_koui + ten_yaku + ten_zai,
        'yen_estimate': (ten_koui + ten_yaku + ten_zai) * 10,
        'e_records': len(E),
        'caveat': ('EFは保険診療分のみ。自費（健診・ワクチン等）は含まれない。'
                   'yen_estimate は点数×10の機械的な換算であり、請求額の確定値ではない。'
                   '売上の確定値は clinic-intranet の keiei_monthly / csv/keiei/ を使う。'),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('ym', help='診療年月 YYYYMM（例 202607）')
    ap.add_argument('--receipt-dir', default=None, help='Receipt ディレクトリ')
    ap.add_argument('--password', default=None, help='zip のパスワード')
    ap.add_argument('--out', default=None, help='出力先 .md（省略時は標準出力）')
    ap.add_argument('--json', dest='json_out', nargs='?', const='AUTO', default='AUTO',
                    help='指標JSONの出力先。既定は efk/_metrics.json。none で無効化')
    a = ap.parse_args()

    base = a.receipt_dir or os.environ.get('RECEIPT_DIR') \
        or os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
    efk_dir = os.path.join(base, 'receipt_' + a.ym, 'efk')
    if not os.path.isdir(efk_dir):
        raise SystemExit('見つかりません: ' + efk_dir)

    files = load(efk_dir, a.password)
    if 'E' not in files:
        raise SystemExit('Eファイルを読めませんでした（パスワード違い、または未配置）。')

    if a.json_out and a.json_out.lower() != 'none':
        jp = os.path.join(efk_dir, '_metrics.json') if a.json_out == 'AUTO' else a.json_out
        m = build_metrics(a.ym, files)
        with io.open(jp, 'w', encoding='utf-8') as f:
            f.write(json.dumps(m, ensure_ascii=False, indent=2))
        print('指標JSON: ' + jp)

    md = build(a.ym, files)
    if a.out:
        with io.open(a.out, 'w', encoding='utf-8') as f:
            f.write(md)
        print('サマリMD : ' + a.out)
    else:
        sys.stdout.write(md)


if __name__ == '__main__':
    main()
