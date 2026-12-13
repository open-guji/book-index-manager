/**
 * 书目搜索按作品折叠版本（2026-12）：作品行＋缩进版本行、展开其余、独立版本、馆藏缩略、「全部」页签分组。
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { IndexBrowser } from '../../src/components/IndexBrowser';
import { shortHolder } from '../../src/components/search/SearchCatalog';
import type { IndexStorage } from '../../src/storage/types';
import type { SearchCatalogGroup, IndexEntry } from '../../src/types';

beforeEach(() => { try { window.localStorage.clear(); } catch { /* ignore */ } });
afterEach(() => { cleanup(); });

const mk = (id: string, type: IndexEntry['type'], title: string, extra: Partial<IndexEntry> = {}): IndexEntry => ({ id, type, title, ...extra });
const W1 = mk('w1', 'work', '史記', { author: '司馬遷', dynasty: '西漢', classification: '史部', juan_count: 130 });
const V = (id: string, edition: string, extra: Partial<IndexEntry> = {}) => mk(id, 'book', '史記', { edition, work_id: 'w1', ...extra });
const FRONT = [
    V('b1', '宋建安黃善夫家塾刻本', { era: '宋', holder: '國家圖書館；上海圖書館；北京大學圖書館', has_image: true, hit: true }),
    V('b2', '清乾隆武英殿刻本', { era: '清', has_image: true }),
    V('b3', '中華書局點校本', { era: '現代', has_ext_text: true }),
];
const ALL_V = [...FRONT, V('b4', '明嘉靖刻本', { era: '明' }), V('b5', '清同治金陵書局刻本', { era: '清' })];
const ORPHAN = mk('b6', 'book', '史記評林', { edition: '明萬曆刻本', era: '明', work_id: 'b6' });
const GROUPS: SearchCatalogGroup[] = [
    { work: W1, versionTotal: 5, versions: FRONT },
    { work: mk('w2', 'work', '史記鈔', { author: '茅坤', dynasty: '明' }), versionTotal: 0, versions: [] },
    { work: null, versionTotal: 1, versions: [ORPHAN] },
];

function transportWith(spy: { catalog?: ReturnType<typeof vi.fn>; versions?: ReturnType<typeof vi.fn> } = {}, total = 3): IndexStorage {
    return {
        loadEntries: async () => ({ entries: [], total: 0, page: 1, pageSize: 50 }),
        getItem: async () => null, saveItem: async () => { throw new Error('x'); }, deleteItem: async () => { throw new Error('x'); },
        generateId: async () => { throw new Error('x'); },
        getCounts: async () => ({ works: 0, books: 0, collections: 0, entities: 0, resourceCounts: { hasText: 0, hasImage: 0 }, subtypeStats: {} }),
        supportsSearchFilters: true,
        searchAll: async () => ({ works: [W1], books: FRONT, collections: [], entities: [mk('p1', 'entity', '司馬遷', { dynasty: '西漢' })], totalWorks: 2, totalBooks: 6, totalCollections: 0, totalEntities: 1 }),
        search: async () => ({ entries: [], total: 0, page: 1, pageSize: 50 }),
        searchCatalog: async (q: string, o: unknown) => { spy.catalog?.(q, o); return { groups: GROUPS, total }; },
        loadVersions: async (id: string, q: string) => { spy.versions?.(id, q); return ALL_V; },
    } as unknown as IndexStorage;
}

const mount = (spy = {}, props: Partial<React.ComponentProps<typeof IndexBrowser>> = {}) =>
    render(<IndexBrowser transport={transportWith(spy)} hideModeIndicator initialQuery="史記" filtersEnabled {...props} />);

describe('shortHolder：馆藏缩略', () => {
    it('空→null；单处不截断；多处取第一处加「等」；过长截断加省略号，全文留着放 title', () => {
        expect(shortHolder(undefined)).toBeNull();
        expect(shortHolder('  ')).toBeNull();
        expect(shortHolder('國家圖書館')).toEqual({ text: '國家圖書館', full: '國家圖書館' });
        expect(shortHolder('國家圖書館；上海圖書館')).toMatchObject({ text: '國家圖書館等' });
        expect(shortHolder('中國社會科學院歷史研究所圖書館')?.text).toBe('中國社會科學院歷…');
        expect(shortHolder('A, B, C')).toMatchObject({ text: 'A等', full: 'A, B, C' });
    });
});

describe('书目分组（searchCatalog）', () => {
    it('「全部」：作品行写「N 个版本」，版本缩进在下面，没有版本的作品只一行，独立版本当一条', async () => {
        const catalog = vi.fn();
        mount({ catalog });
        const table = (await screen.findAllByRole('table'))[0];
        const work = within(table).getByRole('link', { name: '史記' }).closest('tr')!;
        expect(work.textContent).toContain('5 個版本');
        expect(work.textContent).toContain('130卷');
        // 版本行：版本说明可点、年代列写「刊刻」、有影印标签
        const v1 = within(table).getByRole('link', { name: '宋建安黃善夫家塾刻本' }).closest('tr')!;
        expect(v1.className).toContain('bim-sr-ver');
        expect(v1.textContent).toContain('刊刻');
        expect(v1.textContent).toContain('宋');
        expect(v1.textContent).toContain('影印');
        // 馆藏缩略：第一处加「等」，全文在 title
        const holder = v1.querySelector('.bim-sr-holder')!;
        expect(holder.textContent).toBe('國家圖書館等');
        expect(holder.getAttribute('title')).toBe('國家圖書館；上海圖書館；北京大學圖書館');
        // 没有版本的作品：只有它自己一行，没有「0 个版本」
        const w2 = within(table).getByRole('link', { name: '史記鈔' }).closest('tr')!;
        expect(w2.textContent).not.toMatch(/版本|版本/);
        expect(w2.nextElementSibling?.className ?? '').not.toContain('bim-sr-ver');
        // 独立版本：一条普通行，题名＋版本说明，没有展开
        const orphan = within(table).getByRole('link', { name: '史記評林' }).closest('tr')!;
        expect(orphan.textContent).toContain('明萬曆刻本');
        expect(orphan.className).not.toContain('bim-sr-ver');
        // 作品的前 3 个版本，其余折叠
        expect(within(table).queryByRole('link', { name: '明嘉靖刻本' })).toBeNull();
        expect(within(table).getByRole('button', { name: /展開其餘 2 個版本/ })).toBeTruthy();
        // 书目请求按作品分页，带筛选参数
        expect(catalog).toHaveBeenCalledWith('史記', expect.objectContaining({ page: 1, pageSize: 5 }));
    });

    it('页签：只有「書目／人物」，条数是按作品算的总数；全部＝书目＋其余', async () => {
        mount();
        await screen.findAllByRole('table');
        const tabs = screen.getByRole('group', { name: /結果分類|结果分类/ });
        expect(within(tabs).getByRole('button', { name: /書目/ }).textContent).toContain('3');
        expect(within(tabs).getByRole('button', { name: /全部/ }).textContent).toContain('4');
        expect(within(tabs).queryByRole('button', { name: /^書籍|^作品/ })).toBeNull();
    });

    it('点「展开其余 N 个版本」：取该作品全部版本（带查询词），列出后可「收起」', async () => {
        const versions = vi.fn();
        mount({ versions });
        const table = (await screen.findAllByRole('table'))[0];
        fireEvent.click(within(table).getByRole('button', { name: /展開其餘 2 個版本/ }));
        expect(await within(table).findByRole('link', { name: '明嘉靖刻本' })).toBeTruthy();
        expect(within(table).getByRole('link', { name: '清同治金陵書局刻本' })).toBeTruthy();
        expect(versions).toHaveBeenCalledWith('w1', '史記');
        fireEvent.click(within(table).getByRole('button', { name: /收起/ }));
        expect(within(table).queryByRole('link', { name: '明嘉靖刻本' })).toBeNull();
    });

    it('展开失败：给一句提示，按钮还在，能再点', async () => {
        const t = transportWith();
        (t as unknown as { loadVersions: unknown }).loadVersions = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(ALL_V);
        render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled />);
        const table = (await screen.findAllByRole('table'))[0];
        fireEvent.click(within(table).getByRole('button', { name: /展開其餘/ }));
        expect(await screen.findByText(/版本沒取到|版本没取到/)).toBeTruthy();
        fireEvent.click(within(table).getByRole('button', { name: /展開其餘/ }));
        expect(await within(table).findByRole('link', { name: '明嘉靖刻本' })).toBeTruthy();
    });

    it('书目页签：按作品翻页（请求第 2 页带 pageSize 50），地址里 ?tab=book 也落到书目', async () => {
        const catalog = vi.fn();
        mount({ catalog }, { resultTab: 'work' });
        await screen.findAllByRole('table');
        await waitFor(() => expect(catalog).toHaveBeenCalledWith('史記', expect.objectContaining({ page: 1, pageSize: 50 })));
        const { resultTabFromParam } = await import('../../src/components/search/SearchResults');
        expect(resultTabFromParam('book')).toBe('work');
    });

    it('卡片视图：一部作品一张卡，版本列在卡里；点展开同样能取全部', async () => {
        window.localStorage.setItem('bim-search-view', 'card');
        const versions = vi.fn();
        mount({ versions });
        await waitFor(() => expect(document.querySelector('.bim-scg-catalog')).toBeTruthy());
        const card = screen.getAllByRole('link', { name: '史記' })[0].closest('.bim-sc--group') as HTMLElement;
        expect(within(card).getByRole('link', { name: '宋建安黃善夫家塾刻本' })).toBeTruthy();
        expect(card.textContent).toContain('刊刻宋');
        fireEvent.click(within(card).getByRole('button', { name: /展開其餘 2 個版本/ }));
        expect(await within(card).findByRole('link', { name: '明嘉靖刻本' })).toBeTruthy();
    });

    it('存储层没有 searchCatalog：退回原来的作品／版本合并列表（不分组）', async () => {
        const t = transportWith();
        delete (t as unknown as { searchCatalog?: unknown }).searchCatalog;
        render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled />);
        const table = (await screen.findAllByRole('table'))[0];
        expect(table.querySelector('.bim-sr-ver')).toBeNull();
    });
});
