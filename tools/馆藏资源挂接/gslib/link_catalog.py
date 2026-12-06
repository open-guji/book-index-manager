"""甘肃省图古籍普查著录：引擎确定档、已对上 Work、未排除、未挂的 → 书目页（catalog）挂接计划（Work 层，K2：不为挂资源新建 Book）。
    python3 link_catalog.py <matches.tsv> <out.jsonl>
同 Work 多条普查记录（多个复本）都挂，每 Work 最多 3 条（write_plan_apply_r3 的 CAP 也会截）。
"""
import sys, os, csv, json, collections
MATCHES, OUT = [os.path.abspath(x) for x in sys.argv[1:3]]
ME = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'match_engine')
sys.path.insert(0, ME); os.chdir(ME)
import importlib, roots
recs = {r['source_record_id']: r for r in importlib.import_module('adapters.gslib').load(roots.library_data())}
per = collections.Counter(); n = 0
with open(OUT, 'w', encoding='utf-8') as f:
    for r in csv.DictReader(open(MATCHES), delimiter='\t'):
        if r['tier'] != '确定' or not r['work_id'] or r['excluded'] or r['already_linked'] == '1':
            continue
        if per[r['work_id']] >= 3:
            continue
        per[r['work_id']] += 1
        rid = r['source_record_id']; rec = recs[rid]; ex = rec['extra']
        ed = (rec.get('version_raw') or '').strip()
        grp = 'gslib-' + rid
        md = dict(gslib_record=rid, edition=ed)
        if ex.get('holding_id'): md['call_number'] = ex['holding_id']
        if ex.get('census_no'): md['census_no'] = ex['census_no']
        item = dict(id='gslib', group=grp, group_role='origin', name='甘肅省圖書館古籍普查著錄', short_name='甘肅古籍', url=rec['url'], types=['catalog'],
                    details='甘肅省圖書館古籍普查書目著錄，無線上影像', metadata=md)
        f.write(json.dumps(dict(work_id=r['work_id'], source='gslib', record_id=rid, resource=item,
                                resource_group={grp: {'label': '甘肅省圖書館藏本（書目）' + ('：' + ed if ed else '')}}), ensure_ascii=False) + '\n')
        n += 1
print(n, 'works', len(per))
