#!/usr/bin/env python3
# -*- coding: utf-8 -*-
u"""
CMeO 請求前レセプト点検。過去に実際に査定・返戻されたパターンを、請求前に拾う。

    python3 rezept_check.py 202607 --ef-password $EF_ZIP_PASSWORD

  ym は **診療年月**（請求月ではない）。翌月10日の請求締切より前に回す。

読むもの:
    <Receipt>/receipt_YYYYMM/efk/*.zip        … EFファイル（病名・院外処方薬・検査）
    <Receipt>/receipt_YYYYMM/{shaho,kokuho}/RECEIPTC.UKE
                                              … レセ電（一部負担金・点数・まるめの組み方）
    <Receipt>/scripts/check_rules.yaml        … ルール台帳（ここだけ直せば運用できる）

出すもの:
    <Receipt>/receipt_YYYYMM/check_YYYYMM.md  … 患者別の指摘（カルテ番号ベース）
    <Receipt>/_byomei_names.json              … 病名コード→名称（EFから育てる。他ツールでも使う）

設計上の約束:
  * **医学的妥当性は判断しない。** 出すのは「過去に査定された組み合わせと同じ形になっている」
    という事実まで。病名を足すべきかどうかは医師が決める。
  * 既定の出力は **カルテ番号のみ**で氏名を含まない。--with-names を付けたときだけ
    レセ電から氏名を引く。氏名入りの出力は clinic-dev 配下（Dropbox外）から出さない。
  * ルールは check_rules.yaml にしか書かない。このスクリプトは判定エンジンでしかない。
"""

import argparse
import collections
import io
import json
import os
import sys
import unicodedata
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _miniyaml                                             # noqa: E402

# ------------------------------------------------------------- レセ電の並び
# 実機のファイルで確認（2026-08-07）。桁位置は仕様書ではなく実データ由来。
RE_NO, RE_KIND, RE_YM, RE_NAME, RE_SEX, RE_BIRTH = 1, 2, 3, 4, 5, 6
RE_KYUFU, RE_TOKKI, RE_KARTE = 7, 11, 13
HO_HOKENSHA, HO_DAYS, HO_TEN, HO_FUTAN = 1, 4, 5, 11
SI_SHIKIBETSU, SI_CODE, SI_TEN, SI_KAISU = 1, 3, 5, 6
SI_DAY1, SI_DAY31 = 13, 43              # 13列目=1日 … 43列目=31日。値はその日の回数
SY_CODE, SY_START, SY_TENKI, SY_SHUSHOKU, SY_TEXT, SY_SHUBYO = 1, 2, 3, 4, 5, 6
UTAGAI = '8002'                         # 修飾語コード「の疑い」

# ------------------------------------------------------------- EFの並び
EF_PID, EF_DATE, EF_KUBUN, EF_CODE, EF_NAME = 1, 3, 4, 7, 9


def norm(s):
    u"""全角/半角・大文字小文字をならす。病名と薬剤名の表記ゆれ対策。"""
    return unicodedata.normalize('NFKC', s or '').upper().replace(' ', '')


# =============================================================== 入力


def load_uke(path):
    with io.open(path, encoding='cp932', errors='replace') as f:
        return [l for l in f.read().splitlines() if l.strip()]


def parse_uke(lines, payer):
    u"""レセ電を1件ずつに割る。SIとIYは算定グループ（診療識別が入る行が先頭）にまとめる。"""
    receipts, cur = [], None
    for line in lines:
        f = line.split(',')
        tag = f[0]
        if tag == 'RE':
            cur = {
                'payer': payer, 'no': f[RE_NO], 'kind': f[RE_KIND],
                'name': f[RE_NAME] if len(f) > RE_NAME else '',
                'kyufu': f[RE_KYUFU] if len(f) > RE_KYUFU else '',
                'tokki': f[RE_TOKKI] if len(f) > RE_TOKKI else '',
                'karte': (f[RE_KARTE] if len(f) > RE_KARTE else '').lstrip('0') or '0',
                'hokensha': '', 'days': 0, 'ten': 0, 'futan': '',
                'groups': [], 'sy': [],
            }
            receipts.append(cur)
        elif cur is None:
            continue
        elif tag == 'HO':
            cur['hokensha'] = f[HO_HOKENSHA]
            cur['days'] = int(f[HO_DAYS]) if f[HO_DAYS].isdigit() else 0
            cur['ten'] = int(f[HO_TEN]) if f[HO_TEN].isdigit() else 0
            cur['futan'] = f[HO_FUTAN] if len(f) > HO_FUTAN else ''
        elif tag == 'SY':
            cur['sy'].append({
                'code': f[SY_CODE],
                'shushoku': f[SY_SHUSHOKU] if len(f) > SY_SHUSHOKU else '',
                'text': f[SY_TEXT] if len(f) > SY_TEXT else '',
                'shubyo': (f[SY_SHUBYO] if len(f) > SY_SHUBYO else '') == '01',
                'start': f[SY_START] if len(f) > SY_START else '',
            })
        elif tag in ('SI', 'IY', 'TO'):
            days = {}
            for i in range(SI_DAY1, min(SI_DAY31 + 1, len(f))):
                if f[i].strip().isdigit():
                    days[i - SI_DAY1 + 1] = int(f[i])
            item = {
                'code': f[SI_CODE] if len(f) > SI_CODE else '',
                'ten': int(f[SI_TEN]) if len(f) > SI_TEN and f[SI_TEN].isdigit() else None,
                'kaisu': int(f[SI_KAISU]) if len(f) > SI_KAISU and f[SI_KAISU].isdigit() else 0,
                'days': days,
            }
            if f[SI_SHIKIBETSU].strip() or not cur['groups']:
                cur['groups'].append({'shikibetsu': f[SI_SHIKIBETSU], 'items': [item]})
            else:
                cur['groups'][-1]['items'].append(item)
            # グループの点数は最後の行に載る
            if item['ten'] is not None:
                cur['groups'][-1]['ten'] = item['ten']
                cur['groups'][-1]['kaisu'] = item['kaisu']
                cur['groups'][-1]['days'] = item['days']
    return receipts


def load_ef(efk_dir, password):
    u"""efk/*.zip からEファイルを取り出す。展開済みのEファイルがあればそれでもよい。"""
    if not os.path.isdir(efk_dir):
        return None
    pw = password.encode() if password else None
    for name in sorted(os.listdir(efk_dir)):
        if name.lower().endswith('.zip'):
            try:
                with zipfile.ZipFile(os.path.join(efk_dir, name)) as z:
                    for info in z.infolist():
                        if os.path.basename(info.filename).upper().startswith('E'):
                            return z.read(info, pwd=pw)
            except Exception:
                continue
    for name in sorted(os.listdir(efk_dir)):
        if name.upper().startswith('E') and not name.lower().endswith('.zip'):
            with io.open(os.path.join(efk_dir, name), 'rb') as f:
                return f.read()
    return None


def parse_ef(raw):
    u"""EFを患者ID単位にまとめる。病名（区分SY）と診療行為・医薬品を分けて持つ。"""
    pts = collections.OrderedDict()
    for line in raw.decode('cp932', errors='replace').splitlines():
        if not line.strip():
            continue
        r = line.split('\t')
        if len(r) <= EF_NAME:
            continue
        pid = r[EF_PID].lstrip('0') or '0'
        p = pts.setdefault(pid, {'byomei': [], 'acts': []})
        if r[EF_KUBUN] == 'SY':
            p['byomei'].append({'code': r[EF_CODE], 'name': r[EF_NAME]})
        else:
            p['acts'].append({'code': r[EF_CODE], 'name': r[EF_NAME],
                              'date': r[EF_DATE], 'kubun': r[EF_KUBUN]})
    return pts


# =============================================================== 判定

def hits(rule, texts):
    u"""need_all を全部・need_any をどれか含むか。どちらも無ければ「常に満たす」。"""
    blob = ''.join(norm(t) for t in texts)
    for kw in rule.get('need_all') or []:
        if norm(kw) not in blob:
            return False
    any_kw = rule.get('need_any') or []
    if any_kw and not any(norm(kw) in blob for kw in any_kw):
        return False
    return True


def rule_matches_item(rule, code, name):
    if rule.get('code') and code == rule['code']:
        return True
    for kw in rule.get('codes') or []:
        if code == kw:
            return True
    for kw in rule.get('name_contains') or []:
        if norm(kw) in norm(name):
            return True
    return False


def check_byomei_ef(rules, ef, findings):
    u"""EFで、対象の行為・薬剤があるのに必要な病名が無い患者を拾う。

    3段階で見る:
      確定病名でヒット           → 指摘しない
      「疑い」病名でしかヒットしない → 弱い指摘（疑い病名だけで通るかは審査しだい）
      どちらでもヒットしない       → 指摘
    """
    default_allow = bool((rules.get('settings') or {}).get(u'疑い病名を認める'))
    for pid, p in ef.items():
        confirmed = [b['name'] for b in p['byomei'] if not b['name'].endswith(u'の疑い')]
        suspect = [b['name'] for b in p['byomei'] if b['name'].endswith(u'の疑い')]
        for rule in rules.get('byomei') or []:
            allow_utagai = rule.get(u'疑い可', default_allow)
            got = [a for a in p['acts'] if rule_matches_item(rule, a['code'], a['name'])]
            if not got:
                continue
            if hits(rule, confirmed):
                continue
            only_suspect = hits(rule, confirmed + suspect)
            if only_suspect and allow_utagai:
                continue
            kw = u' / '.join((rule.get('need_all') or []) + (rule.get('need_any') or []))
            if only_suspect:
                matched = [n for n in suspect
                           if any(norm(k) in norm(n)
                                  for k in (rule.get('need_any') or []) + (rule.get('need_all') or []))]
                detail = u'%s（%s）。該当する病名が「%s」しかない（確定病名なし）' % (
                    got[0]['name'], got[0]['date'], u'・'.join(matched))
            else:
                detail = u'%s（%s）。%s に該当する病名が無い' % (got[0]['name'], got[0]['date'], kw[:140])
            findings.append({
                'kind': u'適応病名', 'rule': rule['id'], 'karte': pid,
                'label': rule.get('label', rule['id']) + (u'（疑い病名のみ）' if only_suspect else ''),
                'detail': detail,
                'satei': rule.get('satei', ''),
                'status': rule.get('status', ''),
                'weak': only_suspect,
            })


def check_marume(rules, receipts, findings):
    u"""同じ日のD007(1〜8)が、まるめきれずに複数グループへ分かれていないか。"""
    m = (rules.get('marume') or {}).get('d007_1')
    if not m:
        return
    codes = m.get('codes') or {}
    tiers = m.get('tiers') or []

    def tier_ten(n):
        for t in tiers:
            if t['min'] <= n <= t['max']:
                return t['ten'], t.get('confirmed', False), t['min']
        return None, False, 0

    for r in receipts:
        per_day = collections.defaultdict(lambda: {'groups': [], 'items': {}})
        for g in r['groups']:
            g_codes = [it for it in g['items'] if it['code'] in codes]
            if not g_codes:
                continue
            for day in (g.get('days') or {}):
                d = per_day[day]
                d['groups'].append(g)
                for it in g_codes:
                    d['items'][it['code']] = codes[it['code']]
        for day, d in sorted(per_day.items()):
            n = len(d['items'])
            if n < 5:
                continue
            want, confirmed, lo = tier_ten(n)
            names = u'・'.join(list(d['items'].values())[:14])
            if len(d['groups']) >= 2:
                findings.append({
                    'kind': u'まるめ', 'rule': 'B-D007-SPLIT', 'karte': r['karte'],
                    'label': u'生化学的検査（１）のまるめ合算漏れ',
                    'detail': u'%d日に %d項目（%s）を %d グループに分けて算定。'
                              u'同日なら合算して %s点（%d項目以上）になるはず%s'
                              % (day, n, names, len(d['groups']),
                                 want, lo, u'' if confirmed else u'（この段階の点数は未確認）'),
                    'satei': m.get('satei', ''), 'status': '',
                })
            else:
                got = d['groups'][0].get('ten')
                if want and got and got != want:
                    findings.append({
                        'kind': u'まるめ', 'rule': 'B-D007-TIER', 'karte': r['karte'],
                        'label': u'生化学的検査（１）の段階違い',
                        'detail': u'%d日に %d項目で %d点。台帳では %d点%s'
                                  % (day, n, got, want,
                                     u'' if confirmed else u'（未確認の段階）'),
                        'satei': m.get('satei', ''), 'status': '',
                    })


def check_handanryou(rules, receipts, findings):
    for r in receipts:
        have = set()
        for g in r['groups']:
            for it in g['items']:
                have.add(it['code'])
        for rule in rules.get('handanryou') or []:
            if rule.get('code') not in have:
                continue
            need = rule.get('requires_any_of') or {}
            if any(c in have for c in need):
                continue
            findings.append({
                'kind': u'算定要件', 'rule': rule['id'], 'karte': r['karte'],
                'label': rule.get('label', rule['id']),
                'detail': u'%s を算定しているが、前提となる検査（%s）が見当たらない'
                          % (rule.get('label'), u'・'.join(need.values()) or u'台帳に未登録'),
                'satei': rule.get('satei', ''), 'status': '',
            })


def check_jimu(rules, receipts, findings):
    s = rules.get('settings') or {}
    j = rules.get('jimu') or {}
    limit_yen = int(s.get(u'外来上限額') or 18000)
    ratios = s.get(u'特記事項別の負担割合') or {}
    ratios = dict((str(k), float(v)) for k, v in ratios.items())

    conf = j.get(u'一部負担金額欄') or {}
    if conf.get('enabled'):
        for r in receipts:
            if (r['futan'] or '').strip():
                continue
            tokki = (r['tokki'] or '').strip()
            ratio = ratios.get(tokki)
            if ratio is None:
                # 割合が分からない特記。1割でも上限に届く点数のときだけ拾う。
                if r['ten'] * 10 * 0.1 < limit_yen:
                    continue
                why = u'特記%s は台帳に負担割合が登録されていない。1割でも %s円' % (
                    tokki or u'なし', format(int(r['ten'] * 1), ','))
            else:
                yen = int(round(r['ten'] * 10 * ratio))
                if yen < limit_yen:
                    continue
                why = u'特記%s＝%d割なら %s円' % (tokki, round(ratio * 10), format(yen, ','))
            findings.append({
                'kind': u'事務', 'rule': 'D-FUTAN-BLANK', 'karte': r['karte'],
                'label': u'一部負担金額欄が空',
                'detail': u'%s点。%s で上限 %s円に達する。金額を入れないと返戻になる'
                          % (format(r['ten'], ','), why, format(limit_yen, ',')),
                'satei': conf.get('satei', ''), 'status': '',
            })

    conf = j.get(u'負担割合') or {}
    if conf.get('enabled'):
        for r in receipts:
            if not r['kind'].startswith('13') or (r['kyufu'] or '').strip():
                continue
            findings.append({
                'kind': u'確認', 'rule': 'D-KYUFU-BLANK', 'karte': r['karte'],
                'label': u'後期高齢者で給付割合が未記載',
                'detail': u'レセ種別%s・特記%s。資格の割合と一致しているかオンライン資格確認で確かめる'
                          % (r['kind'], r['tokki'] or u'なし'),
                'satei': conf.get('satei', ''), 'status': '',
            })


def watch_counts(rules, receipts, ef):
    rows = []
    for w in rules.get('watch') or []:
        code, n, pts = w.get('code'), 0, set()
        for r in receipts:
            for g in r['groups']:
                for it in g['items']:
                    if it['code'] == code:
                        n += sum((g.get('days') or {}).values()) or 1
                        pts.add(r['karte'])
        if not n and ef:
            for pid, p in ef.items():
                c = sum(1 for a in p['acts'] if a['code'] == code)
                if c:
                    n += c
                    pts.add(pid)
        rows.append((w.get('label', code), code, n, len(pts), w.get('reason', '')))
    return rows


# =============================================================== 出力

ORDER = {u'事務': 0, u'まるめ': 1, u'算定要件': 2, u'適応病名': 3, u'確認': 4}


def build_md(ym, findings, watch_rows, receipts, ef, notes, names):
    out = io.StringIO()
    w = out.write
    w(u'# レセプト点検 %s-%s（請求前）\n\n' % (ym[:4], ym[4:]))
    w(u'過去に実際に査定・返戻された形と同じになっているレセプトを機械的に拾ったもの。\n')
    w(u'**医学的妥当性は判定していない。** 病名を足すか、算定を取り下げるかは医師が決める。\n')
    w(u'判定ルールと出典は `scripts/check_rules.yaml` を見ること。\n\n')

    for n in notes:
        w(u'> %s\n\n' % n)

    w(u'| 区分 | 件数 |\n|---|---:|\n')
    by_kind = collections.Counter(f['kind'] for f in findings)
    for k in sorted(by_kind, key=lambda x: ORDER.get(x, 9)):
        w(u'| %s | %d |\n' % (k, by_kind[k]))
    w(u'| **合計** | **%d** |\n\n' % len(findings))

    if not findings:
        w(u'指摘なし。\n\n')

    cur = None
    for f in sorted(findings, key=lambda x: (ORDER.get(x['kind'], 9), bool(x.get('weak')), x['rule'],
                                             int(x['karte']) if x['karte'].isdigit() else 0)):
        if f['kind'] != cur:
            cur = f['kind']
            w(u'## %s\n\n' % cur)
        who = u'カルテ %s' % f['karte']
        if names.get(f['karte']):
            who += u'（%s）' % names[f['karte']]
        w(u'### %s / %s\n\n' % (who, f['label']))
        w(u'- %s\n' % f['detail'])
        if f.get('satei'):
            w(u'- 出典: %s\n' % f['satei'])
        if f.get('status'):
            w(u'- ルールの状態: **%s**（キーワードは未確定。空振りなら台帳を直す）\n' % f['status'])
        w(u'\n')

    w(u'## 監視リスト（原因が施設基準または未特定のもの）\n\n')
    w(u'| 項目 | コード | 今月の算定 | 患者数 | 経緯 |\n|---|---|---:|---:|---|\n')
    for label, code, n, p, reason in watch_rows:
        w(u'| %s | %s | %d | %d | %s |\n' % (label, code, n, p, reason))
    w(u'\n')

    w(u'---\n\n')
    w(u'読み込んだもの: レセ電 %d件' % len(receipts))
    if ef:
        w(u' / EF %d人' % len(ef))
    w(u'\n')
    return out.getvalue()


# =============================================================== main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('ym', help=u'診療年月 YYYYMM（請求月ではない）')
    ap.add_argument('--receipt-dir', default=None)
    ap.add_argument('--rules', default=None)
    ap.add_argument('--ef-password', default=os.environ.get('EF_ZIP_PASSWORD'))
    ap.add_argument('--with-names', action='store_true',
                    help=u'氏名を出力に含める（ローカル限定。クラウドへ上げないこと）')
    ap.add_argument('--out', default=None)
    a = ap.parse_args()

    here = os.path.dirname(os.path.abspath(__file__))
    base = a.receipt_dir or os.environ.get('RECEIPT_DIR') or os.path.abspath(os.path.join(here, '..'))
    mdir = os.path.join(base, 'receipt_' + a.ym)
    rules_path = a.rules or os.path.join(here, 'check_rules.yaml')

    if not os.path.isdir(mdir):
        raise SystemExit(u'見つかりません: ' + mdir)
    if not os.path.exists(rules_path):
        raise SystemExit(u'ルール台帳がありません: ' + rules_path)
    rules = _miniyaml.load(rules_path)

    notes = []

    # --- レセ電 ---
    receipts = []
    for payer in ('shaho', 'kokuho'):
        p = os.path.join(mdir, payer, 'RECEIPTC.UKE')
        if os.path.exists(p):
            receipts += parse_uke(load_uke(p), payer)
    if not receipts:
        notes.append(u'レセ電（RECEIPTC.UKE）が無いため、一部負担金・まるめ・判断料の点検は行っていない。')

    # --- EF ---
    ef = None
    raw = load_ef(os.path.join(mdir, 'efk'), a.ef_password)
    if raw:
        ef = parse_ef(raw)
        names = {}
        for p in ef.values():
            for b in p['byomei']:
                names.setdefault(b['code'], set()).add(b['name'])
        cache = os.path.join(base, '_byomei_names.json')
        merged = {}
        if os.path.exists(cache):
            try:
                with io.open(cache, encoding='utf-8') as f:
                    merged = json.load(f)
            except Exception:
                merged = {}
        for c, s in names.items():
            merged[c] = sorted(set(merged.get(c, [])) | s)
        with io.open(cache, 'w', encoding='utf-8') as f:
            f.write(json.dumps(merged, ensure_ascii=False, indent=1, sort_keys=True))
    else:
        notes.append(u'EFファイルが無いため、**適応病名のチェックは行っていない**。'
                     u'院外処方の薬剤は EF にしか載らないので、突合点検の査定はここでは防げない。')

    # --- 判定 ---
    findings = []
    if ef:
        check_byomei_ef(rules, ef, findings)
    if receipts:
        check_marume(rules, receipts, findings)
        check_handanryou(rules, receipts, findings)
        check_jimu(rules, receipts, findings)
    watch_rows = watch_counts(rules, receipts, ef)

    # 機械では判定できないが、毎月思い出す必要があるもの
    for conf in (rules.get('jimu') or {}).values():
        if isinstance(conf, dict) and not conf.get('enabled') and conf.get('note'):
            notes.append(conf['note'].strip().replace('\n', ' '))

    name_map = {}
    if a.with_names:
        name_map = dict((r['karte'], r['name']) for r in receipts if r['name'])
        notes.append(u'**氏名入りの出力**。clinic-dev 配下（Dropbox外）に置いたまま扱うこと。')

    md = build_md(a.ym, findings, watch_rows, receipts, ef, notes, name_map)
    outp = a.out or os.path.join(mdir, 'check_%s.md' % a.ym)
    with io.open(outp, 'w', encoding='utf-8') as f:
        f.write(md)

    by_kind = collections.Counter(f['kind'] for f in findings)
    print(u'■ レセプト点検 %s-%s' % (a.ym[:4], a.ym[4:]))
    print(u'  レセ電 %d件 / EF %s' % (len(receipts), (u'%d人' % len(ef)) if ef else u'なし'))
    for k in sorted(by_kind, key=lambda x: ORDER.get(x, 9)):
        print(u'  %-8s %3d件' % (k, by_kind[k]))
    print(u'  ---------------')
    print(u'  合計     %3d件' % len(findings))
    for n in notes:
        print(u'  ! ' + n)
    print(u'\n  ' + outp)


if __name__ == '__main__':
    main()
