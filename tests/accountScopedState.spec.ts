/**
 * 账号域重置入口（`src/composables/useAccountScopedState.ts`）用例。
 *
 * 登出与登录成功（`LoginModal.reportSuccess`，且必须早于 `loadFavorites(true)`）都调用它；
 * 这里验证它确实清空三个 store 的账号域状态、保留本机模板草稿。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

vi.mock('@/services/session', () => ({
    isAuthenticated: () => true,
    ensureFreshSession: () => Promise.resolve(true),
    confirmLogin: () => Promise.resolve(true),
    clearSession: () => undefined,
}));

vi.mock('@/services/api', () => ({
    authApi: { refresh: () => Promise.resolve({}) },
    teamCommunityApi: {},
    teamsApi: {},
    templatesApi: {},
}));

// 模板 store 在模块初始化时读本地草稿
vi.stubGlobal('uni', {
    getStorageSync: () => undefined,
    setStorageSync: () => undefined,
});

import { resetAccountScopedState } from '@/composables/useAccountScopedState';
import { useTeamCommunityStore } from '@/store/teamCommunity';
import { useTeamsStore } from '@/store/teams';
import { useTemplatesStore } from '@/store/templates';

beforeEach(() => {
    setActivePinia(createPinia());
});

describe('resetAccountScopedState', () => {
    it('清空社区 / 队伍 / 模板云端状态，保留模板本机草稿', () => {
        const community = useTeamCommunityStore();
        const teams = useTeamsStore();
        const templates = useTemplatesStore();

        community.hot.items = [{ id: 't1' } as never];
        community.details['t1'] = { id: 't1' } as never;
        community.sort = 'new';
        teams.summaries = [{ id: 't1' } as never];
        teams.listLoaded = true;
        teams.needsLogin = true;
        teams.currentId = 't1';
        templates.cloudSummaries = [{ id: 'srv-1' } as never];
        templates.needsLogin = true;
        templates.currentId = 'srv-1';
        templates.drafts = [
            {
                id: 'local-1',
                name: '本机草稿',
                payload: { format: 'standard', members: [] } as never,
                createdAt: 'c',
                updatedAt: 'u',
            },
        ];

        resetAccountScopedState();

        expect(community.hot.items).toEqual([]);
        expect(community.details).toEqual({});
        // 排序是本机界面偏好，不随账号重置
        expect(community.sort).toBe('new');
        expect(teams.summaries).toEqual([]);
        expect(teams.listLoaded).toBe(false);
        expect(teams.needsLogin).toBe(false);
        expect(teams.currentId).toBeNull();
        expect(templates.cloudSummaries).toEqual([]);
        expect(templates.needsLogin).toBe(false);
        expect(templates.currentId).toBeNull();
        expect(templates.drafts.map((d) => d.id)).toEqual(['local-1']);
    });
});
