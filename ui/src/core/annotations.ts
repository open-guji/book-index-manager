/**
 * 标注层（guji-format spec/11，`NNN.annotation.json`）的阅读器适配。
 * 标注是外挂在一段字上的标记（圈、八角书名框、方框），字本身仍是汉字；这里只取阅读器要用的字段。
 */

export interface AnnotationSpan {
    key: string;
    type: string;
    kind: string;
    role?: string;
    text?: string;
    anchor: { start: string; end: string };
    /** 跨行／跨列断开的框：第一片是 `anchor`，其余片按读序依次列在这里（框是同一个，只是被版面隔成几段） */
    parts?: { start: string; end: string }[];
    /** 页内框号（cv frame_detect 的 fid）：同页同 fid 的各条是同一个框的几片，适配时并成一条（首片为 anchor，其余进 parts） */
    fid?: number;
}

const s = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** annotation.json 原样（或条目数组）→ 条目；缺锚点、缺类型的丢掉，不认识的 type 也留着（由使用方忽略） */
export function adaptAnnotationJson(raw: unknown): AnnotationSpan[] {
    const list: unknown[] = Array.isArray(raw)
        ? raw
        : raw && typeof raw === 'object' && Array.isArray((raw as { annotations?: unknown }).annotations)
            ? (raw as { annotations: unknown[] }).annotations
            : [];
    const out: AnnotationSpan[] = [];
    list.forEach((item, i) => {
        if (!item || typeof item !== 'object') return;
        const e = item as Record<string, unknown>;
        const a = (e.anchor ?? {}) as Record<string, unknown>;
        const start = s(a.start);
        const end = s(a.end);
        const type = s(e.type);
        const kind = s(e.kind);
        if (!start || !end || !type || !kind) return;
        const parts: { start: string; end: string }[] = [];
        if (Array.isArray(e.parts)) {
            for (const p of e.parts) {
                const pa = (((p ?? {}) as Record<string, unknown>).anchor ?? p ?? {}) as Record<string, unknown>;
                const ps = s(pa.start);
                const pe = s(pa.end);
                if (ps && pe) parts.push({ start: ps, end: pe });
            }
        }
        out.push({
            key: s(e.id) ?? `n${i}`,
            type,
            kind,
            ...(s(e.role) ? { role: s(e.role) } : {}),
            ...(s(e.text) ? { text: s(e.text) } : {}),
            anchor: { start, end },
            ...(parts.length ? { parts } : {}),
            ...(typeof e.fid === 'number' ? { fid: e.fid } : {}),
        });
    });
    return mergeByFid(out);
}

/** 同页同 fid（且同 type／kind）的各条并成一条：按文件里的顺序，第一条当首片，其余片进 parts */
function mergeByFid(list: AnnotationSpan[]): AnnotationSpan[] {
    const heads = new Map<string, AnnotationSpan>();
    const out: AnnotationSpan[] = [];
    for (const a of list) {
        if (a.fid == null) { out.push(a); continue; }
        const k = `${a.type}|${a.kind}|${a.anchor.start.split(':')[0]}|${a.fid}`;
        const head = heads.get(k);
        if (!head) { heads.set(k, a); out.push(a); continue; }
        head.parts = [...(head.parts ?? []), a.anchor, ...(a.parts ?? [])];
        if (a.text) head.text = (head.text ?? '') + a.text;
    }
    return out;
}

/** 框在正文里的显示：八角书名框写 〔…〕，方框写 【…】；圈等其他形态不加括号（照原样显示字）。书名框里不再显示书名号 */
export const FRAME_BRACKETS: Record<string, readonly [string, string]> = {
    shuming: ['〔', '〕'],
    square: ['【', '】'],
};

const BOOK_BRACKETS = new Set(['《', '》', '〈', '〉']);

interface PunctLike { anchor: string; pos?: string; mark: string; kind?: string; id?: string }

/**
 * 把框的括号并进标点表（不改原数组）：
 * - 框起点字之前加开括号，终点字之后加闭括号（紧挨字，在句读、引号之前）；
 * - 书名框里的书名号：框恰好是「一对《》」（起点字前一个《、终点字后一个》、框内没有别的书名号）时去掉，有了框就不再显示书名号；
 *   框内还有别的书名号（一框两书名、书名＋篇名，或框里带作者名）时全部保留，只加〔〕，否则里面的》《会落单。
 * 判断框内有没有别的书名号要知道读序，调用方传 charOrder（格 id → 读序号）；不传就退回「一律去掉每片两端的书名号」的旧做法。
 * 返回新数组；没有可用的框则原样返回。
 */
export function applyFrameBrackets<T extends PunctLike>(
    puncts: readonly T[],
    annotations: readonly AnnotationSpan[] | undefined,
    charOrder?: ReadonlyMap<string, number>,
): readonly T[] {
    const frames = (annotations ?? []).filter((a) => a.type === 'frame' && FRAME_BRACKETS[a.kind]);
    if (frames.length === 0) return puncts;
    const dropBefore = new Set<string>();
    const dropAfter = new Set<string>();
    const addBefore = new Map<string, string[]>();
    const addAfter = new Map<string, string[]>();
    // 书名号的边界位置：《 在 before 字之前＝边界 i，》 在 after 字之后＝边界 i+1（i 为读序号）
    const bookMarks: { b: number; mark: string; anchor: string; pos?: string }[] = [];
    if (charOrder) {
        for (const p of puncts) {
            if ((p.kind != null && p.kind !== 'point') || !BOOK_BRACKETS.has(p.mark)) continue;
            const i = charOrder.get(p.anchor);
            if (i != null) bookMarks.push({ b: p.pos === 'before' ? i : i + 1, mark: p.mark, anchor: p.anchor, pos: p.pos });
        }
    }
    for (const f of frames) {
        const [open, close] = FRAME_BRACKETS[f.kind];
        // 多片的框：开括号只在第一片之前、闭括号只在最后一片之后
        const pieces = [f.anchor, ...(f.parts ?? [])];
        const first = pieces[0].start;
        const last = pieces[pieces.length - 1].end;
        if (f.kind === 'shuming') {
            let exactPair = true;
            if (charOrder) {
                const idx = pieces.map((pc) => [charOrder.get(pc.start), charOrder.get(pc.end)] as const);
                if (idx.some(([a, b]) => a == null || b == null)) exactPair = false;
                else {
                    // 框盖住的边界：每片 (start, end+1) 的两端含在内；整框起止边界记为 lo／hi
                    const lo = idx[0][0]!;
                    const hi = idx[idx.length - 1][1]! + 1;
                    // 起点处的》（上一书名的收尾）、终点处的《（下一书名的开头）属于框外，不算
                    const inFrame = bookMarks.filter((m) => idx.some(([a, b]) => m.b >= a! && m.b <= b! + 1)
                        && !(m.mark === '》' && m.b === lo) && !(m.mark === '《' && m.b === hi));
                    const opens = inFrame.filter((m) => m.mark === '《');
                    const closes = inFrame.filter((m) => m.mark === '》');
                    exactPair = inFrame.length === 2 && opens.length === 1 && closes.length === 1 && opens[0].b === lo && closes[0].b === hi;
                }
            }
            // 有读序时只认整框的起止字；没有读序（旧做法）每片两端都去
            if (exactPair) for (const pc of (charOrder ? pieces.slice(0, 1) : pieces)) dropBefore.add(pc.start);
            if (exactPair) for (const pc of (charOrder ? pieces.slice(-1) : pieces)) dropAfter.add(pc.end);
        }
        (addBefore.get(first) ?? addBefore.set(first, []).get(first)!).push(open);
        (addAfter.get(last) ?? addAfter.set(last, []).get(last)!).push(close);
    }
    const kept = puncts.filter((p) => {
        if (p.kind != null && p.kind !== 'point') return true;
        if (!BOOK_BRACKETS.has(p.mark)) return true;
        return p.pos === 'before' ? !dropBefore.has(p.anchor) : !dropAfter.has(p.anchor);
    });
    // 开括号排在该字原有「前置标点」之后（贴着字），闭括号排在「后置标点」之前（贴着字）
    const extra: T[] = [];
    const lastBefore = new Map<string, number>();
    // 括号在引号之内、书名号之外：〔《…》〕，所以保留下来的书名号不当「贴字」的标点
    kept.forEach((p, i) => { if ((p.kind == null || p.kind === 'point') && p.pos === 'before' && !BOOK_BRACKETS.has(p.mark) && addBefore.has(p.anchor)) lastBefore.set(p.anchor, i); });
    // 该字上只有书名号（没有引号）：开括号排在这些书名号之前
    const firstBook = new Map<string, number>();
    kept.forEach((p, i) => { if ((p.kind == null || p.kind === 'point') && p.pos === 'before' && addBefore.has(p.anchor) && !lastBefore.has(p.anchor) && !firstBook.has(p.anchor)) firstBook.set(p.anchor, i); });
    const firstAfter = new Map<string, number>();
    kept.forEach((p, i) => { if ((p.kind == null || p.kind === 'point') && p.pos !== 'before' && !BOOK_BRACKETS.has(p.mark) && addAfter.has(p.anchor) && !firstAfter.has(p.anchor)) firstAfter.set(p.anchor, i); });
    const out: T[] = [];
    kept.forEach((p, i) => {
        if (firstAfter.get(p.anchor) === i && !(p.pos === 'before')) {
            for (const m of addAfter.get(p.anchor) ?? []) out.push({ anchor: p.anchor, pos: 'after', mark: m, kind: 'point', id: `ann:${p.anchor}:c${m}` } as T);
            addAfter.delete(p.anchor);
        }
        if (firstBook.get(p.anchor) === i) {
            for (const m of addBefore.get(p.anchor) ?? []) out.push({ anchor: p.anchor, pos: 'before', mark: m, kind: 'point', id: `ann:${p.anchor}:o${m}` } as T);
            addBefore.delete(p.anchor);
        }
        out.push(p);
        if (lastBefore.get(p.anchor) === i) {
            for (const m of addBefore.get(p.anchor) ?? []) out.push({ anchor: p.anchor, pos: 'before', mark: m, kind: 'point', id: `ann:${p.anchor}:o${m}` } as T);
            addBefore.delete(p.anchor);
        }
    });
    // 该字上原本没有前置／后置标点的：直接补
    for (const [a, ms] of addBefore) for (const m of ms) extra.push({ anchor: a, pos: 'before', mark: m, kind: 'point', id: `ann:${a}:o${m}` } as T);
    for (const [a, ms] of addAfter) for (const m of ms) extra.push({ anchor: a, pos: 'after', mark: m, kind: 'point', id: `ann:${a}:c${m}` } as T);
    return out.concat(extra);
}

/** 书名框起点字的集合：这些位置上的书名实体不再画波浪线（框已标出书名） */
export function framedBookStarts(annotations: readonly AnnotationSpan[] | undefined): ReadonlySet<string> {
    const set = new Set<string>();
    for (const a of annotations ?? []) if (a.type === 'frame' && a.kind === 'shuming') for (const pc of [a.anchor, ...(a.parts ?? [])]) set.add(pc.start);
    return set;
}
