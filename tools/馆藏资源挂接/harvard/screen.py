"""哈佛「无」档（对不上 Work）筛分：BUILD（可建）／REVIEW（同作者近题，待人审）／SKIP-<类>（本轮不建）。
    python3 screen.py <matches.tsv> <book-index> <out.tsv>   # 需 cwd 无关；内部切到 match_engine
"""
import sys, os, csv, re, json, collections, difflib, unicodedata
MATCHES, BI, OUT = [os.path.abspath(x) for x in sys.argv[1:4]]
ME = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'match_engine')
sys.path.insert(0, ME); os.chdir(ME)
import workindex
from normalize import norm_title, norm_author
from titleparse import split_title

ALLOW = bool(os.environ.get('HV_ALLOW_FOREIGN_MISSION'))  # 12-06 用户定：日朝越刊本、传教士出版物放开收录
CJK = re.compile(r'[㐀-鿿]')
wi = workindex.build_from_root(BI, jp=False, with_entities=True)
print('works', len(wi.works), file=sys.stderr)

PUB = re.compile(r'(堂|齋|斋|書局|书局|書館|書坊|書社|公司|會|局|館|社|寺|庵|閣|樓|軒|山房|書屋|刻書處|印書|學校|學堂|氏|氏族|廣東公理會|老會|傳道)$')
STONE = re.compile(r'碑|帖|拓本?|墓[誌志]|銘|石經|石刻|刻石|造像|摩崖|題名記')
MISSION = re.compile(r'耶穌|耶稣|基督|福音|聖經|聖書|真道|救世|天道|禮拜|讚美|聖教|聖詩|上帝|神天|救主|使徒|新約|舊約|教會|傳道|宣教|醫館|每月紀傳|察世俗')
FOREIGN_PLACE = re.compile(r'^(Japan|Korea|Vietnam|Annam|Viet)')
MISSION_PLACE = re.compile(r'(Singapore|Malacca|Batavia|Hong Kong|Macao|Canton|Shanghai|Penang|Bangkok|Ningpo|Fuzhou|Amoy)', re.I)
ARCHIVE = re.compile(r'執照|合同|議單|契約|地契|賬冊|帳冊|報銷冊|奏摺|票據|文書|滿文|蒙文|月食圖|年間|公牘|諭旨|劄付|稟|呈文|關書|分單|田契|房契|借據|^光緒|^光緖|^宣統|^同治|^咸豐|^道光|^嘉慶|^乾隆')
PREFX = re.compile(r'^(繪圖|繡像|增像|新刻|重刻|新鐫|新編|新增|重訂|新刊|重校|校正|增補|精刻|重刊|重修|新鍥|新鎸|全像|增訂|批評|評注|足本)+')
MISSION2 = re.compile(r'神詩|榕腔|平話|土白|頌主|兩友|真理|靈魂|勸世良言|悔改|救靈|聖靈|聖誡|十條誡|以賽亞|以西結|撒母耳|列王紀|歷代志|利未|民數記|約拿|約伯|路得|彼得|歌林多|創世|詩篇|箴言|教會|敎會|宗徒|宗主|主神|救主|祀先辨謬|辨鬼神|辨孝|異端|聖山|聖公會|入道初學|倪維思|秀耀春|秀華陽|竇樂安|救人良方|救災|棄假歸眞|獻兒歸主|格致書院|英華書院|西洋中華通書|英粵|初學問答|勸善良言|正邪比較|正教|宣道|信約|至美之德|論例|異蹟|廟祝問答|術數辨謬|幼學淺解|拜日學課|頌|讚神')
SERIAL = re.compile(r'新報|畫報|日報|雜誌|學報|月月小說|小說林|俗話報|報$|申報|華美報|通書$|同年|試錄|題名錄|校士錄|明經通譜|同官鑑|闈墨|闈藝|試牘|課藝|優貢|拔貢|恩科|鄉試|會試|科舉')
ARCH2 = re.compile(r'冊$|册$|檔|簿$|底稿|信札|原稿|招冊|卷宗|工尺譜|輿圖|全圖|地圖|詳圖|圖說$|條約|章程|則例|衙門')
JPNAME = re.compile(r'^(岡本|神田|武田|太田|前田|館森|葛西|田中|高山|淡山|安井|山本|西師意|羅尼)')
COLL2 = re.compile(r'[二兩三四五六七八九十]種|合題|合集|叢|从書|從書|合刻|秘籍|彙刊|彙編|家集|合稿|全書$|集成|傳芳集|五朝小說')
GENERIC = {'序', '跋', '詩集', '文集', '詩話', '賦', '雜著', '稿', '詩草', '詩鈔', '遺稿', '日記', '尺牘'}


def clean_name(n):
    n = re.sub(r'\s*(active|ca\.?|fl\.?)\b.*$', '', n.strip(), flags=re.I)
    n = re.sub(r'\s*\d{3,4}\s*-\s*\d{0,4}.*$', '', n)
    n = re.sub(r'[,，].*$', '', n)
    n = re.sub(r'\s+[A-Za-z].*$', '', n)
    return re.sub(r'[\s.]+$', '', n)


VAR_GROUPS = ['稿藁稾槀', '考攷', '閒間', '窗牕窻', '慎愼', '仿彷', '摘擿', '瑣璅', '概槩', '岩巖', '峰峯', '岡崗', '研硏', '彝彜', '真眞', '仙僊',
              '志誌', '跡蹟迹', '鈔抄', '錄録籙', '啓啟', '贊讚', '迪廸', '佑祐', '晉晋', '梁樑', '于於', '裏裡里', '陰隂', '雲云', '註注', '紀記', '纂篡']
VAR = {}
for g in VAR_GROUPS:
    for c in g:
        VAR[c] = g[0]


def var_eq(x, y):
    return x == y or (x in VAR and y in VAR and VAR[x] == VAR[y])


def lev1(a, b):
    """仅在『同长度且唯一差字属已知异体组』时判真；缺／多一字不自动判同。"""
    if len(a) != len(b) or len(a) < 3:
        return False
    d = [(x, y) for x, y in zip(a, b) if x != y]
    return len(d) <= 1 and all(var_eq(x, y) for x, y in d)


def _old_lev1(a, b):
    if abs(len(a) - len(b)) > 1 or min(len(a), len(b)) < 3:
        return False
    if len(a) == len(b):
        return sum(x != y for x, y in zip(a, b)) <= 1
    if len(a) > len(b):
        a, b = b, a
    return any(b[:i] + b[i + 1:] == a for i in range(len(b)))


def life_dynasty(raw):
    m = re.search(r'(\d{3,4})\s*-\s*(\d{3,4})', raw) or re.search(r'active\s*(\d{3,4})', raw)
    if not m:
        return None
    y = int(m.group(2) if m.lastindex and m.lastindex >= 2 else m.group(1)) if m.lastindex == 2 else int(m.group(1))
    return y


def fold(k):
    k = PREFX.sub('', k)
    return ''.join(VAR.get(c, c) for c in k)


WLEN = {}
FOLD = collections.defaultdict(set)
GRAM = collections.defaultdict(set)
for _wid, _info in wi.works.items():
    for _k in _info['tkeys']:
        _f = fold(_k)
        if _f:
            FOLD[_f].add(_wid)
        for _i in range(max(0, len(_f) - 3)):
            GRAM[_f[_i:_i + 4]].add(_wid)
        WLEN[_wid] = max(WLEN.get(_wid, 0), len(_f) - 3)
print('fold index', len(FOLD), len(GRAM), file=sys.stderr)


def title_near(key):
    f = fold(key)
    out = {w: 'fold' for w in FOLD.get(f, ())}
    if len(f) >= 4:
        cnt = collections.Counter()
        for i in range(len(f) - 3):
            for w in GRAM.get(f[i:i + 4], ()):
                cnt[w] += 1
        need = max(1, int((len(f) - 3) * 0.6))
        for w, c in cnt.items():
            wl = WLEN.get(w, 0)
            if (c >= need or (wl >= 1 and c >= 0.8 * wl)) and w not in out:
                out[w] = 'gram%d/%d' % (c, len(f) - 3)
    return out


recs = json.load(open(os.path.join(os.environ.get('LIB', '/home/user/book_index_json/library_data'), '哈佛燕京中文在线.json')))
rec_by = collections.defaultdict(list)
for r in recs:
    rec_by[r['unit']].append(r)

rows = [r for r in csv.DictReader(open(MATCHES), delimiter='\t') if r['tier'] == '无' and r['already_linked'] != '1']
units = collections.OrderedDict()
for r in rows:
    units.setdefault(r['group_key'], []).append(r)
out = []
for g, rs in units.items():
    unit = g[2:]
    r0 = rec_by[unit][0]
    title_raw = r0['bookName']
    codes = rs[0]['reason_codes']
    ver = r0['version']
    year = r0.get('year_min')
    raw_auth = r0['author']
    cat, why = 'BUILD', ''
    t0 = re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', title_raw)).strip()
    if re.fullmatch(r'\[[^\]]*\]', t0) or t0.startswith('['):
        cat, why = 'SKIP-文书自拟题', ''
    if cat == 'BUILD' and 'COLLECTION' in codes:
        cat = 'SKIP-丛书合集'
    if cat == 'BUILD' and ('NOT_HANZI' in codes or 'T_EMPTY' in codes):
        cat = 'SKIP-题名不可用'
    if cat == 'BUILD' and not ALLOW and (MISSION2.search(t0) or JPNAME.match(raw_auth)):
        cat = 'SKIP-传教士出版物'
    if cat == 'BUILD' and SERIAL.search(t0):
        cat = 'SKIP-期刊科举录'
    if cat == 'BUILD' and (ARCH2.search(t0) or year == 1911):
        cat = 'SKIP-文书档案'
    if cat == 'BUILD' and COLL2.search(t0):
        cat = 'SKIP-丛书合集'
    if cat == 'BUILD' and ARCHIVE.search(t0):
        cat = 'SKIP-文书档案'
    if cat == 'BUILD' and STONE.search(t0):
        cat = 'SKIP-碑帖拓本'
    if cat == 'BUILD' and not ALLOW and FOREIGN_PLACE.match(ver):
        cat = 'SKIP-日朝越刊本'
    if cat == 'BUILD' and not ALLOW and (MISSION.search(t0) or (MISSION_PLACE.search(ver) and (year or 0) < 1895 and not re.search('縣志|族譜', t0))):
        cat = 'SKIP-传教士出版物'
    t, js, _ = split_title(t0)
    t = re.sub(r'\s*[,，;；:：/].*$', '', t).strip()
    t = re.sub(r'\s+[-?\d(第].*$', '', t).strip()
    t = re.sub(r'\s*[\[(（].*$', '', t).strip() if not re.fullmatch(r'[\[(（][^\])）]*[\])）]', t) else t
    if cat == 'BUILD' and (re.search(r'[A-Za-z\[\]]', t) or re.fullmatch(r'.{1,4}(府|州|省|廳)', t)):
        cat = 'SKIP-题名不可用'
    if cat == 'BUILD' and (len(t) < 2 or t in GENERIC or not CJK.search(t)):
        cat = 'SKIP-题名过泛'
    tb = PREFX.sub('', t)
    if len(tb) >= 3:
        t_full, t = t, tb
    else:
        t_full = t
    ayears = [int(y) for y in re.findall(r'(?<!\d)(1?\d{3})(?!\d)', raw_auth)]
    names = [(None if re.search(r'\[[A-Za-z]', x) else clean_name(x)) for x in raw_auth.split('・') if x.strip()]
    names = [n for n in names if n and CJK.search(n) and not re.search(r'[\[\]A-Za-z]', n)]
    pubs = [n for n in names if PUB.search(n) and len(n) >= 3]
    people = [n for n in names if n not in pubs]
    au = people[:1] if len(people) == 1 else []
    near = []
    link_to = ''
    if cat == 'BUILD':
        key = norm_title(t, False)
        exact = wi.idx.get(key, []) + wi.idx2.get(key, [])
        for i in exact:
            near.append((i['id'], i['title'] + '{' + '/'.join(sorted(i['authors']))[:20] + '}', 'exact'))
        for n in set(norm_author(x, False) for x in names):
            for nn in n.split('|'):
                for (tk, info) in wi.byauth.get(nn, []):
                    if not tk or not key:
                        continue
                    sm = difflib.SequenceMatcher(None, key, tk).ratio()
                    if (len(tk) >= 2 and (tk in key or key in tk) and min(len(tk), len(key)) / max(len(tk), len(key)) >= 0.5) or sm >= 0.6:
                        near.append((info['id'], info['title'] + '{' + '/'.join(sorted(info['authors']))[:20] + '}', '%.2f' % sm))
        have = {a for a, b, c in near}
        for w, tag in list(title_near(key).items())[:12]:
            if w not in have and w in wi.works:
                inf = wi.works[w]
                near.append((w, inf['title'] + '{' + '/'.join(sorted(inf['authors']))[:20] + '}', tag))
        if near:
            cat = 'REVIEW'
            # 可自动判同的：同作者（交集）且题名全同或仅差 1 字（异体／形近），候选 Work 唯一
            au_keys = {nn for x in names for nn in norm_author(x, False).split('|') if nn}
            good = {}
            for a, b, c in near:
                info = wi.works[a]
                if not (au_keys & info['authors']):
                    continue
                tk = norm_title(info['title'], False)
                if c == 'exact' or lev1(key, tk):
                    good[a] = (b, c)
            if len(good) == 1 and len(key) >= 3 and not re.search(r'[志誌]$|志書$|志略$|志稿$', t):
                cat = 'LINK'
                link_to = next(iter(good))
    out.append(dict(unit=unit, cat=cat, title=t, title_full=t_full, juan=js, authors='・'.join(au), pubs='・'.join(pubs), all_authors=raw_auth, year=year,
                    version=ver, title_raw=title_raw, has_image=int(bool(r0['image_url'])), url=r0['url'],
                    link_to=link_to, ayear=(ayears[0] if ayears else ''), near=' ; '.join(dict.fromkeys(f'{a}:{b}[{c}]' for a, b, c in near))[:600]))
cols = list(out[0])
with open(OUT, 'w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, cols, delimiter='\t'); w.writeheader(); w.writerows(out)
print(collections.Counter(o['cat'] for o in out))
