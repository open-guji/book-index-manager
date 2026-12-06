/**
 * 正文实体标注（overview#389 E1）：entity.json 适配、偏移换算、切分、EntityText 交互。
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
    adaptEntityJson,
    bookIndexUriToId,
    remapPlainOffsets,
    segmentEntities,
    type EntitySpan,
} from '../../src/core/entity-annotations';
import {
    EntityText,
    ENTITY_TEXT_CSS,
    summaryFromItem,
    transportSummaryLoader,
} from '../../src/components/EntityText';
import { LocaleProvider } from '../../src/i18n';

/** build_entity_json() 的输出形状（open-guji-cv render/entity_extract.py） */
const ENTITY_JSON = {
    $schema: 'https://open-guji.org/schema/entity/v0.1.json',
    version: '0.1.0',
    book_id: 'B1',
    volume: 1,
    metadata: { title: '漢書藝文志', creator: 'qwen-plus:ner_v1', base_edition: 'original' },
    stats: { total_entities: 3, matched: 2, new_candidates: 1 },
    entities: [
        {
            id: 'e0002', type: 'people', text: '劉向',
            anchor: { start: '1:1:4', end: '1:1:5' },
            span: { start_offset: 3, end_offset: 5 },
            target: { status: 'matched', entity_id: 'p1abc', canonical_name: '劉向', href: 'book-index://Entity/p1abc' },
            source: 'llm:qwen-plus',
        },
        {
            id: 'e0001', type: 'work', text: '別録',
            anchor: { start: '1:1:6', end: '1:1:7' },
            span: { start_offset: 5, end_offset: 7 },
            target: { status: 'matched', canonical_name: '別錄', href: 'book-index://Work/w9xyz' },
        },
        {
            id: 'e0003', type: 'place', text: '齊',
            anchor: { start: '1:1:11', end: '1:1:11' },
            span: { start_offset: 10, end_offset: 11 },
            target: { status: 'new_candidate', canonical_name: '齊' },
            confidence: 0.8,
        },
        { id: 'bad', type: 'people', text: 'x', span: { start_offset: 3, end_offset: 3 }, target: {} },
    ],
};

// 纯字：師古曰劉向別録云服氏齊人（偏移 0..11；劉向 3–5、別録 5–7、齊 10）
const PUNCTUATED = '師古曰：「劉向《別録》云：服氏，齊人。」';

describe('bookIndexUriToId', () => {
    it('book-index:// 各类 URI 转成站内 id', () => {
        expect(bookIndexUriToId('book-index://Work/w9xyz')).toBe('w9xyz');
        expect(bookIndexUriToId('book-index://Entity/p1abc/')).toBe('p1abc');
        expect(bookIndexUriToId('book-index://abc123')).toBe('abc123');
        expect(bookIndexUriToId('bid:\\\\abc123')).toBe('abc123');
        expect(bookIndexUriToId(' abc123 ')).toBe('abc123');
    });
    it('认不出的返回 null', () => {
        expect(bookIndexUriToId('https://example.com/x')).toBeNull();
        expect(bookIndexUriToId('')).toBeNull();
        expect(bookIndexUriToId(undefined)).toBeNull();
    });
});

describe('adaptEntityJson', () => {
    const spans = adaptEntityJson(ENTITY_JSON);

    it('按起点排序，丢弃非法区间', () => {
        expect(spans.map(s => s.key)).toEqual(['e0002', 'e0001', 'e0003']);
    });
    it('类别映射：people→people（旧 person 也读作 people），work→work，place→place', () => {
        expect(spans.map(s => s.kind)).toEqual(['people', 'work', 'place']);
    });
    it('matched 取 entity_id，没有就从 href 解析；new_candidate 不给 targetId', () => {
        expect(spans[0].targetId).toBe('p1abc');
        expect(spans[1].targetId).toBe('w9xyz');
        expect(spans[2].targetId).toBeUndefined();
        expect(spans[2].confidence).toBe(0.8);
        expect(spans[1].canonicalName).toBe('別錄');
    });
    it('直接给 entities 数组、或不认识的输入', () => {
        expect(adaptEntityJson(ENTITY_JSON.entities)).toHaveLength(3);
        expect(adaptEntityJson(null)).toEqual([]);
        expect(adaptEntityJson({ foo: 1 })).toEqual([]);
        expect(adaptEntityJson([{ type: 'office', start_offset: 0, end_offset: 2 }])[0]).toMatchObject({ kind: 'office', key: 'e0' });
        expect(adaptEntityJson([{ type: 'reign', start_offset: 0, end_offset: 2 }])[0]).toMatchObject({ kind: 'reign', key: 'e0' });
        expect(adaptEntityJson([{ type: '???', start_offset: 0, end_offset: 2 }])[0].kind).toBe('other');
    });
});

describe('remapPlainOffsets', () => {
    it('纯字偏移换算成带标点正文的下标', () => {
        const mapped = remapPlainOffsets(PUNCTUATED, adaptEntityJson(ENTITY_JSON));
        expect(mapped.map(s => PUNCTUATED.slice(s.start, s.end))).toEqual(['劉向', '別録', '齊']);
    });
    it('plainBase：本段只是整卷的一部分；超出本段的区间丢弃', () => {
        const part = '服氏，齊人。';  // 整卷纯字下标 8 起
        const mapped = remapPlainOffsets(part, adaptEntityJson(ENTITY_JSON), 8);
        expect(mapped.map(s => part.slice(s.start, s.end))).toEqual(['齊']);
    });
});

describe('segmentEntities', () => {
    const sp = (start: number, end: number, extra: Partial<EntitySpan> = {}): EntitySpan =>
        ({ key: `k${start}`, kind: 'people', start, end, ...extra });

    it('按区间切成文字 / 实体片段，拼回原文不变', () => {
        const text = '甲乙丙丁戊';
        const segs = segmentEntities(text, [sp(1, 3), sp(4, 5)]);
        expect(segs.map(s => [s.type, s.text])).toEqual([
            ['text', '甲'], ['entity', '乙丙'], ['text', '丁'], ['entity', '戊'],
        ]);
        expect(segs.map(s => s.text).join('')).toBe(text);
    });
    it('重叠时保留先开始的（同起点取长的）', () => {
        const segs = segmentEntities('甲乙丙丁', [sp(1, 2), sp(0, 3), sp(2, 4)]);
        expect(segs.filter(s => s.type === 'entity').map(s => s.text)).toEqual(['甲乙丙']);
    });
    it('偏移与原文对不上时就近找回，找不到丢弃', () => {
        const segs = segmentEntities('某某曰司馬遷著書', [
            sp(2, 4, { text: '司馬遷' }),
            sp(0, 1, { text: '班固' }),
        ]);
        expect(segs.filter(s => s.type === 'entity').map(s => s.text)).toEqual(['司馬遷']);
    });
    it('越界的区间截到正文范围', () => {
        const segs = segmentEntities('甲乙', [sp(1, 9)]);
        expect(segs.map(s => s.text)).toEqual(['甲', '乙']);
    });
});

describe('summaryFromItem', () => {
    it('人物：取 primary_name、朝代、生卒、籍贯、提要', () => {
        const s = summaryFromItem('p1', {
            type: 'entity', primary_name: '劉向', title: '劉向', dynasty: '西漢',
            dates: { birth: -77, death: -6 }, native_place: '沛縣',
            description: { text: '字子政，本名更生。'.repeat(20) },
        });
        expect(s.title).toBe('劉向');
        expect(s.id).toBe('p1');
        expect(s.meta).toBe('西漢 · -77–-6 · 沛縣');
        expect(Array.from(s.description!).length).toBe(121);
        expect(s.description!.endsWith('…')).toBe(true);
    });
    it('作品：作者行', () => {
        const s = summaryFromItem('w1', {
            type: 'work', title: '別錄', authors: [{ name: '劉向', dynasty: '漢', role: '撰' }],
        });
        expect(s.meta).toBe('〔漢〕劉向撰');
        expect(s.description).toBeUndefined();
    });
});

function makeTransport(items: Record<string, Record<string, unknown>>) {
    return { getItem: vi.fn(async (id: string) => items[id] ?? null) };
}

describe('transportSummaryLoader', () => {
    it('getItem 取不到时退到 getEntry', async () => {
        const load = transportSummaryLoader({
            getItem: async () => null,
            getEntry: async (id: string) => ({ id, type: 'work', title: '史記', author: '司馬遷' }),
        });
        expect(await load('w1')).toMatchObject({ title: '史記', meta: '司馬遷' });
    });
});

describe('<EntityText>', () => {
    const spans = adaptEntityJson(ENTITY_JSON);

    it('画线：人名直线、书名波浪（补隐藏书名号）、未收录不成链接；文字不丢', () => {
        const { container } = render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" />);
        expect(container.textContent).toBe(ENTITY_TEXT_CSS + PUNCTUATED);
        const person = container.querySelector('a.bim-et-people')!;
        expect(person.textContent).toBe('劉向');
        expect(person.getAttribute('href')).toBe('/item/p1abc');
        const work = container.querySelector('a.bim-et-work')!;
        expect(work.getAttribute('href')).toBe('/item/w9xyz');
        // 正文已带《》，不再补隐藏书名号
        expect(work.querySelector('.bim-et-sr')).toBeNull();
        const place = container.querySelector('.bim-et-place')!;
        expect(place.tagName).toBe('SPAN');
        expect(place.textContent).toBe('齊');
        expect(container.querySelector('style')!.textContent).toBe(ENTITY_TEXT_CSS);
    });

    it('正文无书名号时，书名补上视觉隐藏的《》（复制仍带书名号）', () => {
        const { container } = render(
            <EntityText text="讀史記" entities={[{ key: 'a', kind: 'work', start: 1, end: 3, targetId: 'w1' }]} injectStyles={false} />,
        );
        expect(container.querySelector('a.bim-et-work')!.textContent).toBe('《史記》');
        expect(container.querySelectorAll('.bim-et-work .bim-et-sr')).toHaveLength(2);
        expect(container.querySelector('style')).toBeNull();
    });

    it('悬停出卡并取摘要；移开收起；同一 transport 只取一次', async () => {
        vi.useFakeTimers();
        try {
            const transport = makeTransport({
                p1abc: { type: 'entity', primary_name: '劉向', dynasty: '西漢', description: { text: '經學家、目錄學家。' } },
            });
            render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" transport={transport} hoverDelayMs={200} />);
            const link = screen.getByRole('link', { name: '劉向' });
            fireEvent.mouseEnter(link.parentElement!);
            expect(screen.queryByRole('tooltip')).toBeNull();
            await act(async () => { vi.advanceTimersByTime(200); });
            const card = screen.getByRole('tooltip');
            expect(card.textContent).toContain('人名');
            await act(async () => { await Promise.resolve(); });
            expect(card.textContent).toContain('西漢');
            expect(card.textContent).toContain('經學家、目錄學家。');
            expect(link.getAttribute('aria-describedby')).toBe(card.id);

            fireEvent.mouseLeave(link.parentElement!);
            await act(async () => { vi.advanceTimersByTime(300); });
            expect(screen.queryByRole('tooltip')).toBeNull();
            fireEvent.mouseEnter(link.parentElement!);
            await act(async () => { vi.advanceTimersByTime(200); });
            expect(transport.getItem).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('键盘：Tab 只停在已收录实体，聚焦即出卡，Esc 收起，失焦收起', async () => {
        const user = userEvent.setup();
        const transport = makeTransport({
            p1abc: { type: 'entity', primary_name: '劉向' },
            w9xyz: { type: 'work', title: '別錄', authors: [{ name: '劉向' }] },
        });
        render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" transport={transport} />);
        await user.tab();
        expect(document.activeElement).toBe(screen.getByRole('link', { name: '劉向' }));
        expect(screen.getByRole('tooltip').textContent).toContain('劉向');
        await screen.findByRole('link', { name: '查看詳情 →' });   // 摘要到了才有链接
        await user.tab();   // 卡内的「查看详情」
        expect(document.activeElement).toBe(screen.getByRole('link', { name: '查看詳情 →' }));
        await user.tab();
        expect(document.activeElement).toBe(screen.getByRole('link', { name: '別録' }));
        await waitFor(() => expect(screen.getByRole('tooltip').textContent).toContain('別錄'));
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('tooltip')).toBeNull();
        await user.tab();
        expect(document.activeElement).toBe(document.body);
        expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('点击走 onNavigate（宿主可拦截做站内路由），buildHref 可改', () => {
        const onNavigate = vi.fn((_id: string, e: React.MouseEvent) => e.preventDefault());
        render(
            <EntityText
                text={PUNCTUATED} entities={spans} offsets="plain"
                buildHref={id => `/x/${id}`} onNavigate={onNavigate}
            />,
        );
        const link = screen.getByRole('link', { name: '劉向' });
        expect(link.getAttribute('href')).toBe('/x/p1abc');
        fireEvent.click(link);
        expect(onNavigate).toHaveBeenCalledWith('p1abc', expect.anything());
    });

    it('没有数据源时卡片用规范名；取数失败显示失败提示', async () => {
        const user = userEvent.setup();
        const { unmount } = render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" />);
        await user.tab();
        expect(screen.getByRole('tooltip').textContent).toBe('人名劉向');
        expect(screen.getByRole('tooltip').querySelector('a')).toBeNull();   // 无摘要＝无条目，不放详情链接
        unmount();

        const loadSummary = vi.fn(async () => { throw new Error('boom'); });
        render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" loadSummary={loadSummary} />);
        await user.tab();
        await waitFor(() => expect(screen.getByRole('tooltip').textContent).toContain('摘要載入失敗'));
        expect(screen.getByRole('tooltip').querySelector('a')).toBeNull();
    });

    it('简体模式下卡片文字转简', async () => {
        const user = userEvent.setup();
        render(
            <LocaleProvider locale="zh-Hans">
                <EntityText
                    text={PUNCTUATED} entities={spans} offsets="plain"
                    transport={makeTransport({ p1abc: { type: 'entity', primary_name: '劉向' } })}
                />
            </LocaleProvider>,
        );
        await user.tab();
        await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('人名刘向查看详情 →'));
    });
});

describe('<EntityText> 悬浮卡（overview#512）', () => {
    const spans = adaptEntityJson(ENTITY_JSON);
    const wrapOf = (el: Element) => el.closest('.bim-et-w')!;

    it('整词高亮：悬停多字词，包裹元素整体置 data-active；renderText 切成多段（折行）也在同一包裹内', () => {
        // 渲染成多个节点，模拟高亮/折行把一个词拆成几段
        const renderText = (s: string) => <>{[...s].map((c, i) => <b key={i}>{c}</b>)}</>;
        const { container } = render(
            <EntityText text={PUNCTUATED} entities={spans} offsets="plain" renderText={renderText} />,
        );
        const link = container.querySelector('a.bim-et-people')!;
        const wrap = wrapOf(link);
        expect(wrap.hasAttribute('data-active')).toBe(false);
        fireEvent.mouseEnter(wrap);
        expect(wrap.hasAttribute('data-active')).toBe(true);
        expect(wrap.querySelectorAll('b')).toHaveLength(2);   // 劉、向 都在被高亮的包裹里
        expect(ENTITY_TEXT_CSS).toContain('.bim-et-w[data-active] > .bim-et');
    });

    it('延迟关闭：移出 250ms 内仍开，进卡不收，出卡后到点才收；移回词也不收', async () => {
        vi.useFakeTimers();
        try {
            render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" hoverDelayMs={0} />);
            const wrap = wrapOf(screen.getByRole('link', { name: '劉向' }));
            fireEvent.mouseEnter(wrap);
            await act(async () => { vi.advanceTimersByTime(0); });
            expect(screen.getByRole('tooltip')).toBeTruthy();

            fireEvent.mouseLeave(wrap);
            await act(async () => { vi.advanceTimersByTime(250); });
            expect(screen.getByRole('tooltip')).toBeTruthy();       // 250ms 内仍在
            fireEvent.mouseEnter(wrap);                              // 进卡（卡在包裹内）
            await act(async () => { vi.advanceTimersByTime(1000); });
            expect(screen.getByRole('tooltip')).toBeTruthy();       // 进卡后不收

            fireEvent.mouseLeave(wrap);                              // 出卡
            await act(async () => { vi.advanceTimersByTime(250); });
            expect(screen.getByRole('tooltip')).toBeTruthy();
            await act(async () => { vi.advanceTimersByTime(60); });
            expect(screen.queryByRole('tooltip')).toBeNull();
            expect(wrap.hasAttribute('data-active')).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('同一时刻只开一张卡', async () => {
        vi.useFakeTimers();
        try {
            render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" hoverDelayMs={0} />);
            const a = wrapOf(screen.getByRole('link', { name: '劉向' }));
            const b = wrapOf(screen.getByRole('link', { name: '別録' }));
            fireEvent.mouseEnter(a);
            await act(async () => { vi.advanceTimersByTime(0); });
            fireEvent.mouseLeave(a);
            fireEvent.mouseEnter(b);
            await act(async () => { vi.advanceTimersByTime(0); });
            expect(screen.getAllByRole('tooltip')).toHaveLength(1);
            expect(b.querySelector('[role="tooltip"]')).toBeTruthy();
        } finally {
            vi.useRealTimers();
        }
    });

    it('未收录实体：悬停出卡，只写类别，无详情链接', async () => {
        vi.useFakeTimers();
        try {
            const { container } = render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" hoverDelayMs={0} />);
            fireEvent.mouseEnter(wrapOf(container.querySelector('.bim-et-place')!));
            await act(async () => { vi.advanceTimersByTime(0); });
            const card = screen.getByRole('tooltip');
            expect(card.textContent).toBe('地名');
            expect(card.querySelector('a')).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('年号＋数字年：未收录的年号卡也算出公元年（乾隆十二年 → 公元 1747 年）', async () => {
        vi.useFakeTimers();
        try {
            const text = '乾隆十二年春';
            const ents = [{ key: 'e1', kind: 'reign' as const, start: 0, end: 5, text: '乾隆十二年' }];
            const { container } = render(<EntityText text={text} entities={ents} hoverDelayMs={0} />);
            fireEvent.mouseEnter(wrapOf(container.querySelector('.bim-et-reign')!));
            await act(async () => { vi.advanceTimersByTime(0); });
            const card = screen.getByRole('tooltip');
            expect(card.textContent).toContain('年號');
            expect(card.textContent).toContain('公元 1747 年（丁卯）');
        } finally {
            vi.useRealTimers();
        }
    });

    it('详情链接只在条目存在时出现：加载中、查无条目都不放（place/office 无站上条目页，GUJI-522 P9）', async () => {
        const user = userEvent.setup();
        let release!: (v: Record<string, unknown> | null) => void;
        const pending = new Promise<Record<string, unknown> | null>(r => { release = r; });
        const transport = { getItem: vi.fn(() => pending) };
        render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" transport={transport} />);
        await user.tab();
        expect(screen.getByRole('tooltip').textContent).toContain('載入中…');
        expect(screen.getByRole('tooltip').querySelector('a')).toBeNull();      // 加载中
        await act(async () => { release(null); });                              // 查无条目
        await waitFor(() => expect(screen.getByRole('tooltip').textContent).not.toContain('載入中…'));
        expect(screen.getByRole('tooltip').querySelector('a')).toBeNull();
    });

    it('旧草稿 id 已升格：链接和 onNavigate 用摘要里的规范 id，不走 /item/旧id 的 308（GUJI-522）', async () => {
        const user = userEvent.setup();
        const onNavigate = vi.fn((_id: string, e: React.MouseEvent) => e.preventDefault());
        render(
            <EntityText
                text={PUNCTUATED} entities={spans} offsets="plain"
                buildHref={id => `/item/${id}`} onNavigate={onNavigate}
                transport={{ getItem: vi.fn(async () => ({ id: 'hcanon9', type: 'entity', primary_name: '揚州府' })) }}
            />,
        );
        await user.tab();
        const detail = await screen.findByRole('link', { name: '查看詳情 →' });
        expect(detail.getAttribute('href')).toBe('/item/hcanon9');
        await user.click(detail);
        expect(onNavigate.mock.calls[0][0]).toBe('hcanon9');
    });

    it('收录实体：卡内「查看详情 →」用 buildHref，点击走 onNavigate', async () => {
        const user = userEvent.setup();
        const onNavigate = vi.fn((_id: string, e: React.MouseEvent) => e.preventDefault());
        render(
            <EntityText
                text={PUNCTUATED} entities={spans} offsets="plain"
                buildHref={id => `/x/${id}`} onNavigate={onNavigate}
                transport={makeTransport({ p1abc: { type: 'entity', primary_name: '劉向' } })}
            />,
        );
        await user.tab();
        const detail = await screen.findByRole('link', { name: '查看詳情 →' });
        expect(detail.getAttribute('href')).toBe('/x/p1abc');
        await user.tab();                       // 焦点进卡内链接，卡不应收
        expect(document.activeElement).toBe(detail);
        expect(screen.getByRole('tooltip')).toBeTruthy();
        fireEvent.click(detail);
        expect(onNavigate).toHaveBeenCalledWith('p1abc', expect.anything());
    });
});

describe('adaptEntityJson：span 可选（guji-format spec/05），定位靠 anchor', () => {
    const base = { type: 'work', text: '史記', target: { status: 'new_candidate' } };

    it('有 anchor 无 span：留条目，没有偏移', () => {
        const [s] = adaptEntityJson([{ ...base, id: 'a', anchor: { start: '1:1:1', end: '1:1:2' } }]);
        expect(s.anchor).toEqual({ start: '1:1:1', end: '1:1:2' });
        expect(s.start).toBeUndefined();
        expect(s.end).toBeUndefined();
    });

    it('有 anchor 且 span 不合法：丢偏移、留条目', () => {
        const [s] = adaptEntityJson([{ ...base, id: 'a', anchor: { start: '1:1:1', end: '1:1:2' }, span: { start_offset: 5, end_offset: 5 } }]);
        expect(s.anchor).toBeDefined();
        expect(s.start).toBeUndefined();
    });

    it('无 anchor 有 span：照旧按偏移；两者皆无：丢弃', () => {
        const out = adaptEntityJson([
            { ...base, id: 'a', span: { start_offset: 3, end_offset: 5 } },
            { ...base, id: 'b' },
        ]);
        expect(out).toHaveLength(1);
        expect(out[0]).toMatchObject({ key: 'a', start: 3, end: 5 });
    });

    it('排序：有偏移的按起点，只有 anchor 的排在最后；按偏移切分时跳过无偏移的', () => {
        const spans = adaptEntityJson([
            { ...base, id: 'x', anchor: { start: '1:1:1', end: '1:1:2' } },
            { ...base, id: 'y', span: { start_offset: 2, end_offset: 4 } },
            { ...base, id: 'z', span: { start_offset: 0, end_offset: 2 } },
        ]);
        expect(spans.map(s => s.key)).toEqual(['z', 'y', 'x']);
        const segs = segmentEntities('史記史記', spans);
        expect(segs.filter(g => g.type === 'entity').map(g => g.type === 'entity' && g.span.key)).toEqual(['z', 'y']);
        expect(remapPlainOffsets('史記史記', spans).map(s => s.key)).toEqual(['z', 'y']);
    });
});

describe('合称 matched_multi（book-text#244）', () => {
    const MULTI = {
        entities: [
            {
                id: 'e1', type: 'reign', text: '正嘉', anchor: { start: '1:1:1', end: '1:1:2' },
                target: {
                    status: 'matched_multi', canonical_name: '正德＋嘉靖',
                    targets: [
                        { part: '正', entity_id: 'r1', canonical_name: '正德', href: 'book-index://Entity/r1' },
                        { part: '嘉', entity_id: 'r2', canonical_name: '嘉靖', href: 'book-index://Entity/r2' },
                    ],
                },
            },
            {
                id: 'e2', type: 'people', text: '二程', anchor: { start: '1:1:3', end: '1:1:4' },
                target: { status: 'matched_multi', targets: [{ entity_id: 'p1', href: 'book-index://Entity/p1' }] },
            },
        ],
    };

    it('适配：≥2 项有效才成合称，targetId 恒空；不足 2 项当未链接', () => {
        const [a, b] = adaptEntityJson(MULTI);
        expect(a.targetId).toBeUndefined();
        expect(a.targets).toEqual([
            { id: 'r1', canonicalName: '正德', part: '正' },
            { id: 'r2', canonicalName: '嘉靖', part: '嘉' },
        ]);
        expect(b.targets).toBeUndefined();
        expect(b.targetId).toBeUndefined();
    });

    it('EntityText 里点按合称：卡里两行、两个独立链接', async () => {
        const transport = makeTransport({
            r1: { type: 'entity', primary_name: '正德', dynasty: '明' },
            r2: { type: 'entity', primary_name: '嘉靖', dynasty: '明' },
        });
        const span: EntitySpan = {
            key: 'e1', kind: 'reign', start: 0, end: 2, text: '正嘉',
            targets: [{ id: 'r1', canonicalName: '正德', part: '正' }, { id: 'r2', canonicalName: '嘉靖', part: '嘉' }],
        };
        const { container } = render(<EntityText text="正嘉間" entities={[span]} transport={transport} injectStyles={false} />);
        const word = screen.getByRole('button', { name: '正嘉' });
        expect(container.querySelector('a.bim-et')).toBeNull();
        fireEvent.click(word);
        const card = screen.getByRole('group');
        expect(card.textContent).toContain('合稱');
        await act(async () => { await Promise.resolve(); await Promise.resolve(); });
        const links = Array.from(card.querySelectorAll('a'));
        expect(links.map(a => a.getAttribute('href'))).toEqual(['/item/r1', '/item/r2']);
        expect(card.textContent).toContain('正 →');
        fireEvent.pointerDown(document.body);
        expect(screen.queryByRole('group')).toBeNull();
    });

    it('键盘：Enter 开、Esc 收', () => {
        const span: EntitySpan = {
            key: 'e1', kind: 'people', start: 0, end: 2, text: '二程',
            targets: [{ id: 'p1', canonicalName: '程顥' }, { id: 'p2', canonicalName: '程頤' }],
        };
        render(<EntityText text="二程" entities={[span]} injectStyles={false} />);
        const word = screen.getByRole('button', { name: '二程' });
        fireEvent.keyDown(word, { key: 'Enter' });
        expect(screen.getByRole('group').textContent).toContain('程顥');
        fireEvent.keyDown(word, { key: 'Escape' });
        expect(screen.queryByRole('group')).toBeNull();
    });
});

describe('触屏点按：底部面板（手机没有悬停）', () => {
    const spans = adaptEntityJson(ENTITY_JSON);
    const tap = (el: Element) => {
        fireEvent.pointerDown(el, { pointerType: 'touch' });
        fireEvent.mouseEnter(el.closest('.bim-et-w')!); // 触屏模拟出的 mouseenter 不该开浮卡
        return fireEvent.click(el, { detail: 1 });
    };

    it('点已收录专名：不跳条目，开贴底面板；模拟的 mouseleave 不收；点词外才收', async () => {
        const onNavigate = vi.fn();
        const { container } = render(
            <EntityText
                text={PUNCTUATED} entities={spans} offsets="plain" onNavigate={onNavigate}
                transport={makeTransport({ p1abc: { type: 'entity', primary_name: '劉向' } })}
            />,
        );
        const link = container.querySelector('a.bim-et-people')!;
        expect(screen.queryByRole('dialog')).toBeNull();
        const notPrevented = tap(link);
        expect(notPrevented).toBe(false);                       // 不直接进条目页
        expect(onNavigate).not.toHaveBeenCalled();
        const sheet = screen.getByRole('dialog');
        expect(sheet.hasAttribute('data-sheet')).toBe(true);
        expect(screen.queryByRole('tooltip')).toBeNull();
        fireEvent.mouseLeave(link.closest('.bim-et-w')!);
        await act(async () => { await new Promise(r => setTimeout(r, 400)); });
        expect(screen.getByRole('dialog')).toBeTruthy();         // 钉住：不随触屏模拟的 mouseleave 收
        const detail = await screen.findByRole('link', { name: '查看詳情 →' });
        expect(detail.getAttribute('href')).toBe('/item/p1abc');
        fireEvent.click(document.body);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('关闭钮收卡；同一时刻只开一张', async () => {
        const { container } = render(
            <EntityText text={PUNCTUATED} entities={spans} offsets="plain" transport={makeTransport({ p1abc: { type: 'entity', primary_name: '劉向' }, w9xyz: { type: 'work', title: '別錄' } })} />,
        );
        tap(container.querySelector('a.bim-et-people')!);
        tap(container.querySelector('a.bim-et-work')!);
        expect(screen.getAllByRole('dialog')).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: '關閉' }));
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('点合称：同样是底部面板', () => {
        const span: EntitySpan = {
            key: 'e1', kind: 'people', start: 0, end: 2, text: '二程',
            targets: [{ id: 'p1', canonicalName: '程顥' }, { id: 'p2', canonicalName: '程頤' }],
        };
        render(<EntityText text="二程" entities={[span]} injectStyles={false} />);
        const word = screen.getByRole('button', { name: '二程' });
        fireEvent.pointerDown(word, { pointerType: 'touch' });
        fireEvent.click(word, { detail: 1 });
        expect(screen.getByRole('group').hasAttribute('data-sheet')).toBe(true);
        fireEvent.click(document.body);
        expect(screen.queryByRole('group')).toBeNull();
    });

    it('鼠标仍是悬停浮卡，不出面板', () => {
        const { container } = render(<EntityText text={PUNCTUATED} entities={spans} offsets="plain" />);
        const link = container.querySelector('a.bim-et-people')!;
        fireEvent.pointerDown(link, { pointerType: 'mouse' });
        fireEvent.mouseEnter(link.closest('.bim-et-w')!);
        fireEvent.focus(link);
        expect(screen.getByRole('tooltip').hasAttribute('data-sheet')).toBe(false);
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});
