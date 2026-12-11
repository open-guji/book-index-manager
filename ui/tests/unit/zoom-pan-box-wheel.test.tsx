// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { ZoomPanBox } from '../../src/components/Reader/ZoomPanBox';

function wheel(el: Element, init: WheelEventInit) {
    const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    el.dispatchEvent(ev);
    return ev;
}

describe('ZoomPanBox 滚轮：只留一种逻辑', () => {
    it('不带 Ctrl 的滚轮在 1 倍时不拦、不缩放（交给阅读器换页／滚动）', () => {
        const onScale = vi.fn();
        const { container } = render(<ZoomPanBox onScaleChange={onScale}><div /></ZoomPanBox>);
        const box = container.firstElementChild!;
        expect(wheel(box, { deltaY: -100 }).defaultPrevented).toBe(false);
        expect(wheel(box, { deltaY: 100 }).defaultPrevented).toBe(false);
        expect(onScale).not.toHaveBeenCalled();
    });

    it('Ctrl＋滚轮缩放并拦下默认行为', () => {
        const onScale = vi.fn();
        const { container } = render(<ZoomPanBox onScaleChange={onScale}><div /></ZoomPanBox>);
        const box = container.firstElementChild!;
        expect(wheel(box, { deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true);
        expect(onScale).toHaveBeenCalled();
    });
});
