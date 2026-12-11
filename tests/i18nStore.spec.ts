/**
 * i18n store 内容语言切换用例（`src/store/i18n.ts::setContentLang`）。
 *
 * 回归点：旧实现在赋值 `contentLang` 之后才比较 `nextLang === currentLang.value`，
 * 因 `currentLang` 由 `contentLang` 派生而永远相等，导致「名称表已加载后切换语言」不重载。
 * 这里覆盖 auto → 同语言（不重载）与真实换语言（重载并清 flavor / effects）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ctrl = vi.hoisted<Record<string, any>>(() => ({}));

vi.mock('@/services/resources/resourceManager', () => ({
    resourceManager: {
        getI18nNames: (...a: unknown[]) => ctrl.getI18nNames(...a),
        getI18nFlavorSlice: (...a: unknown[]) => ctrl.getI18nFlavorSlice(...a),
        getI18nFlavorEffects: () => Promise.reject(new Error('not used')),
        getMovesData: () => Promise.reject(new Error('not used')),
    },
    FLAVOR_SLICE_SIZE: 128,
}));

vi.mock('@/services/i18n/languages', () => ({
    FALLBACK_LANGUAGE: 'en',
    getStoredContentLang: () => ctrl.stored,
    getStoredUiLang: () => 'auto',
    resolveContentLang: (s: string) => (s === 'auto' ? 'zh-Hans' : s),
    resolveUiLocale: () => 'en',
    setStoredContentLang: (s: string) => {
        ctrl.stored = s;
    },
    setStoredUiLang: () => undefined,
}));

vi.mock('@/services/i18n/ui-i18n', () => ({ syncUiLocale: () => undefined }));

vi.mock('@/services/i18n/lookup', () => ({
    buildNamesLookup: (bundle: unknown) => bundle,
    overlay: (_base: unknown, preferred: unknown) => preferred,
}));

vi.mock('@/services/i18n/flavor', () => ({
    emptyFlavor: () => ({
        species: new Map(),
        moves: new Map(),
        abilities: new Map(),
        items: new Map(),
        abilityEffects: new Map(),
        moveEffects: new Map(),
    }),
    mergeFlavorRefs: (cur: Map<unknown, unknown>, incoming: [unknown, unknown][]) =>
        new Map([...cur, ...incoming]),
    mergeVersionedFlavorRefs: (cur: Map<unknown, unknown>, incoming: [unknown, unknown][]) =>
        new Map([...cur, ...incoming]),
    resolveFlavorLang: (lang: string) => lang,
    EFFECT_LANGS: ['en', 'fr', 'de'],
    buildEffectMap: () => new Map(),
    keyMoveEffectsByMoveId: () => new Map(),
    latestVersionText: () => null,
}));

import { useI18nStore } from '@/store/i18n';

beforeEach(() => {
    setActivePinia(createPinia());
    ctrl.stored = 'auto';
    ctrl.getI18nNames = vi.fn().mockImplementation((lang: string) => Promise.resolve({ lang }));
    ctrl.getI18nFlavorSlice = vi.fn().mockResolvedValue({ moves: [['flame', '火焰']] });
});

describe('setContentLang', () => {
    it('auto → zh-Hans 解析结果相同：只持久化，不重载名称表', async () => {
        const store = useI18nStore();
        await store.ensureLoaded();
        const namesCalls = ctrl.getI18nNames.mock.calls.length;
        expect(namesCalls).toBeGreaterThan(0);

        await store.setContentLang('zh-Hans');

        expect(store.currentLang).toBe('zh-Hans');
        expect(store.contentLang).toBe('zh-Hans');
        expect(ctrl.getI18nNames).toHaveBeenCalledTimes(namesCalls);
    });

    it('zh-Hans → en：重载名称表并清空描述组缓存', async () => {
        const store = useI18nStore();
        await store.ensureLoaded();
        // 先加载一片描述，确认切换语言后缓存与 ready 状态被清空
        await store.ensureFlavorEntry('moves', 1);
        expect(store.flavorReady).toBe(true);
        expect(ctrl.getI18nFlavorSlice).toHaveBeenCalledTimes(1);
        const namesCalls = ctrl.getI18nNames.mock.calls.length;

        await store.setContentLang('en');

        expect(store.currentLang).toBe('en');
        // en 是基线语言，只加载一次
        expect(ctrl.getI18nNames).toHaveBeenCalledTimes(namesCalls + 1);
        expect(ctrl.getI18nNames).toHaveBeenLastCalledWith('en');
        expect(store.flavorReady).toBe(false);

        // 描述组已按语言清空，再次取同一条会重新请求
        await store.ensureFlavorEntry('moves', 1);
        expect(ctrl.getI18nFlavorSlice).toHaveBeenCalledTimes(2);
        expect(ctrl.getI18nFlavorSlice).toHaveBeenLastCalledWith('en', 'moves', 0);
    });
});
