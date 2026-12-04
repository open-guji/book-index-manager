#!/usr/bin/env python3
"""书格「收藏来源」原馆链接 → 库内已挂同一原馆记录的 Work（ID 直连，不看题名）。
用法: shuge_direct.py <part-001.json> <allurls.tsv(path\turl, rg 导出)> <out.tsv>
allurls: cd book-index && rg -o -H --no-line-number '"url": "https?://[^"]+"' Work Book | sed 's/:"url": "/\t/; s/"$//'
"""
import sys, re, json, os, collections
from urllib.parse import urlparse, parse_qs, unquote
def key(u):
    p = urlparse(u); h = p.netloc.lower().removeprefix('www.'); q = parse_qs(p.query); path = unquote(p.path)
    if h == 'guji.nlc.cn' and 'id' in q: return 'gujinlc:' + q['id'][0]
    if h == 'read.nlc.cn' and 'fid' in q: return 'nlcfid:' + q['fid'][0]
    if h == 'loc.gov':
        m = re.match(r'/item/(\d+)', path); 
        if m: return 'loc:' + m.group(1)
    if h == 'rmda.kulib.kyoto-u.ac.jp':
        m = re.match(r'/item/(rb\d+)', path)
        if m: return 'kyoto:' + m.group(1)
    if h == 'wul.waseda.ac.jp':
        m = re.search(r'/html/[^/]+/([^/]+)/', path)
        if m: return 'waseda:' + m.group(1)
    if h == 'digitalarchive.npm.gov.tw':
        m = re.search(r'/Detail/(\d+)', path)
        if m: return 'npmda:' + m.group(1)
    if h == 'kyudb.snu.ac.kr' and 'book_cd' in q: return 'kyu:' + q['book_cd'][0]
    if h == 'catalogue.bnf.fr':
        m = re.search(r'ark:/12148/(cb\w+)', path)
        if m: return 'bnf:' + m.group(1)
    if h == 'dl.ndl.go.jp':
        m = re.search(r'/pid/(\d+)', path)
        if m: return 'ndl:' + m.group(1)
    if h == 'digital.archives.go.jp':
        m = re.search(r'/(?:item|file)/(\d+)', path)
        if m: return 'naikaku:' + m.group(1)
    if h in ('id.lib.harvard.edu', 'nrs.harvard.edu'):
        m = re.search(r'/(?:alma|aleph)/(\d+)', path)
        if m: return 'harvard:' + m.group(1)
    if h == 'kanji.zinbun.kyoto-u.ac.jp': return 'zinbun:' + (p.path + '?' + p.query)
    return 'url:' + h + path.rstrip('/') + (('?' + p.query) if p.query and len(p.query) < 80 else '')
recs = json.load(open(sys.argv[1], encoding='utf8'))
idx = collections.defaultdict(set)
for line in open(sys.argv[2], encoding='utf8'):
    f, u = line.rstrip('\n').split('\t', 1)
    idx[key(u)].add(f)
with open(sys.argv[3], 'w', encoding='utf8') as out:
    out.write('slug\ttitle\tkey\tfiles\tfile_titles\n')
    for r in recs:
        for u in r['extra']['origin_urls']:
            k = key(u)
            if k in idx:
                fs = sorted(idx[k]); wt = ['', '']
                tt = []
                for f in fs:
                    t = os.path.basename(f).split('-', 1)[-1][:-5] if '-' in os.path.basename(f) else ''
                    tt.append(t)
                out.write(f"{r['source_record_id']}\t{r['bookName']}\t{k}\t{'|'.join(fs)}\t{'|'.join(tt)}\n")
