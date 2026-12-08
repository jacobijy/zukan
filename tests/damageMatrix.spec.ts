import { describe, expect, it } from 'vitest';
import {
    buildMatrixMoves,
    buildScenariosForMove,
    buildTypeMatrixMoves,
    checkGroupConsistency,
    CSV_HEADERS,
    DEFENDER_TYPES,
    evaluateRow,
    expectedFactors,
    factorTotal,
    filterRows,
    findSuperEffectiveDefender,
    MOVE_FLAG,
    pageCount,
    paginateRows,
    rowsToCsv,
    rowsToJson,
    typeEffectiveness,
    type MatrixMove,
    type MatrixRow,
    type Scenario,
} from '@/services/devtools/damageMatrix';
import type { MoveListRow } from '@/services/pokemon/archive';

function move(overrides: Partial<MatrixMove> = {}): MatrixMove {
    return {
        id: 1,
        name: '测试招式',
        typeId: 10, // fire
        typeSlug: 'fire',
        category: 'physical',
        power: 80,
        flags: 0,
        ...overrides,
    };
}

function scenario(overrides: Partial<Scenario> = {}): Scenario {
    return { id: 's', group: 'combo', label: '测试场景', ...overrides };
}

function row(overrides: Partial<MatrixRow> = {}): MatrixRow {
    const m = overrides.move ?? move();
    const s = overrides.scenario ?? scenario();
    const factors = overrides.factors ?? expectedFactors(m, s);
    return {
        move: m,
        scenario: s,
        factors,
        expectedTotal: factorTotal(factors),
        actualTotal: 1,
        delta: 0,
        basePower: m.power,
        relativeDamage: m.power,
        baselineDamage: 100,
        verdict: 'PASS',
        ...overrides,
    };
}

describe('buildMatrixMoves', () => {
    const rows: MoveListRow[] = [
        { id: 1, typeId: 10, power: 80, accuracy: 100, pp: 10, priority: 0, damageClassId: 2, targetId: 1 },
        { id: 2, typeId: 11, power: 0, accuracy: 100, pp: 10, priority: 0, damageClassId: 3, targetId: 1 },
        { id: 3, typeId: 12, power: 0, accuracy: 100, pp: 10, priority: 0, damageClassId: 1, targetId: 1 },
        { id: 1, typeId: 10, power: 80, accuracy: 100, pp: 10, priority: 0, damageClassId: 2, targetId: 1 },
    ];

    it('只保留物理/特殊且威力 > 0 的招式并按 id 去重', () => {
        const moves = buildMatrixMoves(rows, new Map(), () => null);
        expect(moves).toHaveLength(1);
        expect(moves[0]!.id).toBe(1);
        expect(moves[0]!.category).toBe('physical');
        expect(moves[0]!.typeSlug).toBe('fire');
        expect(moves[0]!.name).toBe('move-1');
    });

    it('带入 flags 与 i18n 名称', () => {
        const moves = buildMatrixMoves(rows, new Map([[1, MOVE_FLAG.PUNCH]]), (id) => (id === 1 ? '火焰拳' : null));
        expect(moves[0]!.flags).toBe(MOVE_FLAG.PUNCH);
        expect(moves[0]!.name).toBe('火焰拳');
    });
});

describe('buildTypeMatrixMoves', () => {
    it('生成 18 个固定威力伪招式', () => {
        const moves = buildTypeMatrixMoves();
        expect(moves).toHaveLength(18);
        expect(moves.every((m) => m.synthetic && m.power === 80 && m.flags === 0)).toBe(true);
        expect(new Set(moves.map((m) => m.typeSlug))).toEqual(new Set(DEFENDER_TYPES));
    });
});

describe('buildScenariosForMove', () => {
    it('默认场景覆盖所有轴且 id 唯一', () => {
        const scenarios = buildScenariosForMove(move());
        const ids = scenarios.map((s) => s.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(scenarios[0]!.id).toBe('baseline');
        expect(scenarios.filter((s) => s.group === 'type')).toHaveLength(18);
        expect(scenarios.filter((s) => s.group === 'weather')).toHaveLength(5);
        expect(scenarios.filter((s) => s.group === 'terrain')).toHaveLength(4);
        expect(scenarios.some((s) => s.id === 'stab')).toBe(true);
        expect(scenarios.some((s) => s.id === 'crit')).toBe(true);
        expect(scenarios.some((s) => s.id === 'burn')).toBe(true);
        expect(scenarios.some((s) => s.group === 'atk-ability')).toBe(true);
        expect(scenarios.some((s) => s.group === 'def-ability')).toBe(true);
        expect(scenarios.some((s) => s.group === 'item')).toBe(true);
    });

    it('类型矩阵模式只保留基线与守方属性轴', () => {
        const scenarios = buildScenariosForMove(move(), true);
        expect(scenarios).toHaveLength(19);
        expect(scenarios.every((s) => s.group === 'baseline' || s.group === 'type')).toBe(true);
    });

    it('没有效果绝佳属性时不生成过滤/树果组合', () => {
        const normal = move({ typeId: 1, typeSlug: 'normal' });
        const ids = buildScenariosForMove(normal).map((s) => s.id);
        expect(ids).not.toContain('combo-filter-se');
        expect(findSuperEffectiveDefender('normal')).toBeUndefined();

        const ghost = move({ typeId: 8, typeSlug: 'ghost' });
        const ghostIds = buildScenariosForMove(ghost).map((s) => s.id);
        expect(ghostIds).toContain('combo-filter-se');
    });
});

describe('expectedFactors', () => {
    it('基线全为 1', () => {
        const f = expectedFactors(move(), scenario({ group: 'baseline', id: 'baseline' }));
        expect(f).toEqual({
            stab: 1,
            typeEff: 1,
            weather: 1,
            terrain: 1,
            crit: 1,
            burn: 1,
            atkAbility: 1,
            defAbility: 1,
            item: 1,
        });
        expect(factorTotal(f)).toBe(1);
    });

    it('STAB 与适应力', () => {
        expect(expectedFactors(move(), scenario({ attackerType1: 'fire' })).stab).toBe(1.5);
        expect(expectedFactors(move(), scenario({ attackerType1: 'fire', attackerAbility: 'adaptability' })).stab).toBe(
            2,
        );
        expect(expectedFactors(move(), scenario({ attackerType1: 'water' })).stab).toBe(1);
    });

    it('属性克制，含双属性与免疫', () => {
        expect(typeEffectiveness('fire', 'grass')).toBe(2);
        expect(typeEffectiveness('fire', 'water')).toBe(0.5);
        expect(typeEffectiveness('normal', 'ghost')).toBe(0);
        expect(typeEffectiveness('fire', 'grass', 'steel')).toBe(4);
        expect(typeEffectiveness('electric', 'water', 'ground')).toBe(0);
    });

    it('天气与场地', () => {
        expect(expectedFactors(move(), scenario({ weather: 'sunnyday' })).weather).toBe(1.5);
        const water = move({ typeId: 11, typeSlug: 'water' });
        expect(expectedFactors(water, scenario({ weather: 'sunnyday' })).weather).toBe(0.5);
        expect(expectedFactors(water, scenario({ weather: 'raindance' })).weather).toBe(1.5);
        const electric = move({ typeId: 13, typeSlug: 'electric' });
        expect(expectedFactors(electric, scenario({ terrain: 'electric' })).terrain).toBe(1.33);
        const ground = move({ typeId: 5, typeSlug: 'ground' });
        expect(expectedFactors(ground, scenario({ terrain: 'grassy' })).terrain).toBe(0.5);
    });

    it('会心与烧伤', () => {
        expect(expectedFactors(move(), scenario({ critical: true })).crit).toBe(1.5);
        expect(expectedFactors(move(), scenario({ isBurned: true })).burn).toBe(0.5);
        expect(expectedFactors(move({ category: 'special' }), scenario({ isBurned: true })).burn).toBe(1);
        expect(expectedFactors(move(), scenario({ isBurned: true, attackerAbility: 'guts' })).burn).toBe(1);
        expect(
            expectedFactors(move(), scenario({ isBurned: true, attackerAbility: 'guts' })).atkAbility,
        ).toBe(1.5);
    });

    it('主要攻击方特性', () => {
        expect(expectedFactors(move(), scenario({ attackerAbility: 'huge-power' })).atkAbility).toBe(2);
        expect(expectedFactors(move(), scenario({ attackerAbility: 'hustle' })).atkAbility).toBe(1.5);
        expect(expectedFactors(move(), scenario({ attackerAbility: 'blaze' })).atkAbility).toBe(1.5);
        const water = move({ typeId: 11, typeSlug: 'water' });
        expect(expectedFactors(water, scenario({ attackerAbility: 'blaze' })).atkAbility).toBe(1);
        expect(
            expectedFactors(move({ flags: MOVE_FLAG.PUNCH }), scenario({ attackerAbility: 'iron-fist' })).atkAbility,
        ).toBe(1.2);
        expect(expectedFactors(move(), scenario({ attackerAbility: 'iron-fist' })).atkAbility).toBe(1);
        expect(
            expectedFactors(move({ power: 60 }), scenario({ attackerAbility: 'technician' })).atkAbility,
        ).toBe(1.5);
        expect(
            expectedFactors(move({ power: 61 }), scenario({ attackerAbility: 'technician' })).atkAbility,
        ).toBe(1);
    });

    it('主要防御方特性', () => {
        expect(expectedFactors(move(), scenario({ defenderAbility: 'thick-fat' })).defAbility).toBe(0.5);
        expect(
            expectedFactors(move(), scenario({ defenderType1: 'grass', defenderAbility: 'filter' })).defAbility,
        ).toBe(0.75);
        expect(expectedFactors(move(), scenario({ defenderAbility: 'filter' })).defAbility).toBe(1);
        expect(expectedFactors(move(), scenario({ defenderAbility: 'multiscale' })).defAbility).toBe(0.5);
        expect(expectedFactors(move(), scenario({ defenderAbility: 'fur-coat' })).defAbility).toBe(0.5);
        expect(
            expectedFactors(move({ category: 'special' }), scenario({ defenderAbility: 'fur-coat' })).defAbility,
        ).toBe(1);
        expect(expectedFactors(move(), scenario({ defenderAbility: 'fluffy' })).defAbility).toBe(2);
        expect(
            expectedFactors(
                move({ typeId: 1, typeSlug: 'normal', flags: MOVE_FLAG.CONTACT }),
                scenario({ defenderAbility: 'fluffy' }),
            ).defAbility,
        ).toBe(0.5);
    });

    it('压制关系：化学变化气体、破格、无关天气', () => {
        expect(expectedFactors(move(), scenario({ defenderAbility: 'multiscale', attackerAbility: 'neutralizing-gas' })).defAbility).toBe(1);
        expect(
            expectedFactors(move(), scenario({ defenderAbility: 'filter', defenderType1: 'grass', attackerAbility: 'mold-breaker' }))
                .defAbility,
        ).toBe(1);
        expect(expectedFactors(move(), scenario({ weather: 'sunnyday', attackerAbility: 'cloud-nine' })).weather).toBe(1);
    });

    it('抗性树果仅在效果绝佳时减半', () => {
        expect(expectedFactors(move(), scenario({ defenderType1: 'grass', defenderItem: 3 })).item).toBe(0.5);
        expect(expectedFactors(move(), scenario({ defenderType1: 'water', defenderItem: 3 })).item).toBe(1);
    });

    it('攻击方道具平乘', () => {
        expect(expectedFactors(move(), scenario({ itemMod: 130 })).item).toBe(1.3);
        expect(expectedFactors(move(), scenario({ itemMod: 150 })).item).toBe(1.5);
    });

    it('道具场景按招式类别展开：不符类别的道具折叠为 100（不触发）', () => {
        // 场景轴：物理招式上 specs/围巾折 100，特殊招式上 band/围巾折 100
        const phys = move({ category: 'physical' });
        const spec = move({ category: 'special' });
        const physScen = Object.fromEntries(buildScenariosForMove(phys).map((s) => [s.id, s]));
        const specScen = Object.fromEntries(buildScenariosForMove(spec).map((s) => [s.id, s]));
        expect(physScen['item-choicespecs']!.itemMod).toBe(100);
        expect(specScen['item-choiceband']!.itemMod).toBe(100);
        expect(physScen['item-choiceband']!.itemMod).toBe(150);
        expect(specScen['item-choicespecs']!.itemMod).toBe(150);
        // 讲究围巾不增伤（mod 100）
        expect(physScen['item-choicescarf']!.itemMod).toBe(100);
        expect(specScen['item-choicescarf']!.itemMod).toBe(100);
        // 力量头带只加物理 / 智慧眼镜只加特殊
        expect(specScen['item-muscleband']!.itemMod).toBe(100);
        expect(physScen['item-wiseglasses']!.itemMod).toBe(100);
    });
});

describe('evaluateRow', () => {
    it('容差内 PASS，超出 FAIL', () => {
        expect(evaluateRow({ expectedTotal: 1.5, actualTotal: 1.505, baselineDamage: 500, variantMaxDamage: 700 }).verdict).toBe('PASS');
        const fail = evaluateRow({ expectedTotal: 1.5, actualTotal: 1.7, baselineDamage: 500, variantMaxDamage: 700 });
        expect(fail.verdict).toBe('FAIL');
        expect(fail.reason).toContain('期望 1.5000');
    });

    it('基准伤害过小或伤害触顶 SKIP', () => {
        expect(evaluateRow({ expectedTotal: 1.5, actualTotal: 1.5, baselineDamage: 19, variantMaxDamage: 30 }).verdict).toBe('SKIP');
        expect(evaluateRow({ expectedTotal: 2, actualTotal: 2, baselineDamage: 500, variantMaxDamage: 65535 }).verdict).toBe('SKIP');
    });

    it('免疫必须精确为 0', () => {
        expect(evaluateRow({ expectedTotal: 0, actualTotal: 0, baselineDamage: 500, variantMaxDamage: 0 }).verdict).toBe('PASS');
        expect(evaluateRow({ expectedTotal: 0, actualTotal: 0.01, baselineDamage: 500, variantMaxDamage: 5 }).verdict).toBe('FAIL');
    });
});

describe('checkGroupConsistency', () => {
    it('同组同场景实测倍率不一致时报告异常', () => {
        const a = row({ move: move({ id: 1, name: 'A' }), actualTotal: 1.5, expectedTotal: 1.5 });
        const b = row({ move: move({ id: 2, name: 'B' }), actualTotal: 1.7, expectedTotal: 1.5 });
        const anomalies = checkGroupConsistency([a, b]);
        expect(anomalies).toHaveLength(1);
        expect(anomalies[0]!.spread).toBeCloseTo(0.2, 5);
    });

    it('容差内与 SKIP 行不报异常', () => {
        const a = row({ move: move({ id: 1, name: 'A' }), actualTotal: 1.5, expectedTotal: 1.5 });
        const b = row({ move: move({ id: 2, name: 'B' }), actualTotal: 1.505, expectedTotal: 1.5 });
        expect(checkGroupConsistency([a, b])).toHaveLength(0);

        const skipped = row({ move: move({ id: 3, name: 'C' }), actualTotal: 2, expectedTotal: 1.5, verdict: 'SKIP' });
        expect(checkGroupConsistency([a, skipped])).toHaveLength(0);
    });
});

describe('筛选与分页', () => {
    it('按招式/场景/判定筛选并分页', () => {
        const a = row({ move: move({ id: 1, name: '喷射火焰' }), scenario: scenario({ id: 'crit', label: '会心' }) });
        const b = row({
            move: move({ id: 2, name: '十万伏特', typeId: 13, typeSlug: 'electric' }),
            scenario: scenario({ id: 'weather-sunnyday', group: 'weather', label: '晴天' }),
        });
        const fail = row({ move: move({ id: 3, name: '冲浪' }), verdict: 'FAIL' });

        expect(filterRows([a, b, fail], { query: '火焰' })).toEqual([a]);
        expect(filterRows([a, b, fail], { group: 'weather' })).toEqual([b]);
        expect(filterRows([a, b, fail], { verdict: 'FAIL' })).toEqual([fail]);
        expect(filterRows([a, b, fail], {})).toHaveLength(3);

        expect(paginateRows([a, b, fail], 1, 2)).toEqual([a, b]);
        expect(paginateRows([a, b, fail], 2, 2)).toEqual([fail]);
        expect(pageCount(3, 2)).toBe(2);
        expect(pageCount(0, 2)).toBe(1);
    });
});

describe('序列化', () => {
    it('CSV 带 BOM、表头与转义', () => {
        const csv = rowsToCsv([
            row({
                move: move({ name: '招式,带逗号"引号"\n换行' }),
                scenario: scenario({ id: 'crit', label: '会心' }),
            }),
        ]);
        expect(csv.charCodeAt(0)).toBe(0xfeff);
        const header = csv.slice(1).split('\r\n')[0]!;
        expect(header).toBe(CSV_HEADERS.join(','));
        expect(csv).toContain('"招式,带逗号""引号""');
        expect(csv).toContain('\n换行"');
    });

    it('JSON 含 meta 与结果行', () => {
        const json = rowsToJson([row()], {
            generatedAt: '2026-12-02T00:00:00.000Z',
            tolerance: 0.02,
            notCovered: ['x'],
        });
        const parsed = JSON.parse(json);
        expect(parsed.meta.rowCount).toBe(1);
        expect(parsed.meta.notCovered).toEqual(['x']);
        expect(parsed.rows).toHaveLength(1);
        expect(parsed.rows[0].verdict).toBe('PASS');
    });
});
