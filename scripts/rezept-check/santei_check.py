#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CMeO 月次算定チェック。外来EFから算定率と取り漏れ候補を出す。

    python3 santei_check.py 202607 [--password $EF_ZIP_PASSWORD] [--out ..\\receipt_202607\\santei_202607.md]

設計上の約束（変更しないこと）:
  * 出力に患者識別情報を一切含めない。人数・回数・率だけを出す。
    → この出力ならクラウドに上げて分析してよい。
  * **医学的妥当性は判断しない。** 出すのは「算定要件と現在の実績の差分」まで。
    「この病名を足せば算定できる」といった提案はしない（役員/README.md §2）。
  * 判定ルールの根拠は `clinic-dev\\算定要件台帳_2026-07.xlsx` に集約する。
    このスクリプトは台帳の「現状」列を毎月更新するための計測器であって、
    ルールの出典そのものではない。

チェック内容:
  1. 物価対応料の回数照合（初診／再診等／訪問診療）
  2. 一般名処方加算の算定率（処方箋料に対して）
  3. 外来管理加算の算定率（再診料に対して）
  4. 生活習慣病管理料２：対象病名を持つ患者数 vs 実際の算定患者数
  5. 主要加算の算定実績（ゼロ件のものを明示）
"""

import argparse
import collections
import io
import json
import os
import re
import sys
import zipfile
import zlib

# --------------------------------------------------------------- zip(ZipCrypto)

CRC = []
for i in range(256):
    c = i
    for _ in range(8):
        c = (0xEDB88320 ^ (c >> 1)) if (c & 1) else (c >> 1)
    CRC.append(c)


def _upd(k, b):
    k[0] = (CRC[(k[0] ^ b) & 0xff] ^ (k[0] >> 8)) & 0xffffffff
    k[1] = (k[1] + (k[0] & 0xff)) & 0xffffffff
    k[1] = (k[1] * 134775813 + 1) & 0xffffffff
    k[2] = (CRC[(k[2] ^ (k[1] >> 24)) & 0xff] ^ (k[2] >> 8)) & 0xffffffff


def _decrypt(data, pw):
    k = [0x12345678, 0x23456789, 0x34567890]
    for ch in pw.encode('latin1', 'ignore'):
        _upd(k, ch)
    out = bytearray()
    for b in data:
        t = (k[2] | 2) & 0xffff
        c = b ^ (((t * (t ^ 1)) >> 8) & 0xff)
        _upd(k, c)
        out.append(c)
    return bytes(out)


def load_ef(efk_dir, password):
    """zipを展開せずEファイルだけ取り出す。標準のzipfileで開ければそちらを使う。"""
    for name in sorted(os.listdir(efk_dir)):
        if not name.lower().endswith('.zip'):
            continue
        p = os.path.join(efk_dir, name)
        try:
            with zipfile.ZipFile(p) as z:
                for info in z.infolist():
                    if os.path.basename(info.filename).upper().startswith('E'):
                        return z.read(info, pwd=password.encode() if password else None)
        except Exception:
            pass
    # 展開済みファイル
    for name in sorted(os.listdir(efk_dir)):
        if name.upper().startswith('E') and not name.lower().endswith('.zip'):
            with open(os.path.join(efk_dir, name), 'rb') as f:
                return f.read()
    return None


# ------------------------------------------------------------------- 集計本体

E_PATIENT, E_DATE, E_KUBUN, E_NAME, E_TEN = 1, 3, 4, 9, 10

# 生活習慣病管理料の対象となる主病（「疑い」は除外して数える）
SEIKATSU_DISEASES = ('高血圧', '糖尿病', '脂質異常症', '高脂血症')


def rows(raw):
    return [l.split('\t') for l in raw.decode('cp932', errors='replace').splitlines() if l.strip()]


def count(E, exact=None, contains=None, kubun=None):
    c, pts = 0, set()
    for r in E:
        if kubun and r[E_KUBUN] != kubun:
            continue
        nm = r[E_NAME]
        if (exact and nm == exact) or (contains and contains in nm):
            c += 1
            pts.add(r[E_PATIENT])
    return c, len(pts)


def build(ym, E):
    w = io.StringIO().write
    out = io.StringIO()
    w = out.write
    findings = []

    w('# CMeO 算定チェック %s-%s\n\n' % (ym[:4], ym[4:]))
    w('患者識別情報は含まない。**医学的妥当性は判断していない。**\n')
    w('ここに出るのは「算定要件と現在の実績の差分」まで。埋めるかどうかは院長が決める。\n')
    w('判定ルールの根拠は `算定要件台帳_2026-07.xlsx` を参照すること。\n\n')

    # --- 1. 物価対応料の回数照合 ---
    w('## 1. 物価対応料の回数照合\n\n')
    shoshin, _ = count(E, exact='初診料')
    saishin, _ = count(E, exact='再診料')
    tel, _ = count(E, exact='電話等再診料')
    saishin_ict, _ = count(E, contains='再診料（情報通信機器）')
    houmon, _ = count(E, contains='在宅患者訪問診療料')
    bukka_i, _ = count(E, contains='（初診時）')
    bukka_ro, _ = count(E, contains='（再診時等）')
    bukka_ha, _ = count(E, contains='（訪問診療時）')

    pairs = [
        ('初診', shoshin, bukka_i, '初診料'),
        ('再診等', saishin + tel + saishin_ict, bukka_ro, '再診料＋電話等再診料＋再診料(情報通信機器)'),
        ('訪問診療', houmon, bukka_ha, '在宅患者訪問診療料'),
    ]
    w('| 区分 | 本体の回数 | 物価対応料 | 差 | 分母の内訳 |\n|---|---:|---:|---:|---|\n')
    for label, base, bukka, note in pairs:
        d = bukka - base
        mark = '' if d == 0 else ('**+%d 過剰**' % d if d > 0 else '**%d 不足**' % d)
        w('| %s | %d | %d | %s | %s |\n' % (label, base, bukka, mark or '0', note))
        if d != 0:
            findings.append('物価対応料（%s）が %+d 件ずれている' % (label, d))
    w('\n')

    # --- 2. 一般名処方加算 ---
    w('## 2. 一般名処方加算の算定率\n\n')
    rx = sum(1 for r in E if '処方箋料' in r[E_NAME] and '加算' not in r[E_NAME])
    ip1, _ = count(E, contains='一般名処方加算１')
    ip2, _ = count(E, contains='一般名処方加算２')
    nashi = rx - ip1 - ip2
    w('| 項目 | 件数 |\n|---|---:|\n')
    w('| 処方箋料（加算を除く） | %d |\n| 一般名処方加算１ | %d |\n| 一般名処方加算２ | %d |\n| **加算なし** | **%d** |\n\n' % (rx, ip1, ip2, nashi))
    if rx:
        w('算定率: %.1f%%（加算1のみだと %.1f%%）\n\n' % ((ip1 + ip2) / rx * 100, ip1 / rx * 100))
    if nashi > 0:
        findings.append('一般名処方加算なしが %d 件（後発品のある医薬品を一般名で処方できていないか要確認）' % nashi)

    # --- 3. 外来管理加算 ---
    w('## 3. 外来管理加算の算定率\n\n')
    gkan, _ = count(E, exact='外来管理加算')
    w('再診料 %d 件に対して 外来管理加算 %d 件（%.1f%%）。\n\n' % (saishin, gkan, (gkan / saishin * 100) if saishin else 0))
    w('※処置・リハビリ・検査等を行った再診では算定できないため、'
      '差がそのまま算定漏れではない。傾向が前月から大きく動いたときだけ見る。\n\n')

    # --- 4. 生活習慣病管理料 ---
    w('## 4. 生活習慣病管理料２：対象病名 vs 算定\n\n')
    disease_pts = set()
    for r in E:
        if r[E_KUBUN] != 'SY':
            continue
        nm = r[E_NAME]
        if '疑い' in nm:
            continue
        if any(d in nm for d in SEIKATSU_DISEASES):
            disease_pts.add(r[E_PATIENT])
    _, seikatsu_p = count(E, contains='生活習慣病管理料')
    gap = len(disease_pts) - seikatsu_p
    w('| 項目 | 人数 |\n|---|---:|\n')
    w('| 対象病名を持つ患者（疑い除く） | %d |\n' % len(disease_pts))
    w('| 生活習慣病管理料を算定した患者 | %d |\n' % seikatsu_p)
    w('| **差** | **%d** |\n\n' % gap)
    w('対象病名の判定キーワード: %s\n\n' % '、'.join(SEIKATSU_DISEASES))
    w('※差がそのまま算定漏れではない。主病であること・通院間隔・療養計画書の交付など'
      'の要件で絞られる。**要件を満たすかの判断は院長が行う。**\n\n')
    if gap > 0:
        findings.append('生活習慣病管理料：対象病名を持つ患者が算定患者より %d 人多い' % gap)

    # --- 5. 主要加算の算定実績 ---
    w('## 5. 主要加算の算定実績\n\n')
    watch = [
        '充実管理加算', '医療DX推進体制整備加算', '電子的診療情報連携体制整備加算',
        '機能強化加算', '明細書発行体制等加算', '時間外対応体制加算', '外来感染対策向上加算',
        '地域包括診療加算', '特定疾患処方管理加算', '包括的支援加算', '頻回訪問加算',
    ]
    w('| 加算 | 件数 | 患者数 |\n|---|---:|---:|\n')
    zeros = []
    for nm in watch:
        c, p = count(E, contains=nm)
        w('| %s | %d | %d |\n' % (nm, c, p))
        if c == 0:
            zeros.append(nm)
    w('\n')
    if zeros:
        w('**算定ゼロ**: %s\n\n' % '、'.join(zeros))
        w('ゼロの理由は「要件を満たさない」「施設基準を届出していない」「算定漏れ」の'
          '3通りある。**どれなのかを台帳で仕分けること。** 施設基準の届出で取れるものは、'
          '届出のタイミングを逃すと1年待ちになる。\n\n')
        findings.append('算定ゼロの加算: ' + '、'.join(zeros))

    return out.getvalue(), findings


# レセ電（RECEIPTC.UKE）から診療行為コード別の件数を取る
def rezeden_codes(month_dir):
    cnt = collections.Counter()
    for payer in ('shaho', 'kokuho'):
        p = os.path.join(month_dir, payer, 'RECEIPTC.UKE')
        if not os.path.exists(p):
            continue
        with io.open(p, encoding='cp932', errors='replace') as f:
            for line in f:
                parts = line.rstrip('\n').split(',')
                if parts and parts[0] in ('SI', 'IY', 'TO'):
                    for fld in parts[1:7]:
                        if fld.isdigit() and len(fld) == 9:
                            cnt[fld] += 1
                            break
    return cnt


# EFから コード→名称 の対応を作る
#   idx7 = レセ電コード（9桁。傷病名レコードは7桁の病名コード）
#   idx8 = 解釈番号（A000 等）なので使わない
E_CODE = 7

# 突合の対象にする接頭辞。基本診療料・医学管理・在宅・その他（物価対応料等）に絞る。
# 検査(16x)・画像(17x)・処置(14x)・注射(13x)・医薬品(6xx)・器材(7xx)は
# 患者構成で自然に増減するため、突合すると雑音になる。
WATCH_PREFIX = ('111', '112', '113', '114', '180')


def is_watched(code):
    return len(code) == 9 and code.startswith(WATCH_PREFIX)


def ef_code_names(E, base=None):
    """コード→名称。EFから作り、Receipt/_code_names.json（算定要件台帳由来）で補う。"""
    m = {}
    if base:
        p = os.path.join(base, '_code_names.json')
        if os.path.exists(p):
            try:
                with io.open(p, encoding='utf-8') as f:
                    m.update(json.load(f))
            except Exception:
                pass
    for r in E:
        if len(r) > E_CODE and r[E_CODE].isdigit() and len(r[E_CODE]) == 9:
            m[r[E_CODE]] = r[E_NAME]   # EFの実データを優先
    return m


def compare_with_prev(E, prev_dir, prev_ym, base=None):
    """先月レセ電にあって今月EFに無い項目＝算定が止まった可能性。逆も出す。"""
    prev = rezeden_codes(prev_dir)
    if not prev:
        return None
    names = ef_code_names(E, base)
    cur = collections.Counter()
    for r in E:
        if len(r) > E_CODE and r[E_CODE].isdigit():
            cur[r[E_CODE]] += 1

    lost = [(c, n) for c, n in prev.items() if is_watched(c) and c not in cur and n >= 3]
    gained = [(c, n) for c, n in cur.items() if is_watched(c) and c not in prev and n >= 3]

    out = io.StringIO()
    w = out.write
    w('## 6. 前月（%s-%s レセ電）との突合\n\n' % (prev_ym[:4], prev_ym[4:]))
    w('**先月は算定していたのに今月ゼロになった項目**を検出する。'
      '施設基準の失効・レセコン設定の変化・算定漏れのいずれかを疑う。\n\n')
    w('対象は基本診療料・医学管理・在宅・その他（コード 111/112/113/114/180 始まり）に絞っている。'
      '検査・画像・処置・医薬品は患者構成で自然に増減するため対象外。\n\n')

    if lost:
        w('### ⚠ 今月ゼロになった項目（先月3件以上）\n\n')
        w('| レセ電コード | 名称 | 先月の件数 |\n|---|---|---:|\n')
        for c, n in sorted(lost, key=lambda x: -x[1]):
            w('| %s | %s | %d |\n' % (c, names.get(c, '（名称不明・コードで確認）'), n))
        w('\n')
    else:
        w('今月ゼロになった項目はありません。\n\n')

    if gained:
        w('### 今月から出てきた項目（3件以上）\n\n')
        w('| レセ電コード | 名称 | 今月の件数 |\n|---|---|---:|\n')
        for c, n in sorted(gained, key=lambda x: -x[1])[:20]:
            w('| %s | %s | %d |\n' % (c, names.get(c, ''), n))
        w('\n')

    w('※ 先月はレセ電（請求確定後）、今月はEF（請求前の可能性あり）で、'
      '出力タイミングが違う点に注意。**請求締切（翌月10日）より前に確認すること。**\n\n')
    return out.getvalue(), [
        '先月算定していた「%s」が今月ゼロ（先月%d件）' % (names.get(c, c), n)
        for c, n in sorted(lost, key=lambda x: -x[1])[:5]
    ]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('ym', help='診療年月 YYYYMM')
    ap.add_argument('--receipt-dir', default=None)
    ap.add_argument('--password', default=os.environ.get('EF_ZIP_PASSWORD'))
    ap.add_argument('--compare', default=None,
                    help='突合する前月 YYYYMM（省略時は自動で前月）。none で無効化')
    ap.add_argument('--out', default=None)
    a = ap.parse_args()

    base = a.receipt_dir or os.environ.get('RECEIPT_DIR') \
        or os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
    efk = os.path.join(base, 'receipt_' + a.ym, 'efk')
    if not os.path.isdir(efk):
        raise SystemExit('見つかりません: ' + efk)

    raw = load_ef(efk, a.password)
    if not raw:
        raise SystemExit('Eファイルを読めませんでした（パスワード違い、または未配置）。')
    E = rows(raw)

    md, findings = build(a.ym, E)

    # 前月との突合
    prev_ym = a.compare
    if prev_ym is None:
        y, m = int(a.ym[:4]), int(a.ym[4:])
        m -= 1
        if m == 0:
            y, m = y - 1, 12
        prev_ym = '%04d%02d' % (y, m)
    if prev_ym.lower() != 'none':
        prev_dir = os.path.join(base, 'receipt_' + prev_ym)
        if os.path.isdir(prev_dir):
            r = compare_with_prev(E, prev_dir, prev_ym, base)
            if r:
                block, more = r
                md += block
                findings = more + findings
        else:
            md += '## 6. 前月との突合\n\n前月（%s）のデータが無いため実施していない。\n\n' % prev_ym

    md += '---\n\n## 院長に確認してほしいこと\n\n'
    if findings:
        for i, f in enumerate(findings, 1):
            md += '%d. %s\n' % (i, f)
    else:
        md += '今月は機械的に検出できる差分はありません。\n'
    md += '\n'

    if a.out:
        with io.open(a.out, 'w', encoding='utf-8') as f:
            f.write(md)
        print('書き出しました: ' + a.out)
    else:
        sys.stdout.write(md)


if __name__ == '__main__':
    main()
