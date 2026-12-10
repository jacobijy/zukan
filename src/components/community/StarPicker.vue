<template>
    <view class="star-picker" role="radiogroup" :aria-label="label">
        <view
            v-for="i in 5"
            :key="i"
            class="star-picker__slot"
            role="radio"
            :aria-checked="modelValue === i"
            @click="select(i)"
        >
            <StarGlyph :size="size" :color="i <= (modelValue ?? 0) ? '#f4b740' : '#dfe3ea'" />
        </view>
    </view>
</template>

<script lang="ts" setup>
/** 整星选择器（1–5）：App Store 风格的 5 颗大星，点第几颗就是几星。 */
import StarGlyph from '@/components/community/StarGlyph.vue';

const props = withDefaults(defineProps<{ modelValue: number | null; size?: number; label?: string; disabled?: boolean }>(), {
    size: 32,
    label: '',
    disabled: false,
});

const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

function select(value: number): void {
    if (props.disabled) return;
    emit('update:modelValue', value);
}
</script>

<style lang="scss" scoped>
.star-picker {
    display: flex;
    align-items: center;
    width: 100%;
}

.star-picker__slot {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    padding: 4px 0;
    border-radius: 8px;

    &:active {
        background: #fbf4e2;
        transform: scale(0.94);
    }
}
</style>
