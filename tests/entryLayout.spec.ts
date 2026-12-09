/**
 * 入口布局版本化加载（`src/services/entryLayout.ts`）用例
 *
 * 版本号格式 `x.xxxx`（如 `1.0000`）。版本共识：本地（缓存 → 内置）优先，
 * 服务器资源只提供 `{ version }`；版本不一致才下载完整布局并落盘。这里覆盖：
 * - 版本一致只探测、不下载；
 * - 版本不一致下载、校验、热替换并持久化；
 * - 缓存版本高于内置时优先缓存；
 * - 版本文件 / 完整布局 / 网络异常时保持本地布局，永不 reject。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ctrl = vi.hoisted(() => ({
    version: '1.0001',
    layout: null as unknown,
    failVersion: false,
    requests: [] as string[],
}));

vi.mock('@/services/http', () => ({
    fetchMainDomainJson: async (path: string) => {
        ctrl.requests.push(path);
        if (path.startsWith('assets/config/entry-layout.version.json')) {
            if (ctrl.failVersion) throw new Error('network down');
            return { version: ctrl.version };
        }
        return ctrl.layout;
    },
}));

type Mod = typeof import('@/services/entryLayout');

const STORAGE_KEY = 'zukan_entry_layout';
const VERSION_PATH = 'assets/config/entry-layout.version.json';
const LAYOUT_PATH = 'assets/config/entry-layout.json';

let kv: Map<string, unknown>;

async function freshModule(): Promise<Mod> {
    vi.resetModules();
    return import('@/services/entryLayout');
}

/** 用缓存布局模拟「上次已同步过 vN」 */
function seedCache(version: string, rows: string[]): void {
    kv.set(
        STORAGE_KEY,
        JSON.stringify({
            version,
            features: [{ key: 'tools', labelKey: 'features.sectionTools', rows }],
            data: [],
        }),
    );
}

const featureKeys = (mod: Mod) => mod.featureSections.value[0]?.rows.map((r) => r.key) ?? [];

beforeEach(() => {
    kv = new Map();
    ctrl.version = '1.0001';
    ctrl.layout = null;
    ctrl.failVersion = false;
    ctrl.requests = [];
    vi.stubGlobal('uni', {
        getStorageSync: (key: string) => kv.get(key) ?? '',
        setStorageSync: (key: string, value: unknown) => {
            kv.set(key, value);
        },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('本地优先', () => {
    it('无缓存时立即用程序包内置布局渲染', async () => {
        const mod = await freshModule();
        expect(featureKeys(mod)).toEqual([
            'calc',
            'statcalc',
            'simulate',
            'teams',
            'teamCommunity',
            'templates',
            'stats',
            'news',
        ]);
    });

    it('缓存版本高于内置时优先缓存，版本一致不再下载', async () => {
        seedCache('2.0000', ['news', 'calc']);
        const mod = await freshModule();
        expect(featureKeys(mod)).toEqual(['news', 'calc']);

        ctrl.version = '2.0000';
        await mod.ensureEntryLayoutLoaded();
        expect(ctrl.requests).toHaveLength(1);
        expect(ctrl.requests[0].startsWith(VERSION_PATH)).toBe(true);
    });

    it('缓存版本低于内置时以内置为准（程序包升级赢过旧缓存）', async () => {
        seedCache('0.9999', ['news']);
        const mod = await freshModule();
        expect(featureKeys(mod)).toContain('calc');
    });

    it('末四位递增段生效（1.0003 > 内置 1.0002）', async () => {
        seedCache('1.0003', ['news', 'calc']);
        const mod = await freshModule();
        expect(featureKeys(mod)).toEqual(['news', 'calc']);
    });

    it('远端版本低于本地：不下载、不降级（否则新入口会被旧布局覆盖）', async () => {
        ctrl.version = '0.9999';
        const mod = await freshModule();

        await mod.ensureEntryLayoutLoaded();

        expect(featureKeys(mod)).toContain('news');
        expect(ctrl.requests.some((p) => p.startsWith(LAYOUT_PATH))).toBe(false);
        expect(kv.has(STORAGE_KEY)).toBe(false);
    });
});

describe('版本不一致才下载', () => {
    it('远端版本更高：下载、校验、热替换并落盘', async () => {
        ctrl.version = '2.0000';
        ctrl.layout = {
            version: '2.0000',
            features: [{ key: 'tools', labelKey: 'features.sectionTools', rows: ['news', 'calc'] }],
            data: [{ key: 'news', labelKey: 'data.sectionNews', rows: ['news'] }],
        };
        const mod = await freshModule();

        await mod.ensureEntryLayoutLoaded();

        expect(featureKeys(mod)).toEqual(['news', 'calc']);
        expect(mod.dataSections.value[0]?.rows.map((r) => r.key)).toEqual(['news']);
        expect(ctrl.requests.some((p) => p.startsWith(`${LAYOUT_PATH}?v=2.0000`))).toBe(true);

        const stored = JSON.parse(kv.get(STORAGE_KEY) as string);
        expect(stored.version).toBe('2.0000');
        expect(stored.features[0].rows).toEqual(['news', 'calc']);
    });

    it('版本文件与完整布局版本不一致：保持本地，不落盘', async () => {
        ctrl.version = '2.0000';
        ctrl.layout = {
            version: '1.0000',
            features: [{ key: 'tools', labelKey: 'features.sectionTools', rows: ['news'] }],
            data: [],
        };
        const mod = await freshModule();

        await mod.ensureEntryLayoutLoaded();

        expect(featureKeys(mod)).toContain('calc');
        expect(kv.has(STORAGE_KEY)).toBe(false);
    });

    it('版本一致：只探测版本，不请求完整布局', async () => {
        ctrl.version = '1.0002';
        const mod = await freshModule();

        await mod.ensureEntryLayoutLoaded();

        expect(ctrl.requests).toHaveLength(1);
        expect(ctrl.requests.some((p) => p.startsWith(LAYOUT_PATH))).toBe(false);
    });
});

describe('异常降级', () => {
    it('版本请求失败：保持本地布局，promise 不 reject', async () => {
        ctrl.failVersion = true;
        const mod = await freshModule();

        await expect(mod.ensureEntryLayoutLoaded()).resolves.toBeUndefined();
        expect(featureKeys(mod)).toContain('calc');
    });

    it('远端布局缺失 data 分区：视为非法配置，保持本地', async () => {
        ctrl.version = '2.0000';
        ctrl.layout = { version: '2.0000', features: [] };
        const mod = await freshModule();

        await mod.ensureEntryLayoutLoaded();

        expect(featureKeys(mod)).toContain('calc');
        expect(kv.has(STORAGE_KEY)).toBe(false);
    });

    it('脏配置：分区 / 条目结构不合法时被过滤', async () => {
        ctrl.version = '2.0000';
        ctrl.layout = {
            version: '2.0000',
            features: [
                { key: 'tools', labelKey: 'features.sectionTools', rows: ['news', 42, '', '__unknown__'] },
                { key: 'tools', labelKey: 'dup', rows: ['calc'] },
                { key: '', labelKey: 'x', rows: ['calc'] },
            ],
            data: [],
        };
        const mod = await freshModule();

        await mod.ensureEntryLayoutLoaded();

        // 重复分区保留第一份；非字符串行被丢；未知 key 由 resolveSections 丢弃
        expect(featureKeys(mod)).toEqual(['news']);
    });
});

describe('parseEntryLayout 校验', () => {
    it('版本号必须是 x.xxxx 字符串 / 两页分区缺失均返回 null', async () => {
        const mod = await freshModule();
        expect(mod.parseEntryLayout(null)).toBeNull();
        expect(mod.parseEntryLayout({ version: 1, features: [], data: [] })).toBeNull();
        expect(mod.parseEntryLayout({ version: '1.00', features: [], data: [] })).toBeNull();
        expect(mod.parseEntryLayout({ version: '1.0000', features: [] })).toBeNull();
        expect(mod.parseEntryLayout({ version: '1.0000', features: [], data: [] })).toEqual({
            version: '1.0000',
            features: [],
            data: [],
        });
    });
});
