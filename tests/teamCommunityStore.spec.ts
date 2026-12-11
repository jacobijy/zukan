/**
 * 队伍社区 store 用例（`src/store/teamCommunity.ts`）。
 *
 * mock teamCommunityApi + session 写入门禁：覆盖按排序独立缓存、游标去重追加、
 * 评论游客跳过、评分/评论回填、发布闸门与缓存清理。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ctrl = vi.hoisted<Record<string, any>>(() => ({}));

vi.mock('@/services/session', () => ({
    isAuthenticated: () => ctrl.isAuth,
    confirmLogin: () => ctrl.confirmLogin(),
}));

vi.mock('@/services/api', () => ({
    teamCommunityApi: {
        listCommunityTeams: (...a: unknown[]) => ctrl.list(...a),
        getCommunityTeam: (...a: unknown[]) => ctrl.get(...a),
        listCommunityComments: (...a: unknown[]) => ctrl.listComments(...a),
        putCommunityRating: (...a: unknown[]) => ctrl.putRating(...a),
        createCommunityComment: (...a: unknown[]) => ctrl.createComment(...a),
        updateCommunityComment: (...a: unknown[]) => ctrl.updateComment(...a),
        deleteCommunityComment: (...a: unknown[]) => ctrl.deleteComment(...a),
        getPublicationState: (...a: unknown[]) => ctrl.getPublication(...a),
        publishTeam: (...a: unknown[]) => ctrl.publish(...a),
        syncPublication: (...a: unknown[]) => ctrl.sync(...a),
        unpublishTeam: (...a: unknown[]) => ctrl.unpublish(...a),
    },
}));

import { useTeamCommunityStore } from '@/store/teamCommunity';

function team(id: string, overrides: Record<string, unknown> = {}) {
    return {
        id,
        name: `队-${id}`,
        author: { id: 'u1', displayName: '小智' },
        payload: { format: 'singles', ruleset: 'champions', members: [] },
        rating: { avgTenths: 40, count: 2 },
        commentCount: 1,
        publishedAt: 'a',
        contentUpdatedAt: 'b',
        viewer: null,
        ...overrides,
    };
}

function page(items: unknown[], nextCursor: string | null = null) {
    return { items, nextCursor, asOf: null, total: items.length };
}

const pubState = {
    id: 'pub-1',
    status: 'listed',
    publishedAt: 'a',
    contentUpdatedAt: 'b',
    rating: { avgTenths: null, count: 0 },
    commentCount: 0,
};

beforeEach(() => {
    setActivePinia(createPinia());
    ctrl.isAuth = true;
    ctrl.confirmLogin = vi.fn().mockResolvedValue(true);
    ctrl.list = vi.fn().mockResolvedValue(page([]));
    ctrl.get = vi.fn().mockResolvedValue(team('pub-1'));
    ctrl.listComments = vi.fn().mockResolvedValue({
        items: [],
        nextCursor: null,
        total: 0,
        viewerComment: null,
    });
    ctrl.putRating = vi.fn().mockResolvedValue({
        rating: { avgTenths: 43, count: 3 },
        viewerRatingTenths: 43,
    });
    ctrl.createComment = vi.fn().mockResolvedValue({
        comment: {
            id: 'c1',
            author: { id: 'u2', displayName: '小茂' },
            content: '好',
            isMine: true,
            isTeamAuthor: false,
            createdAt: 'a',
            updatedAt: 'b',
        },
        commentCount: 4,
    });
    ctrl.updateComment = vi.fn();
    ctrl.deleteComment = vi.fn().mockResolvedValue(undefined);
    ctrl.getPublication = vi.fn().mockResolvedValue(null);
    ctrl.publish = vi.fn().mockResolvedValue(pubState);
    ctrl.sync = vi.fn().mockResolvedValue({ ...pubState, contentUpdatedAt: 'c' });
    ctrl.unpublish = vi.fn().mockResolvedValue(undefined);
});

describe('广场列表', () => {
    it('默认最热，load 只请求当前排序', async () => {
        const store = useTeamCommunityStore();
        expect(store.sort).toBe('hot');
        ctrl.list.mockResolvedValue(page([team('a')]));

        await store.load();
        expect(ctrl.list).toHaveBeenCalledWith({ sort: 'hot' });
        expect(store.hot.items.map((t) => t.id)).toEqual(['a']);
        expect(store.latest.items).toEqual([]);
    });

    it('两个排序各自独立缓存，切换不互相覆盖', async () => {
        const store = useTeamCommunityStore();
        ctrl.list.mockImplementation(({ sort }: { sort: string }) =>
            Promise.resolve(page([team(sort === 'hot' ? 'hot-1' : 'new-1')])),
        );
        await store.load('hot');
        await store.load('new');

        expect(store.hot.items.map((t) => t.id)).toEqual(['hot-1']);
        expect(store.latest.items.map((t) => t.id)).toEqual(['new-1']);
        store.setSort('new');
        expect(store.active.items.map((t) => t.id)).toEqual(['new-1']);
    });

    it('游标追加按 id 去重', async () => {
        const store = useTeamCommunityStore();
        ctrl.list = vi
            .fn()
            .mockResolvedValueOnce(page([team('a'), team('b')], 'cur-2'))
            .mockResolvedValueOnce(page([team('b'), team('c')]));

        await store.load('hot');
        await store.loadMore('hot');

        expect(store.hot.items.map((t) => t.id)).toEqual(['a', 'b', 'c']);
        expect(store.hot.nextCursor).toBeNull();
    });

    it('没有 nextCursor 时 loadMore 不发请求', async () => {
        const store = useTeamCommunityStore();
        ctrl.list.mockResolvedValue(page([team('a')], null));
        await store.load('hot');
        await store.loadMore('hot');
        expect(ctrl.list).toHaveBeenCalledTimes(1);
    });

    it('加载失败 → error 标记，已加载缓存保留', async () => {
        const store = useTeamCommunityStore();
        ctrl.list.mockRejectedValueOnce(new Error('down'));
        await store.load('hot');
        expect(store.hot.error).toBe(true);
        expect(store.hot.items).toEqual([]);
    });
});

describe('公开详情与评分', () => {
    it('openTeam 缓存；写入评分回填详情与列表', async () => {
        const store = useTeamCommunityStore();
        ctrl.list.mockResolvedValue(page([team('pub-1')]));
        ctrl.get.mockResolvedValue(
            team('pub-1', { viewer: { isOwner: false, ratingTenths: null, commentId: null } }),
        );
        await store.load('hot');
        await store.openTeam('pub-1');

        const out = await store.saveRating('pub-1', 43);
        expect(out).toEqual({ status: 'ok', data: 43 });
        expect(store.details['pub-1'].rating).toEqual({ avgTenths: 43, count: 3 });
        expect(store.details['pub-1'].viewer?.ratingTenths).toBe(43);
        expect(store.hot.items[0].rating).toEqual({ avgTenths: 43, count: 3 });
    });

    it('评分登录闸门取消 → aborted，不发请求', async () => {
        const store = useTeamCommunityStore();
        ctrl.confirmLogin.mockResolvedValue(false);
        await expect(store.saveRating('pub-1', 43)).resolves.toEqual({ status: 'aborted' });
        expect(ctrl.putRating).not.toHaveBeenCalled();
    });

    it('404 详情标记 not-found', async () => {
        const store = useTeamCommunityStore();
        const { RestRequestError } = await import('@/services/http');
        ctrl.get.mockRejectedValue(new RestRequestError('gone', 404));
        await expect(store.openTeam('missing')).resolves.toBeNull();
        expect(store.detailError['missing']).toBe('not-found');
    });
});

describe('评论', () => {
    it('游客不拉评论、不调接口', async () => {        const store = useTeamCommunityStore();
        ctrl.isAuth = false;
        await expect(store.loadComments('pub-1')).resolves.toBe(false);
        expect(ctrl.listComments).not.toHaveBeenCalled();
    });

    it('登录后加载评论与 viewer_comment', async () => {
        const store = useTeamCommunityStore();
        ctrl.listComments.mockResolvedValue({
            items: [],
            nextCursor: null,
            total: 2,
            viewerComment: {
                id: 'c1',
                author: { id: 'u2', displayName: '小茂' },
                content: '好',
                isMine: true,
                isTeamAuthor: false,
                createdAt: 'a',
                updatedAt: 'b',
            },
        });
        await expect(store.loadComments('pub-1')).resolves.toBe(true);
        expect(store.comments['pub-1'].viewerComment?.id).toBe('c1');
    });

    it('无已有评论 → 创建；有 → 编辑；评论数回填', async () => {
        const store = useTeamCommunityStore();
        ctrl.get.mockResolvedValue(team('pub-1', { commentCount: 3 }));
        await store.openTeam('pub-1');

        const first = await store.saveComment('pub-1', '好');
        expect(first.status).toBe('ok');
        expect(ctrl.createComment).toHaveBeenCalled();
        expect(store.details['pub-1'].commentCount).toBe(4);

        ctrl.updateComment.mockResolvedValue({
            comment: { ...ctrl.createComment.mock.results[0].value.comment, content: '改' },
            commentCount: 4,
        });
        const second = await store.saveComment('pub-1', '改');
        expect(second.status).toBe('ok');
        expect(ctrl.updateComment).toHaveBeenCalled();
        expect(ctrl.createComment).toHaveBeenCalledTimes(1);
    });

    it('删除评论 → 本地移除并减计数', async () => {
        const store = useTeamCommunityStore();
        ctrl.get.mockResolvedValue(team('pub-1', { commentCount: 2 }));
        ctrl.listComments.mockResolvedValue({
            items: [],
            nextCursor: null,
            total: 2,
            viewerComment: {
                id: 'c1',
                author: { id: 'u2', displayName: '小茂' },
                content: '好',
                isMine: true,
                isTeamAuthor: false,
                createdAt: 'a',
                updatedAt: 'b',
            },
        });
        await store.openTeam('pub-1');
        await store.loadComments('pub-1');

        await expect(store.deleteComment('pub-1')).resolves.toEqual({ status: 'ok', data: undefined });
        expect(store.comments['pub-1'].viewerComment).toBeNull();
        expect(store.details['pub-1'].commentCount).toBe(1);
    });
    it('评论加载失败置 error，重试成功后清除', async () => {
        const store = useTeamCommunityStore();
        ctrl.listComments.mockRejectedValueOnce(new Error('down'));
        await expect(store.loadComments('pub-1')).resolves.toBe(false);
        expect(store.comments['pub-1'].error).toBe(true);
        expect(store.comments['pub-1'].loaded).toBe(false);

        await expect(store.loadComments('pub-1')).resolves.toBe(true);
        expect(store.comments['pub-1'].error).toBe(false);
        expect(store.comments['pub-1'].loaded).toBe(true);
    });
});

function deferred<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
}

describe('账号域重置', () => {
    it('resetAccountState 清空广场 / 详情 / 评论 / 发布状态，保留排序选择', async () => {
        const store = useTeamCommunityStore();
        ctrl.list.mockResolvedValue(page([team('a')]));
        ctrl.get.mockResolvedValue(team('a'));
        ctrl.getPublication.mockResolvedValue(pubState);
        await store.load('hot');
        store.setSort('new');
        await store.openTeam('a');
        await store.loadComments('a');
        await store.loadPublication('a');
        expect(store.hot.items).toHaveLength(1);
        expect(store.details['a']).toBeTruthy();
        expect(store.comments['a']).toBeTruthy();
        expect(store.publications['a']).toBeTruthy();

        store.resetAccountState();

        expect(store.hot.items).toEqual([]);
        expect(store.latest.items).toEqual([]);
        expect(store.details).toEqual({});
        expect(store.detailError).toEqual({});
        expect(store.detailLoading).toEqual({});
        expect(store.comments).toEqual({});
        expect(store.publications).toEqual({});
        expect(store.publicationLoaded).toEqual({});
        expect(store.publicationLoading).toEqual({});
        expect(store.publicationError).toEqual({});
        expect(store.sort).toBe('new');
    });

    it('换号前发出的列表 / 详情 / 评论 / 发布响应被丢弃', async () => {
        const store = useTeamCommunityStore();

        const listReq = deferred<ReturnType<typeof page>>();
        ctrl.list.mockReturnValue(listReq.promise);
        const listP = store.load('hot');

        const detailReq = deferred<ReturnType<typeof team>>();
        ctrl.get.mockReturnValue(detailReq.promise);
        const detailP = store.openTeam('a');

        const commentsReq = deferred<Record<string, unknown>>();
        ctrl.listComments.mockReturnValue(commentsReq.promise);
        const commentsP = store.loadComments('a');

        const pubReq = deferred<typeof pubState>();
        ctrl.getPublication.mockReturnValue(pubReq.promise);
        const pubP = store.loadPublication('a');

        store.resetAccountState();

        listReq.resolve(page([team('a')]));
        detailReq.resolve(team('a'));
        commentsReq.resolve({ items: [], nextCursor: null, total: 0, viewerComment: null });
        pubReq.resolve(pubState);
        await Promise.all([listP, detailP, commentsP, pubP]);

        expect(store.hot.items).toEqual([]);
        expect(store.details).toEqual({});
        expect(store.comments).toEqual({});
        expect(store.publications).toEqual({});
        expect(store.publicationLoaded).toEqual({});
        expect(store.publicationLoading).toEqual({});
    });
});

describe('发布管理', () => {    it('发布 / 同步 / 下架更新缓存；闸门取消不发请求', async () => {
        const store = useTeamCommunityStore();
        await store.loadPublication('t1');
        expect(store.publications['t1']).toBeNull();

        await store.publish('t1');
        expect(store.publications['t1']?.status).toBe('listed');

        await store.syncPublication('t1');
        expect(store.publications['t1']?.contentUpdatedAt).toBe('c');

        await store.unpublish('t1');
        expect(store.publications['t1']?.status).toBe('unlisted');

        ctrl.confirmLogin.mockResolvedValue(false);
        await expect(store.publish('t2')).resolves.toEqual({ status: 'aborted' });
        expect(ctrl.publish).toHaveBeenCalledTimes(1);
    });

    it('forgetTeam 清理发布缓存', async () => {
        const store = useTeamCommunityStore();
        ctrl.getPublication.mockResolvedValue(pubState);
        await store.loadPublication('t1');
        expect(store.publicationLoaded['t1']).toBe(true);

        store.forgetTeam('t1');
        expect(store.publicationLoaded['t1']).toBeUndefined();
        expect(store.publications['t1']).toBeUndefined();
    });

    it('在途 GET 的迟到响应不覆盖刚写入的发布结果', async () => {
        const store = useTeamCommunityStore();
        const gate = deferred<typeof pubState>();
        ctrl.getPublication.mockReturnValue(gate.promise);

        const pending = store.loadPublication('t1');
        // GET 挂起期间用户点了发布（POST 成功 → setPublication 自增代数）
        await store.publish('t1');
        expect(store.publications['t1']?.contentUpdatedAt).toBe('b');

        // 迟到的 GET 返回旧数据，不能写回
        gate.resolve({ ...pubState, contentUpdatedAt: 'old', status: 'draft' });
        await pending;

        expect(store.publications['t1']?.status).toBe('listed');
        expect(store.publications['t1']?.contentUpdatedAt).toBe('b');
        expect(store.publicationLoading['t1']).toBeUndefined();
    });
});
