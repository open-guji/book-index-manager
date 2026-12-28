/**
 * 表格（guji-format spec/12，char v0.9）：印本上的表格短行 → 整张表 → 现代的行列，给阅读器画 `<table>` 用。
 *
 * 换算规则的参考实现是 guji-format `scripts/check-tables.py`（`printed`／`resolve`／`modern`／`tabs`），改规则先改那边。
 * 那边遇到不合规的数据报错；这里给读者看，读不通的表退回「按页各成一张」，不抛错、不丢字。
 */
import type { GujiPageChar, GujiTableDef } from './guji-pages';

interface TableColumn {
    col: number;
    chars: GujiPageChar[];
    kind?: string;
    tab?: number;
    pos?: [number, number, number];
}
export interface TablePage {
    page: number;
    columns: TableColumn[];
    tables?: { tab: number; size: [number, number]; merge?: { at: [number, number]; span: [number, number] }[]; todo?: true }[];
    tableDefs?: GujiTableDef[];
}
/** 换算要用的标点条目：只看 `kind: tab` */
interface TabPunct { anchor: string; mark: string; kind?: string; pos?: string }

/** 列的读序：有表格的页照文件里的先后（正文列与表格短行的列号不在一套数里，spec/12 §四）；其余照旧按列号，小的在右 */
export function columnsInOrder<T extends { col: number; kind?: string }>(columns: readonly T[]): T[] {
    return columns.some(c => c.kind === 'table') ? [...columns] : [...columns].sort((a, b) => a.col - b.col);
}

/** 现代排法里的一格（或一格被制表位拆开后的一截） */
export interface TableCellView {
    /** 1 起，已算上制表位拆出的子行、子列 */
    row: number;
    col: number;
    rowSpan: number;
    colSpan: number;
    th: boolean;
    /** 从上往下的几行（`seg` 之间换行），各行的字按读序 */
    lines: GujiPageChar[][];
    /** 这一截的下（strip）或右（tier）还有同一格的下一截：两截之间不画线 */
    more?: true;
    todo?: true;
    /** 印本没有印这一格 */
    missing?: true;
}
export interface GujiTableView {
    /** 全章唯一 */
    key: string;
    title?: string;
    note?: string;
    /** 涉及的页，按 parts 的先后；整张表画在第一页 */
    pages: number[];
    /** 用到的（页, 块），`页:块` */
    parts: string[];
    row: 'strip' | 'tier';
    rows: number;
    cols: number;
    headRows: number;
    headCols: number;
    /** 按行、列排好 */
    cells: TableCellView[];
    /** 全部字，按格的先后；一格的字连在一起，跨页续写的也连着 */
    chars: GujiPageChar[];
}

interface Printed { size: [number, number]; todo: boolean; cells: Map<string, { s: number; t: number; span: [number, number]; lines: GujiPageChar[][] }> }
const at = (a: number, b: number) => `${a},${b}`;

function printed(pg: TablePage, tab: number): Printed {
    const own = pg.columns.filter(c => c.kind === 'table' && c.tab === tab && c.pos);
    const decl = pg.tables?.find(t => t.tab === tab);
    const size: [number, number] = [
        Math.max(decl?.size[0] ?? 1, ...own.map(c => c.pos![0])),
        Math.max(decl?.size[1] ?? 1, ...own.map(c => c.pos![1])),
    ];
    const cells: Printed['cells'] = new Map();
    const covered = new Set<string>();
    for (const m of decl?.merge ?? []) {
        cells.set(at(...m.at), { s: m.at[0], t: m.at[1], span: m.span, lines: [] });
        for (let x = 0; x < m.span[0]; x++) for (let y = 0; y < m.span[1]; y++) covered.add(at(m.at[0] + x, m.at[1] + y));
    }
    for (let s = 1; s <= size[0]; s++) for (let t = 1; t <= size[1]; t++) {
        if (!covered.has(at(s, t))) cells.set(at(s, t), { s, t, span: [1, 1], lines: [] });
    }
    for (const c of [...own].sort((a, b) => a.pos![2] - b.pos![2])) {
        const cell = cells.get(at(c.pos![0], c.pos![1]));
        if (!cell) throw new Error(`p${pg.page} 列 ${c.col} 落在合并格里面`);
        cell.lines.push(c.chars);
    }
    return { size, todo: !!decl?.todo, cells };
}

/** 标点层没有制表符时，从格内空行推（spec/12 §五）：同一竖栏至少两格在空行后从同一行起头才算对齐。→ 字 id → 这个字之前要跳到第几截 */
function stopsFromBlankLines(p: Printed, out: Map<string, number>) {
    const runs = new Map<number, { line: number; first: string }[]>();
    for (const c of p.cells.values()) c.lines.forEach((ln, i) => {
        if (i > 0 && ln.length > 0 && c.lines[i - 1].length === 0) {
            runs.set(c.s, [...(runs.get(c.s) ?? []), { line: i, first: ln[0].id }]);
        }
    });
    for (const rs of runs.values()) {
        const stops = [...new Set(rs.map(r => r.line).filter(n => rs.filter(r => r.line === n).length > 1))].sort((a, b) => a - b);
        for (const r of rs) if (stops.includes(r.line)) out.set(r.first, stops.indexOf(r.line) + 1);
    }
}

interface GridCell { s: number; t: number; extent: Set<string>; segs: Map<number, GujiPageChar[]>; todo: boolean }

function resolve(def: GujiTableDef, frag: (page: number, tab: number) => Printed): Map<string, GridCell> {
    const grid = new Map<string, GridCell>();
    const whole = new Map<string, [number, number]>();
    for (const m of def.merge ?? []) for (let x = 0; x < m.span[0]; x++) for (let y = 0; y < m.span[1]; y++) whole.set(at(m.at[0] + x, m.at[1] + y), m.at);
    const put = (extent: [number, number][], chars: [number, GujiPageChar][], todo: boolean) => {
        let [s, t] = extent[0];
        for (const e of extent) { const w = whole.get(at(...e)); if (w) [s, t] = w; }
        const k = at(s, t);
        let g = grid.get(k);
        if (!g) grid.set(k, (g = { s, t, extent: new Set(), segs: new Map(), todo: false }));
        for (const e of extent) g.extent.add(at(...e));
        g.todo ||= todo;
        for (const [seg, ch] of chars) g.segs.set(seg, [...(g.segs.get(seg) ?? []), ch]);
    };
    let last = 0;
    for (const part of def.parts) {
        const p = frag(part.page, part.tab ?? 1);
        const [ns, nt] = p.size;
        const hs = part.head_seg;
        // 抽出来的表头占前一个表格行
        const first = (part.join ? Math.max(last, 1) : last + 1) + (hs ? 1 : 0);
        const strips = part.strips ?? Array.from({ length: ns }, (_, i) => first + i);
        const tiers = part.tiers ?? Array.from({ length: nt }, (_, i) => i + 1);
        last = Math.max(last, ...strips);
        for (const c of p.cells.values()) {
            const extent: [number, number][] = [];
            for (const s of strips.slice(c.s - 1, c.s - 1 + c.span[0])) for (const t of tiers.slice(c.t - 1, c.t - 1 + c.span[1])) if (s && t) extent.push([s, t]);
            if (extent.length === 0) continue; // 重印的表头写 0，不进整表
            let chars = c.lines.flat().map(ch => [ch.seg ?? 1, ch] as [number, GujiPageChar]);
            if (hs && c.s === 1) {
                put(extent.filter(e => e[0] === extent[0][0]).map(([s, t]) => [s - 1, t]), chars.filter(x => x[0] === hs), p.todo);
                chars = chars.filter(x => x[0] !== hs);
            }
            put(extent, chars, p.todo);
        }
    }
    return grid;
}

function layout(def: GujiTableDef, key: string, frag: (page: number, tab: number) => Printed, stopOf: ReadonlyMap<string, number>): GujiTableView {
    const grid = [...resolve(def, frag).values()].map(g => {
        const xs = [...g.extent].map(e => e.split(',').map(Number));
        const span = [Math.max(...xs.map(e => e[0])) - g.s + 1, Math.max(...xs.map(e => e[1])) - g.t + 1];
        if (g.s < 1 || g.extent.size !== span[0] * span[1] || xs.some(e => e[0] < g.s || e[1] < g.t)) throw new Error(`${def.id} ${g.s},${g.t} 拼起来不是矩形`);
        // 按制表位切成几截；一截里 seg 之间换行
        const pieces = new Map<number, GujiPageChar[][]>();
        let k = 0;
        for (const seg of [...g.segs.keys()].sort((a, b) => a - b)) {
            let line: GujiPageChar[] | null = null;
            for (const ch of g.segs.get(seg)!) {
                const stop = stopOf.get(ch.id);
                if (stop !== undefined && stop > k) { k = stop; line = null; }
                if (!line) { line = []; pieces.set(k, [...(pieces.get(k) ?? []), line]); }
                line.push(ch);
            }
        }
        return { ...g, span, pieces, last: k };
    });
    const taken = new Set<string>();
    for (const g of grid) for (const e of g.extent) { if (taken.has(e)) throw new Error(`${def.id} ${e} 重叠`); taken.add(e); }
    const S = Math.max(...grid.map(g => g.s + g.span[0] - 1));
    const T = Math.max(...grid.map(g => g.t + g.span[1] - 1));

    // 每个表格行拆成几截＝这一栏里最多的一格（合并格占几栏的，截都算在头一栏）；offset 是它的第一截排在第几
    const parts = Array.from({ length: S + 2 }, () => 1);
    for (const g of grid) parts[g.s] = Math.max(parts[g.s], g.last + 1);
    const offset = [0, 1];
    for (let s = 1; s <= S; s++) offset[s + 1] = offset[s] + parts[s];

    const flip = def.row === 'tier';
    const headS = offset[Math.min(def.head?.strips ?? 0, S) + 1] - 1;
    const headT = Math.min(def.head?.tiers ?? 0, T);
    const cells: TableCellView[] = [];
    const push = (s: number, t: number, ds: number, dt: number, rest: Omit<TableCellView, 'row' | 'col' | 'rowSpan' | 'colSpan'>) =>
        cells.push(flip ? { row: t, col: s, rowSpan: dt, colSpan: ds, ...rest } : { row: s, col: t, rowSpan: ds, colSpan: dt, ...rest });
    for (const g of grid) {
        const th = g.s <= (def.head?.strips ?? 0) || g.t <= headT;
        const total = offset[g.s + g.span[0]] - offset[g.s];
        const base = { th, ...(g.todo ? { todo: true as const } : {}) };
        if (g.last === 0) { push(offset[g.s], g.t, total, g.span[1], { ...base, lines: g.pieces.get(0) ?? [] }); continue; }
        for (let k = 0; k <= g.last; k++) {
            const end = k === g.last;
            push(offset[g.s] + k, g.t, end ? total - k : 1, g.span[1], { ...base, lines: g.pieces.get(k) ?? [], ...(end ? {} : { more: true as const }) });
        }
    }
    for (let s = 1; s <= S; s++) for (let t = 1; t <= T; t++) if (!taken.has(at(s, t))) push(offset[s], t, parts[s], 1, { th: false, lines: [], missing: true });
    cells.sort((a, b) => a.row - b.row || a.col - b.col);

    const order = [...grid].sort((a, b) => (flip ? a.t - b.t || a.s - b.s : a.s - b.s || a.t - b.t));
    const nS = offset[S + 1] - 1;
    return {
        key,
        ...(def.title ? { title: def.title } : {}),
        ...(def.note ? { note: def.note } : {}),
        pages: [...new Set(def.parts.map(p => p.page))],
        parts: def.parts.map(p => `${p.page}:${p.tab ?? 1}`),
        row: flip ? 'tier' : 'strip',
        rows: flip ? T : nS, cols: flip ? nS : T,
        headRows: flip ? headT : headS, headCols: flip ? headS : headT,
        cells,
        chars: order.flatMap(g => [...g.pieces.entries()].sort((a, b) => a[0] - b[0]).flatMap(([, lines]) => lines.flat())),
    };
}

/**
 * 一章的页 → 要画的表。写进顶层 `tables[]` 的一张表一个；没写进去的（以及整表关系读不通的）按页、按块各成一张。
 * 没有表格返回空数组。
 */
export function buildTables(pages: readonly TablePage[], puncts?: readonly TabPunct[] | null): GujiTableView[] {
    const byPage = new Map<number, TablePage>();
    const blocks: { page: number; tab: number }[] = [];
    for (const pg of pages) {
        const tabs = new Set<number>(pg.tables?.map(t => t.tab));
        for (const c of pg.columns) if (c.kind === 'table' && c.tab !== undefined) tabs.add(c.tab);
        if (tabs.size === 0) continue;
        byPage.set(pg.page, pg);
        for (const tab of tabs) blocks.push({ page: pg.page, tab });
    }
    if (blocks.length === 0) return [];

    const cache = new Map<string, Printed>();
    const frag = (page: number, tab: number): Printed => {
        const k = `${page}:${tab}`;
        let p = cache.get(k);
        if (!p) {
            if (!blocks.some(b => b.page === page && b.tab === tab)) throw new Error(`没有 ${k} 这块表`);
            cache.set(k, (p = printed(byPage.get(page)!, tab)));
        }
        return p;
    };

    const stopOf = new Map<string, number>();
    const marks = (puncts ?? []).filter(p => p.kind === 'tab');
    if (marks.length > 0) {
        const jumps = new Map<string, { before: number; after: number }>();
        for (const m of marks) {
            const j = jumps.get(m.anchor) ?? { before: 0, after: 0 };
            j[m.pos === 'before' ? 'before' : 'after'] += m.mark.length;
            jumps.set(m.anchor, j);
        }
        for (const pg of byPage.values()) {
            const seen = new Map<string, { n: number; pending: number }>();
            const cols = pg.columns.filter(c => c.kind === 'table' && c.pos).sort((a, b) => a.pos![2] - b.pos![2]);
            for (const c of cols) {
                const k = `${c.tab}:${c.pos![0]},${c.pos![1]}`;
                const st = seen.get(k) ?? { n: 0, pending: 0 };
                seen.set(k, st);
                for (const ch of c.chars) {
                    const j = jumps.get(ch.id);
                    const add = st.pending + (j?.before ?? 0);
                    if (add > 0) stopOf.set(ch.id, (st.n += add));
                    st.pending = j?.after ?? 0;
                }
            }
        }
    } else {
        for (const b of blocks) { try { stopsFromBlankLines(frag(b.page, b.tab), stopOf); } catch { /* 这块表读不通，下面照字排 */ } }
    }

    const out: GujiTableView[] = [];
    const used = new Set<string>();
    for (const pg of pages) for (const def of pg.tableDefs ?? []) {
        if (def.parts.some(p => used.has(`${p.page}:${p.tab ?? 1}`))) continue;
        try {
            const v = layout(def, `t:${def.id}`, frag, stopOf);
            v.parts.forEach(p => used.add(p));
            out.push(v);
        } catch { /* 整表关系读不通：下面按页各成一张 */ }
    }
    for (const b of blocks) {
        if (used.has(`${b.page}:${b.tab}`)) continue;
        const def: GujiTableDef = { id: `p${b.page}-${b.tab}`, parts: [b] };
        try {
            out.push(layout(def, `p:${b.page}:${b.tab}`, frag, stopOf));
        } catch {
            // 连单页的格子都摆不出来：一格装下全部字，至少不丢
            const chars = byPage.get(b.page)!.columns.filter(c => c.kind === 'table' && c.tab === b.tab).flatMap(c => c.chars);
            out.push({
                key: `p:${b.page}:${b.tab}`, pages: [b.page], parts: [`${b.page}:${b.tab}`], row: 'strip', rows: 1, cols: 1, headRows: 0, headCols: 0,
                cells: [{ row: 1, col: 1, rowSpan: 1, colSpan: 1, th: false, lines: [chars] }], chars,
            });
        }
    }
    return out;
}
