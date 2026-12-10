<template>
    <view class="community-row" @click="emit('open')">
        <view class="community-row__head">
            <text class="community-row__author">{{ team.author.displayName }}</text>
            <text class="community-row__time">{{ timeText }}</text>
            <!-- #ifdef MP-WEIXIN -->
            <text class="ic community-row__chevron text-[16px]">{{ glyph('chevron-right') }}</text>
            <!-- #endif -->
            <!-- #ifndef MP-WEIXIN -->
            <svg
                data-ic="chevron-right"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.6"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="community-row__chevron h-4 w-4"
            >
                <path d="m9 18 6-6-6-6"></path>
            </svg>
            <!-- #endif -->
        </view>

        <view class="community-row__name-line">
            <text class="community-row__name">{{ team.name }}</text>
            <StarRating :value-tenths="team.rating.avgTenths" :size="14" class="community-row__rating" />
        </view>

        <view class="community-row__body">
            <TeamMemberStrip :members="team.payload.members" />
            <view class="community-row__meta">
                <text v-for="(line, i) in metaLines" :key="i" class="community-row__sub">{{ line }}</text>
            </view>
        </view>
    </view>
</template>

<script lang="ts" setup>
/** 广场行：作者 / 队名 + 评分 / 成员缩略 / 两行元信息。纯展示 + open 事件。 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import TeamMemberStrip from '@/components/teams/TeamMemberStrip.vue';
import StarRating from '@/components/community/StarRating.vue';
import { glyph } from '@/components/icon/glyphs';
import { interp } from '@/services/i18n/ui-i18n';
import type { CommunityTeam } from '@/services/teams/community';

const props = defineProps<{ team: CommunityTeam }>();
const emit = defineEmits<{ open: [] }>();

const { t } = useI18n();

const timeText = computed(() => props.team.contentUpdatedAt.replace('T', ' ').slice(0, 16) + ' UTC');

const metaLines = computed(() => {
    const format = props.team.payload.format === 'doubles' ? t('teams.formatDoubles') : t('teams.formatSingles');
    const ruleset =
        props.team.payload.ruleset === 'standard' ? t('statcalc.rulesetStandard') : t('statcalc.rulesetChampions');
    const ratings = interp('community.ratingCount', { count: props.team.rating.count });
    const comments = interp('community.commentsCount', { count: props.team.commentCount });
    return [`${format} · ${ruleset}`, `${ratings} · ${comments}`];
});
</script>

<style lang="scss" scoped>
.community-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 14px 14px 12px;
    border-radius: 18px;
    background: #ffffff;
    box-shadow: 0 8px 22px rgba(48, 55, 72, 0.06);

    &:active {
        transform: scale(0.995);
    }
}

.community-row__head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.community-row__author {
    overflow: hidden;
    flex: 1;
    min-width: 0;
    font-size: 12px;
    font-weight: 800;
    color: #e04f47;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.community-row__time {
    flex-shrink: 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 10px;
    font-weight: 700;
    color: #9aa0ab;
}

.community-row__chevron {
    flex-shrink: 0;
    color: #c4c7cf;
}

.community-row__name-line {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.community-row__name {
    overflow: hidden;
    flex: 1;
    min-width: 0;
    font-size: 15px;
    font-weight: 800;
    color: #24262b;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.community-row__rating {
    flex-shrink: 0;
}

.community-row__body {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.community-row__meta {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}

.community-row__sub {
    overflow: hidden;
    font-size: 11px;
    font-weight: 700;
    color: #9aa0ab;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
