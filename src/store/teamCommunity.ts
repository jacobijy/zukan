/**
 * 队伍社区 store：广场分页缓存、公开详情、评分与评论写入、作者发布状态。
 *
 * 分层（见 docs/data/team-community.md）：
 * - 取数走 `teamCommunityApi`（薄 HTTP）；边界归一在 `services/teams/community.ts`。
 * - 公开读取允许游客；写操作统一先过 `confirmLogin()`（主动写入门禁）。
 * - 返回可判别结果，i18n 文案由页面映射，store 不依赖 vue-i18n。
 *
 * 分页状态**按排序独立**：切换「最热 / 最新」不混用 items 与游标；每个排序各有
 * 代数（generation），迟到响应不能污染当前排序。
 *
 * 注意：所有 state 与操作它们的逻辑都在 `defineStore` setup 内部。
 */
import { computed, reactive, ref } from 'vue';
import { defineStore } from 'pinia';
import { teamCommunityApi } from '@/services/api';
import { RestRequestError } from '@/services/http';
import { confirmLogin, isAuthenticated } from '@/services/session';
import type {
    CommunityComment,
    CommunityCommentsPage,
    CommunityPage,
    CommunitySort,
    CommunityTeam,
    PublicationState,
} from '@/services/teams/community';

export interface WriteOutcome<T> {
    status: 'ok';
    data: T;
}
export type CommunityOutcome<T> =
    WriteOutcome<T> | { status: 'aborted' } | { status: 'error'; statusCode?: number; code?: string; message?: string };

interface SortState {
    items: CommunityTeam[];
    nextCursor: string | null;
    loaded: boolean;
    loading: boolean;
    generation: number;
    error: boolean;
}

interface CommentState {
    items: CommunityComment[];
    nextCursor: string | null;
    total: number | null;
    viewerComment: CommunityComment | null;
    loading: boolean;
    loaded: boolean;
    /** 首屏加载失败：页面显示「加载失败 + 重试」，而不是「还没有评论」 */
    error: boolean;
}

function emptySortState(): SortState {
    return { items: [], nextCursor: null, loaded: false, loading: false, generation: 0, error: false };
}

/** 应用一页数据：第一页替换，后续页按 id 去重追加。 */
function applyCommunityPage(target: SortState, page: CommunityPage<CommunityTeam>, append: boolean): void {
    if (!append) {
        target.items = page.items;
    } else {
        const seen = new Set(target.items.map((t) => t.id));
        target.items = [...target.items, ...page.items.filter((t) => !seen.has(t.id))];
    }
    target.nextCursor = page.nextCursor;
    target.loaded = true;
    target.error = false;
}

function errInfo(e: unknown): { statusCode?: number; code?: string; message?: string } {
    if (!(e instanceof RestRequestError)) return {};
    const data = typeof e.data === 'object' && e.data !== null ? (e.data as { code?: string; error?: string }) : {};
    return { statusCode: e.statusCode, code: data.code, message: data.error };
}

export const useTeamCommunityStore = defineStore('teamCommunity', () => {
    /**
     * 账号代数（非响应式）：登出 / 换账号时自增，所有账号域 loader 在写回前比较，
     * 丢弃换号前发出的迟到响应。
     */
    let accountEpoch = 0;

    // ── 广场列表 ──
    const sort = ref<CommunitySort>('hot');
    const hot = reactive<SortState>(emptySortState());
    const latest = reactive<SortState>(emptySortState());
    const active = computed(() => (sort.value === 'hot' ? hot : latest));

    function stateOf(s: CommunitySort): SortState {
        return s === 'hot' ? hot : latest;
    }

    async function load(s: CommunitySort = sort.value, force = false): Promise<void> {
        const target = stateOf(s);
        if (target.loading) return;
        if (target.loaded && !force) return;
        const generation = ++target.generation;
        const epoch = accountEpoch;
        target.loading = true;
        target.error = false;
        try {
            const page = await teamCommunityApi.listCommunityTeams({ sort: s });
            if (generation !== target.generation || epoch !== accountEpoch) return;
            applyCommunityPage(target, page, false);
        } catch (e) {
            if (generation !== target.generation || epoch !== accountEpoch) return;
            target.error = true;
            console.warn('[community] 广场加载失败', s, e);
        } finally {
            if (generation === target.generation && epoch === accountEpoch) target.loading = false;
        }
    }

    async function loadMore(s: CommunitySort = sort.value): Promise<void> {
        const target = stateOf(s);
        if (target.loading || !target.nextCursor) return;
        const generation = target.generation;
        const epoch = accountEpoch;
        target.loading = true;
        try {
            const page = await teamCommunityApi.listCommunityTeams({ sort: s, cursor: target.nextCursor });
            if (generation !== target.generation || epoch !== accountEpoch) return;
            applyCommunityPage(target, page, true);
        } catch (e) {
            if (generation !== target.generation || epoch !== accountEpoch) return;
            target.error = true;
            console.warn('[community] 广场分页失败', s, e);
        } finally {
            if (generation === target.generation && epoch === accountEpoch) target.loading = false;
        }
    }

    /** 切换排序：保留各排序缓存，由页面负责受控回顶。 */
    function setSort(next: CommunitySort): void {
        sort.value = next;
    }

    /** 用详情/写入结果同步广场列表里的同一支队伍（可能尚未加载）。 */
    function patchListTeam(id: string, patch: (team: CommunityTeam) => CommunityTeam): void {
        for (const target of [hot, latest]) {
            const idx = target.items.findIndex((t) => t.id === id);
            if (idx >= 0) target.items.splice(idx, 1, patch(target.items[idx]));
        }
    }

    // ── 公开详情 ──
    const details = reactive<Record<string, CommunityTeam>>({});
    const detailLoading = reactive<Record<string, boolean>>({});
    const detailError = reactive<Record<string, 'not-found' | 'load-failed'>>({});
    /** 详情代数：同一 id 并发刷新时丢弃迟到响应。 */
    const detailGeneration = new Map<string, number>();

    async function openTeam(id: string, force = false): Promise<CommunityTeam | null> {
        if (!force && details[id]) return details[id];
        const generation = (detailGeneration.get(id) ?? 0) + 1;
        detailGeneration.set(id, generation);
        const epoch = accountEpoch;
        detailLoading[id] = true;
        delete detailError[id];
        try {
            const team = await teamCommunityApi.getCommunityTeam(id);
            if (detailGeneration.get(id) !== generation || epoch !== accountEpoch) return details[id] ?? null;
            details[id] = team;
            patchListTeam(id, (old) => ({
                ...old,
                name: team.name,
                author: team.author,
                payload: team.payload,
                rating: team.rating,
                commentCount: team.commentCount,
                contentUpdatedAt: team.contentUpdatedAt,
            }));
            return team;
        } catch (e) {
            if (detailGeneration.get(id) !== generation || epoch !== accountEpoch) return details[id] ?? null;
            if (e instanceof RestRequestError && e.statusCode === 404) {
                delete details[id];
                detailError[id] = 'not-found';
            } else {
                detailError[id] = 'load-failed';
            }
            console.warn('[community] 公开详情加载失败', id, e);
            return null;
        } finally {
            if (detailGeneration.get(id) === generation && epoch === accountEpoch) delete detailLoading[id];
        }
    }

    function dropDetail(id: string): void {
        delete details[id];
        delete detailError[id];
    }

    // ── 评论 ──
    const comments = reactive<Record<string, CommentState>>({});

    function commentState(id: string): CommentState {
        if (!comments[id]) {
            comments[id] = {
                items: [],
                nextCursor: null,
                total: null,
                viewerComment: null,
                loading: false,
                loaded: false,
                error: false,
            };
        }
        return comments[id];
    }

    /** 游客不应拉评论；返回 false 表示页面应显示登录引导。 */
    async function loadComments(id: string, force = false): Promise<boolean> {
        if (!isAuthenticated()) return false;
        const state = commentState(id);
        if (state.loading) return true;
        if (state.loaded && !force) return true;
        const epoch = accountEpoch;
        state.loading = true;
        state.error = false;
        try {
            const page: CommunityCommentsPage = await teamCommunityApi.listCommunityComments(id);
            if (epoch !== accountEpoch) return true;
            state.items = page.items;
            state.nextCursor = page.nextCursor;
            state.total = page.total;
            state.viewerComment = page.viewerComment;
            state.loaded = true;
            state.error = false;
            return true;
        } catch (e) {
            if (epoch !== accountEpoch) return true;
            state.error = true;
            console.warn('[community] 评论加载失败', id, e);
            return false;
        } finally {
            state.loading = false;
        }
    }

    async function loadMoreComments(id: string): Promise<void> {
        if (!isAuthenticated()) return;
        const state = commentState(id);
        if (state.loading || !state.nextCursor) return;
        const epoch = accountEpoch;
        state.loading = true;
        try {
            const page = await teamCommunityApi.listCommunityComments(id, { cursor: state.nextCursor });
            if (epoch !== accountEpoch) return;
            const seen = new Set(state.items.map((c) => c.id));
            state.items = [...state.items, ...page.items.filter((c) => !seen.has(c.id))];
            state.nextCursor = page.nextCursor;
            if (page.total !== null) state.total = page.total;
        } catch (e) {
            if (epoch !== accountEpoch) return;
            console.warn('[community] 评论分页失败', id, e);
        } finally {
            state.loading = false;
        }
    }

    // ── 评分 / 评论写入 ──
    function patchRating(id: string, tenths: number, avgTenths: number | null, count: number): void {
        const update = (team: CommunityTeam): CommunityTeam => ({
            ...team,
            rating: { avgTenths, count },
            viewer: team.viewer ? { ...team.viewer, ratingTenths: tenths } : team.viewer,
        });
        if (details[id]) details[id] = update(details[id]);
        patchListTeam(id, update);
    }

    async function saveRating(id: string, tenths: number): Promise<CommunityOutcome<number>> {
        if (!(await confirmLogin())) return { status: 'aborted' };
        try {
            const res = await teamCommunityApi.putCommunityRating(id, tenths);
            patchRating(id, tenths, res.rating.avgTenths, res.rating.count);
            return { status: 'ok', data: tenths };
        } catch (e) {
            return { status: 'error', ...errInfo(e) };
        }
    }

    function patchCommentCount(id: string, commentCount: number): void {
        const update = (team: CommunityTeam): CommunityTeam => ({ ...team, commentCount });
        if (details[id]) details[id] = update(details[id]);
        patchListTeam(id, update);
    }

    function applyCommentWrite(id: string, comment: CommunityComment, commentCount: number): void {
        const state = commentState(id);
        const idx = state.items.findIndex((c) => c.id === comment.id);
        if (idx >= 0) state.items.splice(idx, 1, comment);
        else state.items.unshift(comment);
        state.viewerComment = comment;
        state.loaded = true;
        if (state.total !== null) state.total = commentCount;
        patchCommentCount(id, commentCount);
        if (details[id]?.viewer) {
            details[id] = {
                ...details[id],
                viewer: { ...details[id].viewer!, commentId: comment.id },
            };
        }
    }

    async function saveComment(id: string, content: string): Promise<CommunityOutcome<CommunityComment>> {
        if (!(await confirmLogin())) return { status: 'aborted' };
        const existing = commentState(id).viewerComment;
        try {
            const res = existing
                ? await teamCommunityApi.updateCommunityComment(id, content)
                : await teamCommunityApi.createCommunityComment(id, content);
            applyCommentWrite(id, res.comment, res.commentCount);
            return { status: 'ok', data: res.comment };
        } catch (e) {
            return { status: 'error', ...errInfo(e) };
        }
    }

    async function deleteComment(id: string): Promise<CommunityOutcome<void>> {
        if (!(await confirmLogin())) return { status: 'aborted' };
        const state = commentState(id);
        try {
            await teamCommunityApi.deleteCommunityComment(id);
            const mine = state.viewerComment;
            if (mine) state.items = state.items.filter((c) => c.id !== mine.id);
            state.viewerComment = null;
            const nextCount = Math.max(0, (details[id]?.commentCount ?? 1) - 1);
            if (state.total !== null) state.total = Math.max(0, state.total - 1);
            patchCommentCount(id, nextCount);
            if (details[id]?.viewer) {
                details[id] = { ...details[id], viewer: { ...details[id].viewer!, commentId: null } };
            }
            return { status: 'ok', data: undefined };
        } catch (e) {
            return { status: 'error', ...errInfo(e) };
        }
    }

    // ── 作者发布管理 ──
    const publications = reactive<Record<string, PublicationState | null>>({});
    const publicationLoaded = reactive<Record<string, boolean>>({});
    const publicationLoading = reactive<Record<string, boolean>>({});
    const publicationError = reactive<Record<string, boolean>>({});
    /**
     * 发布状态请求代数（按 teamId，非响应式）：`setPublication`（发布 / 同步 / 下架
     * 成功）自增，使在途 GET 的迟到响应失效，不覆盖刚写入的 POST 结果。
     */
    const publicationGeneration = new Map<string, number>();

    async function loadPublication(teamId: string, force = false): Promise<PublicationState | null> {
        if (!isAuthenticated()) return null;
        if (publicationLoaded[teamId] && !force) return publications[teamId] ?? null;
        const epoch = accountEpoch;
        const generation = publicationGeneration.get(teamId) ?? 0;
        publicationLoading[teamId] = true;
        delete publicationError[teamId];
        try {
            const state = await teamCommunityApi.getPublicationState(teamId);
            if (epoch !== accountEpoch) return publications[teamId] ?? null;
            if (generation !== (publicationGeneration.get(teamId) ?? 0)) return publications[teamId] ?? null;
            publications[teamId] = state;
            publicationLoaded[teamId] = true;
            return state;
        } catch (e) {
            if (epoch !== accountEpoch) return publications[teamId] ?? null;
            if (generation !== (publicationGeneration.get(teamId) ?? 0)) return publications[teamId] ?? null;
            publicationError[teamId] = true;
            console.warn('[community] 发布状态加载失败', teamId, e);
            return publications[teamId] ?? null;
        } finally {
            if (epoch === accountEpoch) delete publicationLoading[teamId];
        }
    }

    function setPublication(teamId: string, state: PublicationState | null): void {
        publicationGeneration.set(teamId, (publicationGeneration.get(teamId) ?? 0) + 1);
        publications[teamId] = state;
        publicationLoaded[teamId] = true;
        delete publicationError[teamId];
    }

    async function publish(teamId: string): Promise<CommunityOutcome<PublicationState>> {
        if (!(await confirmLogin())) return { status: 'aborted' };
        try {
            const state = await teamCommunityApi.publishTeam(teamId);
            setPublication(teamId, state);
            return { status: 'ok', data: state };
        } catch (e) {
            return { status: 'error', ...errInfo(e) };
        }
    }

    async function syncPublication(teamId: string): Promise<CommunityOutcome<PublicationState>> {
        if (!(await confirmLogin())) return { status: 'aborted' };
        try {
            const state = await teamCommunityApi.syncPublication(teamId);
            setPublication(teamId, state);
            return { status: 'ok', data: state };
        } catch (e) {
            return { status: 'error', ...errInfo(e) };
        }
    }

    async function unpublish(teamId: string): Promise<CommunityOutcome<void>> {
        if (!(await confirmLogin())) return { status: 'aborted' };
        const prev = publications[teamId];
        try {
            await teamCommunityApi.unpublishTeam(teamId);
            if (prev) setPublication(teamId, { ...prev, status: 'unlisted' });
            else setPublication(teamId, null);
            return { status: 'ok', data: undefined };
        } catch (e) {
            return { status: 'error', ...errInfo(e) };
        }
    }

    /** 私人队伍删除后清理前端发布缓存（服务端会在同一事务内下架）。 */
    function forgetTeam(teamId: string): void {
        delete publications[teamId];
        delete publicationLoaded[teamId];
        delete publicationLoading[teamId];
        delete publicationError[teamId];
        publicationGeneration.delete(teamId);
    }

    // ── 账号域重置 ──
    /**
     * 登出 / 换账号时清空全部账号域缓存（见 `composables/useAccountScopedState.ts`）。
     * 保留当前排序选择（这是界面偏好，不随账号走）；自增 `accountEpoch` 使在途响应失效。
     */
    function resetAccountState(): void {
        accountEpoch++;
        // 列表：用空状态替换（generation 归零使旧响应的 generation 对比也失配）
        Object.assign(hot, emptySortState());
        Object.assign(latest, emptySortState());
        clearRecord(details);
        clearRecord(detailLoading);
        clearRecord(detailError);
        detailGeneration.clear();
        clearRecord(comments);
        clearRecord(publications);
        clearRecord(publicationLoaded);
        clearRecord(publicationLoading);
        clearRecord(publicationError);
        publicationGeneration.clear();
    }

    function clearRecord(target: Record<string, unknown>): void {
        for (const key of Object.keys(target)) delete target[key];
    }

    return {
        sort,
        hot,
        latest,
        active,
        setSort,
        load,
        loadMore,
        details,
        detailLoading,
        detailError,
        openTeam,
        dropDetail,
        comments,
        loadComments,
        loadMoreComments,
        saveRating,
        saveComment,
        deleteComment,
        publications,
        publicationLoaded,
        publicationLoading,
        publicationError,
        loadPublication,
        publish,
        syncPublication,
        unpublish,
        forgetTeam,
        resetAccountState,
    };
});
