/**
 * 阅读器原地编辑（api.edit）：正文就地换成可打字的段，读回改过的段，换章退出。
 */
import React from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TextReader } from '../../src/components/TextReader';
import { adaptCharCord } from '../../src/core/guji-char-cord';
import { readEditableText } from '../../src/components/Reader/ReaderTextEditor';
import type { IndexStorage } from '../../src/storage/types';
import type { ReaderApi, ReaderPlugin } from '../../src/components/Reader/plugins';
import { LocaleProvider } from '../../src/i18n';

vi.mock('../../src/components/Reader/GujiWarpCanvas', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    loadImage: async () => undefined,
    GujiWarpCanvas: () => <div data-testid="canvas-stub" />,
}));
beforeAll(() => { if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {}; });
beforeEach(() => { localStorage.setItem('bim-reader-prefs', JSON.stringify({ v: 2, pageBreaks: true })); });

const WORK = '96mid1ogzk';
const canvas = (n: string) => ({ id: `https://x/iiif/${WORK}/canvas/03/${n}`, seq: n, width: 1000, height: 1400 });
const char = {
    pages: [
        { page: 3, columns: [{ col: 1, cells: [{ a: '3:1:1', c: '欽' }, { a: '3:1:2', c: '定' }, { a: '3:1:3', c: '四' }, { a: '3:1:4', c: '庫' }] }] },
    ],
};
const cord = {
    pages: [{ page: 3, canvas: canvas('0003'), cells: ['3:1:1', '3:1:2', '3:1:3', '3:1:4'].map((a, i) => ({ a, box: [1, 1 + i * 20, 10, 10] })) }],
};
const transport = {
    getItem: async () => ({ title: '總目' }),
    getTextManifest: async () => ({ id: WORK, versions: [{ key: 'original', kind: 'collated', label: '底本', source: 'collated' }] }),
    getTextIndex: async () => ({ chapters: [{ n: 3, file: '003', title: '卷四', char_file: '003.char.json', cord_file: '003.cord.json' }] }),
    getChapter: async () => ({ md: 'x', json: null }),
} as unknown as IndexStorage;
const warp = async () => ({ page_id: '', title: '', image_size: [0, 0], total_warped_w: 0, columns: [], pages: adaptCharCord(char, cord), punctuations: [] }) as never;

async function setup(plugins?: ReaderPlugin[], extra: Record<string, unknown> = {}) {
    const view = render(
        <LocaleProvider>
            <TextReader id={WORK} transport={transport} versionKey="original" chapter="003" resolveWarpData={warp} plugins={plugins} {...extra} />
        </LocaleProvider>,
    );
    await waitFor(() => expect(view.container.querySelector('[data-char-id="3:1:1"]')).not.toBeNull(), { timeout: 5000 });
    return view;
}

function capture() {
    const box: { api: ReaderApi | null } = { api: null };
    const plugin: ReaderPlugin = { id: 'ed', overlay: (a) => { box.api = a; return <i data-testid="dirty">{a.edit.active ? `on:${a.edit.dirty}` : 'off'}</i>; } };
    return { box, plugin };
}
const paras = [
    { key: 'h', text: '卷四', heading: 1 },
    { key: 'p0', text: '欽定，四庫。' },
    { key: 'p1', text: '全書' },
];

describe('原地编辑', () => {
    it('start：正文换成可编辑段（标题用标题样式），字修饰、字 span 不在；stop 还原', async () => {
        const { box, plugin } = capture();
        const { container } = await setup([plugin]);
        await waitFor(() => expect(box.api).not.toBeNull());
        expect(box.api!.edit.active).toBe(false);
        act(() => box.api!.edit.start({ paragraphs: paras, focus: 'p0' }));
        const ed = await screen.findByTestId('reader-text-editor');
        expect(container.querySelector('[data-char-id]')).toBeNull();
        const blocks = Array.from(ed.querySelectorAll<HTMLElement>('[data-edit-key]'));
        expect(blocks.map(b => b.getAttribute('data-edit-key'))).toEqual(['h', 'p0', 'p1']);
        expect(blocks.map(b => b.textContent)).toEqual(['卷四', '欽定，四庫。', '全書']); // 原文，不转繁简
        expect(blocks[0].tagName).toBe('H2');
        expect(blocks[0].className).toContain('guji-reflow-heading');
        expect(blocks[1].className).toContain('guji-reflow-paragraph');
        expect(blocks[1].getAttribute('contenteditable')).toMatch(/plaintext-only|true/);
        expect(screen.getByTestId('dirty').textContent).toBe('on:0');
        act(() => box.api!.edit.stop());
        await waitFor(() => expect(container.querySelector('[data-char-id="3:1:1"]')).not.toBeNull());
        expect(screen.queryByTestId('reader-text-editor')).toBeNull();
        expect(screen.getByTestId('dirty').textContent).toBe('off');
    });

    it('宿主给 hint 就在编辑区顶上出一行说明；段带 page 时写在 data-page 上（编辑时书影按它翻页）', async () => {
        const { box, plugin } = capture();
        await setup([plugin]);
        await waitFor(() => expect(box.api).not.toBeNull());
        act(() => box.api!.edit.start({ paragraphs: paras.map((p) => ({ ...p, page: 3 })), hint: '直接在正文里改' }));
        const ed = await screen.findByTestId('reader-text-editor');
        expect(ed.querySelector('.bim-rd-edit-hint')?.textContent).toBe('直接在正文里改');
        expect(ed.querySelector('[data-edit-key="p0"]')!.getAttribute('data-page')).toBe('3');
        fireEvent.focus(ed.querySelector('[data-edit-key="p1"]')!);
        expect(box.api!.edit.active).toBe(true);
    });

    it('api.versions／setVersion：列出本条目版本，换版本同自带下拉框', async () => {
        const { box, plugin } = capture();
        await setup([plugin]);
        await waitFor(() => expect(box.api).not.toBeNull());
        expect(box.api!.versions.map((v) => v.key)).toEqual(['original']);
        expect(box.api!.versions[0].primary).toBe(true);
        expect(typeof box.api!.setVersion).toBe('function');
    });

    it('打字：dirty 计数、data-edited 标记；read 只交回改过的段；改回原样不算', async () => {
        const { box, plugin } = capture();
        await setup([plugin]);
        await waitFor(() => expect(box.api).not.toBeNull());
        act(() => box.api!.edit.start({ paragraphs: paras }));
        const ed = await screen.findByTestId('reader-text-editor');
        const p0 = ed.querySelector<HTMLElement>('[data-edit-key="p0"]')!;
        p0.textContent = '欽定。四庫';
        fireEvent.input(p0);
        await waitFor(() => expect(screen.getByTestId('dirty').textContent).toBe('on:1'));
        expect(p0.hasAttribute('data-edited')).toBe(true);
        expect(Object.fromEntries(box.api!.edit.read())).toEqual({ p0: '欽定。四庫' });
        p0.textContent = '欽定，四庫。';
        fireEvent.input(p0);
        await waitFor(() => expect(screen.getByTestId('dirty').textContent).toBe('on:0'));
        expect(p0.hasAttribute('data-edited')).toBe(false);
        expect(box.api!.edit.read().size).toBe(0);
    });

    it('再次 start：上次打的字不留', async () => {
        const { box, plugin } = capture();
        await setup([plugin]);
        await waitFor(() => expect(box.api).not.toBeNull());
        act(() => box.api!.edit.start({ paragraphs: paras }));
        const p0 = (await screen.findByTestId('reader-text-editor')).querySelector<HTMLElement>('[data-edit-key="p0"]')!;
        p0.textContent = '改過';
        fireEvent.input(p0);
        act(() => box.api!.edit.start({ paragraphs: paras }));
        await waitFor(() => expect(screen.getByTestId('dirty').textContent).toBe('on:0'));
        expect(screen.getByTestId('reader-text-editor').querySelector('[data-edit-key="p0"]')!.textContent).toBe('欽定，四庫。');
        expect(box.api!.edit.read().size).toBe(0);
    });

    it('打字时按键不冒泡到阅读器快捷键', async () => {
        const { box, plugin } = capture();
        await setup([plugin]);
        await waitFor(() => expect(box.api).not.toBeNull());
        act(() => box.api!.edit.start({ paragraphs: paras }));
        const p0 = (await screen.findByTestId('reader-text-editor')).querySelector<HTMLElement>('[data-edit-key="p0"]')!;
        const onDoc = vi.fn();
        document.addEventListener('keydown', onDoc);
        fireEvent.keyDown(p0, { key: 'ArrowRight' });
        document.removeEventListener('keydown', onDoc);
        expect(onDoc).not.toHaveBeenCalled();
    });
});

describe('原地编辑：窄屏', () => {
    it('「编辑正文」收在设置抽屉里，start 后抽屉收起、让出正文', async () => {
        const orig = window.matchMedia;
        window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as never;
        try {
            const { box, plugin } = capture();
            const { container } = await setup([plugin]);
            await waitFor(() => expect(container.querySelector('.bim-rd-bb')).not.toBeNull());
            const b = screen.getAllByRole('button', { name: /阅读设置|閱讀設置|設置|设置/ });
            fireEvent.click(b[b.length - 1]);
            await waitFor(() => expect(container.querySelector('.bim-rd-sp')).not.toBeNull());
            act(() => box.api!.edit.start({ paragraphs: paras }));
            await screen.findByTestId('reader-text-editor');
            await waitFor(() => expect(container.querySelector('.bim-rd-sp')).toBeNull());
        } finally { window.matchMedia = orig; }
    });
});

describe('readEditableText', () => {
    const el = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
    it('块尾浏览器补的换行不算；不间断空格当空格', () => {
        expect(readEditableText(el('甲乙\n'), '甲乙')).toBe('甲乙');
        expect(readEditableText(el('甲\u00a0乙'), '甲乙')).toBe('甲 乙');
        expect(readEditableText(el('甲\r\n乙'), '甲乙')).toBe('甲\n乙');
    });
});
