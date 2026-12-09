<template>
    <view class="min-h-screen page-bg" :style="pageSafeArea">
        <DetailNavbar :title="t('community.title')" fallback-url="/pages/features/features" />

        <scroll-view
            scroll-y
            class="community-scroll mt-[var(--navbar-total-height)] h-[calc(100vh-var(--navbar-total-height))]"
            :scroll-top="scrollTopProp"
            lower-threshold="120"
            @scrolltolower="onReachBottom"
        >
            <view class="community-body">
                <view class="community-head">
                    <CommunitySortTabs v-model="sortModel" />
                </view>

                <view v-if="list.items.length" class="community-list">
                    <CommunityTeamRow v-for="team in list.items" :key="team.id" :team="team" @open="openTeam(team)" />
                </view>

                <view v-else-if="list.loading" class="empty-state">
                    <text class="empty-state__title">{{ t('community.title') }}</text>
                    <text class="empty-state__desc">{{ t('common.processing') }}</text>
                </view>

                <view v-else-if="list.error" class="empty-state">
                    <text class="empty-state__title">{{ t('community.emptyTitle') }}</text>
                    <button class="empty-state__btn" @click="retry">{{ t('community.errorRetry') }}</button>
                </view>

                <view v-else class="empty-state">
                    <text class="empty-state__title">{{ t('community.emptyTitle') }}</text>
                    <text class="empty-state__desc">{{ t('community.emptyDesc') }}</text>
                </view>

                <view v-if="list.loaded && list.loading && list.items.length" class="community-footer">
                    <text class="community-footer__text">{{ t('common.processing') }}</text>
                </view>
            </view>
        </scroll-view>
    </view>
</template>

<script lang="ts" setup>
/**
 * 队伍广场：游客可浏览，最热 / 最新切换。
 *
 * 切换排序时受控 `:scroll-top` 回顶（小程序不能直接写 DOM scrollTop），
 * 而不是只换数据 —— 否则物理视口停在原位、首屏空白。
 */
import { computed, nextTick, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import DetailNavbar from '@/components/shared/DetailNavbar.vue';
import CommunitySortTabs from '@/components/community/CommunitySortTabs.vue';
import CommunityTeamRow from '@/components/community/CommunityTeamRow.vue';
import { usePageSafeArea } from '@/composables/usePageSafeArea';
import { useTeamCommunityStore } from '@/store/teamCommunity';
import { publicTeamRoute } from '@/services/share/public-team-link';
import type { CommunitySort, CommunityTeam } from '@/services/teams/community';

const pageSafeArea = usePageSafeArea();
const { t } = useI18n();
const store = useTeamCommunityStore();

const list = computed(() => store.active);

const sortModel = computed<CommunitySort>({
    get: () => store.sort,
    set: (value) => {
        if (value === store.sort) return;
        store.setSort(value);
        resetScrollPosition();
        void store.load(value);
    },
});

// ── 受控回顶：值仅在变化时生效，先放到非 0、nextTick 再归 0 ──
const scrollTopProp = ref(0);

function resetScrollPosition(): void {
    scrollTopProp.value = scrollTopProp.value === 0 ? 1 : 0;
    void nextTick(() => {
        scrollTopProp.value = 0;
    });
}

onLoad(() => {
    void store.load(store.sort);
});

function retry(): void {
    void store.load(store.sort, true);
}

function onReachBottom(): void {
    void store.loadMore(store.sort);
}

function openTeam(team: CommunityTeam): void {
    uni.navigateTo({ url: publicTeamRoute(team.id) });
}
</script>

<style lang="scss" scoped>
.community-scroll {
    width: 100%;
}

.community-body {
    display: flex;
    flex-direction: column;
    gap: 14px;
    max-width: 720px;
    margin: 0 auto;
    padding: 12px 16px 48px;
}

.community-head {
    display: flex;
    justify-content: flex-start;
}

.community-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.community-footer {
    display: flex;
    justify-content: center;
    padding: 10px 0;
}

.community-footer__text {
    font-size: 12px;
    font-weight: 700;
    color: #9aa0ab;
}

.empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 48px 24px;
    border-radius: 24px;
    background: rgba(255, 255, 255, 0.94);
    box-shadow: 0 18px 42px rgba(48, 55, 72, 0.08);
}

.empty-state__title {
    font-size: 16px;
    font-weight: 800;
    color: #24262b;
}

.empty-state__desc {
    font-size: 13px;
    font-weight: 600;
    color: #8d929c;
    text-align: center;
}

.empty-state__btn {
    margin: 6px 0 0;
    padding: 0 18px;
    height: 38px;
    border-radius: 12px;
    font-size: 13px;
    font-weight: 800;
    color: #e04f47;
    background: #fff6f5;
    border: 1.5px solid rgba(224, 79, 71, 0.28);

    &::after {
        border: none !important;
    }
}
</style>
