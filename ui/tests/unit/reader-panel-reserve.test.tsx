/**
 * 对读章的书影栏占位：章条目声明了 char_file＋cord_file，对读数据还在路上时书影栏就先撑开（宽屏），
 * 数据到了正文画进来时不再横向挪（正式站实测阅读页 CLS 0.54）。没有对读声明的书、宿主明说关的仍保持 GUJI-181 的「不撑开」。
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { TextReader } from '../../src/components/TextReader';
import type { IndexStorage } from '../../src/storage/types';
import { LocaleProvider } from '../../src/i18n';

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};

const WORK = '96mid1ogzk';
const mk = (chapter: Record<string, unknown>) => ({
    getItem: async () => ({ title: '總目' }),
    getTextManifest: async () => ({ id: WORK, versions: [{ key: 'original', kind: 'collated', label: '底本', source: 'collated' }] }),
    getTextIndex: async () => ({ chapters: [chapter] }),
    getChapter: async () => null,
}) as unknown as IndexStorage;
const DUIDU = { n: 1, file: '001', title: '卷一', char_file: '001.char.json', cord_file: '001.cord.json' };

function setup(chapter: Record<string, unknown>, extra: Partial<React.ComponentProps<typeof TextReader>> = {}) {
    let done!: (v: unknown) => void;
    const resolveWarpData = () => new Promise<never>(r => { done = r as never; });
    const view = render(
        <LocaleProvider>
            <TextReader id={WORK} transport={mk(chapter)} versionKey="original" chapter="001" resolveWarpData={resolveWarpData} {...extra} />
        </LocaleProvider>,
    );
    return { view, finish: (v: unknown) => act(async () => { done(v); }) };
}
const imgState = () => document.querySelector('.bim-rd')?.getAttribute('data-img');

describe('对读章书影栏占位', () => {
    it('对读数据挂起时栏先开着；数据返回空（取不到）后收起', async () => {
        const { finish } = setup(DUIDU);
        await waitFor(() => expect(imgState()).toBe('open'));
        await finish(null);
        await waitFor(() => expect(imgState()).toBe('closed'));
    });
    it('宿主明说关（imagePanel="closed"）：不占位', async () => {
        setup(DUIDU, { imagePanel: 'closed' });
        await waitFor(() => expect(imgState()).toBeDefined());
        expect(imgState()).toBe('closed');
    });
    it('没有对读声明的章：保持不撑开（GUJI-181）', async () => {
        setup({ n: 1, file: '001', title: '卷一' });
        await waitFor(() => expect(imgState()).toBeDefined());
        expect(imgState()).toBe('closed');
    });
    it('目录比对读数据晚到、阅读器自取对读数据（网站实况）：目录一到栏就是开的，不先收着', async () => {
        let releaseIndex!: () => void;
        const indexGate = new Promise<void>(r => { releaseIndex = r; });
        const transport = {
            ...mk(DUIDU),
            getTextIndex: async () => { await indexGate; return { chapters: [DUIDU] }; },
            getTextFile: () => new Promise(() => {}),
        } as unknown as IndexStorage;
        render(
            <LocaleProvider>
                <TextReader id={WORK} transport={transport} versionKey="original" chapter="001" />
            </LocaleProvider>,
        );
        await act(async () => { await Promise.resolve(); });
        // 目录没到：不撑开
        expect(imgState() ?? 'closed').toBe('closed');
        await act(async () => { releaseIndex(); });
        await waitFor(() => expect(imgState()).toBe('open'));
    });
});
