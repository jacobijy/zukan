<template>
    <TabPageShell :title="t('features.title')" :tabIndex="1" @tab-change="onTabChange">
        <template v-for="(section, sectionIndex) in sections" :key="section.key">
            <view :class="['section-label', sectionIndex > 0 ? 'mt-6' : '']">{{ t(section.labelKey) }}</view>
            <view class="feature-list glass-panel">
                <ListRow
                    v-for="(item, index) in section.rows"
                    :key="item.key"
                    :title="t(item.titleKey)"
                    :desc="t(item.descKey)"
                    :meta="metaText(item.meta)"
                    :iconClass="item.iconClass"
                    :last="index === section.rows.length - 1"
                    showChevron
                    @click="goToPage(item.url)"
                >
                    <template #icon>
                        <HubIcon :name="item.icon" />
                    </template>
                </ListRow>
            </view>
        </template>
    </TabPageShell>
</template>

<script lang="ts" setup>
import { useI18n } from 'vue-i18n';
import TabPageShell from '@/components/shared/TabPageShell.vue';
import { navigateToAuto } from '@/utils/navigation';
import { featureSections, ensureEntryLayoutLoaded } from '@/services/entryLayout';
import ListRow from '@/components/shared/ListRow.vue';
import HubIcon from '@/components/shared/HubIcon.vue';
import type { EntryCountMeta } from '@/constants/entryConfig';

const { t } = useI18n();

// 布局来自 entry-layout.json：先本地（缓存/内置）渲染，远端版本更新后自动替换
void ensureEntryLayoutLoaded();

/** 功能页分区（常用工具 + 资讯；响应式，远端布局生效后自动重排） */
const sections = featureSections;

/** 功能页第三列都是 i18n key；计数型兜底为空（功能页不使用） */
const metaText = (m: string | EntryCountMeta | undefined): string => (typeof m === 'string' ? t(m) : '');

const goToPage = (url: string) => {
    // tab 页 → switchTab（保活）；其余 navigateTo（同为既有导航封装）
    navigateToAuto(url);
};

const onTabChange = (_index: number) => {
    // TabBar handles tab switching internally
};
</script>
