<template>
    <view class="min-h-screen page-bg" :style="pageSafeArea">
        <DetailNavbar :title="team?.name || t('community.title')" fallback-url="/pages/community/teams">
            <template #right>
                <view class="nav-share" @click="copyPublicLink">
                    <!-- #ifdef MP-WEIXIN -->
                    <text class="ic text-[20px]">{{ glyph('share') }}</text>
                    <!-- #endif -->
                    <!-- #ifndef MP-WEIXIN -->
                    <svg data-ic="share" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5">
                        <path d="M12 3v12"></path>
                        <path d="m8 7 4-4 4 4"></path>
                        <path d="M4 11v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8"></path>
                    </svg>
                    <!-- #endif -->
                </view>
            </template>
        </DetailNavbar>

        <scroll-view
            scroll-y
            class="detail-scroll mt-[var(--navbar-total-height)] h-[calc(100vh-var(--navbar-total-height))]"
        >
            <view v-if="loading" class="detail-body">
                <view class="detail-state">
                    <text class="detail-state__desc">{{ t('common.processing') }}</text>
                </view>
            </view>

            <view v-else-if="notFound || !team" class="detail-body">
                <view class="detail-state">
                    <text class="detail-state__title">{{ t('community.notFound') }}</text>
                    <button class="detail-state__btn" @click="backToCommunity">{{ t('community.backToCommunity') }}</button>
                </view>
            </view>

            <view v-else class="detail-body">
                <!-- 队伍头 -->
                <view class="team-head">
                    <view class="team-head__line">
                        <text class="team-head__author">{{ team.author.displayName }}</text>
                        <text class="team-head__meta">{{ metaText }}</text>
                    </view>
                    <text class="team-head__time">{{ timeText }}</text>
                </view>

                <!-- 成员快照 -->
                <MemberReadonlyCard
                    v-for="(member, i) in team.payload.members"
                    :key="i"
                    :member="member"
                    :ruleset="team.payload.ruleset"
                />
                <view v-if="team.payload.members.length === 0" class="detail-state">
                    <text class="detail-state__desc">{{ t('teams.viewEmpty') }}</text>
                </view>

                <!-- 评分 -->
                <view class="rating-panel">
                    <view class="rating-panel__summary">
                        <StarRating
                            :value-tenths="team.rating.avgTenths"
                            :count="team.rating.count"
                            :size="26"
                            show-count
                        />
                    </view>

                    <RatingComposer
                        v-if="authed && !isOwner"
                        :rating="team.viewer?.ratingTenths ?? null"
                        :saving="ratingSaving"
                        :error="ratingError"
                        @save="onSaveRating"
                    />
                    <text v-else-if="authed && isOwner" class="rating-panel__hint">{{ t('community.ownerCannotRate') }}</text>
                    <button v-else class="rating-panel__login" @click="openLogin">{{ t('community.loginToRate') }}</button>
                </view>

                <!-- 评论 -->
                <view class="comments-panel">
                    <text class="comments-panel__title">{{ t('community.comments') }}</text>

                    <template v-if="authed">
                        <CommentComposer
                            v-if="showComposer"
                            :initial-content="editingContent"
                            :editing="editing"
                            :saving="commentSaving"
                            :error="commentError"
                            @save="onSaveComment"
                            @cancel="cancelEdit"
                        />
                        <CommentList
                            :comments="commentItems"
                            :next-cursor="commentNextCursor"
                            :loading="commentLoading"
                            @edit="startEdit"
                            @delete="onDeleteComment"
                            @load-more="loadMoreComments"
                        />
                    </template>
                    <LoginCommentGate v-else :comment-count="team.commentCount" @login="openLogin" />
                </view>
            </view>
        </scroll-view>

        <LoginModal v-model:visible="showLogin" @success="onLoginSuccess" />
    </view>
</template>

<script lang="ts" setup>
/**
 * 公开队伍详情：游客可看队伍快照、评分均值与评论数；
 * 登录后可看评论正文、评分与留言。公开 id 不存在/已下架统一显示不可用。
 */
import { computed, ref } from 'vue';
import { onLoad, onShareAppMessage } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import DetailNavbar from '@/components/shared/DetailNavbar.vue';
import LoginModal from '@/components/shared/LoginModal.vue';
import MemberReadonlyCard from '@/components/teams/MemberReadonlyCard.vue';
import StarRating from '@/components/community/StarRating.vue';
import RatingComposer from '@/components/community/RatingComposer.vue';
import CommentComposer from '@/components/community/CommentComposer.vue';
import CommentList from '@/components/community/CommentList.vue';
import LoginCommentGate from '@/components/community/LoginCommentGate.vue';
import { usePageSafeArea } from '@/composables/usePageSafeArea';
import { useTeamCommunityStore } from '@/store/teamCommunity';
import { authGate } from '@/services/session/authGate';
import { isAuthenticated } from '@/services/session';
import { interp } from '@/services/i18n/ui-i18n';
import { publicTeamRoute, publicTeamUrl } from '@/services/share/public-team-link';
import { glyph } from '@/components/icon/glyphs';
import type { CommunityComment } from '@/services/teams/community';

const pageSafeArea = usePageSafeArea();
const { t } = useI18n();
const store = useTeamCommunityStore();

const teamId = ref('');
const authed = ref(isAuthenticated());

const team = computed(() => (teamId.value ? store.details[teamId.value] : undefined));
const loading = computed(() => !!teamId.value && !!store.detailLoading[teamId.value] && !team.value);
const notFound = computed(() => (teamId.value ? store.detailError[teamId.value] === 'not-found' : false));

const isOwner = computed(() => team.value?.viewer?.isOwner === true);

const metaText = computed(() => {
    const payload = team.value?.payload;
    if (!payload) return '';
    const format = payload.format === 'doubles' ? t('teams.formatDoubles') : t('teams.formatSingles');
    const ruleset = payload.ruleset === 'standard' ? t('statcalc.rulesetStandard') : t('statcalc.rulesetChampions');
    return `${format} · ${ruleset}`;
});

const timeText = computed(() => {
    const current = team.value;
    if (!current) return '';
    return interp('community.contentUpdated', { time: current.contentUpdatedAt.replace('T', ' ').slice(0, 16) + ' UTC' });
});

// ── 评论状态 ──
const commentState = computed(() => (teamId.value ? store.comments[teamId.value] : undefined));
const commentItems = computed(() => commentState.value?.items ?? []);
const commentNextCursor = computed(() => commentState.value?.nextCursor ?? null);
const commentLoading = computed(() => commentState.value?.loading ?? false);
const viewerComment = computed<CommunityComment | null>(() => commentState.value?.viewerComment ?? null);

const editing = ref(false);
const editingContent = computed(() => (editing.value ? (viewerComment.value?.content ?? '') : ''));
const showComposer = computed(() => !!commentState.value?.loaded && (!viewerComment.value || editing.value));

const ratingSaving = ref(false);
const ratingError = ref('');
const commentSaving = ref(false);
const commentError = ref('');

onLoad(async (options) => {
    const id = typeof options?.id === 'string' ? options.id : '';
    teamId.value = id;
    if (!id) return;
    await store.openTeam(id);
    if (authed.value) void store.loadComments(id);
});

// ── 登录 ──
const showLogin = computed({
    get: () => authGate.visible.value,
    set: (v) => {
        authGate.visible.value = v;
    },
});

function openLogin(): void {
    authGate.open();
}

function onLoginSuccess(): void {
    authGate.notifySuccess();
    authed.value = true;
    if (!teamId.value) return;
    // 重新取详情以拿到 viewer（is_owner / 我的评分 / 我的评论 id），再拉评论。
    void store.openTeam(teamId.value, true).then(() => store.loadComments(teamId.value, true));
}

function backToCommunity(): void {
    if (getCurrentPages().length > 1) uni.navigateBack();
    else uni.redirectTo({ url: '/pages/community/teams' });
}

function copyPublicLink(): void {
    if (!teamId.value) return;
    uni.setClipboardData({
        data: publicTeamUrl(teamId.value),
        success: () => uni.showToast({ title: t('community.linkCopied'), icon: 'none' }),
    });
}

// 小程序右上角分享：只带公开路由，不带私人队伍 id。
onShareAppMessage(() => ({
    title: team.value?.name ?? t('community.title'),
    path: teamId.value ? publicTeamRoute(teamId.value) : '/pages/community/teams',
}));

// ── 评分 ──
async function onSaveRating(tenths: number): Promise<void> {
    if (!teamId.value || ratingSaving.value) return;
    ratingSaving.value = true;
    ratingError.value = '';
    const out = await store.saveRating(teamId.value, tenths);
    ratingSaving.value = false;
    if (out.status === 'ok') {
        uni.showToast({ title: t('community.ratingSaved'), icon: 'none' });
        return;
    }
    if (out.status === 'error') ratingError.value = t('community.ratingError');
}

// ── 评论 ──
function startEdit(comment: CommunityComment): void {
    if (!comment.isMine) return;
    editing.value = true;
}

function cancelEdit(): void {
    editing.value = false;
    commentError.value = '';
}

async function onSaveComment(content: string): Promise<void> {
    if (!teamId.value || commentSaving.value) return;
    commentSaving.value = true;
    commentError.value = '';
    const out = await store.saveComment(teamId.value, content);
    commentSaving.value = false;
    if (out.status === 'ok') {
        editing.value = false;
        uni.showToast({ title: t('community.commentSaved'), icon: 'none' });
        return;
    }
    if (out.status === 'error') {
        commentError.value =
            out.code === 'COMMENT_EXISTS' ? t('community.commentConflict') : t('community.commentError');
    }
}

async function onDeleteComment(comment: CommunityComment): Promise<void> {
    if (!teamId.value || !comment.isMine) return;
    const out = await store.deleteComment(teamId.value);
    if (out.status === 'ok') {
        editing.value = false;
        uni.showToast({ title: t('community.commentDeleted'), icon: 'none' });
    } else if (out.status === 'error') {
        uni.showToast({ title: t('community.commentError'), icon: 'none' });
    }
}

function loadMoreComments(): void {
    if (teamId.value) void store.loadMoreComments(teamId.value);
}
</script>

<style lang="scss" scoped>
.detail-scroll {
    width: 100%;
}

.nav-share {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    color: #5d6470;

    &:active {
        opacity: 0.6;
    }
}

.detail-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 720px;
    margin: 0 auto;
    padding: 12px 16px 56px;
}

.team-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 4px 2px;
}

.team-head__line {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
}

.team-head__author {
    overflow: hidden;
    font-size: 13px;
    font-weight: 800;
    color: #e04f47;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.team-head__meta {
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 700;
    color: #9aa0ab;
}

.team-head__time {
    font-size: 11px;
    font-weight: 700;
    color: #9aa0ab;
}

.rating-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px;
    border-radius: 18px;
    background: #ffffff;
    box-shadow: 0 10px 26px rgba(48, 55, 72, 0.07);
}

.rating-panel__summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.rating-panel__hint {
    font-size: 12px;
    font-weight: 700;
    color: #9aa0ab;
}

.rating-panel__login {
    height: 38px;
    margin: 0;
    padding: 0;
    border: 1.5px solid rgba(224, 79, 71, 0.28);
    border-radius: 12px;
    font-size: 13px;
    font-weight: 800;
    color: #e04f47;
    background: #fff6f5;

    &::after {
        border: none !important;
    }
}

.comments-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px;
    border-radius: 18px;
    background: #ffffff;
    box-shadow: 0 10px 26px rgba(48, 55, 72, 0.07);
}

.comments-panel__title {
    font-size: 14px;
    font-weight: 900;
    color: #24262b;
}

.detail-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 40px 20px;
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.94);
}

.detail-state__title {
    font-size: 15px;
    font-weight: 800;
    color: #24262b;
    text-align: center;
}

.detail-state__desc {
    font-size: 13px;
    font-weight: 600;
    color: #8d929c;
}

.detail-state__btn {
    height: 38px;
    margin: 0;
    padding: 0 18px;
    border: 0;
    border-radius: 12px;
    font-size: 13px;
    font-weight: 800;
    color: #ffffff;
    background: linear-gradient(135deg, #ff8a7e, #e04f47);

    &::after {
        border: none !important;
    }
}
</style>
