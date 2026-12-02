<template>
    <view class="stat-editor">
        <view v-for="key in STAT_KEYS" :key="key" class="stat-editor__row">
            <text class="stat-editor__label">{{ t(`teams.sp.${key}`) }}</text>
            <view class="stat-editor__field">
                <text class="stat-editor__tag">IV</text>
                <LevelStepper
                    :model-value="ivs[key]"
                    :min="0"
                    :max="MAX_IV"
                    :label="t('teams.iv')"
                    @update:model-value="(n: number) => updateIvs(key, n)"
                />
            </view>
            <view class="stat-editor__field">
                <text class="stat-editor__tag">EV</text>
                <LevelStepper
                    :model-value="evs[key]"
                    :min="0"
                    :max="evRowMax(key)"
                    :step="EV_STEP"
                    :label="t('teams.ev')"
                    @update:model-value="(n: number) => updateEvs(key, n)"
                />
            </view>
        </view>
        <view class="stat-editor__total">
            <text class="stat-editor__total-label">{{ t('teams.evTotal') }}</text>
            <text class="stat-editor__total-value">{{ totalEv }}/{{ MAX_EV_TOTAL }}</text>
        </view>
    </view>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import LevelStepper from '@/components/calc/LevelStepper.vue';
import { STAT_KEYS } from '@/pages/statcalc/statcalc-options';
import { MAX_EV_PER_STAT, MAX_EV_TOTAL, MAX_IV } from '@/pages/statcalc/statcalc-engine';
import type { TeamStats } from '@/services/teams/team-model';

type StatKey = (typeof STAT_KEYS)[number];

/** EV 每 4 点涨 1 能力值；单项 252、总和 510。 */
const EV_STEP = 4;

const props = defineProps<{ ivs: TeamStats; evs: TeamStats }>();
const emit = defineEmits<{
    'update:ivs': [value: TeamStats];
    'update:evs': [value: TeamStats];
}>();

const { t } = useI18n();

const totalEv = computed(() => STAT_KEYS.reduce((sum, key) => sum + props.evs[key], 0));

/** 单项 EV 上限：不超过 252，也不超过剩余总点数；与 4 对齐避免步进后出现非 4 倍数。 */
function evRowMax(key: StatKey): number {
    const others = totalEv.value - props.evs[key];
    const raw = Math.min(MAX_EV_PER_STAT, MAX_EV_TOTAL - others);
    return Math.max(0, Math.floor(raw / EV_STEP) * EV_STEP);
}

function updateIvs(key: StatKey, value: number): void {
    emit('update:ivs', { ...props.ivs, [key]: value });
}

function updateEvs(key: StatKey, value: number): void {
    emit('update:evs', { ...props.evs, [key]: value });
}
</script>

<style lang="scss" scoped>
.stat-editor {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.stat-editor__row {
    display: flex;
    align-items: center;
    gap: 8px;
}

.stat-editor__label {
    flex: 0 0 34px;
    font-size: 12px;
    font-weight: 800;
    color: #6f7682;
}

.stat-editor__field {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 4px;
    min-width: 0;
}

.stat-editor__tag {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 9px;
    font-weight: 700;
    color: #9da2ad;
}

.stat-editor__total {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 4px;
    padding-top: 10px;
    border-top: 1px solid #eef0f5;
}

.stat-editor__total-label {
    font-size: 13px;
    font-weight: 700;
    color: #6f7682;
}

.stat-editor__total-value {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 15px;
    font-weight: 800;
    color: #24262b;
}
</style>
