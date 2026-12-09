<template>
    <!-- 小程序：单色图标字体；H5 / App：同一实心星内联 SVG。两处图形必须保持一致。 -->
    <!-- #ifdef MP-WEIXIN -->
    <text class="ic star-glyph" :style="glyphStyle">{{ glyph('star-fill') }}</text>
    <!-- #endif -->
    <!-- #ifndef MP-WEIXIN -->
    <svg
        class="star-glyph"
        viewBox="0 0 24 24"
        fill="currentColor"
        :width="size"
        :height="size"
        :style="svgStyle"
    >
        <polygon points="12 2.8 14.9 8.7 21.4 9.65 16.7 14.25 17.8 20.75 12 17.68 6.2 20.75 7.3 14.25 2.6 9.65 9.1 8.7 12 2.8"></polygon>
    </svg>
    <!-- #endif -->
</template>

<script lang="ts" setup>
/**
 * 实心星图形件（评分专用）。
 *
 * 颜色由 `color` prop 以内联样式下发：小程序自定义组件默认样式隔离，
 * 父组件 scoped 的 color 无法穿透，必须显式传色。颜色跟随 `currentColor`
 * 的用法在 H5 仍然成立（svg 自身设置了 color）。
 */
import { computed } from 'vue';
import { glyph } from '@/components/icon/glyphs';

const props = withDefaults(defineProps<{ size?: number; color?: string }>(), {
    size: 18,
    color: 'inherit',
});

const glyphStyle = computed(() => ({ fontSize: `${props.size}px`, lineHeight: 1, color: props.color }));
const svgStyle = computed(() => ({
    display: 'block',
    width: `${props.size}px`,
    height: `${props.size}px`,
    color: props.color,
}));
</script>

<style scoped>
.star-glyph {
    flex-shrink: 0;
    color: inherit;
}
</style>
