/**
 * `resourceManager` 错误与缓存失效边界用例。
 *
 * 只有**解密 / 解码失败**才允许删除缓存并重下一次（坏密文 / DEK 轮换 / schema
 * drift）；网络、鉴权（LoginDismissedError）、release 未就绪必须原样抛出，
 * 不能删掉可能仍可用的缓存，也不能二次触发 getKey（登录层会再弹一次）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ctrl = vi.hoisted<Record<string, any>>(() => ({}));

class FakeLoginDismissedError extends Error {}

vi.mock('@/services/resources/dataVersion', () => ({
    currentAssetRelease: () => 'rel-a',
}));

vi.mock('@/services/resources/assetRelease', () => ({
    AssetReleaseUnavailableError: class extends Error {},
    remoteDataUrlOrThrow: (rel: string) => `https://assets.test/data/rel-a/${rel}`,
}));

vi.mock('@/services/session/key', () => ({
    getKey: () => ctrl.getKey(),
}));

vi.mock('@/services/session', () => ({
    LoginDismissedError: FakeLoginDismissedError,
}));

vi.mock('@/services/http', () => ({
    fetchBinary: (...a: unknown[]) => ctrl.fetchBinary(...a),
}));

vi.mock('@/infra/wasm', () => ({
    initWasm: () => Promise.resolve(),
    decryptZukan: (...a: unknown[]) => ctrl.decrypt(...a),
    decodePokemonGenBundle: (...a: unknown[]) => ctrl.decode(...a),
    decodePokemonVgMovesBundle: () => ({}),
    decodePokemonMovesBundle: () => ({}),
    decodeMovesDataBundle: () => ({}),
    decodeI18nNamesBundle: () => ({}),
    decodeI18nFlavorBundle: () => ({}),
    decodeEvolutionBundle: () => ({}),
}));

vi.mock('@/infra/storage/binaryStorage', () => ({
    binaryStorage: {
        get: (k: string) => ctrl.storageGet(k),
        put: (k: string, v: unknown) => ctrl.storagePut(k, v),
        delete: (k: string) => ctrl.storageDelete(k),
        clear: () => Promise.resolve(),
        keys: () => Promise.resolve([]),
    },
}));

vi.mock('@/services/resources/spritePersist', () => ({ pruneSpriteVersions: () => Promise.resolve() }));
vi.mock('@/services/resources/itemImage', () => ({ pruneItemIconVersions: () => Promise.resolve() }));
vi.mock('@/services/resources/spriteAvailability', () => ({ pruneSpriteAvailability: () => undefined }));

type ResourceManagerModule = typeof import('@/services/resources/resourceManager');

async function freshModule(): Promise<ResourceManagerModule> {
    vi.resetModules();
    return import('@/services/resources/resourceManager');
}

beforeEach(() => {
    ctrl.store = new Map<string, string>();
    ctrl.getKey = vi.fn().mockResolvedValue({ dek: 'dek-1' });
    ctrl.fetchBinary = vi.fn().mockResolvedValue('fresh-bytes');
    ctrl.storageGet = vi.fn((k: string) => Promise.resolve(ctrl.store.get(k) ?? null));
    ctrl.storagePut = vi.fn((k: string, v: string) => {
        ctrl.store.set(k, v);
        return Promise.resolve();
    });
    ctrl.storageDelete = vi.fn((k: string) => {
        ctrl.store.delete(k);
        return Promise.resolve();
    });
    ctrl.decrypt = vi.fn((bytes: string) => `dec:${bytes}`);
    ctrl.decode = vi.fn((u8: string) => u8);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('坏缓存重下', () => {
    it('解密失败 → 删缓存、重下一次并成功', async () => {
        ctrl.store.set('fb:rel-a:gen:9', 'bad-bytes');
        ctrl.decrypt.mockImplementation((bytes: string) => {
            if (bytes === 'bad-bytes') throw new Error('bad cipher');
            return `dec:${bytes}`;
        });
        const mod = await freshModule();

        await expect(mod.resourceManager.getPokemonGen(9)).resolves.toBe('dec:fresh-bytes');
        expect(ctrl.storageDelete).toHaveBeenCalledWith('fb:rel-a:gen:9');
        expect(ctrl.fetchBinary).toHaveBeenCalledTimes(1);
    });
});

describe('非解密错误不删缓存', () => {
    it('网络错误原样抛出，不 delete、不重下', async () => {
        ctrl.fetchBinary.mockRejectedValue(new Error('offline'));
        const mod = await freshModule();

        await expect(mod.resourceManager.getPokemonGen(9)).rejects.toThrow('offline');
        expect(ctrl.storageDelete).not.toHaveBeenCalled();
        expect(ctrl.fetchBinary).toHaveBeenCalledTimes(1);
    });

    it('LoginDismissedError 原样抛出，只取一次 key（不二次弹层）', async () => {
        ctrl.getKey.mockRejectedValue(new FakeLoginDismissedError('dismissed'));
        const mod = await freshModule();

        await expect(mod.resourceManager.getPokemonGen(9)).rejects.toBeInstanceOf(FakeLoginDismissedError);
        expect(ctrl.getKey).toHaveBeenCalledTimes(1);
        expect(ctrl.storageDelete).not.toHaveBeenCalled();
    });
});
