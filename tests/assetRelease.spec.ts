/**
 * `src/services/resources/assetRelease.ts` 用例
 *
 * release 是远端路径前缀与本地缓存前缀的唯一来源，因此这里守三件事：
 *
 * 1. **成功就写回**：`current.json` 的 release 写入内存 + storage，三类 URL 入口都带上 release；
 * 2. **失败保留旧值**：离线 / 坏 JSON / 缺字段时不清空已持久化的 release，否则离线缓存全丢；
 * 3. **首启无值就拒绝**：没有 release 时 `remoteDataUrl` 返回 null / 抛错，绝不回退旧路径。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchAssetJson = vi.fn();

vi.mock('@/services/http', () => ({
    fetchAssetJson: (...args: unknown[]) => fetchAssetJson(...args),
}));

const STORAGE_KEY = 'zukan_data_version';

let kv: Map<string, unknown>;

type AssetReleaseModule = typeof import('@/services/resources/assetRelease');

async function freshModule(): Promise<AssetReleaseModule> {
    vi.resetModules();
    return import('@/services/resources/assetRelease');
}

beforeEach(() => {
    kv = new Map();
    fetchAssetJson.mockReset();
    vi.stubEnv('VITE_ASSET_BASE_URL', 'https://assets.test');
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
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('拉取成功', () => {
    it('release 写入内存与 storage，三类 URL 都按它拼接', async () => {
        fetchAssetJson.mockResolvedValue({ release: 'rel-a', dek_version: 3 });
        const mod = await freshModule();

        await expect(mod.loadAssetRelease()).resolves.toBe('rel-a');
        expect(mod.getAssetRelease()).toBe('rel-a');
        expect(kv.get(STORAGE_KEY)).toBe('rel-a');

        expect(mod.remoteDataUrl('pokemon/1/home.bin')).toBe(
            'https://assets.test/data/rel-a/pokemon/1/home.bin',
        );
        expect(mod.battleUrl('meta.json')).toBe('https://assets.test/battle/meta.json');
        expect(mod.appImage('type-icons/type_10m.png')).toBe(
            'https://assets.test/app/img/type-icons/type_10m.png',
        );
    });

    it('并发调用共享同一请求（inflight 去重）', async () => {
        let resolve!: (v: unknown) => void;
        fetchAssetJson.mockReturnValue(new Promise((r) => (resolve = r)));
        const mod = await freshModule();

        const a = mod.loadAssetRelease();
        const b = mod.loadAssetRelease();
        resolve({ release: 'rel-a' });

        await expect(a).resolves.toBe('rel-a');
        await expect(b).resolves.toBe('rel-a');
        expect(fetchAssetJson).toHaveBeenCalledTimes(1);
    });
});

describe('失败时保留本地值', () => {
    it('离线：沿用已持久化的 release', async () => {
        kv.set(STORAGE_KEY, 'rel-old');
        fetchAssetJson.mockRejectedValue(new Error('offline'));
        const mod = await freshModule();

        await expect(mod.loadAssetRelease()).resolves.toBe('rel-old');
        expect(mod.getAssetRelease()).toBe('rel-old');
        expect(mod.remoteDataUrl('fb/gen-9.bin')).toBe(
            'https://assets.test/data/rel-old/fb/gen-9.bin',
        );
    });

    it('current.json 缺少合法 release 时视为失败，不清空本地值', async () => {
        kv.set(STORAGE_KEY, 'rel-old');
        fetchAssetJson.mockResolvedValue({ generated_at: 'x' });
        const mod = await freshModule();

        await expect(mod.loadAssetRelease()).resolves.toBe('rel-old');
        expect(mod.getAssetRelease()).toBe('rel-old');
    });

    it('旧实现存的数字版本视为无值', async () => {
        kv.set(STORAGE_KEY, 3);
        fetchAssetJson.mockRejectedValue(new Error('offline'));
        const mod = await freshModule();

        expect(mod.getAssetRelease()).toBeNull();
        await expect(mod.loadAssetRelease()).resolves.toBeNull();
    });
});

describe('release 未就绪', () => {
    it('首启离线且无持久值：拒绝构造远端加密资源 URL', async () => {
        fetchAssetJson.mockRejectedValue(new Error('offline'));
        const mod = await freshModule();

        expect(mod.remoteDataUrl('fb/gen-9.bin')).toBeNull();
        expect(() => mod.remoteDataUrlOrThrow('fb/gen-9.bin')).toThrow(
            mod.AssetReleaseUnavailableError,
        );
    });

    it('battle / app 图片不依赖 release', async () => {
        fetchAssetJson.mockRejectedValue(new Error('offline'));
        const mod = await freshModule();

        expect(mod.battleUrl('meta.json')).toBe('https://assets.test/battle/meta.json');
        expect(mod.appImage('default.png')).toBe('https://assets.test/app/img/default.png');
    });
});

describe('ensureReleaseReady', () => {
    it('已有 release 直接返回，不发请求', async () => {
        kv.set(STORAGE_KEY, 'rel-old');
        const mod = await freshModule();

        await expect(mod.ensureReleaseReady()).resolves.toBe('rel-old');
        expect(fetchAssetJson).not.toHaveBeenCalled();
    });

    it('无 release 时拉取一次；并发调用共享同一请求', async () => {
        let resolve!: (v: unknown) => void;
        fetchAssetJson.mockReturnValue(new Promise((r) => (resolve = r)));
        const mod = await freshModule();

        const a = mod.ensureReleaseReady();
        const b = mod.ensureReleaseReady();
        resolve({ release: 'rel-a' });

        await expect(a).resolves.toBe('rel-a');
        await expect(b).resolves.toBe('rel-a');
        expect(fetchAssetJson).toHaveBeenCalledTimes(1);
        expect(mod.getAssetRelease()).toBe('rel-a');
    });

    it('失败返回 null 后清记忆化，下次调用可重试', async () => {
        fetchAssetJson.mockRejectedValueOnce(new Error('offline'));
        const mod = await freshModule();

        await expect(mod.ensureReleaseReady()).resolves.toBeNull();
        expect(fetchAssetJson).toHaveBeenCalledTimes(1);

        fetchAssetJson.mockResolvedValueOnce({ release: 'rel-b' });
        await expect(mod.ensureReleaseReady()).resolves.toBe('rel-b');
        expect(fetchAssetJson).toHaveBeenCalledTimes(2);
    });
});
