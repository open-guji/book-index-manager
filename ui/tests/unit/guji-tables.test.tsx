/**
 * 表格（guji-format spec/12，char v0.9）：换算、整张显示、对齐、点字、页定位。
 * 样例是 guji-format `examples/spec-samples/tables/shiji-08-109`（史記第 8 冊 109–112 頁三代世表）原件。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { GujiTextViewer } from '../../src/components/Reader/GujiTextViewer';
import { adaptCharCord } from '../../src/core/guji-char-cord';
import { adaptPunctJson } from '../../src/core/guji-pages';
import { buildTables, columnsInOrder, type GujiTableView } from '../../src/core/guji-tables';
import { LocaleProvider } from '../../src/i18n';

const load = (k: string) => JSON.parse(readFileSync(resolve(__dirname, `../fixtures/shiji-08-109/${k}.json`), 'utf-8'));
const char = load('char'), cord = load('cord'), punct = load('punct');
const pages = adaptCharCord(char, cord);
const puncts = adaptPunctJson(punct);
const text = (v: GujiTableView, row: number, col: number) => v.cells.find(c => c.row === row && c.col === col)?.lines.map(l => l.map(c => c.char).join('')).join('／');

/** 自编的小表：每个字串是一条短行，null 是格内空行 */
function mk(page: number, size: [number, number], cells: Record<string, (string | null)[]>, extra: Record<string, unknown> = {}) {
    const columns: any[] = [];
    for (const [k, lines] of Object.entries(cells)) {
        const [s, t] = k.split(',').map(Number);
        lines.forEach((ln, i) => {
            const col = 1000000 + s * 10000 + t * 100 + i + 1;
            columns.push({ col, kind: 'table', tab: 1, pos: [s, t, i + 1], cells: [...(ln ?? '')].map((c, j) => ({ a: `${page}:${col}:${j + 1}`, c })) });
        });
    }
    return { page, tables: [{ tab: 1, size, ...extra }], columns };
}
const build = (doc: unknown) => buildTables(adaptCharCord(doc));

function mount(props: Partial<React.ComponentProps<typeof GujiTextViewer>> = {}, ps: unknown = pages) {
    return render(
        <LocaleProvider locale="zh-Hans">
            <GujiTextViewer pageData={{ page_id: 'v:109', columns: [] } as any} pages={ps as any} punctuations={puncts} selectedCharIds={new Set()} {...props} />
        </LocaleProvider>,
    );
}

window.HTMLElement.prototype.scrollIntoView = vi.fn();

describe('换算', () => {
    it('四页拼成 11 个王 × 12 栏，跨页的一格接上字', () => {
        const [v, ...rest] = buildTables(pages, puncts);
        expect(rest).toEqual([]);
        expect(v.pages).toEqual([109, 110, 111, 112]);
        expect(v.cols).toBe(12);
        expect(v.headRows).toBe(1);
        // 康王一行由 109、110 两页接成
        const kang = v.cells.find(c => c.col === 1 && c.lines.flat().map(x => x.char).join('').startsWith('康王釗'))!;
        expect(kang.th).toBe(true);
        expect(new Set(kang.lines.flat().map(c => c.id.split(':')[0]))).toEqual(new Set(['109', '110']));
        // 字一个不少、不重
        const all = char.pages.flatMap((p: any) => p.columns.filter((c: any) => c.kind === 'table').flatMap((c: any) => c.cells.map((x: any) => x.a)));
        expect(v.chars.map(c => c.id).sort()).toEqual([...all].sort());
    });

    it('有制表位的一行拆成上下两截，「初封」都从第二截起头；不拆的格跨满', () => {
        const [v] = buildTables(pages, puncts);
        const second = v.cells.filter(c => c.lines.flat().map(x => x.char).join('').startsWith('初封'));
        expect(second.length).toBeGreaterThan(5);
        expect(new Set(second.map(c => c.row)).size).toBe(1);
        const r = second[0].row;
        expect(v.cells.filter(c => c.row === r - 1 && c.more).length).toBe(second.length);
        expect(v.cells.find(c => c.row === r - 1 && c.col === 1)!.rowSpan).toBe(2);
        expect(v.rows).toBe(12);
    });

    it('没有制表符的数据按格内空行推，结果相同', () => {
        expect(buildTables(pages, puncts.filter(p => p.kind !== 'tab'))[0].cells).toEqual(buildTables(pages, puncts)[0].cells);
    });

    it('每行每列恰好铺满，不重叠', () => {
        const [v] = buildTables(pages, puncts);
        const seen = new Set<string>();
        for (const c of v.cells) for (let i = 0; i < c.rowSpan; i++) for (let j = 0; j < c.colSpan; j++) {
            const k = `${c.row + i},${c.col + j}`;
            expect(seen.has(k)).toBe(false);
            seen.add(k);
        }
        expect(seen.size).toBe(v.rows * v.cols);
    });

    it('row: tier 时横栏成行，制表位拆成左右两截', () => {
        const doc = { pages: [mk(1, [2, 2], { '1,1': ['甲', null, '乙'], '1,2': ['丙', null, '丁'], '2,1': ['戊'], '2,2': ['己'] })], tables: [{ id: 'a', row: 'tier', head: { tiers: 1 }, parts: [{ page: 1 }] }] };
        const [v] = build(doc);
        expect([v.rows, v.cols, v.headRows]).toEqual([2, 3, 1]);
        expect([text(v, 1, 1), text(v, 1, 2), text(v, 1, 3), text(v, 2, 2)]).toEqual(['甲', '乙', '戊', '丁']);
        expect(v.cells[0].more).toBe(true);
    });

    it('合并格、重印表头写 0、缺格、seg 换行', () => {
        const p2 = mk(2, [2, 2], { '1,1': ['年'], '1,2': ['事'], '2,1': ['二'], '2,2': ['丙'] });
        const p1 = mk(1, [2, 3], { '1,1': ['年'], '1,2': ['事'], '2,1': ['一', '注'] }, { merge: [{ at: [2, 2], span: [1, 2] }] });
        (p1.columns[3] as any).cells[0].seg = 2;
        const [v] = build({ pages: [p1, p2], tables: [{ id: 'a', head: { strips: 1 }, parts: [{ page: 1 }, { page: 2, strips: [0, 3] }] }] });
        expect(v.rows).toBe(3);
        expect(text(v, 2, 1)).toBe('一／注');
        expect(v.cells.find(c => c.row === 2 && c.col === 2)!.colSpan).toBe(2);
        expect(v.cells.find(c => c.row === 3 && c.col === 3)!.missing).toBe(true);
        expect(v.chars.map(c => c.char).join('')).toBe('年事一注二丙');
    });

    it('没写整表关系、或关系读不通的，按页各成一张，不丢字', () => {
        const ps = [mk(1, [1, 2], { '1,1': ['甲'], '1,2': ['乙'] }), mk(2, [1, 2], { '1,1': ['丙'] })];
        expect(build({ pages: ps }).map(v => v.key)).toEqual(['p:1:1', 'p:2:1']);
        const bad = build({ pages: ps, tables: [{ id: 'x', parts: [{ page: 1 }, { page: 9 }] }] });
        expect(bad.map(v => v.key)).toEqual(['p:1:1', 'p:2:1']);
    });
});

describe('列序与标点', () => {
    it('有表格的页照文件先后，正文列号小也不会跑到表前面', () => {
        expect(columnsInOrder([{ col: 1010101, kind: 'table' }, { col: 5 }]).map(c => c.col)).toEqual([1010101, 5]);
        expect(columnsInOrder([{ col: 3 }, { col: 1 }]).map(c => c.col)).toEqual([1, 3]);
        const p112 = pages.find(p => p.page === 112)!;
        expect(p112.columns[0].kind).toBe('table');
    });
    it('制表符只认一串 \\t', () => {
        expect(adaptPunctJson([{ anchor: '1:1:1', mark: '\t\t', kind: 'tab' }, { anchor: '1:1:1', mark: 'x', kind: 'tab' }]).length).toBe(1);
    });
});

describe('阅读器', () => {
    it('整张表画一次；正文列在表前表后各归各位；制表符不当标点显示', () => {
        const { container } = mount();
        expect(container.querySelectorAll('table').length).toBe(1);
        const sec = container.querySelector('[data-page-section="109"]')!;
        expect(sec.querySelector('.guji-reflow-paragraph')!.compareDocumentPosition(sec.querySelector('table')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(container.querySelectorAll('[data-page-section="110"][data-in-table]').length).toBe(1);
        expect(container.querySelector('[data-page-section="110"] .guji-page-divider')).toBeNull();
        expect(container.querySelector('[data-page-section="112"] .guji-reflow-paragraph')).not.toBeNull();
        expect([...container.querySelectorAll('.guji-text-punct')].some(e => e.textContent!.includes('\t'))).toBe(false);
        expect(container.querySelector('thead th')).not.toBeNull();
    });

    it('点续页的字回报原格位；选中落在表里那个字上；页锚点在表里', () => {
        const onCharClick = vi.fn();
        const id = pages.find(p => p.page === 111)!.columns[0].chars[0].id;
        const { container } = mount({ onCharClick, selectedCharIds: new Set([id]) });
        const el = container.querySelector(`[data-char-id="${id}"]`)!;
        expect(el.closest('table')).not.toBeNull();
        expect(el.classList.contains('is-selected')).toBe(true);
        expect(el.getAttribute('data-page-start')).toBe('111');
        fireEvent.click(el);
        expect(onCharClick).toHaveBeenCalledWith(id);
    });

    it('专名可以跨页续写的一格', () => {
        const v = buildTables(pages, puncts)[0];
        const kang = v.cells.find(c => c.col === 1 && c.lines.flat().some(x => x.id.startsWith('109:')) && c.lines.flat().some(x => x.id.startsWith('110:')))!;
        const ids = kang.lines.flat().map(c => c.id);
        const { container } = mount({ entities: [{ key: 'k', kind: 'person', text: 'x', anchor: { start: ids[0], end: ids[ids.length - 1] } } as any] });
        const mark = container.querySelector(`[data-char-id="${ids[0]}"]`)!.closest('[data-entity-kind],[class*="ent"]')!;
        expect(mark.querySelector(`[data-char-id="${ids[ids.length - 1]}"]`)).not.toBeNull();
    });

    it('一块全待录的表也占位，写「待录」；分叶线关也不串段', () => {
        const ps = adaptCharCord({ pages: [{ page: 1, columns: [{ col: 1, cells: [{ a: '1:1:1', c: '前' }] }] }, { page: 2, columns: [], tables: [{ tab: 1, size: [1, 2], todo: true }] }, { page: 3, columns: [{ col: 1, cells: [{ a: '3:1:1', c: '後' }] }] }] });
        const { container } = mount({ pageBreaks: false }, ps);
        expect(container.querySelectorAll('.guji-table-todo').length).toBe(2);
        expect([...container.querySelectorAll('.guji-reflow-paragraph')].map(p => p.textContent)).toEqual(['前', '後']);
    });

    it('很大的表分批补行，最后补全', () => {
        vi.useFakeTimers();
        try {
            const cells: Record<string, string[]> = {};
            for (let s = 1; s <= 60; s++) for (let t = 1; t <= 10; t++) cells[`${s},${t}`] = ['一二三四五六七八'];
            const { container } = mount({}, adaptCharCord({ pages: [mk(1, [60, 10], cells)] }));
            const first = container.querySelectorAll('tr').length;
            expect(first).toBeGreaterThan(5);
            expect(first).toBeLessThan(60);
            for (let i = 0; i < 20; i++) act(() => { vi.advanceTimersByTime(40); });
            expect(container.querySelectorAll('tr').length).toBe(60);
        } finally { vi.useRealTimers(); }
    });
});
