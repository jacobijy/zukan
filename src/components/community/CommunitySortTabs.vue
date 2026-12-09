<template>
    <view class="sort-tabs" role="tablist">
        <view
            v-for="opt in options"
            :key="opt.value"
            class="sort-tabs__item"
            :class="{ 'sort-tabs__item--active': modelValue === opt.value }"
            role="tab"
            :aria-selected="modelValue === opt.value"
            @click="select(opt.value)"
        >
            {{ opt.label }}
        </view>
    </view>
</template>

<script lang="ts" setup>
/** 广场排序切换（受控）。滚动回顶由页面负责。 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { CommunitySort } from '@/services/teams/community';

const props = defineProps<{ modelValue: CommunitySort }>();
const emit = defineEmits<{ 'update:modelValue': [value: CommunitySort] }>();

const { t } = useI18n();

const options = computed<{ value: CommunitySort; label: string }[]>(() => [
    { value: 'hot', label: t('community.sortHot') },
    { value: 'new', label: t('community.sortNew') },
]);

function select(value: CommunitySort): void {
    if (value !== props.modelValue) emit('update:modelValue', value);
}
</script>

<style lang="scss" scoped>
.sort-tabs {
    display: inline-flex;
    gap: 4px;
    padding: 4px;
    border-radius: 999px;
    background: #e9ebf1;
}

.sort-tabs__item {
    padding: 6px 16px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 800;
    color: #8d929c;

    &:active {
        transform: scale(0.97);
    }
}

.sort-tabs__item--active {
    color: #24262b;
    background: #ffffff;
    box-shadow: 0 2px 8px rgba(40, 46, 66, 0.12);
}
</style>
