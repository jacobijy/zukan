<template>
    <view
        class="star-input"
        :class="{ 'star-input--disabled': disabled }"
        role="slider"
        :aria-label="t('community.yourRating')"
        :aria-valuemin="0"
        :aria-valuemax="50"
        :aria-valuenow="modelValue"
        :aria-valuetext="valueText"
        tabindex="0"
        @keydown="onKeydown"
        @touchstart="onTouchStart"
        @touchmove.stop.prevent="onTouchMove"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
        @mousedown="onMouseDown"
    >
        <view class="star-input__track" :style="trackStyle">
            <StarRating :value-tenths="modelValue" :size="size" :gap="gap" :show-value="false" />
        </view>
        <view v-if="showBubble" class="star-input__bubble" :style="bubbleStyle">
            {{ valueText }}
        </view>
    </view>
</template>

<script lang="ts" setup>
/**
 * 五颗星连续滑动评分输入：0..50（0.0..5.0，步进 0.1）。
 *
 * - 触摸 / 鼠标：按星轨比例量化，拖动过程中实时 emit `update:modelValue`；
 *   不发任何网络请求，保存由父级（RatingComposer）显式确认。
 * - H5 键盘：方向键 ±1（0.1 星），Home/End 到 0/50，并暴露 ARIA slider 语义。
 * - 星轨宽度在首次交互时用 selector query 测量；页面旋转/尺寸变化由下一次
 *   交互重新测量兜底。
 */
import { computed, getCurrentInstance, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import StarRating from '@/components/community/StarRating.vue';
import { clampRatingTenths, formatRatingTenths, ratingTenthsFromRatio } from '@/services/teams/community';

const props = withDefaults(
    defineProps<{
        modelValue: number;
        size?: number;
        gap?: number;
        disabled?: boolean;
    }>(),
    { size: 30, gap: 6, disabled: false },
);

const emit = defineEmits<{ 'update:modelValue': [value: number]; interact: [] }>();

const { t } = useI18n();
const instance = getCurrentInstance();

interface RectLike {
    left: number;
    width: number;
}

const interacting = ref(false);
const showBubble = computed(() => interacting.value || props.modelValue > 0);
const valueText = computed(() => formatRatingTenths(props.modelValue));

const trackStyle = computed(() => ({ width: `${props.size * 5 + props.gap * 4}px` }));
const bubbleStyle = computed(() => ({
    left: `${(clampRatingTenths(props.modelValue) / 50) * 100}%`,
}));

let trackRect: RectLike | null = null;
let measuring: Promise<void> | null = null;

function measureTrack(): Promise<void> {
    if (measuring) return measuring;
    measuring = new Promise<void>((resolve) => {
        const query = uni.createSelectorQuery().in(instance?.proxy as never);
        query
            .select('.star-input__track')
            .boundingClientRect((raw) => {
                const rect = raw as RectLike | null;
                if (rect && rect.width > 0) trackRect = { left: rect.left, width: rect.width };
                resolve();
            })
            .exec();
    }).finally(() => {
        measuring = null;
    });
    return measuring;
}

function clientXOf(event: TouchEvent | MouseEvent): number | null {
    const touch = (event as TouchEvent).touches?.[0] ?? (event as TouchEvent).changedTouches?.[0];
    if (touch && typeof touch.clientX === 'number') return touch.clientX;
    return typeof (event as MouseEvent).clientX === 'number' ? (event as MouseEvent).clientX : null;
}

async function applyClientX(clientX: number): Promise<void> {
    if (props.disabled) return;
    if (!trackRect) await measureTrack();
    if (!trackRect || props.disabled) return;
    const ratio = (clientX - trackRect.left) / trackRect.width;
    const next = ratingTenthsFromRatio(ratio);
    if (next !== props.modelValue) emit('update:modelValue', next);
}

function onTouchStart(event: TouchEvent): void {
    interacting.value = true;
    if (!props.disabled) emit('interact');
    const x = clientXOf(event);
    if (x !== null) void applyClientX(x);
}

function onTouchMove(event: TouchEvent): void {
    if (!interacting.value) return;
    const x = clientXOf(event);
    if (x !== null) void applyClientX(x);
}

function onTouchEnd(): void {
    interacting.value = false;
}

// ── H5 鼠标拖动（小程序不会触发 mousedown，保留同一属性即可） ──
function onMouseDown(event: MouseEvent): void {
    if (props.disabled) return;
    interacting.value = true;
    emit('interact');
    void applyClientX(event.clientX);
    // #ifdef H5
    document.addEventListener('mousemove', onDocumentMouseMove);
    document.addEventListener('mouseup', onDocumentMouseUp);
    // #endif
}

function onDocumentMouseMove(event: MouseEvent): void {
    void applyClientX(event.clientX);
}

function onDocumentMouseUp(): void {
    interacting.value = false;
    // #ifdef H5
    document.removeEventListener('mousemove', onDocumentMouseMove);
    document.removeEventListener('mouseup', onDocumentMouseUp);
    // #endif
}

onBeforeUnmount(() => {
    // #ifdef H5
    document.removeEventListener('mousemove', onDocumentMouseMove);
    document.removeEventListener('mouseup', onDocumentMouseUp);
    // #endif
});

function onKeydown(event: KeyboardEvent): void {
    if (props.disabled) return;
    let next: number | null = null;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = props.modelValue - 1;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = props.modelValue + 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = 50;
    if (next === null) return;
    event.preventDefault();
    emit('interact');
    const clamped = clampRatingTenths(next);
    if (clamped !== props.modelValue) emit('update:modelValue', clamped);
}
</script>

<style lang="scss" scoped>
.star-input {
    position: relative;
    display: inline-flex;
    box-sizing: border-box;
    padding-top: 26px;
}

/* #ifdef H5 */
.star-input:focus-visible {
    border-radius: 8px;
    outline: 2px solid rgba(224, 79, 71, 0.45);
    outline-offset: 4px;
}
/* #endif */

.star-input--disabled {
    opacity: 0.55;
    pointer-events: none;
}

.star-input__track {
    position: relative;
    display: inline-flex;
    align-items: center;
}

.star-input__bubble {
    position: absolute;
    top: 0;
    box-sizing: border-box;
    min-width: 38px;
    padding: 2px 7px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: #8a6411;
    text-align: center;
    white-space: nowrap;
    background: #fdf1d6;
    box-shadow: 0 4px 10px rgba(215, 154, 36, 0.18);
    transform: translateX(-50%);
    pointer-events: none;
}
</style>
