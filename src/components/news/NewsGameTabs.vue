<template>
    <!-- 作品 tab：全部 / 朱／紫 / 传说 Z-A / Champions（作品名来自接口 games，不硬编码） -->
    <scroll-view scroll-x class="news-tabs" :show-scrollbar="false">
        <view class="news-tabs__track">
            <view
                v-for="tab in tabs"
                :key="tab.key || 'all'"
                class="news-tabs__item"
                :class="{ 'news-tabs__item--active': modelValue === tab.key }"
                @click="select(tab.key)"
            >
                <text class="news-tabs__label">{{ tab.name }}</text>
            </view>
        </view>
    </scroll-view>
</template>

<script lang="ts" setup>
export interface NewsGameTab {
    /** 空串 = 全部 */
    key: string;
    name: string;
}

const props = defineProps<{
    tabs: NewsGameTab[];
    modelValue: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const select = (key: string) => {
    if (key === props.modelValue) return;
    emit('update:modelValue', key);
};
</script>

<style lang="scss" scoped>
.news-tabs {
    width: 100%;
    white-space: nowrap;
}

.news-tabs__track {
    display: inline-flex;
    min-width: 100%;
    align-items: stretch;
    border-bottom: 2px solid rgba(48, 55, 72, 0.08);
}

.news-tabs__item {
    position: relative;
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    justify-content: center;
    min-width: 76px;
    padding: 10px 10px 12px;
    transition: opacity 0.15s ease;

    &:active {
        opacity: 0.7;
    }
}

.news-tabs__label {
    overflow: hidden;
    max-width: 100%;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
    font-weight: 700;
    color: #8d929c;
}

.news-tabs__item--active .news-tabs__label {
    color: #1e5fc2;
    font-weight: 900;
}

/* 下划线骑在容器分隔线上（bottom:-2px），只出现在激活项 */
.news-tabs__item--active::after {
    position: absolute;
    right: 14px;
    bottom: -2px;
    left: 14px;
    height: 3px;
    content: '';
    background: #1e5fc2;
    border-radius: 3px 3px 0 0;
}
</style>
