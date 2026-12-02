/**
 * 伤害矩阵执行层：真正调用 WASM 计算引擎。
 *
 * 与纯逻辑 `damageMatrix.ts` 分开，原因是后者要能在 vitest 的 node 环境直接 import
 * （不碰 WASM / resourceManager / i18n）。
 *
 * 测量方式：固定一组内部基准（等级 100、高攻低防），每个招式先算一次「基线」，
 * 再对每个场景算一次，`实测倍率 = 场景平均伤害 / 基线平均伤害`。基准值不展示、
 * 不导出，只用于把引擎输出的伤害折算成可比较的倍率。
 */

import {
    buildMatrixMoves,
    buildScenariosForMove,
    buildTypeMatrixMoves,
    checkGroupConsistency,
    evaluateRow,
    expectedFactors,
    factorTotal,
    type GroupAnomaly,
    type MatrixMove,
    type MatrixRow,
    type Scenario,
    type ScenarioGroup,
    MEASURE_PROFILE,
} from '@/services/devtools/damageMatrix';
import { preloadMoveFlagMask, runDamageBatch, type CalcParams, type DamageRollResult } from '@/pages/calc/calc-engine';
import { loadMoveList } from '@/services/pokemon/archive';

/** 每执行多少行让出一次主线程 */
const CHUNK_SIZE = 400;

export interface RunDamageMatrixOptions {
    nameOf: (id: number) => string | null;
    /** 要启用的场景分组；不含 baseline（基线恒开） */
    enabledGroups?: readonly ScenarioGroup[];
    onProgress?: (done: number, total: number) => void;
    shouldCancel?: () => boolean;
}

export interface RunDamageMatrixResult {
    rows: MatrixRow[];
    anomalies: GroupAnomaly[];
    moves: MatrixMove[];
    /** 计划执行的总行数（含已取消时未执行的部分） */
    totalCases: number;
    cancelled: boolean;
}

/** 把一个场景翻译成 calc-engine 的输入参数 */
function toCalcParams(move: MatrixMove, scenario: Scenario): CalcParams {
    return {
        attackerLevel: MEASURE_PROFILE.level,
        attackerAtk: MEASURE_PROFILE.attack,
        attackerSpA: MEASURE_PROFILE.specialAttack,
        attackerType1: scenario.attackerType1 ?? '',
        attackerType2: scenario.attackerType2 ?? '',
        attackerAbility: scenario.attackerAbility,
        defenderLevel: MEASURE_PROFILE.level,
        defenderDef: MEASURE_PROFILE.defense,
        defenderSpD: MEASURE_PROFILE.specialDefense,
        defenderType1: scenario.defenderType1 ?? '',
        defenderType2: scenario.defenderType2 ?? '',
        defenderAbility: scenario.defenderAbility,
        movePower: move.power,
        moveType: move.typeSlug,
        moveCategory: move.category,
        moveId: move.synthetic ? undefined : move.id,
        moveFlags: move.flags,
        weather: scenario.weather ?? null,
        terrain: scenario.terrain ?? null,
        critical: scenario.critical,
        isBurned: scenario.isBurned,
        itemMod: scenario.itemMod ?? 100,
        defenderItem: scenario.defenderItem ?? 0,
    };
}

function yieldToMain(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * 运行完整矩阵。
 *
 * WASM 未就绪 / 招式数据加载失败时抛出 Error，由调用方展示。
 */
export async function runDamageMatrix(options: RunDamageMatrixOptions): Promise<RunDamageMatrixResult> {
    const enabled = options.enabledGroups ? new Set(options.enabledGroups) : null;
    const filterScenarios = (list: Scenario[]): Scenario[] =>
        enabled ? list.filter((s) => s.group === 'baseline' || enabled.has(s.group)) : list;

    const [flagMask, moveRows] = await Promise.all([preloadMoveFlagMask(), loadMoveList()]);
    const damageMoves = buildMatrixMoves(moveRows, flagMask, options.nameOf);
    const syntheticMoves = buildTypeMatrixMoves();
    const moves = [...damageMoves, ...syntheticMoves];

    const plans = moves.map((move) => ({
        move,
        scenarios: filterScenarios(buildScenariosForMove(move, move.synthetic === true)),
    }));
    const totalCases = plans.reduce((sum, plan) => sum + plan.scenarios.length, 0);

    const rows: MatrixRow[] = [];
    let done = 0;
    let cancelled = false;

    for (const plan of plans) {
        if (options.shouldCancel?.()) {
            cancelled = true;
            break;
        }

        const { move, scenarios } = plan;
        // eslint-disable-next-line no-await-in-loop -- 串行调用 WASM，保持可取消与分片让出
        const baseline = await runDamageBatch(toCalcParams(move, scenarios[0]!));
        if (!baseline) throw new Error('WASM 未就绪，无法执行伤害矩阵');

        for (const scenario of scenarios) {
            if (options.shouldCancel?.()) {
                cancelled = true;
                break;
            }

            const isBaseline = scenario.group === 'baseline';
            // eslint-disable-next-line no-await-in-loop -- 同上，串行以支持取消
            const computed = isBaseline ? baseline : await runDamageBatch(toCalcParams(move, scenario));
            if (!computed) throw new Error('WASM 未就绪，无法执行伤害矩阵');
            const result: DamageRollResult = computed;

            const baselineDamage = baseline.average;
            const actualTotal = isBaseline || baselineDamage <= 0 ? 1 : result.average / baselineDamage;
            const factors = expectedFactors(move, scenario);
            const expectedTotal = factorTotal(factors);
            const verdictInput = evaluateRow({
                expectedTotal,
                actualTotal,
                baselineDamage,
                variantMaxDamage: isBaseline ? baseline.max : result.max,
            });

            rows.push({
                move,
                scenario,
                factors,
                expectedTotal,
                actualTotal,
                delta: actualTotal - expectedTotal,
                basePower: move.power,
                relativeDamage: move.power * actualTotal,
                baselineDamage,
                verdict: verdictInput.verdict,
                reason: verdictInput.reason,
            });

            done += 1;
            if (done % CHUNK_SIZE === 0) {
                options.onProgress?.(done, totalCases);
                // eslint-disable-next-line no-await-in-loop -- 分片让出主线程是设计目的
                await yieldToMain();
            }
        }

        if (cancelled) break;
    }

    options.onProgress?.(done, totalCases);
    return {
        rows,
        anomalies: checkGroupConsistency(rows),
        moves,
        totalCases,
        cancelled,
    };
}
