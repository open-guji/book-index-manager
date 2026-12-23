/**
 * 搜索页 v4（overview#298）：筛选状态与 URL／Meili filter 往返、左栏、翻页、结果区（表格／卡片／页签／清除）。
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { IndexBrowser } from '../../src/components/IndexBrowser';
import { SearchFiltersPanel } from '../../src/components/search/SearchFiltersPanel';
import { pageWindow, clampPage } from '../../src/components/search/ResultPager';
import { SEARCH_V4_CSS } from '../../src/components/search/search-css';
import {
    EMPTY_FILTERS, buildMeiliFilter, countActiveFilters, filtersFromParams, filtersToParams, sameFilters, typeSupportsFilters,
    DYNASTY_GROUPS, sortFor, type SearchFilters,
} from '../../src/core/search-filters';
import type { IndexStorage } from '../../src/storage/types';
import type { IndexEntry } from '../../src/types';

beforeEach(() => { try { window.localStorage.clear(); } catch { /* ignore */ } });
afterEach(() => { cleanup(); });

const F = (p: Partial<SearchFilters>): SearchFilters => ({ ...EMPTY_FILTERS, ...p });

describe('筛选状态：Meili filter 串', () => {
    it('无筛选＝空串；单值用 =，多值用 IN；「未分類」发空串值', () => {
        expect(buildMeiliFilter(EMPTY_FILTERS, 'work')).toBe('');
        expect(buildMeiliFilter(F({ classification: ['史部'] }), 'work')).toBe('classification = "史部"');
        expect(buildMeiliFilter(F({ classification: ['史部', ''] }), 'work')).toBe('classification IN ["史部", ""]');
        expect(buildMeiliFilter(F({ dynasty: ['清'] }), 'work')).toBe('dynasty = "清"');
    });

    it('朝代分组展开成索引里的实际取值（取并集去重）', () => {
        expect(buildMeiliFilter(F({ dynasty: ['漢'] }), 'work')).toBe('dynasty IN ["漢", "西漢", "東漢"]');
        const two = buildMeiliFilter(F({ dynasty: ['漢', '元'] }), 'entity')!;
        expect(two).toContain('"西漢"');
        expect(two).toContain('"元末明初"');
    });

    it('组合：朝代＋部类＋资源＋存佚用 AND 串起来', () => {
        expect(buildMeiliFilter(F({ dynasty: ['清'], classification: ['集部'], hasImage: true, hasText: true, loss: 'lost' }), 'work'))
            .toBe('dynasty = "清" AND classification = "集部" AND has_image = true AND has_text = true AND loss_status = "lost"');
        expect(buildMeiliFilter(F({ hasCollated: true }), 'work')).toBe('has_collated = true');
    });

    it('存佚：「存」连未标的一起要（缺值默认今存），殘／佚只认明写', () => {
        expect(buildMeiliFilter(F({ loss: 'extant' }), 'work')).toBe('loss_status IN ["extant", ""]');
        expect(buildMeiliFilter(F({ loss: 'partially_extant' }), 'work')).toBe('loss_status = "partially_extant"');
        expect(buildMeiliFilter(F({ loss: 'lost' }), 'work')).toBe('loss_status = "lost"');
    });

    it('各类索引能筛的字段与代理一致：版本不支持部类／存佚／整理本，丛编只有类型；不支持就返回 null（不查、按 0 条）', () => {
        expect(buildMeiliFilter(F({ dynasty: ['宋'], hasImage: true }), 'book')).toContain('has_image = true');
        expect(buildMeiliFilter(F({ classification: ['史部'] }), 'book')).toBeNull();
        expect(buildMeiliFilter(F({ loss: 'extant' }), 'book')).toBeNull();
        expect(buildMeiliFilter(F({ hasCollated: true }), 'book')).toBeNull();
        expect(buildMeiliFilter(F({ dynasty: ['宋'] }), 'collection')).toBeNull();
        expect(buildMeiliFilter(EMPTY_FILTERS, 'collection')).toBe('');
        expect(buildMeiliFilter(F({ dynasty: ['宋'] }), 'entity')).toContain('dynasty');
        expect(typeSupportsFilters('entity', F({ hasImage: true }))).toBe(false);
    });

    it('值里没有引号、反斜杠等会被代理拒绝的字符', () => {
        for (const g of DYNASTY_GROUPS) for (const v of g.values) expect(v).not.toMatch(/["\\\u0000-\u001f]/);
    });
});

describe('站内可阅读口径（GUJI-359）', () => {
    it('hasSiteText：work／book 都支持，写成 has_site_text = true，URL 键 rd，往返不丢', () => {
        expect(buildMeiliFilter(F({ hasSiteText: true }), 'work')).toBe('has_site_text = true');
        expect(buildMeiliFilter(F({ hasSiteText: true }), 'book')).toBe('has_site_text = true');
        expect(buildMeiliFilter(F({ hasSiteText: true }), 'entity')).toBeNull();
        expect(countActiveFilters(F({ hasText: true, hasSiteText: true }))).toBe(2);
        const p = filtersToParams(F({ hasSiteText: true }));
        expect(p.get('rd')).toBe('1');
        expect(filtersFromParams(p).hasSiteText).toBe(true);
        expect(filtersFromParams(new URLSearchParams('txt=1')).hasSiteText).toBe(false);
    });

    it('hasExtText（站外文本）：work／book 支持，写成 has_ext_text = true，URL 键 ext，往返不丢，与站内可阅读互不影响', () => {
        expect(buildMeiliFilter(F({ hasExtText: true }), 'work')).toBe('has_ext_text = true');
        expect(buildMeiliFilter(F({ hasExtText: true }), 'book')).toBe('has_ext_text = true');
        expect(buildMeiliFilter(F({ hasExtText: true }), 'entity')).toBeNull();
        expect(buildMeiliFilter(F({ hasSiteText: true, hasExtText: true }), 'work')).toBe('has_site_text = true AND has_ext_text = true');
        expect(countActiveFilters(F({ hasExtText: true, hasSiteText: true }))).toBe(2);
        const p = filtersToParams(F({ hasExtText: true }));
        expect(p.get('ext')).toBe('1');
        expect(filtersFromParams(p).hasExtText).toBe(true);
        expect(filtersFromParams(new URLSearchParams('rd=1')).hasExtText).toBe(false);
    });

    it('旧链接 txt=1／col=1 仍能打开：读成 hasText，照旧发 has_text 筛选；面板里不再有「有文本」勾选，换成「站外文本」', () => {
        const f = filtersFromParams(new URLSearchParams('txt=1'));
        expect(f.hasText).toBe(true);
        expect(f.hasExtText).toBe(false);
        expect(buildMeiliFilter(f, 'work')).toBe('has_text = true');
        expect(filtersToParams(f).get('txt')).toBe('1');
        render(<SearchFiltersPanel filters={f} onChange={() => {}} />);
        expect(screen.queryByLabelText('有文本')).toBeNull();
        expect(screen.getByLabelText('站內可閱讀')).toBeTruthy();
        expect(screen.getByLabelText('站外文本')).toBeTruthy();
    });

    it('卡片标签：站内有收＝可阅读；仅外链＝文本在外站；老索引（无新字段）仍是「文本」', async () => {
        const mk = (id: string, extra: Partial<IndexEntry>) => ({ id, title: id, type: 'work', path: id, ...extra }) as IndexEntry;
        const { SearchCardGrid } = await import('../../src/components/search/SearchCardGrid');
        const entries = [
            mk('甲', { has_text: true, has_site_text: true, has_ext_text: true }),
            mk('乙', { has_text: true, has_site_text: false, has_ext_text: true }),
            mk('丙', { has_text: true }),
        ];
        const { container } = render(<SearchCardGrid entries={entries} query="" onEntryLinkClick={() => {}} typeName={(t: string) => t} />);
        const cards = Array.from(container.querySelectorAll('.bim-sc')).map(c => c.textContent || '');
        expect(cards[0]).toMatch(/可阅读|可閱讀/);
        expect(cards[1]).toContain('文本在外站');
        expect(cards[1]).not.toMatch(/可阅读|可閱讀/);
        expect(cards[2]).toContain('文本');
        expect(cards[2]).not.toContain('在外站');
    });
});

describe('排序', () => {
    it('sort 进 URL 往返；不认识的键丢掉；不算「筛选」（不计数）', () => {
        const p = filtersToParams(F({ sort: 'era:desc' }));
        expect(p.get('sort')).toBe('era:desc');
        expect(filtersFromParams(p).sort).toBe('era:desc');
        expect(filtersFromParams(new URLSearchParams('sort=completeness:desc')).sort).toBe('');
        expect(countActiveFilters(F({ sort: 'title:asc' }))).toBe(0);
        expect(sameFilters(F({ sort: 'era:asc' }), F({ sort: 'era:desc' }))).toBe(false);
    });

    it('sortFor：丛编没有年代与拼音字段，不带 sort；其余类带', () => {
        expect(sortFor('work', F({ sort: 'era:asc' }))).toBe('era:asc');
        expect(sortFor('entity', F({ sort: 'title:desc' }))).toBe('title:desc');
        expect(sortFor('collection', F({ sort: 'era:asc' }))).toBeUndefined();
        expect(sortFor('work', EMPTY_FILTERS)).toBeUndefined();
    });
});

describe('排序控件（结果区）', () => {
    it('相关度／年代／书名；再点当前项翻转方向；点另一项从升序开始；只换排序留在当前页签', async () => {
        const onFiltersChange = vi.fn();
        const { rerender } = mount({ filters: EMPTY_FILTERS, onFiltersChange });
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
        const group = screen.getByRole('group', { name: '排序' });
        expect(within(group).getByRole('button', { name: '相關度' }).getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(within(group).getByRole('button', { name: '年代' }));
        expect(onFiltersChange).toHaveBeenLastCalledWith(F({ sort: 'era:asc' }));
        rerender(<IndexBrowser transport={transportWith()} hideModeIndicator initialQuery="史記" filtersEnabled filters={F({ sort: 'era:asc' })} onFiltersChange={onFiltersChange} />);
        const era = await within(screen.getByRole('group', { name: '排序' })).findByRole('button', { name: /年代/ });
        expect(era.getAttribute('aria-pressed')).toBe('true');
        expect(era.textContent).toContain('↑');
        fireEvent.click(era);
        expect(onFiltersChange).toHaveBeenLastCalledWith(F({ sort: 'era:desc' }));
        fireEvent.click(within(screen.getByRole('group', { name: '排序' })).getByRole('button', { name: /書名/ }));
        expect(onFiltersChange).toHaveBeenLastCalledWith(F({ sort: 'title:asc' }));
        fireEvent.click(within(screen.getByRole('group', { name: '排序' })).getByRole('button', { name: '相關度' }));
        expect(onFiltersChange).toHaveBeenLastCalledWith(F({ sort: '' }));
    });

    it('「清除全部筛选」不动排序', () => {
        const onChange = vi.fn();
        render(<SearchFiltersPanel filters={F({ dynasty: ['漢'], sort: 'title:asc' })} onChange={onChange} />);
        fireEvent.click(screen.getByText('清除全部篩選'));
        expect(onChange).toHaveBeenLastCalledWith(F({ sort: 'title:asc' }));
    });
});

describe('筛选状态：URL 往返', () => {
    const full = F({ dynasty: ['漢', '唐'], classification: ['史部', ''], hasImage: true, hasText: true, loss: 'partially_extant' });

    it('写出再读回相同；键短而稳定', () => {
        const p = filtersToParams(full);
        expect(p.get('dy')).toBe('漢,唐');
        expect(p.get('cls')).toBe('史部,_');
        expect(p.get('img')).toBe('1');
        expect(p.get('loss')).toBe('partially_extant');
        expect(sameFilters(filtersFromParams(p), full)).toBe(true);
    });

    it('「有文本」合一（用户 10-01）：旧链接的 col=1 读成 hasText，写出只用 txt=1', () => {
        const f = filtersFromParams(new URLSearchParams('col=1'));
        expect(f.hasText).toBe(true);
        expect(f.hasCollated).toBe(false);
        const p = filtersToParams(f);
        expect(p.get('txt')).toBe('1');
        expect(p.get('col')).toBeNull();
    });

    it('保留 URL 里别的参数（q、tab），只动自己的键；清空时把自己的键删干净', () => {
        const p = new URLSearchParams('q=史記&tab=work&dy=清');
        filtersToParams(EMPTY_FILTERS, p);
        expect(p.toString()).toBe('q=%E5%8F%B2%E8%A8%98&tab=work');
    });

    it('认不出的值一律丢掉，被改坏的链接不报错', () => {
        const f = filtersFromParams(new URLSearchParams('dy=漢,火星&cls=乙部,史部&loss=weird&img=yes'));
        expect(f.dynasty).toEqual(['漢']);
        expect(f.classification).toEqual(['史部']);
        expect(f.loss).toBe('');
        expect(f.hasImage).toBe(false);
        expect(countActiveFilters(f)).toBe(2);
    });
});

describe('左栏筛选面板', () => {
    it('四组＋清除；点选触发 onChange（朝代多选、部类勾选、资源勾选、存佚单选）', () => {
        const onChange = vi.fn();
        const { rerender } = render(<SearchFiltersPanel filters={EMPTY_FILTERS} onChange={onChange} />);
        expect(screen.queryByText('清除全部筛选')).toBeNull();
        // 「部类、存佚只适用于作品……」说明已删（overview#337 B5）
        expect(screen.queryByText(/只适用于作品|只適用於作品/)).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: '漢' }));
        expect(onChange).toHaveBeenLastCalledWith(F({ dynasty: ['漢'] }));
        fireEvent.click(screen.getByRole('checkbox', { name: '史部' }));
        expect(onChange).toHaveBeenLastCalledWith(F({ classification: ['史部'] }));
        fireEvent.click(screen.getByRole('checkbox', { name: '有影印' }));
        expect(onChange).toHaveBeenLastCalledWith(F({ hasImage: true }));
        fireEvent.click(screen.getByRole('button', { name: '佚' }));
        expect(onChange).toHaveBeenLastCalledWith(F({ loss: 'lost' }));
        // 存佚说明：只在选「存」时出现（未标注的默认算存）
        expect(screen.queryByText(/默認為存/)).toBeNull();
        rerender(<SearchFiltersPanel filters={F({ dynasty: ['漢'], loss: 'lost' })} onChange={onChange} />);
        expect(screen.queryByText(/默認為存/)).toBeNull();
        rerender(<SearchFiltersPanel filters={F({ loss: 'extant' })} onChange={onChange} />);
        expect(screen.getByText(/默認為存/)).toBeTruthy();
        rerender(<SearchFiltersPanel filters={F({ dynasty: ['漢'], loss: 'lost' })} onChange={onChange} />);
        expect(screen.getByRole('button', { name: '漢' }).getAttribute('aria-pressed')).toBe('true');
        expect(screen.getByRole('button', { name: '佚' }).getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(screen.getByText('清除全部篩選'));
        expect(onChange).toHaveBeenLastCalledWith(EMPTY_FILTERS);
    });

    it('手机「筛选」按钮：有名字、带已选个数、aria-expanded 随开合', () => {
        render(<SearchFiltersPanel filters={F({ dynasty: ['漢', '唐'], hasText: true })} onChange={() => {}} />);
        // 宽屏下这个按钮被样式隐藏（只在窄屏出现，jsdom 里其它用例注入过的样式会让它没有可访问名称），按类名取
        const btn = document.querySelector('.bim-sr-fbtn') as HTMLButtonElement;
        expect(btn.textContent).toMatch(/^篩選/);
        expect(btn.textContent).toContain('3 項已選');
        expect(btn.getAttribute('aria-expanded')).toBe('false');
        const panel = document.getElementById(btn.getAttribute('aria-controls')!)!;
        expect(panel.hasAttribute('data-collapsed')).toBe(true);   // 窄屏默认收起（样式按它隐藏）
        fireEvent.click(btn);
        expect(btn.getAttribute('aria-expanded')).toBe('true');
        expect(panel.hasAttribute('data-collapsed')).toBe(false);
    });

    it('选中朝代的对勾是装饰：CSS 生成内容带空替代文本，不混进按钮的可访问名称', () => {
        expect(SEARCH_V4_CSS).toMatch(/\.bim-sr-chip\[aria-pressed="true"\]::before \{ content: "✓ " \/ "";/);
    });

    it('窄屏样式：收成按钮、表格退成两行、不横向溢出', () => {
        expect(SEARCH_V4_CSS).toMatch(/@media \(max-width: 719px\)[\s\S]*\.bim-sr-fbtn \{[^}]*display: flex/);
        expect(SEARCH_V4_CSS).toMatch(/\.bim-sr-filters\[data-collapsed\] \{ display: none; \}/);
        expect(SEARCH_V4_CSS).toMatch(/\.bim-sr-table thead \{ display: none; \}/);
        expect(SEARCH_V4_CSS).toMatch(/\.bim-sr-tablewrap \{[^}]*overflow-x: auto/);
    });
});

describe('翻页窗口', () => {
    it('首尾与当前±1，其余折成 gap', () => {
        expect(pageWindow(1, 5)).toEqual([1, 2, 'gap', 5]);
        expect(pageWindow(10, 20)).toEqual([1, 'gap', 9, 10, 11, 'gap', 20]);
        expect(pageWindow(1, 1)).toEqual([1]);
        expect(pageWindow(20, 20)).toEqual([1, 'gap', 19, 20]);
    });
});

// ── 结果区 ──

const mk = (id: string, type: IndexEntry['type'], title: string, extra: Partial<IndexEntry> = {}): IndexEntry => ({ id, type, title, ...extra });
const WORKS = [
    mk('w1', 'work', '史記', { author: '司馬遷', dynasty: '西漢', classification: '史部', has_image: true, has_text: true, has_collated: true, juan_count: 130 }),
    mk('w2', 'work', '史記集解', { author: '裴駰', dynasty: '南朝宋', classification: '史部', loss_status: 'lost' }),
];
const BOOKS = [mk('b1', 'book', '宋建安黃善夫家塾刻本', { edition: '刻本', era: '宋', has_image: true })];
const PEOPLE = [mk('p1', 'entity', '司馬遷', { birth_year: -145, death_year: -86, dynasty: '西漢' })];

function transportWith(spy?: { all?: ReturnType<typeof vi.fn>; search?: ReturnType<typeof vi.fn> }): IndexStorage {
    const base = {
        loadEntries: async () => ({ entries: [], total: 0, page: 1, pageSize: 50 }),
        getItem: async () => null,
        saveItem: async () => { throw new Error('x'); },
        deleteItem: async () => { throw new Error('x'); },
        generateId: async () => { throw new Error('x'); },
        getCounts: async () => ({ works: 0, books: 0, collections: 0, entities: 0, resourceCounts: { hasText: 0, hasImage: 0 }, subtypeStats: {} }),
    };
    return {
        ...base,
        supportsSearchFilters: true,
        searchAll: async (q: string, limit?: number, filters?: SearchFilters) => {
            spy?.all?.(q, limit, filters);
            return { works: WORKS, books: BOOKS, collections: [], entities: PEOPLE, totalWorks: 120, totalBooks: 1, totalCollections: 0, totalEntities: 1 };
        },
        search: async (q: string, type: string, opts: { page?: number; pageSize?: number; filters?: SearchFilters }) => {
            spy?.search?.(q, type, opts);
            return { entries: type === 'work' ? WORKS : [], total: type === 'work' ? 120 : 0, page: opts.page ?? 1, pageSize: opts.pageSize ?? 50 };
        },
    } as unknown as IndexStorage;
}

function mount(props: Partial<React.ComponentProps<typeof IndexBrowser>> = {}, spy?: Parameters<typeof transportWith>[0]) {
    return render(
        <IndexBrowser
            transport={transportWith(spy)}
            hideModeIndicator
            initialQuery="史記"
            filtersEnabled
            {...props}
        />,
    );
}

describe('IndexBrowser（filtersEnabled）结果区', () => {
    it('默认表格：六列表头、责任者／年代／部类取自条目、资源小标签、佚字标；类型页签带条数', async () => {
        mount();
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
        const heads = within(screen.getByRole('table')).getAllByRole('columnheader').map(h => h.textContent);
        expect(heads).toEqual(['題名', '類型', '責任者', '年代', '部類', '資源']);
        const row = screen.getByRole('link', { name: '史記' }).closest('tr')!;
        expect(row.textContent).toContain('司馬遷');
        expect(row.textContent).toContain('西漢');
        expect(row.textContent).toContain('史部');
        expect(row.textContent).toContain('影印');
        // 「全文」「整理本」合成一个「文本」标签（用户 10-01）
        expect(row.querySelectorAll('.bim-sr-tag').length).toBe(2);
        expect(row.textContent).toContain('文本');
        expect(row.textContent).not.toMatch(/全文|整理本/);
        expect(screen.queryByRole('checkbox', { name: /整理本|全文/ })).toBeNull();
        expect(screen.getByRole('link', { name: '史記集解' }).closest('tr')!.textContent).toContain('佚');
        // 没有的列写「—」，不编造
        expect(screen.getByRole('link', { name: '宋建安黃善夫家塾刻本' }).closest('tr')!.textContent).toContain('—');
        const tabs = screen.getByRole('group', { name: /結果分類|结果分类/ });
        expect(within(tabs).getByRole('button', { name: /全部/ }).textContent).toContain('122');
        expect(within(tabs).getByRole('button', { name: /書目/ }).textContent).toContain('121');
    });

    it('表格／卡片切换：选择存 localStorage，重新挂载仍是卡片', async () => {
        const { unmount } = mount();
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
        fireEvent.click(screen.getByRole('button', { name: '卡片' }));
        expect(screen.queryByRole('table')).toBeNull();
        expect(document.querySelectorAll('.bim-sc').length).toBeGreaterThan(0);
        expect(window.localStorage.getItem('bim-search-view')).toBe('card');
        unmount();
        mount();
        await waitFor(() => expect(document.querySelectorAll('.bim-sc').length).toBeGreaterThan(0));
        expect(screen.getByRole('button', { name: '卡片' }).getAttribute('aria-pressed')).toBe('true');
    });

    it('存储读写抛错时视图切换仍可用（只在本页生效）', async () => {
        const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
        mount();
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
        expect(() => fireEvent.click(screen.getByRole('button', { name: '卡片' }))).not.toThrow();
        expect(document.querySelectorAll('.bim-sc').length).toBeGreaterThan(0);
        spy.mockRestore();
    });

    it('带筛选搜索：searchAll 收到 filters；「筛出 N 条」与已选小标签；点小标签取消一项', async () => {
        const all = vi.fn();
        const onFiltersChange = vi.fn();
        mount({ filters: F({ dynasty: ['漢'], classification: ['史部'] }), onFiltersChange }, { all });
        await waitFor(() => expect(all).toHaveBeenCalled());
        expect(all.mock.calls[0][2]).toEqual(F({ dynasty: ['漢'], classification: ['史部'] }));
        expect(await screen.findByText('篩出 122 條')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: '取消篩選：漢' }));
        expect(onFiltersChange).toHaveBeenLastCalledWith(F({ classification: ['史部'] }));
    });

    it('点作品页签：走 search(type, {page:1,pageSize:50,filters})，出翻页；点第 2 页请求第 2 页', async () => {
        const search = vi.fn();
        mount({ filters: F({ hasImage: true }) }, { search });
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
        fireEvent.click(within(screen.getByRole('group', { name: /結果分類|结果分类/ })).getByRole('button', { name: /書目/ }));
        await waitFor(() => expect(search).toHaveBeenCalledWith('史記', 'work', { page: 1, pageSize: 50, filters: F({ hasImage: true }) }));
        const pager = await screen.findByRole('navigation', { name: '翻頁' });
        expect(pager.textContent).toContain('共 120 條 · 每頁 50 條 · 第 1 / 3 頁');
        fireEvent.click(within(pager).getByRole('button', { name: '2' }));
        await waitFor(() => expect(search).toHaveBeenLastCalledWith('史記', 'work', { page: 2, pageSize: 50, filters: F({ hasImage: true }) }));
        expect(within(pager).getByRole('button', { name: '2' }).getAttribute('aria-current')).toBe('page');
    });

    it('筛选变了：回到「全部」第 1 页并重新请求', async () => {
        const search = vi.fn();
        const all = vi.fn();
        const { rerender } = mount({ filters: EMPTY_FILTERS }, { all, search });
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
        fireEvent.click(within(screen.getByRole('group', { name: /結果分類|结果分类/ })).getByRole('button', { name: /書目/ }));
        await waitFor(() => expect(search).toHaveBeenCalled());
        rerender(<IndexBrowser transport={transportWith({ all, search })} hideModeIndicator initialQuery="史記" filtersEnabled filters={F({ loss: 'extant' })} />);
        await waitFor(() => expect(all).toHaveBeenLastCalledWith('史記', 5, F({ loss: 'extant' })));
        expect(within(screen.getByRole('group', { name: /結果分類|结果分类/ })).getByRole('button', { name: /全部/ }).getAttribute('aria-pressed')).toBe('true');
    });

    it('空结果：有筛选用设计稿文案（减少筛选、切换繁简），不含「按相关度／只看有影印」', async () => {
        const t = transportWith();
        (t as unknown as { searchAll: unknown }).searchAll = async () => ({ works: [], books: [], collections: [], entities: [], totalWorks: 0, totalBooks: 0, totalCollections: 0, totalEntities: 0 });
        render(<IndexBrowser transport={t} hideModeIndicator initialQuery="鑰" filtersEnabled filters={F({ dynasty: ['明'] })} />);
        expect(await screen.findByText(/沒有找到匹配的條目。試試更短的書名、減少篩選，或切換繁 \/ 簡。/)).toBeTruthy();
        expect(document.body.textContent).not.toMatch(/按相關度|按相关度|只看有影印/);
    });

    it('不开 filtersEnabled：行为与以前一致（无左栏筛选、无表格）', async () => {
        render(<IndexBrowser transport={transportWith()} hideModeIndicator initialQuery="史記" />);
        await waitFor(() => expect(document.body.textContent).toContain('史記'));
        expect(document.querySelector('.bim-sr-layout')).toBeNull();
        expect(screen.queryByRole('table')).toBeNull();
    });
});

describe('筛选的本地镜像', () => {
    it('点一下立刻亮（不等宿主把它写进 URL）；宿主传来的值变了再以宿主为准', async () => {
        const onFiltersChange = vi.fn();   // 宿主没回传新值（模拟 URL 还没更新）
        const { rerender } = mount({ filters: EMPTY_FILTERS, onFiltersChange });
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
        fireEvent.click(screen.getByRole('checkbox', { name: '史部' }));
        expect((screen.getByRole('checkbox', { name: '史部' }) as HTMLInputElement).checked).toBe(true);
        expect(onFiltersChange).toHaveBeenCalledWith(F({ classification: ['史部'] }));
        // 后退：宿主传回无筛选 → 界面跟着还原
        rerender(<IndexBrowser transport={transportWith()} hideModeIndicator initialQuery="史記" filtersEnabled filters={F({ hasExtText: true })} onFiltersChange={onFiltersChange} />);
        await waitFor(() => expect((screen.getByRole('checkbox', { name: '站外文本' }) as HTMLInputElement).checked).toBe(true));
        expect((screen.getByRole('checkbox', { name: '史部' }) as HTMLInputElement).checked).toBe(false);
    });
});

describe('存储层不认筛选（没声明 supportsSearchFilters）', () => {
    it('不显示筛选栏与排序控件，也不把 filters 交给它（免得显示「筛了但没筛」的结果）；表格／卡片视图照常', async () => {
        const all = vi.fn();
        const t = transportWith({ all });
        (t as unknown as { supportsSearchFilters?: boolean }).supportsSearchFilters = undefined;
        render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled filters={F({ dynasty: ['漢'], sort: 'era:asc' })} />);
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
        expect(document.querySelector('.bim-sr-aside')).toBeNull();
        expect(screen.queryByRole('group', { name: '排序' })).toBeNull();
        expect(screen.queryByText('清除全部篩選')).toBeNull();
        expect(all.mock.calls[0][2]).toEqual(EMPTY_FILTERS);
        expect(screen.getByRole('button', { name: '卡片' })).toBeTruthy();
    });
});

describe('类型页签当页没有条目', () => {
    it('这一类的分页请求返回 0 条而「全部」总数为正：给空状态并可回到「全部」，不留白', async () => {
        const t = transportWith();
        (t as unknown as { search: unknown }).search = async (_q: string, _ty: string, o: { page?: number }) => ({ entries: [], total: 0, page: o.page ?? 1, pageSize: 50 });
        render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled />);
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
        fireEvent.click(within(screen.getByRole('group', { name: /結果分類|结果分类/ })).getByRole('button', { name: /書目/ }));
        expect(await screen.findByText(/未找到與「史記」相關的結果/)).toBeTruthy();
        fireEvent.click(document.querySelector('.bim-sr-empty .bim-sr-clear') as HTMLElement);
        await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
    });

    it('clampPage：越界的页码钳到 [1, 最后一页]，总数 0 时是 1', () => {
        expect(clampPage(9, 120, 50)).toBe(3);
        expect(clampPage(0, 120, 50)).toBe(1);
        expect(clampPage(2, 120, 50)).toBe(2);
        expect(clampPage(5, 0, 50)).toBe(1);
        expect(clampPage(2, 50, 50)).toBe(1);
    });
});

describe('命中数封顶（overview#359 P2-9）', () => {
    it('formatHitCount：到 1000 写「1,000+」，以下照实', async () => {
        const { formatHitCount } = await import('../../src/components/search/SearchResults');
        expect(formatHitCount(1000)).toBe('1,000+');
        expect(formatHitCount(1200)).toBe('1,000+');
        expect(formatHitCount(999)).toBe('999');
        expect(formatHitCount(0)).toBe('0');
    });

    it('作品封顶：页签写「作品 1,000+」、「全部」加「+」；点进去翻页也写「共 1,000+ 條」', async () => {
        const t = transportWith();
        (t as unknown as { searchAll: unknown }).searchAll = async () => ({
            works: WORKS, books: BOOKS, collections: [], entities: PEOPLE, totalWorks: 1000, totalBooks: 1, totalCollections: 0, totalEntities: 632,
        });
        (t as unknown as { search: unknown }).search = async (_q: string, _ty: string, o: { page?: number }) => ({ entries: WORKS, total: 1000, page: o.page ?? 1, pageSize: 50 });
        render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled />);
        const tabs = await screen.findByRole('group', { name: /結果分類|结果分类/ });
        expect(within(tabs).getByRole('button', { name: /書目/ }).textContent).toContain('1,000+');
        expect(within(tabs).getByRole('button', { name: /人物/ }).textContent).toContain('632');
        expect(within(tabs).getByRole('button', { name: /人物/ }).textContent).not.toContain('+');
        expect(within(tabs).getByRole('button', { name: /全部/ }).textContent).toContain('1,633+');
        fireEvent.click(within(tabs).getByRole('button', { name: /書目/ }));
        const pager = await screen.findByRole('navigation', { name: '翻頁' });
        expect(pager.textContent).toContain('共 1,000+ 條');
        expect(pager.textContent).toContain('第 1 / 40 頁');
    });
});

describe('页签切换：加载态、不挂旧结果（overview#359 P2-2）', () => {
    it('从「人物」切「作品」：人物条目立即撤下、出「加载中」，作品结果到了再换上', async () => {
        const t = transportWith();
        let release!: () => void;
        const gate = new Promise<void>((r) => { release = r; });
        (t as unknown as { search: unknown }).search = (_q: string, ty: string, o: { page?: number }) => ty === 'entity'
            ? Promise.resolve({ entries: PEOPLE, total: 1, page: o.page ?? 1, pageSize: 50 })
            : gate.then(() => ({ entries: WORKS, total: 120, page: o.page ?? 1, pageSize: 50 }));
        render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled />);
        const tabs = await screen.findByRole('group', { name: /結果分類|结果分类/ });
        fireEvent.click(within(tabs).getByRole('button', { name: /人物/ }));
        expect(await screen.findByRole('link', { name: '司馬遷' })).toBeTruthy();
        fireEvent.click(within(tabs).getByRole('button', { name: /書目/ }));
        expect(screen.queryByRole('link', { name: '司馬遷' })).toBeNull();
        expect(screen.getByRole('status').textContent).toMatch(/加載中|加载中/);
        release();
        expect(await screen.findByRole('link', { name: '史記集解' })).toBeTruthy();
        expect(screen.queryByText(/加載中|加载中/)).toBeNull();
    });
});

describe('页签进地址（overview#359 P2-3）', () => {
    it('resultTabFromParam：单复数都认，认不出回「全部」；resultTabToParam：「全部」不进地址', async () => {
        const { resultTabFromParam, resultTabToParam } = await import('../../src/components/search/SearchResults');
        expect(resultTabFromParam('works')).toBe('work');
        // 作品与版本合并成「書目」页签：旧链接 ?tab=book 落到它
        expect(resultTabFromParam('book')).toBe('work');
        expect(resultTabFromParam('Entities')).toBe('entity');
        expect(resultTabFromParam('collection')).toBe('collection');
        expect(resultTabFromParam('x')).toBe('all');
        expect(resultTabFromParam(null)).toBe('all');
        expect(resultTabToParam('all')).toBeNull();
        expect(resultTabToParam('work')).toBe('work');
    });

    it('受控：宿主给 resultTab 就直接打开那一类；切页签回调 onResultTabChange', async () => {
        const search = vi.fn();
        const onResultTabChange = vi.fn();
        mount({ resultTab: 'work', onResultTabChange }, { search });
        expect(await screen.findByRole('link', { name: '史記集解' })).toBeTruthy();
        expect(search.mock.calls.some(([, ty]) => ty === 'work')).toBe(true);
        const tabs = screen.getByRole('group', { name: /結果分類|结果分类/ });
        expect(within(tabs).getByRole('button', { name: /書目/ }).getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(within(tabs).getByRole('button', { name: /全部/ }));
        expect(onResultTabChange).toHaveBeenLastCalledWith('all');
    });

    it('换了筛选：组件自己回「全部」，不回调宿主（宿主改地址时自己去掉 tab）', async () => {
        const onResultTabChange = vi.fn();
        const { rerender } = mount({ resultTab: 'work', onResultTabChange });
        await screen.findByRole('link', { name: '史記集解' });
        rerender(<IndexBrowser transport={transportWith()} hideModeIndicator initialQuery="史記" filtersEnabled
            filters={F({ dynasty: ['漢'] })} resultTab="work" onResultTabChange={onResultTabChange} />);
        await waitFor(() => expect(within(screen.getByRole('group', { name: /結果分類|结果分类/ })).getByRole('button', { name: /全部/ }).getAttribute('aria-pressed')).toBe('true'));
        expect(onResultTabChange).not.toHaveBeenCalled();
    });
});

describe('受控页签下翻页（overview#359 P2-3 回归）', () => {
    it('点页签后宿主才把 resultTab 改成同一类（地址 replace 晚到）：已翻到的第 2 页不被打回第 1 页', async () => {
        const search = vi.fn();
        const t = transportWith({ search });
        (t as unknown as { search: unknown }).search = async (q: string, ty: string, o: { page?: number; pageSize?: number }) => {
            search(q, ty, o);
            const p = o.page ?? 1;
            return { entries: ty === 'work' ? [mk(`w-p${p}`, 'work', `第${p}頁首條`)] : [], total: 120, page: p, pageSize: 50 };
        };
        const onResultTabChange = vi.fn();
        const { rerender } = render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="all" onResultTabChange={onResultTabChange} />);
        const tabs = await screen.findByRole('group', { name: /結果分類|结果分类/ });
        fireEvent.click(within(tabs).getByRole('button', { name: /書目/ }));
        expect(onResultTabChange).toHaveBeenLastCalledWith('work');
        // 宿主还没把地址改过来时，读者已经翻到第 2 页
        const pager = await screen.findByRole('navigation', { name: '翻頁' });
        fireEvent.click(within(pager).getByRole('button', { name: '2' }));
        expect(await screen.findByRole('link', { name: '第2頁首條' })).toBeTruthy();
        // 地址 replace 落地：resultTab 追上界面（同一类）
        rerender(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" onResultTabChange={onResultTabChange} />);
        await new Promise((r) => setTimeout(r, 50));
        expect(screen.getByRole('link', { name: '第2頁首條' })).toBeTruthy();
        expect(within(screen.getByRole('navigation', { name: '翻頁' })).getByRole('button', { name: '2' }).getAttribute('aria-current')).toBe('page');
        expect(search.mock.calls.at(-1)?.[2]).toMatchObject({ page: 2 });
    });

    it('宿主把页签改成另一类（后退、改地址）：照旧切过去并回第 1 页', async () => {
        const t = transportWith();
        (t as unknown as { search: unknown }).search = async (_q: string, ty: string, o: { page?: number }) => ({
            entries: ty === 'work' ? [mk(`w-p${o.page ?? 1}`, 'work', `第${o.page ?? 1}頁首條`)] : PEOPLE, total: 120, page: o.page ?? 1, pageSize: 50,
        });
        const { rerender } = render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" />);
        const pager = await screen.findByRole('navigation', { name: '翻頁' });
        fireEvent.click(within(pager).getByRole('button', { name: '2' }));
        await screen.findByRole('link', { name: '第2頁首條' });
        rerender(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="entity" />);
        expect(await screen.findByRole('link', { name: '司馬遷' })).toBeTruthy();
        const tabs = screen.getByRole('group', { name: /結果分類|结果分类/ });
        expect(within(tabs).getByRole('button', { name: /人物/ }).getAttribute('aria-pressed')).toBe('true');
    });
});

describe('页码进地址（受控 resultPage）', () => {
    const pagedTransport = (search = vi.fn()) => {
        const t = transportWith();
        (t as unknown as { search: unknown }).search = async (q: string, ty: string, o: { page?: number; pageSize?: number }) => {
            search(q, ty, o);
            const p = o.page ?? 1;
            return { entries: ty === 'work' ? [mk(`w-p${p}`, 'work', `第${p}頁首條`)] : PEOPLE, total: 120, page: p, pageSize: 50 };
        };
        return t;
    };

    it('宿主给 resultPage=2：直接打开第 2 页', async () => {
        const search = vi.fn();
        render(<IndexBrowser transport={pagedTransport(search)} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" resultPage={2} />);
        expect(await screen.findByRole('link', { name: '第2頁首條' })).toBeTruthy();
        expect(search.mock.calls.filter(([, ty]) => ty === 'work').every(([, , o]) => o.page === 2)).toBe(true);
    });

    it('点页码：回调 onResultPageChange，结果区已滚出视口时滚回顶部', async () => {
        const onResultPageChange = vi.fn();
        const scroll = vi.fn();
        const proto = HTMLElement.prototype as unknown as { scrollIntoView?: unknown };
        const prev = proto.scrollIntoView;
        proto.scrollIntoView = scroll;
        render(<IndexBrowser transport={pagedTransport()} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" resultPage={1} onResultPageChange={onResultPageChange} />);
        const pager = await screen.findByRole('navigation', { name: '翻頁' });
        const main = document.querySelector('.bim-sr-main') as HTMLElement;
        main.getBoundingClientRect = () => ({ top: -400 } as DOMRect);
        fireEvent.click(within(pager).getByRole('button', { name: '2' }));
        expect(onResultPageChange).toHaveBeenLastCalledWith(2);
        // instant：不随宿主的 scroll-behavior: smooth 慢慢滑
        expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
        expect(await screen.findByRole('link', { name: '第2頁首條' })).toBeTruthy();
        // 结果区顶在视口内：不滚
        scroll.mockClear();
        main.getBoundingClientRect = () => ({ top: 120 } as DOMRect);
        fireEvent.click(within(screen.getByRole('navigation', { name: '翻頁' })).getByRole('button', { name: '3' }));
        expect(scroll).not.toHaveBeenCalled();
        proto.scrollIntoView = prev;
    });

    it('地址追上界面（同一页）不动；宿主改成别的页（后退）就跟过去', async () => {
        const t = pagedTransport();
        const { rerender } = render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" resultPage={1} />);
        const pager = await screen.findByRole('navigation', { name: '翻頁' });
        fireEvent.click(within(pager).getByRole('button', { name: '2' }));
        await screen.findByRole('link', { name: '第2頁首條' });
        rerender(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" resultPage={2} />);
        await new Promise((r) => setTimeout(r, 30));
        expect(screen.getByRole('link', { name: '第2頁首條' })).toBeTruthy();
        rerender(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" resultPage={3} />);
        expect(await screen.findByRole('link', { name: '第3頁首條' })).toBeTruthy();
    });

    it('切页签：组件回第 1 页、不回调页码（宿主改地址时自己去掉 page）', async () => {
        const onResultPageChange = vi.fn();
        render(<IndexBrowser transport={pagedTransport()} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" resultPage={3} onResultPageChange={onResultPageChange} />);
        await screen.findByRole('link', { name: '第3頁首條' });
        fireEvent.click(within(screen.getByRole('group', { name: /結果分類|结果分类/ })).getByRole('button', { name: /人物/ }));
        expect(await screen.findByRole('link', { name: '司馬遷' })).toBeTruthy();
        expect(onResultPageChange).not.toHaveBeenCalled();
    });

    it('后退到「另一类的第 2 页」：页签与页码一起跟', async () => {
        const t = pagedTransport();
        const { rerender } = render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="entity" resultPage={1} />);
        await screen.findByRole('link', { name: '司馬遷' });
        rerender(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" resultPage={2} />);
        expect(await screen.findByRole('link', { name: '第2頁首條' })).toBeTruthy();
    });
});

describe('书目页签（作品＋版本合并）', () => {
    it('searchCatalogPage：作品在前、版本在后，跨页边界拼成连续的一页，总数＝作品＋版本', async () => {
        const { searchCatalogPage } = await import('../../src/components/search/SearchResults');
        const mkAll = (ty: string, n: number) => Array.from({ length: n }, (_, i) => mk(`${ty}${i}`, ty as 'work' | 'book', `${ty}${i}`));
        const WN = 7, BN = 6, SIZE = 5;
        const transport = {
            search: async (_q: string, ty: string, o: { page?: number; pageSize?: number }) => {
                const all = ty === 'work' ? mkAll('work', WN) : mkAll('book', BN);
                const p = o.page ?? 1, sz = o.pageSize ?? SIZE;
                return { entries: all.slice((p - 1) * sz, p * sz), total: all.length, page: p, pageSize: sz };
            },
        } as unknown as Parameters<typeof searchCatalogPage>[0];
        const f = {} as Parameters<typeof searchCatalogPage>[4];
        const p1 = await searchCatalogPage(transport, 'q', 1, SIZE, f);
        expect(p1.entries.map(e => e.id)).toEqual(['work0', 'work1', 'work2', 'work3', 'work4']);
        expect(p1.total).toBe(13);
        const p2 = await searchCatalogPage(transport, 'q', 2, SIZE, f);   // 作品最后 2 条＋版本前 3 条
        expect(p2.entries.map(e => e.id)).toEqual(['work5', 'work6', 'book0', 'book1', 'book2']);
        const p3 = await searchCatalogPage(transport, 'q', 3, SIZE, f);
        expect(p3.entries.map(e => e.id)).toEqual(['book3', 'book4', 'book5']);
    });

    it('表格：版本行题名下带「版本」，年代列标成书／刊刻', async () => {
        const t = transportWith();
        (t as unknown as { search: unknown }).search = async (_q: string, ty: string) => ({
            entries: ty === 'book' ? BOOKS : ty === 'work' ? WORKS.slice(0, 1) : [], total: ty === 'book' ? 1 : ty === 'work' ? 1 : 0, page: 1, pageSize: 50,
        });
        render(<IndexBrowser transport={t} hideModeIndicator initialQuery="史記" filtersEnabled resultTab="work" />);
        const table = await screen.findByRole('table');
        expect(within(table).getByText('刻本')).toBeTruthy();
        expect(within(table).getAllByText('刊刻').length).toBeGreaterThan(0);
        expect(within(table).getAllByText(/成書|成书/).length).toBeGreaterThan(0);
    });
});
