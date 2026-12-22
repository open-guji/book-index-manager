/** 八角书名框：正文显示 〔廣韻〕，框内不显示书名号（guji-format spec/11） */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { GujiTextViewer } from '../../src/components/Reader/GujiTextViewer';
import { adaptCharCord } from '../../src/core/guji-char-cord';
import { adaptAnnotationJson } from '../../src/core/annotations';
import { LocaleProvider } from '../../src/i18n';

const cells = ['集', '韻', '同', '廣', '韻', '切'].map((c, i) => ({ a: `3:1:${i + 1}`, c }));
const pages = adaptCharCord({ pages: [{ page: 3, columns: [{ col: 1, cells }] }] });
const puncts = [
    { anchor: '3:1:4', mark: '《', pos: 'before', kind: 'point' },
    { anchor: '3:1:5', mark: '》', pos: 'after', kind: 'point' },
    { anchor: '3:1:5', mark: '，', pos: 'after', kind: 'point' },
] as any;
const frame = adaptAnnotationJson({ annotations: [{ id: 'n1', type: 'frame', kind: 'shuming', anchor: { start: '3:1:4', end: '3:1:5' }, text: '廣韻' }] });

function text(annotations?: any) {
    const { container } = render(
        <LocaleProvider locale="zh-Hant">
            <GujiTextViewer pageData={pages[0] as any} pages={pages as any} punctuations={puncts} annotations={annotations} selectedCharIds={new Set()} />
        </LocaleProvider>,
    );
    return container.textContent ?? '';
}

describe('阅读器：书名框', () => {
    it('没有标注层：照常显示书名号', () => expect(text()).toContain('《廣韻》，'));
    it('有书名框：〔廣韻〕，且不再有书名号', () => {
        const t = text(frame);
        expect(t).toContain('〔廣韻〕，');
        expect(t).not.toMatch(/[《》]/);
    });
});

describe('阅读器：圈', () => {
    const ring = adaptAnnotationJson({ annotations: [{ id: 'r1', type: 'frame', kind: 'circle', role: 'stroke_count', anchor: { start: '3:1:2', end: '3:1:3' } }, { id: 'r2', type: 'frame', kind: 'circle', role: 'zeng', anchor: { start: '3:1:6', end: '3:1:6' } }] });
    const rings = (annotations?: any) => {
        const { container } = render(
            <LocaleProvider locale="zh-Hant">
                <GujiTextViewer pageData={pages[0] as any} pages={pages as any} punctuations={puncts} annotations={annotations} selectedCharIds={new Set()} />
            </LocaleProvider>,
        );
        return Array.from(container.querySelectorAll('span.is-ring')).map((e) => `${e.textContent}:${e.getAttribute('data-ring')}`);
    };
    it('没有标注层：不画圈', () => expect(rings()).toEqual([]));
    it('圈内的字画圈：单字 o，多字首 f 末 l；字本身不变', () => expect(rings(ring)).toEqual(['韻:f', '同:l', '切:o']));
    it('圈不加括号、不动书名号', () => {
        const { container } = render(
            <LocaleProvider locale="zh-Hant">
                <GujiTextViewer pageData={pages[0] as any} pages={pages as any} punctuations={puncts} annotations={ring} selectedCharIds={new Set()} />
            </LocaleProvider>,
        );
        expect(container.textContent).toContain('《廣韻》，');
    });
});

describe('阅读器：画框模式', () => {
    const boxes = (annotations: any, frameStyle: 'box' | 'bracket') => {
        const { container } = render(
            <LocaleProvider locale="zh-Hant">
                <GujiTextViewer pageData={pages[0] as any} pages={pages as any} punctuations={puncts} annotations={annotations} frameStyle={frameStyle} selectedCharIds={new Set()} />
            </LocaleProvider>,
        );
        return { text: container.textContent ?? '', boxes: Array.from(container.querySelectorAll('span.is-box')).map((e) => `${e.textContent}:${e.getAttribute('data-box')}${e.getAttribute('data-boxp')}`) };
    };
    it('box：不加〔〕、不显示书名号，框内字带首末位置', () => {
        const r = boxes(frame, 'box');
        expect(r.text).not.toMatch(/[〔〕《》]/);
        expect(r.text).toContain('廣韻，');
        expect(r.boxes).toEqual(['廣:sf', '韻:sl']);
    });
    it('bracket（缺省）：照旧〔〕，不画框', () => {
        const r = boxes(frame, 'bracket');
        expect(r.text).toContain('〔廣韻〕，');
        expect(r.boxes).toEqual([]);
    });
    it('单字框 o；多片的框只在首片首字、末片末字封口', () => {
        const one = adaptAnnotationJson({ annotations: [{ id: 'a', type: 'frame', kind: 'shuming', anchor: { start: '3:1:1', end: '3:1:1' } }] });
        expect(boxes(one, 'box').boxes).toEqual(['集:so']);
        const parts = adaptAnnotationJson({ annotations: [{ id: 'b', type: 'frame', kind: 'shuming', anchor: { start: '3:1:1', end: '3:1:2' }, parts: [{ start: '3:1:4', end: '3:1:5' }] }] });
        expect(boxes(parts, 'box').boxes).toEqual(['集:sf', '韻:sm', '廣:sm', '韻:sl']);
    });
});
