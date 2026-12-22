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

    describe('框内书名号不成整对时保留', () => {
        // 读序：1:1:1 … 1:1:6
        const order = new Map(['1', '2', '3', '4', '5', '6'].map((n, i) => [`1:1:${n}`, i]));
        const frame = (s: string, e: string) => adaptAnnotationJson({ annotations: [{ id: 'f', type: 'frame', kind: 'shuming', anchor: { start: `1:1:${s}`, end: `1:1:${e}` } }] });
        const show = (puncts: ReturnType<typeof P>[], f: ReturnType<typeof frame>) => {
            const out = applyFrameBrackets(puncts, f, order);
            return [...order.keys()].map((a) => {
                const b = out.filter((p) => p.anchor === a && p.pos === 'before').map((p) => p.mark).join('');
                const c = out.filter((p) => p.anchor === a && p.pos === 'after').map((p) => p.mark).join('');
                return `${b}${a.slice(-1)}${c}`;
            }).join(' ');
        };
        it('一框两书名（禮／禮運）：〔《1》《2》〕', () => {
            const f = frame('1', '2');
            expect(show([P('1:1:1', '《', 'before'), P('1:1:1', '》', 'after'), P('1:1:2', '《', 'before'), P('1:1:2', '》', 'after')], f))
                .toBe('〔《1》 《2》〕 3 4 5 6');
        });
        it('框里带作者名（劉向《列女頌》）：保留书名号', () => {
            const f = frame('1', '3');
            expect(show([P('1:1:2', '《', 'before'), P('1:1:3', '》', 'after')], f)).toBe('〔1 《2 3》〕 4 5 6');
        });
        it('整对对齐：仍去书名号；起点处上一书名的》、终点处下一书名的《不算', () => {
            const f = frame('2', '3');
            expect(show([P('1:1:1', '》', 'after'), P('1:1:2', '《', 'before'), P('1:1:3', '》', 'after'), P('1:1:4', '《', 'before')], f))
                .toBe('1》 〔2 3〕 《4 5 6');
        });
        it('只有一端对上：保留', () => {
            const f = frame('2', '3');
            expect(show([P('1:1:2', '《', 'before'), P('1:1:5', '》', 'after')], f)).toBe('1 〔《2 3〕 4 5》 6');
        });
    });
});
