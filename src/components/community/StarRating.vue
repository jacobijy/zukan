<template>
    <view class="star-rating" :class="{ 'star-rating--empty': valueTenths === null }">
        <view class="star-rating__stars" :style="starsStyle">
            <view v-for="i in 5" :key="i" class="star-rating__slot" :style="slotStyle">
                <view class="star-rating__base">
                    <StarGlyph :size="size" color="#dfe3ea" />
                </view>
                <view v-if="fills[i - 1] > 0" class="star-rating__fill" :style="{ width: `${fills[i - 1]}%` }">
                    <StarGlyph :size="size" color="#f4b740" />
                </view>
            </view>
        </view>
        <text v-if="showValue" class="star-rating__value">{{ valueText }}</text>
        <text v-if="showCount && count !== null" class="star-rating__count">
            {{ interp('community.ratingCount', { count }) }}
        </text>
    </view>
</template>

<script lang="ts" setup>
/**
 * 只读星级：五颗固定星，亮色层按 `tenths / 50` 裁切，精确表达一位小数。
 * `valueTenths=null` 表示「暂无评分」，与真实 0.0 分区分。
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import StarGlyph from '@/components/community/StarGlyph.vue';
import { clampRatingTenths, formatRatingTenths, starFillPercents } from '@/services/teams/community';
import { interp } from '@/services/i18n/ui-i18n';

const props = withDefaults(
    defineProps<{
        valueTenths: number | null;
        count?: number | null;
        /** 单颗星边长 px */
        size?: number;
        /** 星间距 px */
        gap?: number;
        showValue?: boolean;
        showCount?: boolean;
    }>(),
    { count: null, size: 18, gap: 3, showValue: true, showCount: false },
);

const { t } = useI18n();

const starsStyle = computed(() => ({ gap: `${props.gap}px` }));
const slotStyle = computed(() => ({ width: `${props.size}px`, height: `${props.size}px` }));

const value = computed(() => (props.valueTenths === null ? null : clampRatingTenths(props.valueTenths)));
const valueText = computed(() =>
    value.value === null ? t('community.noRating') : formatRatingTenths(value.value),
);
const fills = computed(() => starFillPercents(value.value));
</script>

<style lang="scss" scoped>
.star-rating {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.star-rating__stars {
    display: inline-flex;
    align-items: center;
}

.star-rating__slot {
    position: relative;
    flex-shrink: 0;
    overflow: hidden;
}

.star-rating__base {
    position: absolute;
    top: 0;
    left: 0;
}

.star-rating__fill {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    overflow: hidden;
}

.star-rating__value {
    font-size: 14px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: #24262b;
    white-space: nowrap;
}

.star-rating--empty .star-rating__value {
    font-size: 12px;
    font-weight: 700;
    color: #9aa0ab;
}

.star-rating__count {
    font-size: 12px;
    font-weight: 600;
    color: #9aa0ab;
    white-space: nowrap;
}
</style>
