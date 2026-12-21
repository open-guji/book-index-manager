import { describe, expect, it } from 'vitest';
import { adaptAnnotationJson, applyFrameBrackets } from '../../src/core/annotations';

const P = (anchor: string, mark: string, pos: 'before' | 'after') => ({ anchor, mark, pos, kind: 'point' as const });

describe('标注层：框的括号', () => {
    const ann = adaptAnnotationJson({
        annotations: [
            { id: 'n1', type: 'frame', kind: 'shuming', anchor: { start: '27:7:9a', end: '27:7:10a' }, text: '廣韻' },
            { id: 'n2', type: 'frame', kind: 'circle', role: 'zeng', anchor: { start: '1:1:1', end: '1:1:1' } },
            { id: 'n3', type: 'frame', kind: 'square', anchor: { start: '5:1:1', end: '5:1:2' } },
            { id: 'bad', type: 'frame', kind: 'shuming', anchor: { start: '', end: 'x' } },
        ],
    });
    it('适配：丢掉缺锚点的', () => expect(ann.map((a) => a.key)).toEqual(['n1', 'n2', 'n3']));
    it('书名框：去掉书名号，起止字两侧加〔〕，句读留在括号外', () => {
        const out = applyFrameBrackets(
            [P('27:7:9a', '《', 'before'), P('27:7:10a', '》', 'after'), P('27:7:10a', '，', 'after')],
            ann,
        ).map((p) => `${p.anchor}|${p.pos}|${p.mark}`);
        expect(out).toContain('27:7:9a|before|〔');
        expect(out).not.toContain('27:7:9a|before|《');
        expect(out).not.toContain('27:7:10a|after|》');
        const after = out.filter((x) => x.startsWith('27:7:10a|after'));
        expect(after).toEqual(['27:7:10a|after|〕', '27:7:10a|after|，']);
    });
    it('起点字前有引号：括号贴着字，在引号之后', () => {
        const out = applyFrameBrackets([P('27:7:9a', '「', 'before'), P('27:7:9a', '《', 'before')], ann)
            .filter((p) => p.anchor === '27:7:9a').map((p) => p.mark);
        expect(out).toEqual(['「', '〔']);
    });
    it('字上原本没有标点也补括号；方框用【】；圈不加', () => {
        const out = applyFrameBrackets([], ann).map((p) => `${p.anchor}|${p.mark}`);
        expect(out).toEqual(expect.arrayContaining(['27:7:9a|〔', '27:7:10a|〕', '5:1:1|【', '5:1:2|】']));
        expect(out.some((x) => x.startsWith('1:1:1'))).toBe(false);
    });
    it('没有框：原数组原样返回', () => {
        const src = [P('a', '《', 'before')];
        expect(applyFrameBrackets(src, [])).toBe(src);
    });
    it('跨行断开的框（parts）：括号只在首片之前、末片之后，每片两端的书名号都去掉', () => {
        const split = adaptAnnotationJson({
            annotations: [{ id: 'n9', type: 'frame', kind: 'shuming', anchor: { start: '21:3:5a', end: '21:3:6a' }, parts: [{ anchor: { start: '21:3:1b', end: '21:3:2b' } }], text: '左傳成十年' }],
        });
        expect(split[0].parts).toEqual([{ start: '21:3:1b', end: '21:3:2b' }]);
        const out = applyFrameBrackets(
            [P('21:3:5a', '《', 'before'), P('21:3:6a', '》', 'after'), P('21:3:1b', '《', 'before'), P('21:3:2b', '》', 'after')],
            split,
        ).map((p) => `${p.anchor}|${p.pos}|${p.mark}`);
        expect(out.sort()).toEqual(['21:3:2b|after|〕', '21:3:5a|before|〔'].sort());
    });
    it('同页同 fid 的几条并成一个框（cv 的 fid）', () => {
        const m = adaptAnnotationJson({
            annotations: [
                { id: 'a', type: 'frame', kind: 'shuming', fid: 3, anchor: { start: '21:3:5a', end: '21:3:6a' }, text: '左傳成' },
                { id: 'b', type: 'frame', kind: 'shuming', fid: 3, anchor: { start: '21:3:1b', end: '21:3:2b' }, text: '十年' },
                { id: 'c', type: 'frame', kind: 'shuming', fid: 3, anchor: { start: '22:1:1a', end: '22:1:2a' } },
            ],
        });
        expect(m.map((x) => x.key)).toEqual(['a', 'c']);
        expect(m[0].parts).toEqual([{ start: '21:3:1b', end: '21:3:2b' }]);
        expect(m[0].text).toBe('左傳成十年');
    });
});
