/**
 * 年号＋年数 → 公元年（正文专名卡用）。
 *
 * 参考实现：tools/实体建库/dynasty-reign/reign_year.py（块 F 步 3），规则一致：
 *   - 公元 ＝ start ＋ 年数 − 1；库里 `dates.start` 取元年所在公元年（日本年号＝改元之年）。
 *   - 公元前为负、无 0 年（前 1 年之后是公元 1 年）。
 *   - 换算结果晚于该年号的 `end` 算越界，不出年份。
 *   - 同年改元：结果年恰是本年号 end、同朝另有年号该年起 → 并列提示。
 *   - 同名年号（太和、建元、永平…）：正文带朝代前缀（「明萬曆」「宋太平」）就按朝代筛；不带则全列，让读者自己判。
 *   - 实体已对上某条（`targetId`）就只算那一条。
 * 数据：`reign-table.ts`（scripts/gen-reign-table.py 从 book-index 生成），首次用时才解析。
 */
import { REIGN_TABLE_RAW } from './reign-table';

export interface ReignRow {
    id: string;
    name: string;
    alts: string[];
    start: number;
    end: number | null;
    dynasty: string;
    dynastyNames: string[];
    ruler: string;
}

export interface ReignYearHit {
    reign: ReignRow;
    /** 公元年（公元前为负，无 0 年） */
    ad: number;
    /** 该年号 `end` 缺或 ad ≤ end */
    inRange: boolean;
    /** 同年改元时，同朝该年起的另一年号 */
    gaiyuanWith: ReignRow[];
}

export interface ReignYearResult {
    /** 正文里的年数 */
    n: number;
    /** 范围内的候选；空表示都越界 */
    hits: ReignYearHit[];
    /** hits 为空时：越界的候选（用于提示「該年號僅 N 年」） */
    outOfRange: ReignYearHit[];
}

const NORMALIZE: Record<string, string> = { '尙': '尚', '郞': '郎', '戸': '戶', '叅': '參', '秘': '祕', '歴': '曆', '淸': '清', '歷': '曆', '厯': '曆' };
const norm = (s: string) => Array.from(s).map(c => NORMALIZE[c] ?? c).join('');

let rows: ReignRow[] | null = null;
let byName: Map<string, ReignRow[]> | null = null;
let byId: Map<string, ReignRow> | null = null;

function load() {
    if (rows) return;
    rows = [];
    byName = new Map();
    byId = new Map();
    for (const line of REIGN_TABLE_RAW.split('\n')) {
        const c = line.split('\t');
        if (c.length < 8) continue;
        const r: ReignRow = {
            id: c[0], name: c[1], alts: c[2] ? c[2].split(',') : [],
            start: Number(c[3]), end: c[4] === '' ? null : Number(c[4]),
            dynasty: c[5], dynastyNames: c[6] ? c[6].split('/') : [], ruler: c[7],
        };
        add(r);
    }
    // 民國紀年不是年號，库里只有朝代条（中華民國，簡稱民國）；「民國十年」在近代书目里极常见，这里补一行：民國元年＝1912
    add({ id: 'roc', name: '民國', alts: ['中華民國', '民国'], start: 1912, end: null, dynasty: '中華民國', dynastyNames: ['中華民國', '民國'], ruler: '' });
}

function add(r: ReignRow) {
    rows!.push(r);
    byId!.set(r.id, r);
    for (const n of new Set([r.name, ...r.alts])) {
        const k = norm(n);
        const l = byName!.get(k);
        if (l) l.push(r); else byName!.set(k, [r]);
    }
}

export function reignById(id: string): ReignRow | undefined {
    load();
    return byId!.get(id);
}

const DIGIT: Record<string, number> = { '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '元': 1, '兩': 2, '两': 2 };

/** 年数：阿拉伯数字、元、一二三…十、廿、卅、百；认不出返回 null */
export function parseYearCount(raw: string): number | null {
    let s = raw.trim().replace(/年$/, '');
    if (/^\d+$/.test(s)) return Number(s);
    s = s.replace(/廿/g, '二十').replace(/卅/g, '三十');
    if (!s || Array.from(s).some(c => !(c in DIGIT) && c !== '十' && c !== '百')) return null;
    if (s.includes('百')) {
        const [h, rest] = s.split('百');
        const hv = h ? DIGIT[h] : 1;
        if (hv === undefined) return null;
        const rv = rest ? parseYearCount(rest) : 0;
        return rv === null ? null : hv * 100 + rv;
    }
    if (s.includes('十')) {
        const [t, u] = s.split('十');
        const tv = t ? DIGIT[t] : 1;
        const uv = u ? DIGIT[u] : 0;
        if (tv === undefined || uv === undefined) return null;
        return tv * 10 + uv;
    }
    if (s.length === 1) return DIGIT[s];
    return Number(Array.from(s).map(c => DIGIT[c]).join(''));
}

/** 起年 start（公元前为负）的第 n 年 → 公元年（无 0 年） */
export function toAd(start: number, n: number): number {
    const y = start + n - 1;
    return start < 0 && y >= 0 ? y + 1 : y;
}

const STEMS = '甲乙丙丁戊己庚辛壬癸';
const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
/** 公元年的干支（公元前为负、无 0 年） */
export function ganzhi(ad: number): string {
    const astro = ad < 0 ? ad + 1 : ad;
    const i = (((astro - 4) % 60) + 60) % 60;
    return STEMS[i % 10] + BRANCHES[i % 12];
}

export function formatAd(ad: number): string {
    return ad < 0 ? `公元前 ${-ad} 年` : `公元 ${ad} 年`;
}

const YEAR_RE = /(元|[〇零一二三四五六七八九十廿卅百兩两]+|\d+)年/;

/**
 * 「乾隆十二年」「明萬曆元年」→ 换算结果；不是「年号＋年数」或库里无此年号返回 null。
 * `targetId`：实体已对上的年号条 id，给了且在表里就只算它。
 */
export function resolveReignYear(text: string, targetId?: string): ReignYearResult | null {
    load();
    const t = text.replace(/\s+/g, '');
    const m = YEAR_RE.exec(t);
    if (!m) return null;
    const n = parseYearCount(m[1]);
    if (n === null || n < 1) return null;
    const prefix = t.slice(0, m.index);

    let cands: ReignRow[] = [];
    const target = targetId ? byId!.get(targetId) : undefined;
    if (target) {
        cands = [target];
    } else {
        // 取前缀末尾最长的、是年号名的片段；其前的字当朝代提示
        let hint = '';
        const chars = Array.from(prefix);
        for (let len = Math.min(4, chars.length); len >= 1 && !cands.length; len--) {
            const name = norm(chars.slice(chars.length - len).join(''));
            const hit = byName!.get(name);
            if (hit) { cands = hit; hint = chars.slice(0, chars.length - len).join(''); }
        }
        if (!cands.length) return null;
        if (hint) {
            const h = norm(hint);
            const narrowed = cands.filter(r => r.dynastyNames.some(d => norm(d) === h));
            if (narrowed.length) cands = narrowed;
        }
    }

    const all: ReignYearHit[] = cands.map(r => {
        const ad = toAd(r.start, n);
        const gw = r.end !== null && ad === r.end
            ? rows!.filter(o => o.id !== r.id && o.dynasty === r.dynasty && o.start === ad)
            : [];
        return { reign: r, ad, inRange: r.end === null || ad <= r.end, gaiyuanWith: gw };
    });
    all.sort((a, b) => a.reign.start - b.reign.start || a.reign.id.localeCompare(b.reign.id));
    return { n, hits: all.filter(h => h.inRange), outOfRange: all.filter(h => !h.inRange) };
}

function span(r: ReignRow): string {
    return r.end === null ? `${r.start}–` : `${r.start}–${r.end}`;
}

/** 卡片上的换算行（繁体原文，由组件统一转简）；无结果返回空数组 */
export function reignYearLines(text: string, targetId?: string): string[] {
    const res = resolveReignYear(text, targetId);
    if (!res) return [];
    if (!res.hits.length) {
        const o = res.outOfRange;
        if (!o.length) return [];
        return o.map(h => `${h.reign.dynasty}${h.reign.name}僅 ${h.reign.end! - h.reign.start + 1} 年（${span(h.reign)}），無「${res.n}年」`);
    }
    const multi = res.hits.length > 1;
    return res.hits.map(h => {
        const gz = ganzhi(h.ad);
        let s = `${formatAd(h.ad)}（${gz}）`;
        if (multi) s = `${h.reign.dynasty}${h.reign.ruler ? '·' + h.reign.ruler : ''}（${span(h.reign)}）：` + s;
        if (h.gaiyuanWith.length) s += `；該年改元，亦屬${h.gaiyuanWith.map(o => o.name + '元年').join('、')}`;
        return s;
    });
}
