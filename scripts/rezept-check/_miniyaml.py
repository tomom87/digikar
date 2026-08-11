#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
PyYAML が入っていない環境のための、最小限の YAML 読み込み。

check_rules.yaml で実際に使っている書き方だけを解釈する:
  * マッピング（key: value）とネスト
  * リスト（- item / - key: value のブロック）
  * インラインのリスト ["a", "b"] とマップ {min: 5, ten: 93}
  * ブロックスカラー（key: | の複数行）
  * # コメント、引用符つきスカラー、true/false/整数
タブは使わない前提（YAMLの仕様でもインデントにタブは使えない）。

PyYAML があるならそちらを使う。load() が自動で切り替える。
"""

import io
import re


def load(path):
    try:
        import yaml  # PyYAML があればそれが正
        with io.open(path, encoding='utf-8') as f:
            return yaml.safe_load(f)
    except ImportError:
        pass
    with io.open(path, encoding='utf-8') as f:
        return loads(f.read())


# --------------------------------------------------------------- スカラー

_INT = re.compile(r'^-?\d+$')
_FLOAT = re.compile(r'^-?\d+\.\d+$')


def _scalar(s):
    s = s.strip()
    if s == '' or s == '~' or s.lower() == 'null':
        return None
    if len(s) >= 2 and s[0] == s[-1] and s[0] in '"\'':
        return s[1:-1]
    low = s.lower()
    if low == 'true':
        return True
    if low == 'false':
        return False
    if _INT.match(s):
        return int(s)
    if _FLOAT.match(s):
        return float(s)
    return s


def _split_top(s):
    """カンマ区切りを、括弧と引用符の中を無視して分割する。"""
    out, buf, depth, q = [], [], 0, None
    for ch in s:
        if q:
            buf.append(ch)
            if ch == q:
                q = None
            continue
        if ch in '"\'':
            q = ch
            buf.append(ch)
        elif ch in '[{':
            depth += 1
            buf.append(ch)
        elif ch in ']}':
            depth -= 1
            buf.append(ch)
        elif ch == ',' and depth == 0:
            out.append(''.join(buf))
            buf = []
        else:
            buf.append(ch)
    if ''.join(buf).strip():
        out.append(''.join(buf))
    return out


def _inline(s):
    s = s.strip()
    if s.startswith('[') and s.endswith(']'):
        return [_inline(x) for x in _split_top(s[1:-1])]
    if s.startswith('{') and s.endswith('}'):
        d = {}
        for part in _split_top(s[1:-1]):
            if ':' in part:
                k, v = part.split(':', 1)
                d[_scalar(k)] = _inline(v)
        return d
    return _scalar(s)


def _strip_comment(line):
    """行末コメントを落とす。引用符の中の # は残す。"""
    q = None
    for i, ch in enumerate(line):
        if q:
            if ch == q:
                q = None
        elif ch in '"\'':
            q = ch
        elif ch == '#' and (i == 0 or line[i - 1] in ' \t'):
            return line[:i]
    return line


# --------------------------------------------------------------- 本体

def _unbalanced(s):
    depth, q = 0, None
    for ch in s:
        if q:
            if ch == q:
                q = None
        elif ch in '"\'':
            q = ch
        elif ch in '[{':
            depth += 1
        elif ch in ']}':
            depth -= 1
    return depth > 0


def loads(text):
    src = []
    for raw in text.replace('\t', '    ').splitlines():
        if not raw.strip() or raw.lstrip().startswith('#'):
            src.append(None)            # 空行・全行コメントは位置だけ保持
            continue
        body = _strip_comment(raw).rstrip()
        if not body.strip():
            src.append(None)
            continue
        src.append((len(body) - len(body.lstrip()), body.strip(), raw))

    # 折り返した [ ... ] / { ... } を1行にまとめる
    lines, i = [], 0
    while i < len(src):
        cur = src[i]
        i += 1
        if cur is None:
            lines.append(None)
            continue
        ind, body, raw = cur
        head = body.split(':', 1)[1].lstrip() if ':' in body else body.lstrip('- ')
        if head[:1] in ('[', '{') and _unbalanced(body):
            eaten = 0
            while i < len(src) and _unbalanced(body):
                if src[i] is not None:
                    body += ' ' + src[i][1]
                i += 1
                eaten += 1
            lines.append((ind, body, raw))
            lines.extend([None] * eaten)   # 行数を保って位置をずらさない
            continue
        lines.append(cur)

    obj, _ = _block(lines, 0, 0)
    return obj


def _next(lines, i):
    while i < len(lines) and lines[i] is None:
        i += 1
    return i


def _block(lines, i, indent):
    i = _next(lines, i)
    if i >= len(lines):
        return None, i
    if lines[i][1].startswith('- '):
        return _seq(lines, i, lines[i][0])
    return _map(lines, i, lines[i][0])


def _map(lines, i, indent):
    d = {}
    while True:
        i = _next(lines, i)
        if i >= len(lines):
            break
        ind, body, _raw = lines[i]
        if ind < indent or body.startswith('- '):
            break
        if ind > indent:                       # 想定外の深さは読み飛ばす
            i += 1
            continue
        if ':' not in body:
            i += 1
            continue
        key, rest = body.split(':', 1)
        key = _scalar(key)
        rest = rest.strip()
        i += 1
        if rest in ('|', '|-', '>', '>-'):
            i, text = _blockscalar(lines, i, indent)
            d[key] = text
        elif rest == '':
            j = _next(lines, i)
            if j < len(lines) and lines[j][0] > indent:
                d[key], i = _block(lines, j, lines[j][0])
            else:
                d[key] = None
        else:
            d[key] = _inline(rest)
    return d, i


def _seq(lines, i, indent):
    out = []
    while True:
        i = _next(lines, i)
        if i >= len(lines):
            break
        ind, body, _raw = lines[i]
        if ind != indent or not body.startswith('- '):
            break
        item = body[2:].strip()
        i += 1
        if ':' in item and not item.startswith(('[', '{', '"', "'")):
            # - key: value 形式。同じ要素の続きは 2 文字ぶん深い位置に来る。
            sub_lines = [(ind + 2, item, item)]
            while True:
                j = _next(lines, i)
                if j >= len(lines) or lines[j][0] <= indent:
                    break
                sub_lines.append(lines[j])
                i = j + 1
            m, _ = _map(sub_lines, 0, ind + 2)
            out.append(m)
        else:
            out.append(_inline(item))
    return out, i


def _blockscalar(lines, i, indent):
    """key: | のあとの、より深いインデントの行をそのまま集める。"""
    buf = []
    base = None
    while i < len(lines):
        if lines[i] is None:
            buf.append('')
            i += 1
            continue
        ind, _body, raw = lines[i]
        if ind <= indent:
            break
        if base is None:
            base = ind
        buf.append(raw.rstrip()[base:])
        i += 1
    while buf and not buf[-1].strip():
        buf.pop()
    return i, '\n'.join(buf) + ('\n' if buf else '')
