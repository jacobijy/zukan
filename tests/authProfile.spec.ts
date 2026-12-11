/**
 * 展示昵称（`display_name`）用例。
 *
 * mock http 层，stub uni storage：验证登录 / 第三方登录成功后落盘生效展示名、
 * 响应缺字段（旧后端）时清掉上一账号的昵称、`updateProfile` 的 Bearer + 缓存覆盖，
 * 以及 400 不改缓存、未登录不发请求、401 走会话失效语义。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── mock http：提供 rest.post / rest.put 与 auth.ts 同源的 RestRequestError ──
class MockRestError extends Error {
    statusCode?: number;
    data?: unknown;
    constructor(message: string, statusCode?: number, data?: unknown) {
        super(message);
        this.name = 'RestRequestError';
        this.statusCode = statusCode;
        this.data = data;
    }
}
const postMock = vi.fn();
const putMock = vi.fn();
vi.mock('@/services/http', () => ({
    RestRequestError: MockRestError,
    rest: {
        post: (...args: unknown[]) => postMock(...args),
        put: (...args: unknown[]) => putMock(...args),
    },
}));

// ── uni storage stub ──
const store: Record<string, string> = {};
beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
    postMock.mockReset();
    putMock.mockReset();
    vi.stubGlobal('uni', {
        setStorageSync: (k: string, v: unknown) => {
            store[k] = String(v);
        },
        getStorageSync: (k: string) => store[k] ?? '',
        removeStorageSync: (k: string) => {
            delete store[k];
        },
    });
});

const LOGIN = {
    access_token: 'access-xyz',
    refresh_token: 'refresh-xyz',
    token_type: 'Bearer' as const,
    display_name: '小智',
};

async function authClient() {
    return await import('@/services/api/auth');
}

describe('登录响应落盘昵称', () => {
    it('密码登录成功后缓存生效展示名', async () => {
        postMock.mockResolvedValue(LOGIN);
        const auth = await authClient();
        await auth.login({ identifier: 'ash', password: 'Pikachu123!' });

        expect(store['zukan_token']).toBe('access-xyz');
        expect(store['zukan_display_name']).toBe('小智');
    });

    it('第三方登录同样缓存昵称', async () => {
        postMock.mockResolvedValue({ ...LOGIN, new_user: false });
        const auth = await authClient();
        await auth.loginWithWeixin({ code: 'the-code', app_type: 'mp' });

        expect(store['zukan_display_name']).toBe('小智');
    });

    it('响应缺 display_name（旧后端）时清掉上一个账号的昵称', async () => {
        store['zukan_display_name'] = '小茂';
        postMock.mockResolvedValue({
            access_token: 'access-xyz',
            refresh_token: 'refresh-xyz',
            token_type: 'Bearer',
        });
        const auth = await authClient();
        await auth.login({ identifier: 'gary', password: 'x' });

        expect(store['zukan_display_name']).toBeUndefined();
    });
});

describe('修改昵称', () => {
    // 修改需登录：预置 access token 与旧昵称。
    beforeEach(() => {
        store['zukan_token'] = 'existing-access';
        store['zukan_display_name'] = '小智';
    });

    it('带 Bearer PUT /auth/profile，并用返回值覆盖缓存', async () => {
        putMock.mockResolvedValue({ display_name: '真嗣' });
        const auth = await authClient();
        const name = await auth.updateProfile('  真嗣  ');

        const [path, body, opts] = putMock.mock.calls[0];
        expect(path).toBe('/auth/profile');
        expect(body).toEqual({ display_name: '  真嗣  ' });
        expect(opts.header.Authorization).toBe('Bearer existing-access');
        expect(opts.recoverUnauthorized).toBe(true);
        expect(name).toBe('真嗣');
        expect(store['zukan_display_name']).toBe('真嗣');
    });

    it('400 INVALID_INPUT 抛错且不改缓存', async () => {
        putMock.mockRejectedValue(
            new MockRestError('fail', 400, { error: '昵称不能包含控制字符', code: 'INVALID_INPUT' }),
        );
        const auth = await authClient();
        await expect(auth.updateProfile('a\tb')).rejects.toMatchObject({
            statusCode: 400,
            code: 'INVALID_INPUT',
        });
        expect(store['zukan_display_name']).toBe('小智');
    });

    it('401 映射为会话失效（UNAUTHORIZED），不是凭据错误', async () => {
        putMock.mockRejectedValue(new MockRestError('fail', 401, { code: 'UNAUTHENTICATED' }));
        const auth = await authClient();
        await expect(auth.updateProfile('真嗣')).rejects.toMatchObject({
            statusCode: 401,
            code: 'UNAUTHORIZED',
        });
    });

    it('未登录直接抛 UNAUTHORIZED，不发请求', async () => {
        delete store['zukan_token'];
        const auth = await authClient();
        await expect(auth.updateProfile('真嗣')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        expect(putMock).not.toHaveBeenCalled();
    });
});

describe('昵称缓存模块', () => {
    it('写入 / 读取 / 清空', async () => {
        const mod = await import('@/services/profile/displayName');

        mod.setDisplayName('小智');
        expect(store['zukan_display_name']).toBe('小智');
        expect(mod.getDisplayName()).toBe('小智');

        mod.setDisplayName('');
        expect(mod.getDisplayName()).toBe('');

        mod.setDisplayName('小茂');
        mod.clearDisplayName();
        expect(mod.getDisplayName()).toBe('');
        expect(store['zukan_display_name']).toBeUndefined();
    });
});
