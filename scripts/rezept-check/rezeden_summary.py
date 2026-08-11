#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
レセ電ファイル（RECEIPTC.UKE）から請求点数サマリを作る。CFOの入金照合の入力。

    python3 rezeden_summary.py 202606

設計上の約束（変更しないこと）:
  * 出力に患者識別情報を一切含めない。
    被保険者証記号・番号（HOレコードのidx2/3）は読み込んでも出力しない。
  * 出力するのは件数・診療実日数・点数の集計だけ。
    → この出力ならクラウドに上げてよい。UKEの生ファイルは上げない。

読み方（実機で確認・2026-08-05）:
  HOレコード（15列）… idx4 = 診療実日数 / idx5 = 合計点数
  REレコード … レセプト1件
  IRレコード … 医療機関情報

想定の置き場所:
  <Receipt>/receipt_YYYYMM/{shaho,kokuho}/RECEIPTC.UKE
"""

import argparse
import collections
import io
import json
import os
import sys

HO_DAYS, HO_TEN = 4, 5


def load_uke(path):
    with io.open(path, encoding='cp932', errors='replace') as f:
        return [l for l in f.read().splitlines() if l.strip()]


def summarize(lines):
    ho = [l.split(',') for l in lines if l.startswith('HO,')]
    ko = [l.split(',') for l in lines if l.startswith('KO,')]
    re_count = sum(1 for l in lines if l.startswith('RE,'))

    def isum(rows, idx):
        t = 0
        for r in rows:
            if idx < len(r) and r[idx].isdigit():
                t += int(r[idx])
        return t

    ten = isum(ho, HO_TEN)
    return {
        'receipts': re_count,
        'ho_records': len(ho),
        'ko_records': len(ko),
        'days': isum(ho, HO_DAYS),
        'ten': ten,
        'yen_total_medical': ten * 10,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('ym', help='診療年月 YYYYMM（例 202606）')
    ap.add_argument('--receipt-dir', default=None)
    ap.add_argument('--json', dest='json_out', nargs='?', const='AUTO', default='AUTO',
                    help='サマリJSONの出力先。既定は receipt_YYYYMM/_claim.json。none で無効化')
    a = ap.parse_args()

    base = a.receipt_dir or os.environ.get('RECEIPT_DIR') \
        or os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
    mdir = os.path.join(base, 'receipt_' + a.ym)
    if not os.path.isdir(mdir):
        raise SystemExit('見つかりません: ' + mdir)

    out = {'ym': a.ym[:4] + '-' + a.ym[4:], 'by_payer': {}}
    total = collections.Counter()

    for payer in ('shaho', 'kokuho'):
        p = os.path.join(mdir, payer, 'RECEIPTC.UKE')
        if not os.path.exists(p):
            continue
        s = summarize(load_uke(p))
        out['by_payer'][payer] = s
        for k, v in s.items():
            total[k] += v

    if not out['by_payer']:
        raise SystemExit('RECEIPTC.UKE が見つかりません: ' + mdir + '/{shaho,kokuho}/')

    out['total'] = dict(total)
    out['caveat'] = (
        '「ten」は総医療費の点数。保険者から実際に入金されるのは、ここから患者の'
        '一部負担金を引いた額。入金は診療月の翌々月（支払基金は年度ごとに公表される'
        '支払予定日。令和8年度は21〜24日の範囲）。差額は査定・返戻・月遅れ請求で説明する。'
    )

    label = {'shaho': '社保（支払基金）', 'kokuho': '国保連（後期高齢者含む）'}
    print('■ 請求点数サマリ %s（患者識別情報なし）' % out['ym'])
    for payer, s in out['by_payer'].items():
        print('  %-22s レセ %4d件  実日数 %5d  %10s点  = %12s円（総医療費）'
              % (label.get(payer, payer), s['receipts'], s['days'],
                 format(s['ten'], ','), format(s['yen_total_medical'], ',')))
    print('  %-22s レセ %4d件  実日数 %5d  %10s点  = %12s円'
          % ('合計', total['receipts'], total['days'],
             format(total['ten'], ','), format(total['yen_total_medical'], ',')))
    print()
    print('  ' + out['caveat'])

    if a.json_out and a.json_out.lower() != 'none':
        jp = os.path.join(mdir, '_claim.json') if a.json_out == 'AUTO' else a.json_out
        with io.open(jp, 'w', encoding='utf-8') as f:
            f.write(json.dumps(out, ensure_ascii=False, indent=2))
        print('\n  サマリJSON: ' + jp)


if __name__ == '__main__':
    main()
