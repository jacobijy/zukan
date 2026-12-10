<template>
    <!--
      资料/功能/我的三页的 16 枚入口图标统一走位图 <image>——3D 炫彩多色套，
      单色 ttf 字体表达不了，故全部不经 data-ic/glyph 体系。
      源 144×144 PNG（36 CSSpx 的 @4 母版；@4x 1:1、@2x 2:1 分频，
      @3x 由 144 缩小到 108）放 cdn-img/hub-icons/（发布到资产域 `/app/img`）；
      两端同一 <image> 渲染。
    -->
    <image :src="rasterSrc" mode="aspectFit" class="h-9 w-9" />
</template>

<script lang="ts">
import { appImage } from '@/services/resources/assetRelease';
/** 资料/功能入口页主题图标名（18 枚全部为彩素位图） */
export type HubIconName =
    // 资料
    | 'data-dex'
    | 'data-type'
    | 'data-move'
    | 'data-ability'
    | 'data-item'
    | 'data-egg'
    | 'data-meta'
    | 'data-notice'
    // 功能
    | 'hub-damage'
    | 'hub-stat'
    | 'hub-battle'
    | 'hub-team'
    | 'hub-community'
    | 'hub-template'
    | 'hub-stats'
    // 我的
    | 'mine-fav'
    | 'mine-settings'
    | 'mine-history'
    | 'mine-devtools';

/** 入口图标的彩素位图（资产域 `/app/img`，H5 与小程序同一 <image> 渲染）。 */
const RASTER_ICONS: Record<HubIconName, string> = {
    'data-dex': appImage('hub-icons/dex.png'),
    'data-type': appImage('hub-icons/type.png'),
    'data-move': appImage('hub-icons/move.png'),
    'data-ability': appImage('hub-icons/ability.png'),
    'data-item': appImage('hub-icons/item.png'),
    'data-egg': appImage('hub-icons/egg.png'),
    'data-meta': appImage('hub-icons/meta.png'),
    'data-notice': appImage('hub-icons/notice.png'),
    'hub-damage': appImage('hub-icons/damage.png'),
    'hub-stat': appImage('hub-icons/stat.png'),
    'hub-battle': appImage('hub-icons/battle.png'),
    'hub-team': appImage('hub-icons/team.png'),
    'hub-community': appImage('hub-icons/community.png'),
    'hub-template': appImage('hub-icons/template.png'),
    'hub-stats': appImage('hub-icons/stats.png'),
    'mine-fav': appImage('hub-icons/fav.png'),
    'mine-settings': appImage('hub-icons/settings.png'),
    'mine-history': appImage('hub-icons/history.png'),
    'mine-devtools': appImage('hub-icons/devtools.png'),
};
</script>

<script lang="ts" setup>
import { computed } from 'vue';

const props = defineProps<{
    name: HubIconName;
}>();

const rasterSrc = computed(() => RASTER_ICONS[props.name]);
</script>
