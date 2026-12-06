"""哈佛「无」档 → 新 Work＋每个藏本一个 Book（挂哈佛资源）；LINK 档 → 并入已有 Work 的挂接计划。只写新文件，只生成计划。
    python3 build_new.py <screen.tsv> <book-index> <revised_at> <out_dir> [--verdicts verdicts.tsv --cands review_cands.json --buildv build.txt] [--write]
screen.tsv 的 cat：BUILD 建；LINK 挂已有 Work（写 link_plan.jsonl，交 write_plan_apply_r3.py）；REVIEW 看 verdicts（idx→S<n>＝挂第 n 个近题 Work／N＝新建／?＝留）。
"""
import sys, os, csv, json, re, collections
args = [a for a in sys.argv[1:] if not a.startswith('--')]
args = [a for a in args if a not in ([sys.argv[sys.argv.index('--verdicts') + 1]] if '--verdicts' in sys.argv else []) + ([sys.argv[sys.argv.index('--cands') + 1]] if '--cands' in sys.argv else []) + ([sys.argv[sys.argv.index('--buildv') + 1]] if '--buildv' in sys.argv else []) + ([sys.argv[sys.argv.index('--exclude') + 1]] if '--exclude' in sys.argv else [])]
SCREEN, BI, DAY, OUTD = os.path.abspath(args[0]), os.path.abspath(args[1]), args[2], os.path.abspath(args[3])
WRITE = '--write' in sys.argv
VERD = {}
BUILDV = {}
if '--buildv' in sys.argv:
    for l in open(sys.argv[sys.argv.index('--buildv') + 1], encoding='utf-8'):
        p = l.split()
        if len(p) >= 2:
            BUILDV[p[0]] = p[1]
EXCL = set(open(sys.argv[sys.argv.index('--exclude') + 1]).read().split()) if '--exclude' in sys.argv else set()
CANDS = json.load(open(sys.argv[sys.argv.index('--cands') + 1])) if '--cands' in sys.argv else {}
if '--verdicts' in sys.argv:
    for l in open(sys.argv[sys.argv.index('--verdicts') + 1], encoding='utf-8'):
        p = l.split()
        if len(p) >= 2:
            VERD[p[0]] = p[1]
ME = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'match_engine')
sys.path.insert(0, ME); os.chdir(ME)
import importlib, writeplan, roots
from titleparse import split_title
recs = {r['group_key'][2:]: r for r in importlib.import_module('adapters.harvard').load(roots.library_data())}
os.makedirs(OUTD, exist_ok=True)
sys.path.insert(0, os.path.join(BI, '.claude/qa'))
os.chdir(BI)
import mintid

DYNP = {'唐': 'sui-tang', '五代': 'five-dynasties', '北宋': 'song', '南宋': 'song', '元': 'liao-jin-yuan', '明': 'ming', '清': 'qing'}


def dyn_of(y):
    if not y:
        return None
    y = int(y)
    for lo, hi, d in ((618, 906, '唐'), (907, 959, '五代'), (960, 1126, '北宋'), (1127, 1278, '南宋'), (1279, 1367, '元'), (1368, 1643, '明'), (1644, 1911, '清')):
        if lo <= y <= hi:
            return d
    return None


def edition_of(rec):
    v = (rec.get('version_raw') or '').strip()
    v = re.sub(r'^No place, unknown, or undetermined\s*', '', v)
    return v


def item_of(rec):
    made = writeplan.make_item('harvard', rec)
    if made:
        return made
    ex = rec['extra']
    rid = ex.get('unit_record') or rec['source_record_id']
    grp = 'harvard-' + rid
    ed = edition_of(rec)
    item = dict(id='harvard', group=grp, group_role='origin', name='哈佛大學圖書館 哈佛燕京圖書館', short_name='哈佛', url=rec['extra'].get('unit_url') or rec['url'],
                types=['catalog'], details='哈佛燕京圖書館書目著錄（HOLLIS），無線上影像',
                metadata=dict(harvard_record=rid, call_no=ex.get('call_no') or '', edition=ed))
    return item, grp, '哈佛燕京藏本（書目）' + ('：' + ed if ed else '')


rows = list(csv.DictReader(open(SCREEN, encoding='utf-8'), delimiter='\t'))
build, link, held = [], [], []
for i, r in enumerate(rows):
    v = VERD.get(r['unit'])
    if r['unit'] in EXCL and r['cat'] in ('BUILD', 'REVIEW'):
        held.append(r)
        continue
    if r['cat'] == 'BUILD' and BUILDV:       # 新建候选须另一轮两人 grep 查重一致 OK 才建；一致指向同一 Work 的挂已有；其余留存
        bv = BUILDV.get(r['unit'])
        if bv == 'OK':
            build.append(r)
        elif bv and bv.startswith('D'):
            link.append((r, bv[1:]))
        else:
            held.append(r)
    elif r['cat'] == 'BUILD' or (r['cat'] == 'REVIEW' and v == 'N'):
        build.append(r)
    elif r['cat'] == 'LINK':
        link.append((r, r['link_to']))
    elif r['cat'] == 'REVIEW' and v and v.startswith('S'):
        cands = CANDS[r['unit']]      # 审核员看的是当时的近题序，以快照为准（screen 重跑后 near 序可能变）
        link.append((r, cands[int(v[1:]) - 1]))
    elif r['cat'] == 'REVIEW':
        held.append(r)
# ---- 挂已有 Work
fi, fc = open(f'{OUTD}/link_plan_image.jsonl', 'w', encoding='utf-8'), open(f'{OUTD}/link_plan_catalog.jsonl', 'w', encoding='utf-8')
for r, wid in link:
    rec = recs[r['unit']]
    item, grp, label = item_of(rec)
    (fc if item['types'] == ['catalog'] else fi).write(json.dumps(dict(work_id=wid, source='harvard', record_id=r['unit'], resource=item, resource_group={grp: {'label': label}}), ensure_ascii=False) + '\n')
fi.close(); fc.close()
# ---- 新建
VARS = {c: g[0] for g in ['竒奇', '稿藁稾槀', '考攷', '閒間', '窗牕窻', '慎愼', '仿彷', '摘擿', '瑣璅', '概槩', '岩巖', '峰峯', '岡崗', '研硏', '彝彜', '真眞', '仙僊', '志誌', '鈔抄', '錄録', '冦寇', '盦庵', '廸迪', '邨村'] for c in g}


def clean_title(t):
    t = re.sub(r'[〇零一二三四五六七八九十百\d]+\s*[回巷]$', '', t).strip()
    t = re.sub(r'\s*\d+$', '', t).strip()
    return t


def clean_author(a):
    a = re.sub(r'\s*[?\d-].*$', '', a).strip()
    return a if re.fullmatch(r'[㐀-鿿]{2,5}', a) else ''


groups = collections.OrderedDict()
for r in build:
    r['title'] = clean_title(r['title']); r['authors'] = clean_author(r['authors'])
    k = (''.join(VARS.get(c, c) for c in r['title']), r['authors'])
    groups.setdefault(k, []).append(r)
wids = mintid.mint('Work', 'resHarvard', len(groups))
bids = mintid.mint('Book', 'resHarvard', len(build))
bi = iter(bids)
files = []
wi_iter = iter(wids)
for (title, au), rs in groups.items():
    wid = next(wi_iter)
    r0 = rs[0]; title = r0['title']; au = r0['authors']
    w = collections.OrderedDict(schema_version=1, id=wid, type='work', title=r0['title'])
    dyn = None
    if au:
        a = {'name': au, 'role': '撰'}
        dyn = dyn_of(r0['ayear'])
        # 生卒跨明清（出生 ≤1643 且卒 ≥1644）不定朝代
        m = re.search(r'(\d{3,4})\s*-\s*(\d{3,4})', r0['all_authors'])
        if m and (int(m.group(1)) <= 1643 < int(m.group(2)) or int(m.group(2)) > 1911):
            dyn = None
        if not m and r0['ayear'] and int(r0['ayear']) > 1850:
            dyn = None
        if dyn:
            a['dynasty'] = dyn
        w['authors'] = [a]
        if dyn:
            w['dynasty'] = dyn; w['dynasty_basis'] = 'author_propagation'
            w['period'] = DYNP[dyn]; w['period_basis'] = '據 authors[0].dynasty「%s」（哈佛著錄責任者生卒／活躍年）' % dyn
    t0, js, _ = split_title(r0['title_raw'])
    mj = re.match(r'^([〇零一二三四五六七八九十百千\d]+)\s*[卷巻]', (js or '').strip())
    if mj and mj.group(1).isdigit():
        w['juan_count'] = {'number': int(mj.group(1))}
    if js and js.strip():
        w['measure_info'] = js.strip()
    extra = '；哈佛著錄另有責任者「%s」未入 authors' % r0['pubs'] if r0['pubs'] else ''
    if r0['all_authors'] and len(r0['all_authors'].split('・')) > 1 and not r0['pubs']:
        extra += '；哈佛著錄責任者原串「%s」，僅首位入 authors' % r0['all_authors']
    w['ai_note'] = ('%s 資源 哈佛燕京（L5）缺 Work 建條：據哈佛燕京圖書館 LibraryCloud 著錄新建，題名「%s」（著錄原題「%s」），責任者「%s」%s；'
                    '責任者角色統一記「撰」，朝代僅在著錄有生卒／活躍年且不跨明清時據之標定。'
                    '對現庫同題、同作者近題兩輪查無同書後立條（見 book-index-manager tools/馆藏资源挂接/harvard/screen.py）。'
                    '依據見 book-index-manager docs/馆藏资源挂接/报告/哈佛燕京缺Work建條與挂接-20261202.md') % (
        DAY, title, r0['title_raw'].strip(), r0['all_authors'].strip() or '無', extra)
    w['revision'] = '1.0.0'; w['revised_at'] = DAY
    name = re.sub(r'[\\/:*?"<>|\s]', '', title)[:40]
    files.append((mintid.path_for(wid, name, 'Work'), w))
    seen = set()
    for r in rs:
        rec = recs[r['unit']]
        item, grp, label = item_of(rec)
        if grp in seen:
            continue
        seen.add(grp)
        bid = next(bi)
        ed = edition_of(rec)
        b = collections.OrderedDict(schema_version=1, id=bid, type='book', title=r['title_full'] or title, work_id=wid)
        if ed:
            b['edition'] = re.sub(r'\s{2,}', ' ', ed)
        b['resources'] = [item]; b['resource_groups'] = {grp: {'label': label}}
        b['ai_note'] = '%s 資源 哈佛燕京缺 Work 建條：哈佛著錄題名「%s」、出版項「%s」；隨新建 Work %s 立條。' % (DAY, r['title_raw'].strip(), ed, wid)
        b['revision'] = '1.0.0'; b['revised_at'] = DAY
        files.append((mintid.path_for(bid, name, 'Book'), b))
with open(f'{OUTD}/new-works.jsonl', 'w', encoding='utf-8') as f:
    for fp, d in files:
        f.write(json.dumps(dict(path=fp, rec=d), ensure_ascii=False) + '\n')
with open(f'{OUTD}/held.tsv', 'w', encoding='utf-8') as f:
    f.write('unit\ttitle\tauthors\tyear\tnear\n')
    for r in held:
        f.write('\t'.join([r['unit'], r['title'], r['authors'], r['year'], r['near']]) + '\n')
if WRITE:
    for fp, d in files:
        assert not os.path.exists(fp), fp
        os.makedirs(os.path.dirname(fp), exist_ok=True)
        open(fp, 'w', encoding='utf-8').write(json.dumps(d, ensure_ascii=False, indent=2) + '\n')
nbooks = sum(1 for _, d in files if d['type'] == 'book')
print('works', len(groups), 'books', nbooks, 'link', len(link), 'held', len(held), '(written)' if WRITE else '(dry)')
