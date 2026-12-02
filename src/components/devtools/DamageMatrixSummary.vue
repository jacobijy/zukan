<template>
    <view class="glass-panel matrix-summary">
        <view class="matrix-summary__stats">
            <view class="matrix-summary__stat">
                <text class="matrix-summary__value">{{ rows.length }}</text>
                <text class="matrix-summary__label">已生成行</text>
            </view>
            <view class="matrix-summary__stat">
                <text class="matrix-summary__value matrix-summary__value--pass">{{ counts.pass }}</text>
                <text class="matrix-summary__label">PASS</text>
            </view>
            <view class="matrix-summary__stat">
                <text class="matrix-summary__value matrix-summary__value--fail">{{ counts.fail }}</text>
                <text class="matrix-summary__label">FAIL</text>
            </view>
            <view class="matrix-summary__stat">
                <text class="matrix-summary__value matrix-summary__value--skip">{{ counts.skip }}</text>
                <text class="matrix-summary__label">SKIP</text>
            </view>
        </view>

        <view v-if="cancelled" class="matrix-summary__note">已取消，只保留取消前的结果</view>

        <view v-if="anomalies.length" class="matrix-summary__anomalies">
            <text class="matrix-summary__anomaly-title">分组一致性异常 {{ anomalies.length }} 组</text>
            <text v-for="a in anomalies.slice(0, 5)" :key="a.key" class="matrix-summary__anomaly-row">
                {{ a.scenarioLabel }} · 实测 {{ a.values.map(fmt).join(' / ') }}（差 {{ fmt(a.spread) }}）
            </text>
            <text v-if="anomalies.length > 5" class="matrix-summary__anomaly-row">
                另有 {{ anomalies.length - 5 }} 组，见导出数据
            </text>
        </view>

        <view class="matrix-summary__not-covered">
            <text class="matrix-summary__not-covered-title">不覆盖范围</text>
            <text v-for="item in notCovered" :key="item" class="matrix-summary__not-covered-row">· {{ item }}</text>
        </view>
    </view>
</template>

<script lang="ts" setup>
/**
 * 伤害矩阵汇总。计数与异常展示，不参与计算。
 */
import { computed } from 'vue';
import type { GroupAnomaly, MatrixRow } from '@/services/devtools/damageMatrix';

const props = defineProps<{
    rows: MatrixRow[];
    anomalies: GroupAnomaly[];
    cancelled: boolean;
    notCovered: readonly string[];
}>();

const counts = computed(() => {
    let pass = 0;
    let fail = 0;
    let skip = 0;
    for (const row of props.rows) {
        if (row.verdict === 'PASS') pass += 1;
        else if (row.verdict === 'FAIL') fail += 1;
        else skip += 1;
    }
    return { pass, fail, skip };
});

const fmt = (n: number) => n.toFixed(3);
</script>

<style scoped>
.matrix-summary {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
}

.matrix-summary__stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
}

.matrix-summary__stat {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 8px 4px;
    border-radius: 10px;
    background: rgba(36, 38, 43, 0.04);
}

.matrix-summary__value {
    font-size: 18px;
    font-weight: 900;
    color: #24262b;
}

.matrix-summary__value--pass {
    color: #1f9d55;
}

.matrix-summary__value--fail {
    color: #e74c3c;
}

.matrix-summary__value--skip {
    color: #8a909c;
}

.matrix-summary__label {
    font-size: 10px;
    font-weight: 700;
    color: #8a909c;
}

.matrix-summary__note {
    font-size: 11px;
    color: #8a909c;
}

.matrix-summary__anomalies {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 8px 10px;
    border: 1px solid rgba(239, 68, 68, 0.18);
    border-radius: 10px;
    background: #fff6f5;
}

.matrix-summary__anomaly-title {
    font-size: 11px;
    font-weight: 800;
    color: #b44036;
}

.matrix-summary__anomaly-row {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 10px;
    line-height: 14px;
    color: #8d5450;
    word-break: break-all;
}

.matrix-summary__not-covered {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.matrix-summary__not-covered-title {
    font-size: 11px;
    font-weight: 800;
    color: #5b616e;
}

.matrix-summary__not-covered-row {
    font-size: 10px;
    line-height: 14px;
    color: #8a909c;
}
</style>
