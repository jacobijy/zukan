/**
 * HTTP 地址拼接：主域 base 与资产 base 的边界
 *
 * 两类请求极易混用，混错的后果是 404（资产域没有 `/assets/**`，主域没有 `/data/**`）：
 * - 资产域（`VITE_ASSET_BASE_URL`）：`/data/<release>/**`、`/battle/**`、`/app/img/**`
 * - 主域（`VITE_API_BASE_URL`）：`/api/v1/**` 与公开 JSON `/assets/config/**`
 *
 * 这里只断言拼接结果（不触发网络），并确认资产 URL 不再带 dev cache-bust / 签名参数。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type BinaryModule = typeof import('@/services/http/binaryRequest');
type RequestModule = typeof import('@/services/http/request');

async function freshModules(): Promise<{ binary: BinaryModule; request: RequestModule }> {
    vi.resetModules();
    const binary = await import('@/services/http/binaryRequest');
    const request = await import('@/services/http/request');
    return { binary, request };
}

beforeEach(() => {
    vi.stubEnv('VITE_ASSET_BASE_URL', 'https://assets.test');
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.test');
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
});

describe('buildAssetUrl（资产域）', () => {
    it('相对路径 / 根路径都拼到资产 base', async () => {
        const { binary } = await freshModules();

        expect(binary.buildAssetUrl('data/rel/fb/gen-9.bin')).toBe(
            'https://assets.test/data/rel/fb/gen-9.bin',
        );
        expect(binary.buildAssetUrl('/battle/meta.json')).toBe(
            'https://assets.test/battle/meta.json',
        );
    });

    it('绝对 URL 原样透传', async () => {
        const { binary } = await freshModules();
        expect(binary.buildAssetUrl('https://cdn.example/x.bin')).toBe(
            'https://cdn.example/x.bin',
        );
    });

    it('不再附带 dev cache-bust 或签名参数', async () => {
        const { binary } = await freshModules();
        const url = binary.buildAssetUrl('data/rel/fb/gen-9.bin');

        expect(url).not.toContain('_dc=');
        expect(url).not.toContain('sign=');
    });
});

describe('buildMainDomainUrl（主域公开 JSON）', () => {
    it('拼到 API base，不加 /api/v1 前缀', async () => {
        const { request } = await freshModules();

        expect(request.buildMainDomainUrl('assets/config/entry-layout.json')).toBe(
            'https://api.test/assets/config/entry-layout.json',
        );
        expect(request.buildMainDomainUrl('/assets/config/entry-layout.json')).toBe(
            'https://api.test/assets/config/entry-layout.json',
        );
    });

    it('绝对 URL 原样透传', async () => {
        const { request } = await freshModules();
        expect(request.buildMainDomainUrl('https://other.example/x.json')).toBe(
            'https://other.example/x.json',
        );
    });

    it('不会误用资产 base', async () => {
        const { request } = await freshModules();
        expect(request.buildMainDomainUrl('assets/config/x.json')).not.toContain('assets.test');
    });
});
