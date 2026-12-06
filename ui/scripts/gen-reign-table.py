#!/usr/bin/env python3
"""从 book-index 生成 ui/src/core/reign-table.ts（年号→公元年换算用的内置年号表）。

    python3 scripts/gen-reign-table.py <book-index 仓根>

只收 subtype=reign、有整数 dates.start 的条；每行一条，制表符分列：
id  名  别名(,分隔，不含全稱)  起  讫(空=未止)  朝代名  朝代名串(/分隔：本朝代名、异名、上级朝代名)  帝王
年号库变动后重跑并提交产物；tests/unit/reign-year.test.ts 会核对条数不为零与抽样。
"""
import json, os, sys

root = sys.argv[1]
reigns, dyn = [], {}
for d, _, fs in os.walk(os.path.join(root, 'Entity')):
    for f in fs:
        if not f.endswith('.json'):
            continue
        try:
            j = json.load(open(os.path.join(d, f), encoding='utf-8'))
        except Exception:
            continue
        st = j.get('subtype')
        if st == 'reign':
            reigns.append(j)
        elif st == 'dynasty':
            dyn[j['id']] = j


def dyn_names(did):
    out, seen = [], set()
    while did and did in dyn and did not in seen:
        seen.add(did)
        x = dyn[did]
        out.append(x['primary_name'])
        out += [a['name'] for a in x.get('alt_names', []) if a.get('type') != '全稱']
        did = x.get('parent_id')
    return list(dict.fromkeys(out))


rows = []
for r in reigns:
    dt = r.get('dates') or {}
    if not isinstance(dt.get('start'), int):
        continue
    names = dyn_names(r.get('dynasty_id'))
    alts = [a['name'] for a in r.get('alt_names', []) if a.get('type') != '全稱' and a['name'] != r['primary_name']]
    rows.append((dt['start'], r['id'], '\t'.join([
        r['id'], r['primary_name'], ','.join(alts), str(dt['start']),
        str(dt['end']) if isinstance(dt.get('end'), int) else '',
        names[0] if names else '', '/'.join(names), (r.get('ruler') or {}).get('name', '')])))
rows.sort()
body = '\n'.join(x[2] for x in rows)
assert '`' not in body and '\\' not in body and '${' not in body
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'core', 'reign-table.ts')
with open(out, 'w', encoding='utf-8') as f:
    f.write('// 由 scripts/gen-reign-table.py 生成，勿手改。来源：book-index Entity subtype=reign。\n')
    f.write('export const REIGN_TABLE_COUNT = %d;\n' % len(rows))
    f.write('export const REIGN_TABLE_RAW = `' + body + '`;\n')
print(len(rows), 'reigns ->', out)
