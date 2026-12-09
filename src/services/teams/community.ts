/**
 * 队伍社区（发布 / 广场 / 评分 / 评论）的边界类型与纯函数。
 *
 * 契约见 `docs/data/team-community.md`；本模块零平台依赖，可在 node 测试环境运行。
 * 后端返回的 `payload` 仍是团队自定义 JSON：落地复用 `normalizePayload()`，
 * 其余字段在这里做防御性归一（脏数据整条丢弃，不进入 UI）。
 */
import { normalizePayload, type TeamPayload } from '@/services/teams/team-model';

// ── 约束（与 docs/data/team-community.md 一致） ─────────────
export const COMMUNITY_LIMITS = {
    /** 评分上限：50 = 5.0 星（十分之一星） */
    ratingMaxTenths: 50,
    /** 评论文本上限（Unicode 码点，trim 后） */
    commentMaxChars: 500,
    /** 广场 / 评论分页默认与上限 */
    pageDefault: 20,
    pageMax: 50,
} as const;

export type CommunitySort = 'hot' | 'new';
export type PublicationStatus = 'listed' | 'unlisted';

export interface CommunityAuthor {
    id: string;
    displayName: string;
}

/** 评分汇总：无评分时 avgTenths 必须为 null（与真实 0.0 分区分） */
export interface CommunityRating {
    avgTenths: number | null;
    count: number;
}

/** 登录用户在公开队伍上的私有状态；游客为 null */
export interface CommunityViewer {
    isOwner: boolean;
    ratingTenths: number | null;
    commentId: string | null;
}

export interface CommunityTeam {
    id: string;
    name: string;
    author: CommunityAuthor;
    payload: TeamPayload;
    rating: CommunityRating;
    commentCount: number;
    publishedAt: string;
    contentUpdatedAt: string;
    viewer: CommunityViewer | null;
}

export interface CommunityComment {
    id: string;
    author: CommunityAuthor;
    content: string;
    isMine: boolean;
    isTeamAuthor: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface CommunityPage<T> {
    items: T[];
    nextCursor: string | null;
    /** 热榜快照时间（RFC3339）；最新排序可为 null */
    asOf: string | null;
    total: number | null;
}

export interface CommunityCommentsPage extends Omit<CommunityPage<CommunityComment>, 'asOf'> {
    /** 当前用户的评论（可能不在当前页）；无则 null */
    viewerComment: CommunityComment | null;
}

export interface PublicationState {
    id: string;
    status: PublicationStatus;
    publishedAt: string;
    contentUpdatedAt: string;
    rating: CommunityRating;
    commentCount: number;
}

// ── 基础判定 ────────────────────────────────────────────
function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
    return typeof v === 'string' && v.length > 0;
}

function isTenths(v: unknown): v is number {
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= COMMUNITY_LIMITS.ratingMaxTenths;
}

export function isRatingTenths(v: unknown): v is number {
    return isTenths(v);
}

/** 把任意数值收进整数十分之一星 0..50（用于本地控件状态兜底）。 */
export function clampRatingTenths(v: unknown): number {
    if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
    return Math.max(0, Math.min(COMMUNITY_LIMITS.ratingMaxTenths, Math.round(v)));
}

/**
 * 星轨比例（0..1）→ 整数十分之一星（0..50）。
 * 输入越界钳制；非有限数按 0 处理。滑动控件与单测共用这一处映射。
 */
export function ratingTenthsFromRatio(ratio: number): number {
    if (!Number.isFinite(ratio)) return 0;
    return Math.max(
        0,
        Math.min(COMMUNITY_LIMITS.ratingMaxTenths, Math.round(ratio * COMMUNITY_LIMITS.ratingMaxTenths)),
    );
}

/** 整数十分之一星 → 星轨填充比例（0..1），用于裁切层宽度。 */
export function ratioFromRatingTenths(tenths: number): number {
    return clampRatingTenths(tenths) / COMMUNITY_LIMITS.ratingMaxTenths;
}

/**
 * 五颗星各自的点亮百分比（0..100）。
 * `null`（暂无评分）返回全 0；43 → [100,100,100,100,30]。
 * 展示组件与单测共用这一处映射，避免「一位小数被近似成整星/半星」。
 */
export function starFillPercents(tenths: number | null): number[] {
    const value = tenths === null ? 0 : clampRatingTenths(tenths);
    return Array.from({ length: 5 }, (_, i) => {
        const inStar = Math.max(0, Math.min(10, value - i * 10));
        return inStar * 10;
    });
}

/** 展示用一位小数；无评分为 null（调用方决定文案），0 显示 "0.0"。 */
export function formatRatingTenths(tenths: number | null): string {
    if (tenths === null) return '';
    return (clampRatingTenths(tenths) / 10).toFixed(1);
}

/** 评论内容校验：trim 后按 Unicode 码点计长，1..500。 */
export interface CommentValidation {
    ok: boolean;
    trimmed: string;
    tooLong?: boolean;
}

export function validateCommentContent(input: string): CommentValidation {
    const trimmed = input.trim();
    const len = Array.from(trimmed).length;
    if (len < 1) return { ok: false, trimmed };
    if (len > COMMUNITY_LIMITS.commentMaxChars) return { ok: false, trimmed, tooLong: true };
    return { ok: true, trimmed };
}

// ── 归一：单个对象 ──────────────────────────────────────
function toAuthor(raw: unknown): CommunityAuthor | null {
    if (!isRecord(raw)) return null;
    const id = raw.id;
    const name = raw.display_name;
    if (!isNonEmptyString(id) || !isNonEmptyString(name)) return null;
    return { id, displayName: name };
}

export function toCommunityRating(raw: unknown): CommunityRating {
    if (!isRecord(raw)) return { avgTenths: null, count: 0 };
    const count = typeof raw.count === 'number' && Number.isInteger(raw.count) && raw.count > 0 ? raw.count : 0;
    if (count === 0) return { avgTenths: null, count: 0 };
    return { avgTenths: isTenths(raw.avg_tenths) ? raw.avg_tenths : null, count };
}

function toViewer(raw: unknown): CommunityViewer | null {
    if (!isRecord(raw)) return null;
    return {
        isOwner: raw.is_owner === true,
        ratingTenths: isTenths(raw.rating_tenths) ? raw.rating_tenths : null,
        commentId: isNonEmptyString(raw.comment_id) ? raw.comment_id : null,
    };
}

/** 单条公开队伍；必要字段缺失 / 类型不符 → null（由调用方过滤）。 */
export function toCommunityTeam(raw: unknown): CommunityTeam | null {
    if (!isRecord(raw)) return null;
    const { id, name, payload, comment_count, published_at, content_updated_at } = raw;
    if (
        !isNonEmptyString(id) ||
        !isNonEmptyString(name) ||
        !isRecord(payload) ||
        typeof comment_count !== 'number' ||
        !Number.isInteger(comment_count) ||
        comment_count < 0 ||
        !isNonEmptyString(published_at) ||
        !isNonEmptyString(content_updated_at)
    ) {
        return null;
    }
    const author = toAuthor(raw.author);
    if (!author) return null;
    return {
        id,
        name,
        author,
        payload: normalizePayload(payload),
        rating: toCommunityRating(raw.rating),
        commentCount: comment_count,
        publishedAt: published_at,
        contentUpdatedAt: content_updated_at,
        viewer: toViewer(raw.viewer),
    };
}

export function toCommunityComment(raw: unknown): CommunityComment | null {
    if (!isRecord(raw)) return null;
    const { id, content, created_at, updated_at } = raw;
    if (
        !isNonEmptyString(id) ||
        typeof content !== 'string' ||
        !isNonEmptyString(created_at) ||
        !isNonEmptyString(updated_at)
    ) {
        return null;
    }
    const author = toAuthor(raw.author);
    if (!author) return null;
    return {
        id,
        author,
        content,
        isMine: raw.is_mine === true,
        isTeamAuthor: raw.is_team_author === true,
        createdAt: created_at,
        updatedAt: updated_at,
    };
}

export function toPublicationState(raw: unknown): PublicationState | null {
    if (!isRecord(raw)) return null;
    const { id, status, published_at, content_updated_at, comment_count } = raw;
    if (
        !isNonEmptyString(id) ||
        (status !== 'listed' && status !== 'unlisted') ||
        !isNonEmptyString(published_at) ||
        !isNonEmptyString(content_updated_at) ||
        typeof comment_count !== 'number' ||
        !Number.isInteger(comment_count) ||
        comment_count < 0
    ) {
        return null;
    }
    return {
        id,
        status,
        publishedAt: published_at,
        contentUpdatedAt: content_updated_at,
        rating: toCommunityRating(raw.rating),
        commentCount: comment_count,
    };
}

// ── 归一：分页与写响应 ──────────────────────────────────
function toNextCursor(raw: unknown): string | null {
    return isNonEmptyString(raw) ? raw : null;
}

function toItems<T>(raw: unknown, map: (v: unknown) => T | null): T[] {
    if (!Array.isArray(raw)) return [];
    return raw.map(map).filter((v): v is T => v !== null);
}

export function toCommunityTeamPage(raw: unknown): CommunityPage<CommunityTeam> {
    const o = isRecord(raw) ? raw : {};
    return {
        items: toItems(o.items, toCommunityTeam),
        nextCursor: toNextCursor(o.next_cursor),
        asOf: isNonEmptyString(o.as_of) ? o.as_of : null,
        total: typeof o.total === 'number' && o.total >= 0 ? o.total : null,
    };
}

export function toCommentsPage(raw: unknown): CommunityCommentsPage {
    const o = isRecord(raw) ? raw : {};
    return {
        items: toItems(o.items, toCommunityComment),
        nextCursor: toNextCursor(o.next_cursor),
        total: typeof o.total === 'number' && o.total >= 0 ? o.total : null,
        viewerComment: toCommunityComment(o.viewer_comment),
    };
}

export interface RatingWriteResult {
    rating: CommunityRating;
    viewerRatingTenths: number | null;
}

export function toRatingWriteResult(raw: unknown): RatingWriteResult {
    const o = isRecord(raw) ? raw : {};
    return {
        rating: toCommunityRating(o.rating),
        viewerRatingTenths: isTenths(o.viewer_rating_tenths) ? o.viewer_rating_tenths : null,
    };
}

export interface CommentWriteResult {
    comment: CommunityComment;
    commentCount: number;
}

/** 评论写响应；必要字段不合法 → null（调用方按通用错误处理）。 */
export function toCommentWriteResult(raw: unknown): CommentWriteResult | null {
    if (!isRecord(raw)) return null;
    const comment = toCommunityComment(raw.comment);
    const count = raw.comment_count;
    if (!comment || typeof count !== 'number' || !Number.isInteger(count) || count < 0) return null;
    return { comment, commentCount: count };
}
