<template>
    <!--
      功能性彩色图标（2026-10 实心彩套）：图标自身带主色、白色做细节，
      单色 ttf 字体表达不了，与 HubIcon 一样走「144×144 @4 PNG + <image>」，
      H5 / 小程序两端同一渲染、无条件编译分支。
      组件只出图不带底色——浅彩磁贴底由槽位容器（InfoCard / CalcCard）承担。
    -->
    <!-- 尺寸走 scoped 类而非 tailwind 任意值：组件可能晚于 dev server 首次
         Tailwind 扫描出现，任意值类偶发不生成会导致图片宽高为 0。 -->
    <image :src="rasterSrc" mode="aspectFit" class="func-icon" :class="size === 'sm' ? 'func-icon--sm' : 'func-icon--md'" />
</template>

<script lang="ts">
import { appImage } from '@/services/resources/assetRelease';
/** 功能性彩色图标名（实心彩套，源 SVG 在 scripts/icons/func/） */
export type FuncIconName =
    // 宝可梦详情信息卡
    | 'height'
    | 'weight'
    | 'details'
    | 'ability'
    // 招式详情
    | 'power'
    | 'accuracy'
    | 'up'
    // 计算器 / 编辑器卡片头
    | 'battle'
    | 'defense'
    | 'move'
    | 'pokemon'
    | 'stats';

/** 功能图标的彩素位图（资产域 `/app/img`，H5 与小程序同一 <image> 渲染）。 */
const RASTER_ICONS: Record<FuncIconName, string> = {
    height: appImage('func-icons/height.png'),
    weight: appImage('func-icons/weight.png'),
    details: appImage('func-icons/details.png'),
    ability: appImage('func-icons/ability.png'),
    power: appImage('func-icons/power.png'),
    accuracy: appImage('func-icons/accuracy.png'),
    up: appImage('func-icons/up.png'),
    battle: appImage('func-icons/battle.png'),
    defense: appImage('func-icons/defense.png'),
    move: appImage('func-icons/move.png'),
    pokemon: appImage('func-icons/pokemon.png'),
    stats: appImage('func-icons/stats.png'),
};
</script>

<script lang="ts" setup>
import { computed } from 'vue';

const props = withDefaults(
    defineProps<{
        name: FuncIconName;
        /** md=42px 信息卡槽（30px 图）；sm=26px 卡片头槽（20px 图） */
        size?: 'sm' | 'md';
    }>(),
    { size: 'md' },
);

const rasterSrc = computed(() => RASTER_ICONS[props.name]);
</script>

<style scoped>
/* md=42px 信息卡槽（约 71%）；sm=26px 卡片头槽（约 77%） */
.func-icon--md {
    width: 30px;
    height: 30px;
}

.func-icon--sm {
    width: 20px;
    height: 20px;
}
</style>
