/**
 * `binaryStorage` 的 IndexedDB 连接生命周期（H5）。
 *
 * 回归点：IDB `open` 失败后不能永久记住 rejected promise —— 否则一次临时失败
 * （隐私模式、磁盘压力、被别的标签页阻塞）会让本次会话后续所有读写都直接失败。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type FakeRequest = {
    error?: Error;
    result: unknown;
    onupgradeneeded?: () => void;
    onsuccess?: () => void;
    onerror?: () => void;
    onblocked?: () => void;
};

/** 让每次 open 都异步失败（onerror 在事件循环稍后触发）。 */
function installFailingIndexedDb() {
    const requests: FakeRequest[] = [];
    const open = vi.fn(() => {
        const req: FakeRequest = {
            error: new Error('open failed'),
            result: null,
            // openIdb 的 onupgradeneeded 会读它；contains=true 时不会 createObjectStore
            objectStoreNames: { contains: () => true },
        } as FakeRequest;
        requests.push(req);
        queueMicrotask(() => req.onerror?.());
        return req;
    });
    vi.stubGlobal('indexedDB', { open });
    return { open, requests };
}

beforeEach(() => {
    vi.resetModules();
    // 关掉 dev 的「内存后端」分支，强制走 IndexedDB
    vi.stubEnv('DEV', false);
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe('openIdb 失败重开', () => {
    it('第一次 open 失败后，下一次操作会重新 open', async () => {
        const { open } = installFailingIndexedDb();
        const mod = await import('@/infra/storage/binaryStorage');
        expect(mod.storageBackend).toBe('idb');

        await expect(mod.binaryStorage.get('k')).rejects.toThrow('open failed');
        expect(open).toHaveBeenCalledTimes(1);

        await expect(mod.binaryStorage.get('k')).rejects.toThrow('open failed');
        expect(open).toHaveBeenCalledTimes(2);
    });
});
