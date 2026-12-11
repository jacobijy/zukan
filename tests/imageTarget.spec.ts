/**
 * 加密图片「已加载目标」判定（`src/services/resources/imageTarget.ts`）。
 *
 * 组件换 id / variant 时旧图刻意保留防闪烁，观察回调不能再用 blobUrl 判重；
 * 判定必须按「上次成功加载的目标」与当前目标逐字段比较。
 */
import { describe, expect, it } from 'vitest';
import { isSameImageTarget } from '@/services/resources/imageTarget';

describe('isSameImageTarget', () => {
    it('同目标已加载 → 不重复加载', () => {
        expect(isSameImageTarget({ id: 25, variant: 'home' }, 25, 'home')).toBe(true);
    });

    it('旧目标仍在、新目标不同 → 应加载新目标', () => {
        const loaded = { id: 25, variant: 'home' };
        // 换 id（列表复用卡片）
        expect(isSameImageTarget(loaded, 6, 'home')).toBe(false);
        // 换 variant（闪光 / 普通切换）
        expect(isSameImageTarget(loaded, 25, 'home-shiny')).toBe(false);
    });

    it('从未成功加载 → 应加载', () => {
        expect(isSameImageTarget(null, 25, 'home')).toBe(false);
    });
});
