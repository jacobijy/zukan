<template>
    <view class="glass-panel matrix-form">
        <ChipRow
            label="场景轴"
            multiple
            :options="groupOptions"
            :model-value="enabledGroups"
            @update:model-value="onGroups"
        />
        <view class="matrix-form__row">
            <text class="matrix-form__hint">{{ hint }}</text>
            <view class="matrix-form__btn" :class="{ 'matrix-form__btn--stop': busy }" @click="onAction">
                {{ busy ? '取消' : '运行矩阵' }}
            </view>
        </view>
        <view v-if="busy" class="matrix-form__progress">
            <view class="matrix-form__bar" :style="{ width: `${percent}%` }" />
        </view>
    </view>
</template>

<script lang="ts" setup>
/**
 * 伤害矩阵参数区。只负责渲染与事件，不持有运行状态。
 * 场景轴以「分组开关」形式提供；基线恒开，不在选项里。
 */
import { computed } from 'vue';
import ChipRow from '@/components/calc/ChipRow.vue';
import type { ScenarioGroup } from '@/services/devtools/damageMatrix';

const props = defineProps<{
    busy: boolean;
    done: number;
    total: number;
    enabledGroups: ScenarioGroup[];
}>();

const emit = defineEmits<{
    run: [];
    cancel: [];
    'update:enabledGroups': [value: ScenarioGroup[]];
}>();

const GROUP_LABELS: readonly { id: ScenarioGroup; label: string }[] = [
    { id: 'stab', label: 'STAB' },
    { id: 'type', label: '属性克制' },
    { id: 'weather', label: '天气' },
    { id: 'terrain', label: '场地' },
    { id: 'crit', label: '会心' },
    { id: 'burn', label: '烧伤' },
    { id: 'atk-ability', label: '攻特性' },
    { id: 'def-ability', label: '守特性' },
    { id: 'item', label: '道具' },
    { id: 'combo', label: '组合' },
];

const groupOptions = GROUP_LABELS.map((g) => ({ id: g.id, label: g.label }));

const percent = computed(() => (props.total > 0 ? Math.min(100, (props.done / props.total) * 100) : 0));

const hint = computed(() => {
    if (props.busy) return `运行中 ${props.done} / ${props.total}`;
    if (props.total > 0) return `共 ${props.total} 行`;
    return '全量伤害招 × 所选场景；基线恒开';
});

function onGroups(value: string | string[]) {
    emit('update:enabledGroups', value as ScenarioGroup[]);
}

function onAction() {
    if (props.busy) emit('cancel');
    else emit('run');
}
</script>

<style scoped>
.matrix-form {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 0 14px;
}

.matrix-form__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 14px;
}

.matrix-form__hint {
    font-size: 11px;
    line-height: 15px;
    color: #8a909c;
}

.matrix-form__btn {
    flex-shrink: 0;
    padding: 8px 16px;
    border-radius: 10px;
    font-size: 12px;
    font-weight: 800;
    color: #ffffff;
    background: linear-gradient(135deg, #ff7a6b 0%, #ef4444 100%);
}

.matrix-form__btn--stop {
    background: linear-gradient(135deg, #8b93a1 0%, #6b7280 100%);
}

.matrix-form__progress {
    height: 5px;
    margin: 0 14px;
    overflow: hidden;
    border-radius: 999px;
    background: rgba(36, 38, 43, 0.08);
}

.matrix-form__bar {
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #ff7a6b 0%, #ef4444 100%);
    transition: width 0.2s ease;
}
</style>
