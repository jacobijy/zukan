<template>
    <view class="matrix">
        <view class="matrix__note">
            <text class="matrix__note-text">
                全量固定威力伤害招 × 规则型场景。每行给出期望倍率（独立 TS 规则）与实测倍率（真实 WASM 计算，
                固定内部基准取伤害比值，基准数值不展示），再乘招式威力得到相对伤害。
            </text>
            <text class="matrix__note-text">
                自检只能发现「引擎与规则表不一致」；若两边对游戏规则的理解同样有误，需人工拿数值对外部计算器核对。
            </text>
        </view>

        <DamageMatrixForm
            :busy="running"
            :done="done"
            :total="planned"
            :enabled-groups="enabledGroups"
            @run="run"
            @cancel="cancel"
            @update:enabled-groups="enabledGroups = $event"
        />

        <view v-if="error" class="matrix__error">
            <text class="matrix__error-text">{{ error }}</text>
        </view>

        <view v-if="rows.length" class="matrix__actions">
            <text class="matrix__actions-count">{{ moveCount }} 个真实招式 · {{ rows.length }} 行</text>
            <view class="matrix__action" @click="exportCsv">导出 CSV</view>
            <view class="matrix__action" @click="exportJson">导出 JSON</view>
        </view>

        <DamageMatrixSummary
            v-if="rows.length"
            :rows="rows"
            :anomalies="anomalies"
            :cancelled="cancelled"
            :not-covered="NOT_COVERED"
        />

        <DamageMatrixTable
            v-if="rows.length"
            :rows="paged"
            :total="filtered.length"
            :page="page"
            :page-count="pages"
            :query="query"
            :group="group"
            :verdict="verdict"
            @update:query="query = $event"
            @update:group="group = $event"
            @update:verdict="verdict = $event"
            @update:page="page = $event"
        />

        <view v-else-if="!running && !error" class="matrix__empty">
            <text class="matrix__empty-text">点「运行矩阵」开始；默认约数万行，可随时取消</text>
        </view>
    </view>
</template>

<script lang="ts" setup>
/**
 * 伤害矩阵实现体。**只在 dev 被动态 import**（见 `devtools.vue` 与
 * `services/devtools/enabled.ts`），正式构建里整个分包被 Rollup 丢掉。
 *
 * 本组件只做状态编排：运行/取消、筛选/分页、导出。场景展开、期望倍率、
 * 判定与序列化全在 `services/devtools/damageMatrix.ts`（node 用例覆盖），
 * 实际 WASM 调用在 `damageMatrixRunner.ts`。
 */
import { computed, ref, shallowRef, watch } from 'vue';
import DamageMatrixForm from '@/components/devtools/DamageMatrixForm.vue';
import DamageMatrixSummary from '@/components/devtools/DamageMatrixSummary.vue';
import DamageMatrixTable from '@/components/devtools/DamageMatrixTable.vue';
import {
    filterRows,
    NOT_COVERED,
    pageCount,
    paginateRows,
    REL_TOLERANCE,
    rowsToCsv,
    rowsToJson,
    type GroupAnomaly,
    type MatrixRow,
    type ScenarioGroup,
    type Verdict,
} from '@/services/devtools/damageMatrix';
import { runDamageMatrix } from '@/services/devtools/damageMatrixRunner';
import { useI18nStore } from '@/store/i18n';

const i18nStore = useI18nStore();

const ALL_GROUPS: ScenarioGroup[] = [
    'stab',
    'type',
    'weather',
    'terrain',
    'crit',
    'burn',
    'atk-ability',
    'def-ability',
    'item',
    'combo',
];

const PAGE_SIZE = 50;

const rows = shallowRef<MatrixRow[]>([]);
const anomalies = shallowRef<GroupAnomaly[]>([]);
const moveCount = ref(0);
const enabledGroups = ref<ScenarioGroup[]>([...ALL_GROUPS]);

const running = ref(false);
const done = ref(0);
const planned = ref(0);
const cancelled = ref(false);
const error = ref('');

const query = ref('');
const group = ref<ScenarioGroup | ''>('');
const verdict = ref<Verdict | ''>('');
const page = ref(1);

/** 运行序号：重跑后旧循环的输出不得覆盖新状态（取消**不**自增） */
let runToken = 0;
/** 取消信号：只停止继续计算，runner 返回后仍写回已产出的 partial 结果 */
let cancelRequested = false;

const filtered = computed(() =>
    filterRows(rows.value, { query: query.value, group: group.value, verdict: verdict.value }),
);
const pages = computed(() => pageCount(filtered.value.length, PAGE_SIZE));
const paged = computed(() => paginateRows(filtered.value, page.value, PAGE_SIZE));

watch([query, group, verdict], () => {
    page.value = 1;
});
watch(pages, (n) => {
    if (page.value > n) page.value = n;
});

function cancel(): void {
    // 只置取消信号，不作废本次运行：runner 会在下一个检查点停止并返回
    // 已产出的 partial rows / anomalies / cancelled，下方 run() 照常写回。
    cancelRequested = true;
}

async function run(): Promise<void> {
    if (running.value) return;
    const token = ++runToken;
    cancelRequested = false;

    rows.value = [];
    anomalies.value = [];
    error.value = '';
    done.value = 0;
    planned.value = 0;
    cancelled.value = false;
    page.value = 1;
    running.value = true;

    try {
        const result = await runDamageMatrix({
            nameOf: (id) => i18nStore.moveName(id),
            enabledGroups: enabledGroups.value,
            onProgress: (d, t) => {
                if (token !== runToken) return;
                done.value = d;
                planned.value = t;
            },
            shouldCancel: () => cancelRequested || token !== runToken,
        });
        if (token !== runToken) return;

        rows.value = result.rows;
        anomalies.value = result.anomalies;
        planned.value = result.totalCases;
        done.value = result.rows.length;
        cancelled.value = result.cancelled;
        moveCount.value = result.moves.filter((m) => !m.synthetic).length;
    } catch (err) {
        if (token === runToken) error.value = err instanceof Error ? err.message : String(err);
    } finally {
        if (token === runToken) running.value = false;
    }
}

function download(filename: string, text: string, mime: string): void {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}

function stamp(): string {
    return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function exportCsv(): void {
    if (filtered.value.length === 0) return;
    download(`damage-matrix-${stamp()}.csv`, rowsToCsv(filtered.value), 'text/csv;charset=utf-8');
}

function exportJson(): void {
    if (filtered.value.length === 0) return;
    download(
        `damage-matrix-${stamp()}.json`,
        rowsToJson(filtered.value, {
            generatedAt: new Date().toISOString(),
            tolerance: REL_TOLERANCE,
            notCovered: NOT_COVERED,
        }),
        'application/json;charset=utf-8',
    );
}
</script>

<style scoped>
.matrix {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.matrix__note {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px;
    border: 1px solid rgba(239, 68, 68, 0.18);
    border-radius: 12px;
    background: #fff6f5;
}

.matrix__note-text {
    font-size: 11px;
    line-height: 17px;
    color: #8d5450;
}

.matrix__error {
    padding: 10px 12px;
    border: 1px solid rgba(239, 68, 68, 0.3);
    border-radius: 10px;
    background: #fdeceb;
}

.matrix__error-text {
    font-size: 11px;
    line-height: 16px;
    color: #b44036;
}

.matrix__actions {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 2px;
}

.matrix__actions-count {
    flex: 1;
    font-size: 10px;
    color: #8a909c;
}

.matrix__action {
    padding: 7px 12px;
    border-radius: 9px;
    font-size: 11px;
    font-weight: 800;
    color: #ffffff;
    background: linear-gradient(135deg, #ff7a6b 0%, #ef4444 100%);
}

.matrix__empty {
    padding: 28px 0;
    text-align: center;
}

.matrix__empty-text {
    font-size: 12px;
    color: #a2a7b2;
}
</style>
