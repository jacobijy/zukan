<template>
    <view class="glass-panel matrix-table">
        <view class="matrix-table__filters">
            <input
                class="matrix-table__input"
                :value="query"
                placeholder="招式 id / 名称 / 属性 / 场景"
                confirm-type="search"
                @input="onQuery"
            />
            <ChipRow label="分组" :options="groupOptions" :model-value="group" nowrap @update:model-value="onGroup" />
            <ChipRow
                label="判定"
                :options="verdictOptions"
                :model-value="verdict"
                nowrap
                @update:model-value="onVerdict"
            />
        </view>

        <view class="matrix-table__meta">
            <text class="matrix-table__meta-text">命中 {{ total }} 行 · 第 {{ page }} / {{ pageCount }} 页</text>
        </view>

        <scroll-view scroll-x class="matrix-table__scroll">
            <view class="matrix-table__grid">
                <view class="matrix-table__head">
                    <text v-for="h in HEADERS" :key="h" class="matrix-table__cell matrix-table__cell--head">{{ h }}</text>
                </view>
                <view v-for="(row, i) in rows" :key="i" class="matrix-table__row">
                    <view class="matrix-table__cell matrix-table__cell--move">
                        <text class="matrix-table__move-name">{{ row.move.name }}</text>
                        <text class="matrix-table__move-id">#{{ row.move.id }}</text>
                    </view>
                    <text class="matrix-table__cell">{{ row.move.typeSlug }}</text>
                    <text class="matrix-table__cell">{{ row.move.category === 'physical' ? '物' : '特' }}</text>
                    <text class="matrix-table__cell">{{ row.move.power }}</text>
                    <text class="matrix-table__cell">{{ row.scenario.label }}</text>
                    <text class="matrix-table__cell matrix-table__cell--mono">{{ factorText(row) }}</text>
                    <text class="matrix-table__cell matrix-table__cell--mono">{{ fmt(row.expectedTotal) }}</text>
                    <text class="matrix-table__cell matrix-table__cell--mono">{{ fmt(row.actualTotal) }}</text>
                    <text class="matrix-table__cell matrix-table__cell--mono">{{ fmtDelta(row.delta) }}</text>
                    <text class="matrix-table__cell matrix-table__cell--mono">{{ fmt(row.relativeDamage) }}</text>
                    <text
                        class="matrix-table__cell matrix-table__verdict"
                        :class="`matrix-table__verdict--${row.verdict.toLowerCase()}`"
                    >{{ row.verdict }}</text>
                    <text class="matrix-table__cell matrix-table__cell--reason">{{ row.reason ?? '' }}</text>
                </view>
                <view v-if="rows.length === 0" class="matrix-table__empty">
                    <text class="matrix-table__empty-text">没有匹配的行</text>
                </view>
            </view>
        </scroll-view>

        <view class="matrix-table__pager">
            <view class="matrix-table__page-btn" :class="{ 'matrix-table__page-btn--off': page <= 1 }" @click="go(page - 1)">
                上一页
            </view>
            <view
                class="matrix-table__page-btn"
                :class="{ 'matrix-table__page-btn--off': page >= pageCount }"
                @click="go(page + 1)"
            >
                下一页
            </view>
        </view>
    </view>
</template>

<script lang="ts" setup>
/**
 * 伤害矩阵表格。分页与筛选状态由父组件持有；这里只渲染与转发事件。
 * 因子列压缩成 `STAB×克制×…` 一行，完整明细在 CSV/JSON 导出里。
 */
import ChipRow from '@/components/calc/ChipRow.vue';
import type { MatrixRow, ScenarioGroup, Verdict } from '@/services/devtools/damageMatrix';

const props = defineProps<{
    rows: MatrixRow[];
    total: number;
    page: number;
    pageCount: number;
    query: string;
    group: ScenarioGroup | '';
    verdict: Verdict | '';
}>();

const emit = defineEmits<{
    'update:query': [value: string];
    'update:group': [value: ScenarioGroup | ''];
    'update:verdict': [value: Verdict | ''];
    'update:page': [value: number];
}>();

const HEADERS = ['招式', '属性', '类', '威力', '场景', '因子', '期望', '实测', '差', '相对伤害', '判定', '备注'];

const groupOptions = [
    { id: '', label: '全部' },
    { id: 'baseline', label: '基线' },
    { id: 'stab', label: 'STAB' },
    { id: 'type', label: '属性' },
    { id: 'weather', label: '天气' },
    { id: 'terrain', label: '场地' },
    { id: 'crit', label: '会心' },
    { id: 'burn', label: '烧伤' },
    { id: 'atk-ability', label: '攻特性' },
    { id: 'def-ability', label: '守特性' },
    { id: 'item', label: '道具' },
    { id: 'combo', label: '组合' },
];

const verdictOptions = [
    { id: '', label: '全部' },
    { id: 'PASS', label: 'PASS' },
    { id: 'FAIL', label: 'FAIL' },
    { id: 'SKIP', label: 'SKIP' },
];

const fmt = (n: number) => n.toFixed(3);
const fmtDelta = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(3)}`;

function factorText(row: MatrixRow): string {
    const f = row.factors;
    return [
        f.stab,
        f.typeEff,
        f.weather,
        f.terrain,
        f.crit,
        f.burn,
        f.atkAbility,
        f.defAbility,
        f.item,
    ].join('×');
}

/** `any`：H5 是 e.target.value、小程序是 e.detail.value（同 SearchBar） */
function onQuery(e: any) {
    emit('update:query', e.detail?.value ?? e.target?.value ?? '');
}

function onGroup(value: string | string[]) {
    emit('update:group', value as ScenarioGroup | '');
}

function onVerdict(value: string | string[]) {
    emit('update:verdict', value as Verdict | '');
}

function go(next: number) {
    if (next < 1 || next > props.pageCount) return;
    emit('update:page', next);
}
</script>

<style scoped>
.matrix-table {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 0;
}

.matrix-table__filters {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.matrix-table__input {
    height: 34px;
    margin: 0 14px;
    padding: 0 10px;
    border: 1px solid rgba(36, 38, 43, 0.1);
    border-radius: 10px;
    font-size: 13px;
    color: #24262b;
    background: #f7f8fa;
}

.matrix-table__meta {
    padding: 0 14px;
}

.matrix-table__meta-text {
    font-size: 10px;
    color: #8a909c;
}

.matrix-table__scroll {
    width: 100%;
}

.matrix-table__grid {
    min-width: 1320px;
}

.matrix-table__head,
.matrix-table__row {
    display: flex;
    align-items: stretch;
    border-bottom: 1px solid rgba(36, 38, 43, 0.06);
}

.matrix-table__head {
    background: rgba(36, 38, 43, 0.04);
}

.matrix-table__cell {
    flex: 0 0 auto;
    width: 86px;
    padding: 6px 6px;
    font-size: 10px;
    line-height: 14px;
    color: #3c414b;
    word-break: break-all;
}

.matrix-table__cell--head {
    font-weight: 800;
    color: #5b616e;
}

.matrix-table__cell--move {
    display: flex;
    flex-direction: column;
    width: 130px;
}

.matrix-table__cell--mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.matrix-table__cell--reason {
    width: 220px;
    color: #8a909c;
}

.matrix-table__move-name {
    font-size: 11px;
    font-weight: 700;
    color: #24262b;
}

.matrix-table__move-id {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 9px;
    color: #a2a7b2;
}

.matrix-table__verdict {
    width: 56px;
    font-weight: 800;
}

.matrix-table__verdict--pass {
    color: #1f9d55;
}

.matrix-table__verdict--fail {
    color: #e74c3c;
}

.matrix-table__verdict--skip {
    color: #8a909c;
}

.matrix-table__empty {
    padding: 24px 0;
    text-align: center;
}

.matrix-table__empty-text {
    font-size: 12px;
    color: #a2a7b2;
}

.matrix-table__pager {
    display: flex;
    justify-content: center;
    gap: 10px;
    padding: 2px 14px 0;
}

.matrix-table__page-btn {
    padding: 6px 14px;
    border-radius: 9px;
    font-size: 11px;
    font-weight: 700;
    color: #4b5260;
    background: rgba(36, 38, 43, 0.06);
}

.matrix-table__page-btn--off {
    color: #c4c7cf;
}
</style>
