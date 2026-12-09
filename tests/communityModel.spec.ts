/**
 * 队伍社区纯函数与边界归一用例（`src/services/teams/community.ts`）。
 */
import { describe, expect, it } from 'vitest';
import {
    COMMUNITY_LIMITS,
    clampRatingTenths,
    formatRatingTenths,
    ratioFromRatingTenths,
    ratingTenthsFromRatio,
    starFillPercents,
    toCommentWriteResult,
    toCommentsPage,
    toCommunityComment,
    toCommunityTeam,
    toCommunityTeamPage,
    toCommunityRating,
    toPublicationState,
    toRatingWriteResult,
    validateCommentContent,
} from '@/services/teams/community';

const rawTeam = {
    id: 'pub-1',
    name: '冠军双打队',
    author: { id: 'u1', display_name: '小智' },
    payload: { format: 'doubles', ruleset: 'champions', members: [{ species_id: 25, nature: 'serious', moves: [1, 2] }] },
    rating: { avg_tenths: 43, count: 38 },
    comment_count: 12,
    published_at: '2026-11-20T09:00:00Z',
    content_updated_at: '2026-12-01T12:30:00Z',
    viewer: { is_owner: false, rating_tenths: 40, comment_id: 'c1' },
};

describe('评分映射', () => {
    it('比例 → 十分之一星：左边缘 0、4.3 星 43、右边缘 50', () => {
        expect(ratingTenthsFromRatio(0)).toBe(0);
        expect(ratingTenthsFromRatio(0.86)).toBe(43);
        expect(ratingTenthsFromRatio(1)).toBe(50);
    });

    it('越界与非有限数被钳制/归零', () => {
        expect(ratingTenthsFromRatio(-1)).toBe(0);
        expect(ratingTenthsFromRatio(2)).toBe(50);
        expect(ratingTenthsFromRatio(Number.NaN)).toBe(0);
        expect(ratingTenthsFromRatio(Number.POSITIVE_INFINITY)).toBe(0);
    });

    it('十分之一星 → 填充比例', () => {
        expect(ratioFromRatingTenths(43)).toBeCloseTo(0.86);
        expect(ratioFromRatingTenths(0)).toBe(0);
        expect(ratioFromRatingTenths(50)).toBe(1);
        expect(ratioFromRatingTenths(-3)).toBe(0);
    });

    it('clamp 只接受整数十分之一星', () => {
        expect(clampRatingTenths(42.6)).toBe(43);
        expect(clampRatingTenths(80)).toBe(50);
        expect(clampRatingTenths('x')).toBe(0);
        expect(COMMUNITY_LIMITS.ratingMaxTenths).toBe(50);
    });

    it('展示保留一位小数，null 与 0 区分', () => {
        expect(formatRatingTenths(43)).toBe('4.3');
        expect(formatRatingTenths(0)).toBe('0.0');
        expect(formatRatingTenths(50)).toBe('5.0');
        expect(formatRatingTenths(null)).toBe('');
    });

    it('五颗星点亮比例精确到十分之一星', () => {
        expect(starFillPercents(43)).toEqual([100, 100, 100, 100, 30]);
        expect(starFillPercents(0)).toEqual([0, 0, 0, 0, 0]);
        expect(starFillPercents(-5)).toEqual([0, 0, 0, 0, 0]);
        expect(starFillPercents(50)).toEqual([100, 100, 100, 100, 100]);
        expect(starFillPercents(1)).toEqual([10, 0, 0, 0, 0]);
        expect(starFillPercents(null)).toEqual([0, 0, 0, 0, 0]);
    });
});

describe('评分汇总归一', () => {
    it('count=0 时均分强制 null，即使响应带了 avg', () => {
        expect(toCommunityRating({ avg_tenths: 43, count: 0 })).toEqual({ avgTenths: null, count: 0 });
    });

    it('真实 0.0 评分保留', () => {
        expect(toCommunityRating({ avg_tenths: 0, count: 1 })).toEqual({ avgTenths: 0, count: 1 });
    });

    it('非法 avg 不炸，回落 null 但保留 count', () => {
        expect(toCommunityRating({ avg_tenths: 99, count: 2 })).toEqual({ avgTenths: null, count: 2 });
        expect(toCommunityRating(null)).toEqual({ avgTenths: null, count: 0 });
    });
});

describe('公开队伍归一', () => {
    it('合法响应 → 类型化队伍，payload 走 normalizePayload', () => {
        const team = toCommunityTeam(structuredClone(rawTeam));
        expect(team).not.toBeNull();
        expect(team!.id).toBe('pub-1');
        expect(team!.author.displayName).toBe('小智');
        expect(team!.payload.format).toBe('doubles');
        expect(team!.payload.members).toHaveLength(1);
        expect(team!.rating).toEqual({ avgTenths: 43, count: 38 });
        expect(team!.commentCount).toBe(12);
        expect(team!.viewer).toEqual({ isOwner: false, ratingTenths: 40, commentId: 'c1' });
    });

    it('缺作者 / 非对象 payload → 丢弃整条', () => {
        expect(toCommunityTeam({ ...rawTeam, author: undefined })).toBeNull();
        expect(toCommunityTeam({ ...rawTeam, payload: 'x' })).toBeNull();
        expect(toCommunityTeam({ ...rawTeam, name: '' })).toBeNull();
    });

    it('游客无 viewer 字段 → null', () => {
        const { viewer: _viewer, ...guest } = rawTeam;
        expect(toCommunityTeam(guest)!.viewer).toBeNull();
    });

    it('分页归一：脏条目过滤、next_cursor/as_of/total', () => {
        const page = toCommunityTeamPage({
            items: [rawTeam, { id: 'bad' }],
            next_cursor: 'cur-2',
            as_of: '2026-12-08T09:00:00Z',
            total: 137,
        });
        expect(page.items).toHaveLength(1);
        expect(page.nextCursor).toBe('cur-2');
        expect(page.asOf).toBe('2026-12-08T09:00:00Z');
        expect(page.total).toBe(137);
    });

    it('分页整体形状异常 → 空页', () => {
        expect(toCommunityTeamPage(null)).toEqual({ items: [], nextCursor: null, asOf: null, total: null });
    });
});

describe('评论归一与校验', () => {
    const rawComment = {
        id: 'c1',
        author: { id: 'u2', display_name: '小茂' },
        content: '双打轮转很稳',
        is_mine: true,
        is_team_author: false,
        created_at: '2026-12-02T10:00:00Z',
        updated_at: '2026-12-02T10:00:00Z',
    };

    it('评论字段映射', () => {
        expect(toCommunityComment(rawComment)).toEqual({
            id: 'c1',
            author: { id: 'u2', displayName: '小茂' },
            content: '双打轮转很稳',
            isMine: true,
            isTeamAuthor: false,
            createdAt: '2026-12-02T10:00:00Z',
            updatedAt: '2026-12-02T10:00:00Z',
        });
    });

    it('评论分页含 viewer_comment', () => {
        const page = toCommentsPage({ items: [rawComment], total: 1, next_cursor: null, viewer_comment: rawComment });
        expect(page.items).toHaveLength(1);
        expect(page.nextCursor).toBeNull();
        expect(page.viewerComment?.id).toBe('c1');
    });

    it('评论写响应非法 → null', () => {
        expect(toCommentWriteResult({ comment: rawComment, comment_count: 13 })?.commentCount).toBe(13);
        expect(toCommentWriteResult({ comment: null, comment_count: 13 })).toBeNull();
        expect(toCommentWriteResult({ comment: rawComment, comment_count: -1 })).toBeNull();
    });

    it('内容 trim 后 1..500 码点', () => {
        expect(validateCommentContent('   ')).toMatchObject({ ok: false, trimmed: '' });
        expect(validateCommentContent(' 好 ')).toEqual({ ok: true, trimmed: '好' });
        expect(validateCommentContent('好'.repeat(500)).ok).toBe(true);
        expect(validateCommentContent('好'.repeat(501))).toMatchObject({ ok: false, tooLong: true });
    });
});

describe('发布状态与评分写响应', () => {
    it('发布状态映射', () => {
        expect(
            toPublicationState({
                id: 'pub-1',
                status: 'listed',
                published_at: 'a',
                content_updated_at: 'b',
                rating: { avg_tenths: null, count: 0 },
                comment_count: 0,
            }),
        ).toEqual({
            id: 'pub-1',
            status: 'listed',
            publishedAt: 'a',
            contentUpdatedAt: 'b',
            rating: { avgTenths: null, count: 0 },
            commentCount: 0,
        });
        expect(toPublicationState({ id: 'x' })).toBeNull();
    });

    it('评分写响应', () => {
        expect(toRatingWriteResult({ rating: { avg_tenths: 43, count: 38 }, viewer_rating_tenths: 43 })).toEqual({
            rating: { avgTenths: 43, count: 38 },
            viewerRatingTenths: 43,
        });
        expect(toRatingWriteResult({})).toEqual({ rating: { avgTenths: null, count: 0 }, viewerRatingTenths: null });
    });
});
