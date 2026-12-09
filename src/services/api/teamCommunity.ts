/**
 * 队伍社区 API 客户端（对接 `docs/data/team-community.md`）。
 *
 * 与 `teams.ts` 的关键区别：本模块同时包含**匿名公开读**与**严格鉴权写**。
 * - 公开列表 / 详情：可选 Bearer；不启用 `recoverUnauthorized`，401 不重试，
 *   由调用方按游客降级（后端对无效 token 也按游客处理）。
 * - 评论读 / 评分 / 评论写 / 作者发布管理：要求 Bearer 并启用 401 恢复。
 *
 * 本模块只做 HTTP 与边界归一（`services/teams/community.ts`），不做 UI 分支。
 */
import { rest, RestRequestError } from '@/services/http';
import { getToken } from '@/services/session/token';
import {
    toCommentWriteResult,
    toCommentsPage,
    toCommunityTeam,
    toCommunityTeamPage,
    toPublicationState,
    toRatingWriteResult,
    type CommentWriteResult,
    type CommunityCommentsPage,
    type CommunityPage,
    type CommunitySort,
    type CommunityTeam,
    type PublicationState,
    type RatingWriteResult,
} from '@/services/teams/community';

function optionalAuthHeader(): Record<string, string> {
    const access = getToken();
    return access ? { Authorization: `Bearer ${access}` } : {};
}

function authHeader(): Record<string, string> {
    const access = getToken();
    if (!access) throw new RestRequestError('未登录', 401);
    return { Authorization: `Bearer ${access}` };
}

function buildQuery(params: Record<string, string | number | null | undefined>): string {
    const parts: string[] = [];
    for (const [key, value] of Object.entries(params)) {
        if (value === null || value === undefined || value === '') continue;
        parts.push(`${key}=${encodeURIComponent(String(value))}`);
    }
    return parts.length > 0 ? `?${parts.join('&')}` : '';
}

// ── 公开读取（游客可用） ────────────────────────────────

export interface ListCommunityParams {
    sort?: CommunitySort;
    limit?: number;
    cursor?: string | null;
}

/** 广场列表。返回已归一分页；整体形状异常时降级为空页。 */
export async function listCommunityTeams(params: ListCommunityParams = {}): Promise<CommunityPage<CommunityTeam>> {
    const q = buildQuery({ sort: params.sort, limit: params.limit, cursor: params.cursor });
    const res = await rest.get<unknown>(`/community/teams${q}`, {
        header: optionalAuthHeader(),
        // 公开读取不启用 401 恢复：过期 token 应降级为游客，而不是弹登录。
        recoverUnauthorized: false,
    });
    return toCommunityTeamPage(res);
}

/** 公开详情；不存在 / 已下架由 REST 层抛 404。 */
export async function getCommunityTeam(id: string): Promise<CommunityTeam> {
    const res = await rest.get<unknown>(`/community/teams/${encodeURIComponent(id)}`, {
        header: optionalAuthHeader(),
        recoverUnauthorized: false,
    });
    const team = toCommunityTeam(res);
    if (!team) throw new RestRequestError('公开队伍数据无效', 500, res);
    return team;
}

// ── 评论读取（必需登录） ────────────────────────────────

export interface ListCommentParams {
    limit?: number;
    cursor?: string | null;
}

export async function listCommunityComments(
    id: string,
    params: ListCommentParams = {},
): Promise<CommunityCommentsPage> {
    const q = buildQuery({ limit: params.limit, cursor: params.cursor });
    const res = await rest.get<unknown>(`/community/teams/${encodeURIComponent(id)}/comments${q}`, {
        header: authHeader(),
        recoverUnauthorized: true,
    });
    return toCommentsPage(res);
}

// ── 评分 / 评论写入（必需登录） ─────────────────────────

/** 新增或覆盖当前用户评分。`tenths` 必须由调用方保证为 0..50 整数。 */
export async function putCommunityRating(id: string, tenths: number): Promise<RatingWriteResult> {
    const res = await rest.put<unknown, { rating_tenths: number }>(
        `/community/teams/${encodeURIComponent(id)}/rating`,
        { rating_tenths: tenths },
        { header: authHeader(), recoverUnauthorized: true },
    );
    return toRatingWriteResult(res);
}

export async function createCommunityComment(id: string, content: string): Promise<CommentWriteResult> {
    const res = await rest.post<unknown, { content: string }>(
        `/community/teams/${encodeURIComponent(id)}/comment`,
        { content },
        { header: authHeader(), recoverUnauthorized: true },
    );
    return requireCommentWrite(res);
}

export async function updateCommunityComment(id: string, content: string): Promise<CommentWriteResult> {
    const res = await rest.put<unknown, { content: string }>(
        `/community/teams/${encodeURIComponent(id)}/comment`,
        { content },
        { header: authHeader(), recoverUnauthorized: true },
    );
    return requireCommentWrite(res);
}

export async function deleteCommunityComment(id: string): Promise<void> {
    await rest.delete<void>(`/community/teams/${encodeURIComponent(id)}/comment`, {
        header: authHeader(),
        dataType: 'text',
        recoverUnauthorized: true,
    });
}

function requireCommentWrite(res: unknown): CommentWriteResult {
    const result = toCommentWriteResult(res);
    if (!result) throw new RestRequestError('评论响应数据无效', 500, res);
    return result;
}

// ── 作者发布管理（必需登录） ────────────────────────────

/** 查询某支私人队伍的发布状态；未发布返回 null。 */
export async function getPublicationState(teamId: string): Promise<PublicationState | null> {
    const res = await rest.get<{ publication?: unknown }>(`/teams/${encodeURIComponent(teamId)}/publication`, {
        header: authHeader(),
        recoverUnauthorized: true,
    });
    if (!res || res.publication === null || res.publication === undefined) return null;
    const state = toPublicationState(res.publication);
    if (!state) throw new RestRequestError('发布状态数据无效', 500, res);
    return state;
}

/** 首次发布 / 重新上架（服务端幂等）。 */
export async function publishTeam(teamId: string): Promise<PublicationState> {
    const res = await rest.post<{ publication?: unknown }>(
        `/teams/${encodeURIComponent(teamId)}/publication`,
        undefined,
        {
            header: authHeader(),
            recoverUnauthorized: true,
        },
    );
    return requirePublication(res);
}

/** 用当前私人队伍内容覆盖公开快照（保留公开 id、评分与评论）。 */
export async function syncPublication(teamId: string): Promise<PublicationState> {
    const res = await rest.put<{ publication?: unknown }>(
        `/teams/${encodeURIComponent(teamId)}/publication`,
        undefined,
        {
            header: authHeader(),
            recoverUnauthorized: true,
        },
    );
    return requirePublication(res);
}

/** 下架：保留反馈、记录置 unlisted（服务端幂等，204）。 */
export async function unpublishTeam(teamId: string): Promise<void> {
    await rest.delete<void>(`/teams/${encodeURIComponent(teamId)}/publication`, {
        header: authHeader(),
        dataType: 'text',
        recoverUnauthorized: true,
    });
}

function requirePublication(res: unknown): PublicationState {
    const body = (typeof res === 'object' && res !== null ? res : {}) as { publication?: unknown };
    const state = toPublicationState(body.publication);
    if (!state) throw new RestRequestError('发布状态数据无效', 500, res);
    return state;
}
