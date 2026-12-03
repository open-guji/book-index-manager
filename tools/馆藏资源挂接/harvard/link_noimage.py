"""引擎确定档、已对上 Work 但哈佛记录无整书影像、尚未挂的 → 书目页（catalog）挂接计划（Work 层，K2：不为挂资源新建 Book）。
    python3 link_noimage.py <matches.tsv> <out.jsonl>
"""
import sys, os, csv, json, collections
MATCHES, OUT = [os.path.abspath(x) for x in sys.argv[1:3]]
ME = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'match_engine')
sys.path.insert(0, ME); os.chdir(ME)
import importlib, roots
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
recs = {r['group_key'][2:]: r for r in importlib.import_module('adapters.harvard').load(roots.library_data())}
units = collections.OrderedDict()
for r in csv.DictReader(open(MATCHES), delimiter='\t'):
    units.setdefault(r['group_key'], []).append(r)
n = 0
with open(OUT, 'w', encoding='utf-8') as f:
    for g, rs in units.items():
        r = rs[0]
        if r['tier'] != '确定' or not r['work_id'] or r['excluded'] or any(x['already_linked'] == '1' for x in rs) or any(x['has_image'] == '1' for x in rs):
            continue
        unit = g[2:]
        rec = recs[unit]
        ex = rec['extra']
        ed = (rec.get('version_raw') or '').strip()
        grp = 'harvard-' + unit
        item = dict(id='harvard', group=grp, group_role='origin', name='哈佛大學圖書館 哈佛燕京圖書館', short_name='哈佛', url=rec['url'], types=['catalog'],
                    details='哈佛燕京圖書館書目著錄（HOLLIS），無線上影像', metadata=dict(harvard_record=unit, call_no=ex.get('call_no') or '', edition=ed))
        f.write(json.dumps(dict(work_id=r['work_id'], source='harvard', record_id=unit, resource=item,
                                resource_group={grp: {'label': '哈佛燕京藏本（書目）' + ('：' + ed if ed else '')}}), ensure_ascii=False) + '\n')
        n += 1
print(n)
