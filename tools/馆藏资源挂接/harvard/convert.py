"""哈佛燕京 LibraryCloud 原始 jsonl.gz → 适配器读的 `哈佛燕京中文在线.json`（2026-12-02 重生成，取代本机 AI/_l5 里未入库的旧脚本）。
    python3 convert.py <book_index_json>/library_data   # 读 哈佛燕京LibraryCloud/harvard_yenching_chi_le1911.jsonl.gz，写 library_data/哈佛燕京中文在线.json
一条 HOLLIS 记录＝一个藏本（unit）。题名取含汉字的段（「拼音 … | 汉字题名」取竖线后）；责任者取含汉字的名（逗号后生卒年丢弃）。
url：有整书影像入口取 nrs.harvard.edu/urn-3（其次 hdl／ids），否则取 HOLLIS 书目页（无影像也挂书目链接，用户 2026-12-02 定）。"""
import gzip, json, os, re, sys

CJK = re.compile(r'[㐀-鿿\U00020000-\U0002ffff]')
root = os.path.abspath(sys.argv[1])
src = os.path.join(root, '哈佛燕京LibraryCloud', 'harvard_yenching_chi_le1911.jsonl.gz')
out = []
for line in gzip.open(src, 'rt', encoding='utf-8'):
    r = json.loads(line)
    t = r['title'] or ''
    segs = [s.strip() for s in re.split(r'\s\|\s', t)]
    cands = [s for s in segs[1:] if CJK.search(s)] or [s for s in segs if CJK.search(s)]
    if not cands:
        continue
    title = cands[0]
    names = []
    for n in sorted(r.get('names') or [], key=lambda n: (not n.get('primary'), n.get('role') not in ('creator', 'author'))):
        nm = re.sub(r'[,，]\s*[\d?\-]+.*$', '', n['name'].strip()).strip(' .')
        if CJK.search(nm) and nm not in names and not re.match(r'^[A-Za-z]', nm):
            names.append(nm)
    ou = r.get('online_urls') or []
    whole = [u['url'] for u in ou if u.get('access') == 'raw object' and 'entire work' in (u.get('note') or '') and 'urn-3' in u['url']]
    nrs = [u['url'] for u in ou if u.get('access') == 'raw object' and 'urn-3' in u['url']]
    other = [u['url'] for u in ou if u.get('access') == 'raw object' and re.search(r'hdl\.handle\.net|ids\.lib\.harvard|iiif', u['url'])]
    img = (whole or nrs or other or [''])[0]
    rid = re.sub(r'_FHCL.*$', '', r['hollis_id'])
    pub = (r.get('publication') or [{}])[0]
    edition = ' '.join(x for x in [(pub.get('place') or [''])[0].strip(), str(r.get('year_min') or '')] if x)
    shelf = next((l['shelf'] for l in r.get('locations') or [] if 'Yenching' in (l.get('repo') or '') and l.get('shelf')), '')
    out.append(dict(bookName=title, author='・'.join(names[:3]), version=edition, edition=edition, url=img or r['hollis_url'],
                    image_url=img, holding_id=shelf, unit=rid, source_id='harvard', source_record_id=rid,
                    hollis_url=r['hollis_url'], year_min=r.get('year_min')))
json.dump(out, open(os.path.join(root, '哈佛燕京中文在线.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(len(out), sum(1 for o in out if o['image_url']))
