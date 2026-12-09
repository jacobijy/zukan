/**
 * 队伍社区 API 客户端用例（`src/services/api/teamCommunity.ts`）。
 *
 * 与 `teamsApi.spec.ts` 同法 stub `uni.request`，重点验证公开读取的
 * 「可选 Bearer + 不恢复 401」与写端点的「强制 Bearer + 401 恢复」。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ token: '' }));
vi.mock('@/services/session/token', () => ({ getToken: () => state.token }));

interface Captured {
    url: string;
    method: string;
    data?: string;
    header: Record<string, string>;
    dataType?: string;
}
let requestCalls: Captured[] = [];
let responseQueue: { statusCode: number; data: unknown }[] = [];

vi.stubGlobal('uni', {
    request(opts: Captured & { success: (r: { statusCode: number; data: unknown }) => void }) {
        const call = { url: opts.url, method: opts.method, data: opts.data, header: opts.header, dataType: opts.dataType };
        requestCalls.push(call);
        const next = responseQueue.shift() ?? { statusCode: 200, data: {} };
        opts.success({ statusCode: next.statusCode, data: next.data });
    },
});

import {
    createCommunityComment,
    deleteCommunityComment,
    getCommunityTeam,
    getPublicationState,
    listCommunityComments,
    listCommunityTeams,
    publishTeam,
    putCommunityRating,
    syncPublication,
    unpublishTeam,
    updateCommunityComment,
} from '@/services/api/teamCommunity';
import { setUnauthorizedHandler } from '@/services/http';

const rawTeam = {
    id: 'pub-1',
    name: '队',
    author: { id: 'u1', display_name: '小智' },
    payload: { format: 'singles', ruleset: 'champions', members: [] },
    rating: { avg_tenths: 43, count: 2 },
    comment_count: 1,
    published_at: 'a',
    content_updated_at: 'b',
};

const publication = {
    id: 'pub-1',
    status: 'listed',
    published_at: 'a',
    content_updated_at: 'b',
    rating: { avg_tenths: 43, count: 2 },
    comment_count: 1,
};

beforeEach(() => {
    state.token = '';
    requestCalls = [];
    responseQueue = [];
    setUnauthorizedHandler(null);
});

describe('公开读取', () => {
    it('游客列表：无 Authorization，sort/limit/cursor 正确编码', async () => {
        responseQueue = [{ statusCode: 200, data: { items: [rawTeam], next_cursor: 'c 2', total: 1 } }];
        const page = await listCommunityTeams({ sort: 'hot', limit: 20, cursor: 'a&b' });

        const call = requestCalls[0];
        expect(call.method).toBe('GET');
        expect(call.url).toContain('/api/v1/community/teams?sort=hot&limit=20&cursor=a%26b');
        expect(call.header.Authorization).toBeUndefined();
        expect(page.items).toHaveLength(1);
        expect(page.nextCursor).toBe('c 2');
    });

    it('登录用户公开读取会带 Bearer，但不启用 401 恢复', async () => {
        state.token = 'tok';
        const handler = vi.fn(async () => true);
        setUnauthorizedHandler(handler);
        responseQueue = [{ statusCode: 401, data: {} }];

        await expect(getCommunityTeam('pub-1')).rejects.toMatchObject({ statusCode: 401 });
        expect(requestCalls[0].header.Authorization).toBe('Bearer tok');
        expect(handler).not.toHaveBeenCalled();
    });

    it('公开详情返回归一化队伍', async () => {
        responseQueue = [{ statusCode: 200, data: rawTeam }];
        const team = await getCommunityTeam('pub-1');
        expect(team.name).toBe('队');
        expect(team.rating).toEqual({ avgTenths: 43, count: 2 });
    });
});

describe('评论读取（必需登录）', () => {
    it('无 token → 请求前 reject 401', async () => {
        await expect(listCommunityComments('pub-1')).rejects.toMatchObject({ statusCode: 401 });
        expect(requestCalls).toHaveLength(0);
    });

    it('401 走 refresh 恢复并用新 token 重试', async () => {
        state.token = 'tok';
        setUnauthorizedHandler(async () => {
            state.token = 'tok2';
            return true;
        });
        responseQueue = [
            { statusCode: 401, data: { code: 'UNAUTHENTICATED' } },
            { statusCode: 200, data: { items: [], total: 0, next_cursor: null, viewer_comment: null } },
        ];
        await listCommunityComments('pub-1', { limit: 10 });
        expect(requestCalls).toHaveLength(2);
        expect(requestCalls[0].header.Authorization).toBe('Bearer tok');
        expect(requestCalls[1].header.Authorization).toBe('Bearer tok2');
        expect(requestCalls[1].url).toContain('/comments?limit=10');
    });
});

describe('写端点', () => {
    it('putCommunityRating：PUT，body 为整数十分之一星', async () => {
        state.token = 'tok';
        responseQueue = [{ statusCode: 200, data: { rating: { avg_tenths: 43, count: 2 }, viewer_rating_tenths: 43 } }];
        const res = await putCommunityRating('pub-1', 43);
        expect(requestCalls[0].method).toBe('PUT');
        expect(JSON.parse(requestCalls[0].data!)).toEqual({ rating_tenths: 43 });
        expect(res.viewerRatingTenths).toBe(43);
    });

    it('创建 / 编辑评论使用 POST / PUT 同一路径', async () => {
        state.token = 'tok';
        responseQueue = [
            { statusCode: 201, data: { comment: commentRaw(), comment_count: 2 } },
            { statusCode: 200, data: { comment: commentRaw(), comment_count: 2 } },
        ];
        await createCommunityComment('pub-1', '好');
        await updateCommunityComment('pub-1', '改');
        expect(requestCalls[0].method).toBe('POST');
        expect(requestCalls[1].method).toBe('PUT');
        expect(requestCalls[0].url).toContain('/community/teams/pub-1/comment');
        expect(JSON.parse(requestCalls[1].data!)).toEqual({ content: '改' });
    });

    it('删除评论：DELETE + dataType text', async () => {
        state.token = 'tok';
        responseQueue = [{ statusCode: 204, data: '' }];
        await expect(deleteCommunityComment('pub-1')).resolves.toBeUndefined();
        expect(requestCalls[0].method).toBe('DELETE');
        expect(requestCalls[0].dataType).toBe('text');
    });
});

describe('发布管理', () => {
    it('未发布 → null', async () => {
        state.token = 'tok';
        responseQueue = [{ statusCode: 200, data: { publication: null } }];
        await expect(getPublicationState('t1')).resolves.toBeNull();
    });

    it('发布 / 同步 / 下架接线', async () => {
        state.token = 'tok';
        responseQueue = [
            { statusCode: 201, data: { publication } },
            { statusCode: 200, data: { publication: { ...publication, content_updated_at: 'c' } } },
            { statusCode: 204, data: '' },
        ];
        const published = await publishTeam('t1');
        const synced = await syncPublication('t1');
        await unpublishTeam('t1');

        expect(published.id).toBe('pub-1');
        expect(synced.contentUpdatedAt).toBe('c');
        expect(requestCalls.map((c) => c.method)).toEqual(['POST', 'PUT', 'DELETE']);
        expect(requestCalls[0].url).toContain('/api/v1/teams/t1/publication');
        expect(requestCalls[2].dataType).toBe('text');
    });
});

function commentRaw() {
    return {
        id: 'c1',
        author: { id: 'u2', display_name: '小茂' },
        content: '好',
        is_mine: true,
        is_team_author: false,
        created_at: 'a',
        updated_at: 'b',
    };
}
