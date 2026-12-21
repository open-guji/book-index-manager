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
});
