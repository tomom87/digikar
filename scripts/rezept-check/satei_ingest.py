#!/usr/bin/env python3
# -*- coding: utf-8 -*-
u"""
査定・返戻の台帳化。届いた通知を1か所に積んで、再発している項目を出す。

    python3 satei_ingest.py                 … return/ 配下を全部読み直す
    python3 satei_ingest.py --dir "...\\return\\2026年7月分"

読むもの（あるものだけ読む。無いものは黙って飛ばさず、末尾に「読めなかった」と出す）:
    *増減点連絡書*.xlsx        国保連。明細レベルまで機械で取れる    → openpyxl
    RECEIPTC.HEN / .SAH        返戻レセプト・再審査等返戻。理由がHRレコードに入る
    RIfmei*.xls                支払基金 振込額明細。請求点数と決定点数の差＝査定額 → xlrd
    *.pdf                      支払基金の増減点・突合点検。表がPDFしかないので
                               テキストに起こして _satei_text/ に置く      → pdfplumber

出すもの:
    <Receipt>/_satei_ledger.csv    明細を1行ずつ積んだ台帳（重複は自動で除く）
    <Receipt>/_satei_summary.md    診療月別の金額と、項目別の再発ランキング
    <Receipt>/_satei_text/*.txt    PDFから起こしたテキスト（検索用）

台帳は **患者氏名を含む**。clinic-dev 配下（Dropbox外）から動かさないこと。
"""

import argparse
import collections
import csv
import io
import os
import re
import sys

FIELDS = [u'診療年月', u'機関', u'種別', u'受付番号', u'レセプト番号', u'カルテ番号',
          u'氏名', u'保険者番号', u'区分', u'箇所', u'事由', u'増減点数',
          u'グループ点数', u'項目', u'補正・査定後', u'確度', u'出典']

KASHO = {
    '11': u'初診', '12': u'再診', '13': u'医学管理', '14': u'在宅', '21': u'内服',
    '22': u'屯服', '23': u'外用', '24': u'調剤', '25': u'処方', '26': u'麻毒',
    '27': u'調基', '28': u'投薬その他', '31': u'皮下筋肉内', '32': u'静脈内',
    '33': u'注射その他', '39': u'薬剤料減点', '40': u'処置・薬剤', '50': u'手術・薬剤',
    '54': u'麻酔・薬剤', '60': u'検査・病理', '70': u'画像診断', '80': u'その他',
    '90': u'入院基本料', '92': u'特定入院料・その他', '97': u'食事・生活療養',
}

JIYU = {
    'A': u'医学的に保険診療上適応とならない',
    'B': u'医学的に過剰・重複',
    'C': u'Ａ・Ｂ以外で保険診療上適当でない',
    'D': u'告示・通知の算定要件に合致していない',
    'F': u'固定点数が誤っている',
    'G': u'請求点数の集計が誤っている',
    'H': u'縦計計算が誤っている',
    'K': u'その他',
}


def wareki_to_ym(s):
    u"""'50805' → '202605'（令和8年5月）。数字5桁の和暦を西暦に直す。"""
    s = (s or '').strip()
    if len(s) == 5 and s.isdigit():
        return '%04d%s' % (2018 + int(s[1:3]), s[3:5])
    if len(s) == 6 and s.isdigit():
        return s
    return s


RE_KAISU = re.compile(u'[\\s　]*[０-９\\d]+[×xＸ][\\s　]*[０-９\\d]+[\\s　]*$')
RE_FOLDER_YM = re.compile(u'(\\d{4})年\\s*(\\d{1,2})月')


def strip_kaisu(s):
    u"""『明細書発行体制等加算 ８１×１』→『明細書発行体制等加算』。"""
    return RE_KAISU.sub('', (s or u'')).replace(u'　', u' ').strip()


def ym_from_path(path):
    u"""フォルダ名『2026年6月分』から診療年月を拾う。"""
    m = RE_FOLDER_YM.search(path.replace('\\', '/'))
    return '%04d%02d' % (int(m.group(1)), int(m.group(2))) if m else u''


def zen2han(s):
    u"""全角数字・記号を半角に。点数欄が『１，２０３』で来る。"""
    if s is None:
        return ''
    out = []
    for ch in u'%s' % s:
        o = ord(ch)
        if 0xFF10 <= o <= 0xFF19:
            out.append(chr(o - 0xFEE0))
        elif ch in u'，':
            continue
        elif ch in u'－−':
            out.append('-')
        elif ch == u'　':
            out.append(' ')
        else:
            out.append(ch)
    return ''.join(out).strip()


# =============================================================== 国保 xlsx

def read_kokuho_xlsx(path, rows, problems):
    try:
        import openpyxl
    except ImportError:
        problems.append(u'%s … openpyxl が無いので読めない（pip install openpyxl）' % os.path.basename(path))
        return
    wb = openpyxl.load_workbook(path, data_only=True)
    src = os.path.basename(path)
    for ws in wb.worksheets:
        ym, cur = '', None
        for row in ws.iter_rows():
            v = dict((c.column, c.value) for c in row)
            kind = zen2han(v.get(1))
            if kind == '1':
                ym = wareki_to_ym(zen2han(v.get(2)))
            elif kind == '3':
                cur = {
                    u'診療年月': ym, u'機関': u'国保連', u'種別': u'査定',
                    u'受付番号': zen2han(v.get(4)), u'レセプト番号': zen2han(v.get(3)),
                    u'カルテ番号': zen2han(v.get(8)), u'氏名': (v.get(7) or u'').replace(u'　', u' ').strip(),
                    u'保険者番号': zen2han(v.get(5)), u'区分': (v.get(6) or ''),
                    u'箇所': zen2han(v.get(9)), u'確度': u'機械', u'出典': src,
                    u'グループ点数': zen2han(v.get(11)),
                }
                _emit(rows, cur, v)
            elif kind == '4' and cur:
                if v.get(9):
                    cur[u'箇所'] = zen2han(v.get(9))
                if v.get(11):
                    cur[u'グループ点数'] = zen2han(v.get(11))
                _emit(rows, cur, v)
            elif kind == '5' and cur:
                r = dict(cur)
                r[u'事由'] = ''
                r[u'増減点数'] = zen2han(v.get(11))
                r[u'グループ点数'] = ''
                r[u'項目'] = u'【レセプト合計】請求 %s' % zen2han(v.get(14))
                r[u'補正・査定後'] = zen2han(v.get(16))
                rows.append(r)
                cur = None


def _emit(rows, cur, v):
    item = (v.get(14) or u'').replace(u'　', u' ').strip()
    after = (v.get(16) or u'').replace(u'　', u' ').strip()
    ten = zen2han(v.get(11))
    jiyu = zen2han(v.get(12))
    if not (item or after or ten or jiyu):
        return
    r = dict(cur)
    r[u'事由'] = jiyu
    r[u'増減点数'] = ten
    r[u'グループ点数'] = ten or cur.get(u'グループ点数', '')
    r[u'項目'] = item
    r[u'補正・査定後'] = after
    rows.append(r)


# =============================================================== 返戻レセプト

def read_henrei(path, rows, problems):
    kind = u'返戻' if path.upper().endswith('.HEN') else u'再審査等返戻'
    src = os.path.basename(os.path.dirname(path)) + '/' + os.path.basename(path)
    with io.open(path, encoding='cp932', errors='replace') as f:
        lines = [l for l in f.read().splitlines() if l.strip()]
    cur, seen, recs, by_key = None, set(), [], {}
    for line in lines:
        f = line.split(',')
        if f and f[0].isdigit():
            f = f[3:]                      # 「8,1,0,RE,...」形式の行頭を落とす
        if not f:
            continue
        tag = f[0]
        if tag == 'RE':
            key = ((f[13] if len(f) > 13 else '').lstrip('0'), f[3] if len(f) > 3 else '')
            if key in seen:
                cur = by_key[key]              # 同じレセプトの2度目。理由だけ足す
                continue
            seen.add(key)
            cur = {
                u'診療年月': f[3] if len(f) > 3 else '', u'機関': u'—', u'種別': kind,
                u'受付番号': f[18] if len(f) > 18 else '', u'レセプト番号': f[1],
                u'カルテ番号': (f[13] if len(f) > 13 else '').lstrip('0'),
                u'氏名': (f[4] if len(f) > 4 else u'').replace(u'　', u' ').strip(),
                u'保険者番号': '', u'区分': f[2], u'箇所': '', u'事由': '',
                u'増減点数': '', u'項目': '', u'補正・査定後': '',
                u'確度': u'機械', u'出典': src, u'_reasons': [],
            }
            by_key[key] = cur
            recs.append(cur)
        elif cur is None:
            continue
        elif tag == 'HO' and not cur[u'保険者番号']:
            cur[u'保険者番号'] = f[1]
            cur[u'増減点数'] = u'-%s' % f[5] if f[5].isdigit() else ''
        elif tag == 'HR' and len(f) > 5:
            t = (f[5] or '').strip()
            if t and t not in cur[u'_reasons']:
                cur[u'_reasons'].append(t)
                cur[u'事由'] = f[4]
        elif tag == 'MD' and len(f) > 6:
            t = (f[6] or '').replace(u'　', u' ').strip(' :：')
            if t and t not in cur[u'_reasons']:
                cur[u'_reasons'].append(t)
                cur[u'事由'] = u'過誤'

    # 返戻はレセプト1件＝1行。理由は全部つなげる（点数を理由の数だけ重複させない）
    for r in recs:
        r[u'項目'] = u' / '.join(r.pop(u'_reasons')) or u'（理由の記載なし）'
        rows.append(r)


# =============================================================== 支払基金 xls

def read_furikomi_meisai(path, rows, problems):
    try:
        import xlrd
    except ImportError:
        problems.append(u'%s … xlrd が無いので読めない（pip install xlrd）' % os.path.basename(path))
        return
    try:
        wb = xlrd.open_workbook(path)
    except Exception as e:
        problems.append(u'%s … 開けない（%s）' % (os.path.basename(path), e))
        return
    src = os.path.basename(path)
    sh = wb.sheet_by_index(0)
    ym = ''
    head = None
    for i in range(sh.nrows):
        vals = [u'%s' % c.value for c in sh.row(i)]
        joined = u'|'.join(vals)
        if u'診療（調剤）年月' in joined and not ym:
            for v in vals[1:]:
                if v.strip():
                    ym = wareki_to_ym(v.split('.')[0])
                    break
        if u'請求点数' in joined and u'決定点数' in joined:
            head = {}
            for j, v in enumerate(vals):
                if v.strip() in (u'請求点数', u'決定点数') and v.strip() not in head:
                    head[v.strip()] = j
            continue
        if head and vals and vals[0].startswith('3'):
            try:
                req = int(float(vals[head[u'請求点数']] or 0))
                dec = int(float(vals[head[u'決定点数']] or 0))
            except (ValueError, KeyError, IndexError):
                continue
            if req == dec or not req:
                continue
            rows.append({
                u'診療年月': ym, u'機関': u'支払基金', u'種別': u'査定',
                u'受付番号': vals[4] if len(vals) > 4 else '', u'レセプト番号': vals[3] if len(vals) > 3 else '',
                u'カルテ番号': (vals[12] if len(vals) > 12 else '').split('.')[0],
                u'氏名': (vals[9] if len(vals) > 9 else u'').replace(u'　', u' ').strip(),
                u'保険者番号': '', u'区分': '', u'箇所': '', u'事由': '',
                u'増減点数': u'%d' % (dec - req),
                u'項目': u'【レセプト合計】請求 %d → 決定 %d' % (req, dec),
                u'補正・査定後': u'%d' % dec, u'確度': u'機械（項目内訳はPDF側）', u'出典': src,
            })


# =============================================================== PDF

RE_GOKEI = re.compile(u'合計\\s*調整金額')


def read_pdf(path, rows, problems, textdir):
    try:
        import pdfplumber
    except ImportError:
        problems.append(u'%s … pdfplumber が無いのでテキストに起こせない（pip install pdfplumber）'
                        % os.path.basename(path))
        return
    try:
        with pdfplumber.open(path) as pdf:
            text = u'\n'.join((p.extract_text() or u'') for p in pdf.pages)
    except Exception as e:
        problems.append(u'%s … 開けない（%s）' % (os.path.basename(path), e))
        return
    if not os.path.isdir(textdir):
        os.makedirs(textdir)
    stem = os.path.basename(os.path.dirname(path)) + '_' + os.path.splitext(os.path.basename(path))[0]
    with io.open(os.path.join(textdir, stem + '.txt'), 'w', encoding='utf-8') as f:
        f.write(text)

    src = os.path.basename(os.path.dirname(path)) + '/' + os.path.basename(path)
    kikan = u'支払基金' if u'支払基金' in text else (u'国保連' if u'国民健康保険団体連合会' in text else u'—')
    if u'突合点検' in text:
        shubetsu = u'突合点検'
    elif u'返戻' in text and u'内訳' in text:
        shubetsu = u'返戻'
    elif u'過誤' in text:
        shubetsu = u'過誤調整'
    elif u'増減点' in text:
        shubetsu = u'査定'
    else:
        return                                  # 受領書・総括表などは台帳に入れない

    m = re.search(u'合計調整金額[\\s\\S]{0,40}?(-\\\\?[\\d,]+)', text)
    total = m.group(1) if m else u''
    rows.append({
        u'診療年月': ym_from_path(path), u'機関': kikan, u'種別': shubetsu, u'受付番号': u'',
        u'レセプト番号': u'', u'カルテ番号': u'', u'氏名': u'', u'保険者番号': u'',
        u'区分': u'', u'箇所': u'', u'事由': u'',
        u'増減点数': u'', u'項目': u'【PDF・要目視】%s' % (total or u'合計は本文参照'),
        u'補正・査定後': u'', u'確度': u'PDF（目視）', u'出典': src,
    })


# =============================================================== 集計

def summarize(rows):
    out = io.StringIO()
    w = out.write
    w(u'# 査定・返戻 台帳サマリ\n\n')
    w(u'`_satei_ledger.csv` の集計。**患者氏名を含むので Dropbox へは置かない。**\n\n')

    w(u'## 診療月・機関・種別ごとの点数\n\n')
    w(u'| 診療年月 | 機関 | 種別 | 明細数 | 増減点数 | 概算金額 |\n|---|---|---|---:|---:|---:|\n')
    agg = collections.OrderedDict()
    for r in rows:
        if u'【レセプト合計】' in r[u'項目'] and r[u'機関'] == u'国保連':
            continue                            # 国保は明細を足すと二重になる
        k = (r[u'診療年月'] or u'不明', r[u'機関'], r[u'種別'])
        a = agg.setdefault(k, [0, 0])
        a[0] += 1
        try:
            a[1] += int(r[u'増減点数'])
        except (ValueError, TypeError):
            pass
    for k in sorted(agg):
        n, ten = agg[k]
        w(u'| %s | %s | %s | %d | %s | %s |\n'
          % (k[0], k[1], k[2], n, format(ten, ','), format(ten * 10, ',') + u'円'))
    w(u'\n')

    gaps = []
    machine = set((r[u'診療年月'], r[u'機関']) for r in rows
                  if r[u'種別'] in (u'査定', u'突合点検') and r[u'確度'].startswith(u'機械'))
    for r in rows:
        if r[u'種別'] in (u'査定', u'突合点検') and r[u'確度'].startswith(u'PDF'):
            k = (r[u'診療年月'], r[u'機関'])
            if k not in machine and k not in gaps:
                gaps.append(k)
    if gaps:
        w(u'> **明細が台帳に入っていない月がある。**上の表の金額はその分だけ小さい。\n>\n')
        hint = {
            u'国保連': u'2026年5月分は増減点連絡書の xlsx が手元にある。'
                       u'同じものを毎月落として保存すれば、この月も機械で読める',
            u'支払基金': u'当院の手元には PDF しか無い。Excel で落とせるかは未確認。'
                         u'取れないなら金額は振込額明細（RIfmei*.xls）で押さえ、項目は目視で拾う',
        }
        for ym, kikan in gaps:
            w(u'> - %s の %s … PDFしか無い。%s\n'
              % (ym or u'年月不明', kikan, hint.get(kikan, u'')))
        w(u'\n')

    w(u'## 減点された項目（事由が付いている行だけ）\n\n')
    w(u'請求内容のうち「事由」が入っている行＝実際に削られた項目。'
      u'同じ算定グループの他の行（再診料・時間外対応加算など）は削られていないので数えない。\n\n')
    cnt = collections.Counter()
    ten = collections.Counter()
    for r in rows:
        if r[u'種別'] not in (u'査定', u'突合点検') or not r[u'事由']:
            continue
        raw = r[u'項目'] or r[u'補正・査定後']
        if not RE_KAISU.search(raw or u''):
            continue                            # 「◯◯様確認済」等の連絡事項は減点ではない
        item = strip_kaisu(raw)
        if not item or item.startswith(u'【'):
            continue
        cnt[item] += 1
        try:
            ten[item] += int(r[u'グループ点数'] or r[u'増減点数'])
        except (ValueError, TypeError):
            pass
    w(u'| 項目 | 回数 | 増減点数（算定グループ単位） |\n|---|---:|---:|\n')
    for item, n in cnt.most_common(40):
        w(u'| %s | %d | %s |\n' % (item, n, format(ten[item], ',')))
    w(u'\n')

    w(u'## 事由の内訳\n\n')
    j = collections.Counter(r[u'事由'] for r in rows if r[u'事由'] in JIYU)
    w(u'| 事由 | 意味 | 件数 |\n|---|---|---:|\n')
    for code, n in j.most_common():
        w(u'| %s | %s | %d |\n' % (code, JIYU[code], n))
    w(u'\n')

    w(u'## 返戻・過誤\n\n')
    hen = [r for r in rows if r[u'種別'] in (u'返戻', u'再審査等返戻', u'過誤調整')]
    if hen:
        w(u'| 診療年月 | 種別 | カルテ | 氏名 | 点数 | 理由 | 出典 |\n|---|---|---|---|---:|---|---|\n')
        for r in sorted(hen, key=lambda x: (x[u'診療年月'], x[u'カルテ番号'])):
            w(u'| %s | %s | %s | %s | %s | %s | %s |\n'
              % (r[u'診療年月'], r[u'種別'], r[u'カルテ番号'], r[u'氏名'],
                 r[u'増減点数'], r[u'項目'].replace('|', '/'), r[u'出典']))
    else:
        w(u'なし。\n')
    w(u'\n')
    return out.getvalue()


# =============================================================== main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--receipt-dir', default=None)
    ap.add_argument('--dir', default=None, help=u'この配下だけ読む（既定は return/ 全部）')
    a = ap.parse_args()

    here = os.path.dirname(os.path.abspath(__file__))
    base = a.receipt_dir or os.environ.get('RECEIPT_DIR') or os.path.abspath(os.path.join(here, '..'))
    target = a.dir or os.path.join(base, 'return')
    if not os.path.isdir(target):
        raise SystemExit(u'見つかりません: ' + target)

    rows, problems = [], []
    textdir = os.path.join(base, '_satei_text')
    for root, _dirs, files in os.walk(target):
        for name in sorted(files):
            p = os.path.join(root, name)
            low = name.lower()
            if low.endswith('.xlsx') and u'増減点' in name:
                read_kokuho_xlsx(p, rows, problems)
            elif name.upper() in ('RECEIPTC.HEN', 'RECEIPTC.SAH'):
                read_henrei(p, rows, problems)
            elif low.startswith('rifmei') and low.endswith('.xls'):
                read_furikomi_meisai(p, rows, problems)
            elif low.endswith('.pdf'):
                read_pdf(p, rows, problems, textdir)

    # 重複除去（同じ通知を2回読み込んでも増えないように）
    seen, uniq = set(), []
    for r in rows:
        key = tuple(r.get(k, u'') for k in FIELDS[:-2]) + (r[u'出典'],)
        if key in seen:
            continue
        seen.add(key)
        uniq.append(r)

    ledger = os.path.join(base, '_satei_ledger.csv')
    with open(ledger, 'w', newline='', encoding='utf-8-sig') as f:
        wtr = csv.DictWriter(f, fieldnames=FIELDS)
        wtr.writeheader()
        for r in sorted(uniq, key=lambda x: (x[u'診療年月'], x[u'機関'], x[u'受付番号'])):
            wtr.writerow(dict((k, r.get(k, u'')) for k in FIELDS))

    md = summarize(uniq)
    if problems:
        md += u'## 読めなかったもの\n\n'
        for p in problems:
            md += u'- %s\n' % p
        md += u'\n'
    md += u'---\n\n'
    md += (u'支払基金の増減点連絡書・突合点検結果連絡書は PDF でしか届かないため、'
           u'項目レベルの明細は台帳に入っていない。金額はレセプト単位（振込額明細 RIfmei*.xls）で'
           u'押さえてあるので総額は合う。項目を追うときは `_satei_text/` の txt を検索する。\n')
    sp = os.path.join(base, '_satei_summary.md')
    with io.open(sp, 'w', encoding='utf-8') as f:
        f.write(md)

    print(u'■ 査定・返戻 台帳')
    print(u'  取り込み %d 明細（重複除去後）' % len(uniq))
    for p in problems:
        print(u'  ! ' + p)
    print(u'\n  ' + ledger)
    print(u'  ' + sp)


if __name__ == '__main__':
    main()
