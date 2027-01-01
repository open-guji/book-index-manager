/**
 * 「只看正文」（prefs.hideNotes）：隐藏夹注。
 * 1. 偏好：默认关、存档往返、非法值回默认；
 * 2. md 正文（renderInterlinear／renderReaderInline）：两种记法都不渲染夹注；
 * 3. 对读正文（GujiTextViewer）：夹注字、挂在它们上的标点、整段只有夹注的段都隐藏，字 id 仍在 DOM；
 * 4. 外壳：工具条上「阅读设置」左边的开关、窄屏设置抽屉里的开关。
 */
import React, { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_READER_PREFS, loadReaderPrefs, saveReaderPrefs } from '../../src/components/Reader/prefs';
import type { ReaderPrefs } from '../../src/components/Reader/prefs';
import { ReaderShell } from '../../src/components/Reader/ReaderShell';
import { renderReaderInline } from '../../src/components/Reader/ReaderText';
import { renderInterlinear } from '../../src/components/detail/primitives';
import { GujiTextViewer, type PunctEntry } from '../../src/components/Reader/GujiTextViewer';
import { adaptCharCord } from '../../src/core/guji-char-cord';
import { LocaleProvider } from '../../src/i18n';

const html = (node: React.ReactNode) => render(<>{node}</>).container;

describe('hideNotes：偏好', () => {
    beforeEach(() => { localStorage.clear(); });
    it('默认关；存档往返；非布尔回默认', () => {
        expect(DEFAULT_READER_PREFS.hideNotes).toBe(false);
        saveReaderPrefs({ ...DEFAULT_READER_PREFS, hideNotes: true });
        expect(loadReaderPrefs().hideNotes).toBe(true);
        localStorage.setItem('bim-reader-prefs', JSON.stringify({ hideNotes: 'yes' }));
        expect(loadReaderPrefs().hideNotes).toBe(false);
    });
});

describe('hideNotes：md 正文', () => {
    it('旧路径：夹注连内容一起去掉，正文不动', () => {
        const c = html(renderInterlinear('甲<注一>乙<注二>丙', undefined, { hideNotes: true }));
        expect(c.textContent).toBe('甲乙丙');
        expect(c.querySelector('.bim-jiazhu')).toBeNull();
    });
    it('guji-markdown 路径：夹注（含注中注）去掉，组字／阙文照出', () => {
        const c = html(renderInterlinear('甲<注<再注>>乙[[□]]', undefined, { gujiMarkdown: true, hideNotes: true }));
        expect(c.textContent).toBe('甲乙□');
    });
    it('不开时与改前一致', () => {
        expect(html(renderInterlinear('甲<注>乙')).textContent).toBe('甲注乙');
        expect(html(renderReaderInline('甲<注>乙', {})).textContent).toBe('甲注乙');
    });
    it('renderReaderInline 透传', () => {
        expect(html(renderReaderInline('甲<注>乙', { hideNotes: true })).textContent).toBe('甲乙');
        expect(html(renderReaderInline('甲<注>乙', { hideNotes: true, gujiMarkdown: true })).textContent).toBe('甲乙');
    });
});

describe('hideNotes：对读正文', () => {
    const doc = {
        pages: [{
            page: 3,
            columns: [
                { col: 1, cells: [
                    { a: '3:1:1', c: '甲' }, { a: '3:1:2', c: '乙' },
                    { a: '3:1:3a', c: '注' }, { a: '3:1:3b', c: '一' },
                    { a: '3:1:4', c: '丙' },
                ] },
                { col: 2, cells: [{ a: '3:2:1', c: '單', lane: 'solo' }, { a: '3:2:2', c: '注', lane: 'jz_r' }] },
            ],
        }],
    };
    const puncts: PunctEntry[] = [
        { anchor: '3:1:2', mark: '，', kind: 'point' },
        { anchor: '3:1:3b', mark: '。', kind: 'point' },
        { anchor: '3:1:4', mark: '。', kind: 'point' },
    ];
    const mount = (hideNotes: boolean) => {
        const pages = adaptCharCord(doc);
        return render(
            <LocaleProvider locale="zh-Hant">
                <GujiTextViewer
                    pageData={{ page_id: 'vol:3', columns: [], pages } as any}
                    pages={pages as any}
                    punctuations={puncts}
                    showPunctuation
                    selectedCharIds={new Set()}
                    hideNotes={hideNotes}
                />
            </LocaleProvider>,
        );
    };
    /** jsdom 不算样式：按类名判「会被隐藏」 */
    const visibleText = (c: HTMLElement) => {
        const root = c.querySelector('.guji-text-pane-content')!;
        const hidden = root.classList.contains('guji-hide-notes');
        const clone = root.cloneNode(true) as HTMLElement;
        if (hidden) clone.querySelectorAll('.is-note, .is-all-note').forEach((e) => e.remove());
        return clone.textContent;
    };

    it('开：夹注字、小注字与挂在其上的标点被标成 is-note，容器带 guji-hide-notes；整段只有小注的段标 is-all-note', () => {
        const { container } = mount(true);
        expect(container.querySelector('.guji-text-pane-content')!.classList.contains('guji-hide-notes')).toBe(true);
        expect(Array.from(container.querySelectorAll('.guji-text-char.is-note')).map((e) => e.getAttribute('data-char-id')))
            .toEqual(['3:1:3a', '3:1:3b', '3:2:1', '3:2:2']);
        expect(container.querySelector('.guji-text-punct.is-note')!.getAttribute('data-punct-id')).toMatch(/3:1:3b/);
        expect(visibleText(container)).toBe('甲乙，丙。');
    });
    it('关：容器不带隐藏类，文字全在', () => {
        const { container } = mount(false);
        expect(container.querySelector('.guji-hide-notes')).toBeNull();
        expect(visibleText(container)).toBe('甲乙，注一。丙。單注');
    });
});

describe('hideNotes：外壳开关', () => {
    let last: ReaderPrefs = DEFAULT_READER_PREFS;
    function Harness({ notesToggle, init }: { notesToggle?: boolean; init?: Partial<ReaderPrefs> }) {
        const [prefs, setPrefs] = useState<ReaderPrefs>({ ...DEFAULT_READER_PREFS, ...init });
        last = prefs;
        return (
            <ReaderShell
                title="史記" toc={[{ key: 'a', label: '卷一' }]} activeKey="a" onSelect={() => {}}
                prefs={prefs} onPrefsChange={(p) => setPrefs((s) => ({ ...s, ...p }))}
                notesToggle={notesToggle}
            ><p>正文</p></ReaderShell>
        );
    }
    const mount = (p: React.ComponentProps<typeof Harness>) => {
        localStorage.setItem('bim-locale', 'zh-Hant');
        return render(<LocaleProvider><Harness {...p} /></LocaleProvider>);
    };
    beforeEach(() => { localStorage.clear(); last = DEFAULT_READER_PREFS; });

    it('本章有夹注：「只看正文」在工具条上、「閱讀設置」左边；点一下开，再点关；根节点带 data-hide-notes', () => {
        const { container } = mount({ notesToggle: true });
        const tools = container.querySelector('.bim-rd-tools')!;
        const btns = Array.from(tools.querySelectorAll('button'));
        const iNotes = btns.findIndex((b) => b.textContent === '只看正文');
        const iSet = btns.findIndex((b) => b.textContent?.includes('閱讀設置'));
        expect(iNotes).toBeGreaterThan(-1);
        expect(iNotes).toBe(iSet - 1);
        fireEvent.click(btns[iNotes]);
        expect(last.hideNotes).toBe(true);
        expect(container.querySelector('.bim-rd')!.hasAttribute('data-hide-notes')).toBe(true);
        expect(btns[iNotes].getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(btns[iNotes]);
        expect(last.hideNotes).toBe(false);
    });
    it('本章没有夹注：不出；但已开着时仍出，免得找不到关的地方', () => {
        const a = mount({});
        expect(screen.queryAllByText('只看正文')).toHaveLength(0);
        a.unmount();
        mount({ init: { hideNotes: true } });
        expect(screen.getAllByText('只看正文').length).toBeGreaterThan(0);
    });
    it('设置面板「版面」组里也有一个（窄屏工具条上的被底栏顶替）', () => {
        const { container } = mount({ notesToggle: true });
        fireEvent.click(screen.getAllByRole('button', { name: '閱讀設置' })[0]);
        const inPanel = container.querySelector('.bim-rd-set .bim-rd-sp-nt') as HTMLElement;
        expect(inPanel).not.toBeNull();
        fireEvent.click(inPanel);
        expect(last.hideNotes).toBe(true);
    });
});
