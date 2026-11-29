// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React, { useRef } from 'react';
import { clampPct, readImgPct, useImgWidth, IMG_PCT_COOKIE } from '../../src/components/Reader/useImgWidth';

function Host() {
    const ref = useRef<HTMLElement>(null);
    const w = useImgWidth(ref);
    return (
        <div>
            <aside ref={ref} data-testid="aside" data-pct={w.pct ?? ''}>
                <div role="separator" tabIndex={0} data-testid="grip" onKeyDown={w.onKeyDown} onDoubleClick={w.reset} />
            </aside>
        </div>
    );
}

describe('书影栏宽度（cookie 百分比）', () => {
    beforeEach(() => { document.cookie = `${IMG_PCT_COOKIE}=; Path=/; Max-Age=0`; });

    it('clamp 与解析', () => {
        expect(clampPct(5)).toBe(15);
        expect(clampPct(90)).toBe(60);
        expect(readImgPct(`a=1; ${IMG_PCT_COOKIE}=40.5; b=2`)).toBe(40.5);
        expect(readImgPct('a=1')).toBeNull();
        expect(readImgPct(`${IMG_PCT_COOKIE}=abc`)).toBeNull();
    });

    it('挂载后读 cookie；键盘微调写回；双击还原清 cookie', () => {
        document.cookie = `${IMG_PCT_COOKIE}=30; Path=/`;
        render(<Host />);
        expect(screen.getByTestId('aside').getAttribute('data-pct')).toBe('30');
        fireEvent.keyDown(screen.getByTestId('grip'), { key: 'ArrowRight' });
        expect(screen.getByTestId('aside').getAttribute('data-pct')).toBe('32');
        expect(readImgPct(document.cookie)).toBe(32);
        fireEvent.doubleClick(screen.getByTestId('grip'));
        expect(screen.getByTestId('aside').getAttribute('data-pct')).toBe('');
        expect(readImgPct(document.cookie)).toBeNull();
    });
});
