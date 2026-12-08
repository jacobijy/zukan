/**
 * 开发者工具「伤害矩阵」的纯逻辑层。
 *
 * 职责边界：
 * - 本文件不 import WASM / calc-engine / uni API，可在 vitest 的 node 环境直接单测；
 * - 招式筛选、场景展开、期望倍率、判定、分组一致性、CSV/JSON 序列化都放这里；
 * - 真正调用计算引擎的批量执行放在 `damageMatrixRunner.ts`。
 *
 * 期望倍率是**独立于 Rust 的规则参考实现**（测试 oracle）：属性克制读
 * `core/data/typechart.ts`，其余因子按游戏规则写成显式常量/表。它与引擎不一致时
 * 由行判定报出来；若两边对规则理解相同地错，工具发现不了 —— 这一点由人工对表兜底。
 */

import { TypeChart } from '@/core/data/typechart';
import { damageEngineCategory } from '@/constants/moveCategory';
import { typeStrs } from '@/constants/pokemonTypes';
import { ITEM_OPTIONS, getItemMod } from '@/pages/calc/calc-options';
import type { MoveListRow } from '@/services/pokemon/archive';

// ─── 常量 ─────────────────────────────────────────────

/** 与 calc-engine.ts::MOVE_FLAG / calculator.rs::MOVE_FLAG_* 对齐 */
export const MOVE_FLAG = {
    CONTACT: 1 << 0,
    PUNCH: 1 << 1,
    BITE: 1 << 2,
    SOUND: 1 << 3,
    PULSE: 1 << 4,
    POWDER: 1 << 5,
    BULLET: 1 << 6,
    HEAL: 1 << 7,
} as const;

/** 参与矩阵的 18 个标准属性（不含 stellar / unknown / shadow） */
export const DEFENDER_TYPES: readonly string[] = [
    'normal',
    'fighting',
    'flying',
    'poison',
    'ground',
    'rock',
    'bug',
    'ghost',
    'steel',
    'fire',
    'water',
    'grass',
    'electric',
    'psychic',
    'ice',
    'dragon',
    'dark',
    'fairy',
];

/** 类型矩阵伪招式固定威力 */
export const TYPE_MATRIX_POWER = 80;

/** 固定内部测量基准（不展示给用户，只用于取倍率比值） */
export const MEASURE_PROFILE = {
    level: 100,
    attack: 1000,
    specialAttack: 1000,
    defense: 100,
    specialDefense: 100,
} as const;

/** 基准伤害低于该值时，整数取整噪声会淹没倍率差异 → SKIP */
export const MIN_BASE_DAMAGE = 20;

/** Rust 侧伤害上限（`damage.min(65535)`） */
export const DAMAGE_CAP = 65535;

/** 相对容差：公式链有多处整数截断，用 2% + 1/基准伤害 兜底 */
export const REL_TOLERANCE = 0.02;

/** 分组一致性容差：同组招式因威力不同会有轻微取整差异 */
export const GROUP_TOLERANCE = 0.015;

export const NOT_COVERED: readonly string[] = [
    '变化威力招的真实威力（数据表给了名义威力时按名义值计算，如踢倒/草结/电球/陀螺球）',
    '固定伤害招（地球上投、黑夜魔影等，power 为 0）',
    '多段招的段数（只算单段伤害）',
    '防御方加防道具（进化奇石、突击背心：作用在防御能力值上）',
    '能力等级变化（依赖攻防数值）',
    '沙暴/雪景的防御加成（引擎未建模）',
    '特性的 HP 阈值条件（引擎简化为常驻生效）',
];

// ─── 类型定义 ──────────────────────────────────────────

export interface MatrixMove {
    /** pokeapi 招式 id；类型矩阵伪招式为对应的负属性 id */
    id: number;
    name: string;
    typeId: number;
    typeSlug: string;
    category: 'physical' | 'special';
    power: number;
    flags: number;
    /** 类型矩阵合成的伪招式（不是真实招式） */
    synthetic?: boolean;
}

export type ScenarioGroup =
    | 'baseline'
    | 'stab'
    | 'type'
    | 'weather'
    | 'terrain'
    | 'crit'
    | 'burn'
    | 'atk-ability'
    | 'def-ability'
    | 'item'
    | 'combo';

export interface Scenario {
    /** 稳定 id，同一招式下唯一 */
    id: string;
    group: ScenarioGroup;
    label: string;
    weather?: string;
    terrain?: string;
    critical?: boolean;
    isBurned?: boolean;
    attackerAbility?: string;
    defenderAbility?: string;
    /** 攻击方道具倍率（100 = 1x） */
    itemMod?: number;
    /** 防御方道具 id：0 无 / 3 抗性树果 */
    defenderItem?: number;
    attackerType1?: string;
    attackerType2?: string;
    defenderType1?: string;
    defenderType2?: string;
}

export interface FactorBreakdown {
    stab: number;
    typeEff: number;
    weather: number;
    terrain: number;
    crit: number;
    burn: number;
    atkAbility: number;
    defAbility: number;
    item: number;
}

export type Verdict = 'PASS' | 'FAIL' | 'SKIP';

export interface MatrixRow {
    move: MatrixMove;
    scenario: Scenario;
    factors: FactorBreakdown;
    expectedTotal: number;
    actualTotal: number;
    delta: number;
    basePower: number;
    relativeDamage: number;
    /** 固定基准下的平均基础伤害，仅用于判定与排查，不进导出主列 */
    baselineDamage: number;
    verdict: Verdict;
    reason?: string;
}

// ─── 招式筛选 ──────────────────────────────────────────

/**
 * 全量伤害招：物理/特殊且威力 > 0，按 id 去重。
 * `nameOf` 由调用方注入（i18n 名称表异步到达），纯函数保持可测。
 */
export function buildMatrixMoves(
    rows: readonly MoveListRow[],
    flagsById: ReadonlyMap<number, number>,
    nameOf: (id: number) => string | null,
): MatrixMove[] {
    const seen = new Set<number>();
    const out: MatrixMove[] = [];
    for (const row of rows) {
        if (seen.has(row.id)) continue;
        const category = damageEngineCategory(row.damageClassId);
        if (!category || !(row.power > 0)) continue;
        seen.add(row.id);
        out.push({
            id: row.id,
            name: nameOf(row.id) ?? `move-${row.id}`,
            typeId: row.typeId,
            typeSlug: typeStrs[row.typeId] ?? 'normal',
            category,
            power: row.power,
            flags: flagsById.get(row.id) ?? 0,
        });
    }
    return out;
}

/** 18 个属性各合成一条固定威力伪招式，用于 18×18 类型矩阵对拍 */
export function buildTypeMatrixMoves(): MatrixMove[] {
    return DEFENDER_TYPES.map((slug, i) => {
        const typeId = Number(Object.entries(typeStrs).find(([, s]) => s === slug)?.[0] ?? 0);
        return {
            id: -(typeId || i + 1),
            name: `属性矩阵:${slug}`,
            typeId,
            typeSlug: slug,
            category: 'special' as const,
            power: TYPE_MATRIX_POWER,
            flags: 0,
            synthetic: true,
        };
    });
}

/** 分组键：同属性、同分类、同 flags 的招式在相同场景下倍率应一致 */
export function moveGroupKey(move: MatrixMove): string {
    return `${move.typeId}|${move.category}|${move.flags}`;
}

// ─── 场景展开 ──────────────────────────────────────────

const WEATHER_AXIS: readonly { slug: string; label: string }[] = [
    { slug: 'sunnyday', label: '晴天' },
    { slug: 'raindance', label: '雨天' },
    { slug: 'sandstorm', label: '沙暴' },
    { slug: 'hail', label: '冰雹' },
    { slug: 'snowscape', label: '雪景' },
];

const TERRAIN_AXIS: readonly { slug: string; label: string }[] = [
    { slug: 'electric', label: '电气场地' },
    { slug: 'grassy', label: '草地场地' },
    { slug: 'misty', label: '薄雾场地' },
    { slug: 'psychic', label: '精神场地' },
];

/** 计算器已实现且规则确定的攻击方特性（pokeapi slug） */
export const ATTACKER_ABILITIES: readonly { slug: string; label: string }[] = [
    { slug: 'huge-power', label: '大力士' },
    { slug: 'pure-power', label: '瑜伽之力' },
    { slug: 'hustle', label: '活力' },
    { slug: 'guts', label: '毅力' },
    { slug: 'overgrow', label: '茂盛' },
    { slug: 'blaze', label: '猛火' },
    { slug: 'torrent', label: '激流' },
    { slug: 'swarm', label: '虫警' },
    { slug: 'iron-fist', label: '铁拳' },
    { slug: 'strong-jaw', label: '强壮之颚' },
    { slug: 'mega-launcher', label: '波动' },
    { slug: 'tough-claws', label: '硬爪' },
    { slug: 'dragons-maw', label: '龙颚' },
    { slug: 'analytic', label: '分析' },
    { slug: 'defeatist', label: '软弱' },
    { slug: 'slow-start', label: '慢启动' },
    { slug: 'technician', label: '技术高手' },
    { slug: 'refrigerate', label: '冰冻皮肤' },
    { slug: 'pixilate', label: '妖精皮肤' },
    { slug: 'aerilate', label: '飞行皮肤' },
    { slug: 'galvanize', label: '电气皮肤' },
];

/** 计算器已实现且规则确定的防御方特性 */
export const DEFENDER_ABILITIES: readonly { slug: string; label: string }[] = [
    { slug: 'thick-fat', label: '厚脂肪' },
    { slug: 'filter', label: '过滤' },
    { slug: 'solid-rock', label: '坚石' },
    { slug: 'prism-armor', label: '棱镜装甲' },
    { slug: 'multiscale', label: '多重鳞片' },
    { slug: 'shadow-shield', label: '暗影护盾' },
    { slug: 'fur-coat', label: '毛皮大衣' },
    { slug: 'ice-scales', label: '冰鳞粉' },
    { slug: 'fluffy', label: '毛茸茸' },
    { slug: 'heatproof', label: '耐火' },
];

/** 攻击方道具轴（不含 none；resist berry 走防御方道具单独一项） */
const ITEM_AXIS = ITEM_OPTIONS.filter((i) => i.id !== 'none');

/**
 * 为某个招式展开单因子场景。
 * `typeMatrixOnly` 时只保留基线与守方属性轴（伪招式专用，生成干净的 18×18）。
 */
export function buildScenariosForMove(move: MatrixMove, typeMatrixOnly = false): Scenario[] {
    const scenarios: Scenario[] = [{ id: 'baseline', group: 'baseline', label: '基线' }];

    // 守方属性轴：基线攻方无属性，排除 STAB 干扰
    for (const def of DEFENDER_TYPES) {
        scenarios.push({
            id: `def-type-${def}`,
            group: 'type',
            label: `守方属性:${def}`,
            defenderType1: def,
        });
    }

    if (typeMatrixOnly) return scenarios;

    scenarios.push({
        id: 'stab',
        group: 'stab',
        label: 'STAB',
        attackerType1: move.typeSlug,
    });

    for (const w of WEATHER_AXIS) {
        scenarios.push({ id: `weather-${w.slug}`, group: 'weather', label: w.label, weather: w.slug });
    }

    for (const t of TERRAIN_AXIS) {
        scenarios.push({ id: `terrain-${t.slug}`, group: 'terrain', label: t.label, terrain: t.slug });
    }

    scenarios.push({ id: 'crit', group: 'crit', label: '会心', critical: true });
    scenarios.push({ id: 'burn', group: 'burn', label: '烧伤', isBurned: true });

    for (const a of ATTACKER_ABILITIES) {
        scenarios.push({
            id: `atk-ability-${a.slug}`,
            group: 'atk-ability',
            label: a.label,
            attackerAbility: a.slug,
        });
    }

    for (const a of DEFENDER_ABILITIES) {
        scenarios.push({
            id: `def-ability-${a.slug}`,
            group: 'def-ability',
            label: a.label,
            defenderAbility: a.slug,
        });
    }

    for (const item of ITEM_AXIS) {
        scenarios.push({
            id: `item-${item.id}`,
            group: 'item',
            label: item.label,
            // 类别道具与招式不符时 getItemMod 按 100 展开成「不触发」场景
            itemMod: getItemMod(item.id, move.category),
        });
    }

    // 组合场景：只在对应规则确实会触发时加入，保证覆盖面
    scenarios.push({
        id: 'combo-stab-adaptability',
        group: 'combo',
        label: 'STAB + 适应力',
        attackerType1: move.typeSlug,
        attackerAbility: 'adaptability',
    });
    scenarios.push({
        id: 'combo-burn-guts',
        group: 'combo',
        label: '烧伤 + 毅力',
        isBurned: true,
        attackerAbility: 'guts',
    });

    const superDef = findSuperEffectiveDefender(move.typeSlug);
    if (superDef) {
        scenarios.push({
            id: 'combo-filter-se',
            group: 'combo',
            label: `效果绝佳 + 过滤 (${superDef})`,
            defenderType1: superDef,
            defenderAbility: 'filter',
        });
        scenarios.push({
            id: 'combo-resistberry-se',
            group: 'combo',
            label: `效果绝佳 + 抗性树果 (${superDef})`,
            defenderType1: superDef,
            defenderItem: 3,
        });
    }

    return scenarios;
}

// ─── 期望倍率规则 ──────────────────────────────────────

/** defender slug → attacker slug → 0(1x)/1(2x)/2(0.5x)/3(0x) */
const TYPE_CHART_IDS: Readonly<Record<string, Readonly<Record<string, number>>>> = (() => {
    const out: Record<string, Record<string, number>> = {};
    for (const [defName, entry] of Object.entries(TypeChart)) {
        const def = defName.toLowerCase();
        const row: Record<string, number> = {};
        for (const [atkName, val] of Object.entries(entry.damageTaken ?? {})) {
            row[atkName.toLowerCase()] = Number(val);
        }
        out[def] = row;
    }
    return out;
})();

/** 属性克制倍率；支持单/双属性守方 */
export function typeEffectiveness(moveType: string, defenderType1?: string, defenderType2?: string): number {
    let mult = 1;
    for (const def of [defenderType1, defenderType2]) {
        if (!def) continue;
        const val = TYPE_CHART_IDS[def]?.[moveType] ?? 0;
        if (val === 3) return 0;
        if (val === 1) mult *= 2;
        else if (val === 2) mult *= 0.5;
    }
    return mult;
}

/** 找出对指定攻击属性效果绝佳（≥2x）的守方属性；没有则返回 undefined */
export function findSuperEffectiveDefender(moveType: string): string | undefined {
    return DEFENDER_TYPES.find((def) => typeEffectiveness(moveType, def) >= 2);
}

function normalizeAbility(slug: string | undefined): string {
    return (slug ?? '').toLowerCase().replace(/[\s-]/g, '');
}

function stabFactor(
    move: MatrixMove,
    atkType1: string | undefined,
    atkType2: string | undefined,
    ability: string,
): number {
    const matches = atkType1 === move.typeSlug || atkType2 === move.typeSlug;
    if (!matches) return 1;
    return ability === 'adaptability' ? 2 : 1.5;
}

function weatherFactor(weather: string | undefined, moveType: string): number {
    switch (weather) {
        case 'sunnyday':
        case 'desolateland':
            if (moveType === 'fire') return 1.5;
            if (moveType === 'water') return 0.5;
            return 1;
        case 'raindance':
        case 'primordialsea':
            if (moveType === 'water') return 1.5;
            if (moveType === 'fire') return 0.5;
            return 1;
        default:
            return 1;
    }
}

function terrainFactor(terrain: string | undefined, moveType: string): number {
    switch (terrain) {
        case 'electric':
            return moveType === 'electric' ? 1.33 : 1;
        case 'grassy':
            if (moveType === 'grass') return 1.33;
            if (moveType === 'ground') return 0.5;
            return 1;
        case 'misty':
            return moveType === 'dragon' ? 0.5 : 1;
        case 'psychic':
            return moveType === 'psychic' ? 1.33 : 1;
        default:
            return 1;
    }
}

/** 攻击方特性倍率（与 calculator.rs::lookup_attacker_ability 的已实现规则对齐） */
export function attackerAbilityFactor(move: MatrixMove, ability: string): number {
    switch (ability) {
        case 'hugepower':
        case 'purepower':
            return 2;
        case 'hustle':
        case 'guts':
            return 1.5;
        case 'overgrow':
            return move.typeSlug === 'grass' ? 1.5 : 1;
        case 'blaze':
            return move.typeSlug === 'fire' ? 1.5 : 1;
        case 'torrent':
            return move.typeSlug === 'water' ? 1.5 : 1;
        case 'swarm':
            return move.typeSlug === 'bug' ? 1.5 : 1;
        case 'ironfist':
            return (move.flags & MOVE_FLAG.PUNCH) !== 0 ? 1.2 : 1;
        case 'strongjaw':
            return (move.flags & MOVE_FLAG.BITE) !== 0 ? 1.5 : 1;
        case 'megalauncher':
            return (move.flags & MOVE_FLAG.PULSE) !== 0 ? 1.5 : 1;
        case 'toughclaws':
            return (move.flags & MOVE_FLAG.CONTACT) !== 0 ? 1.3 : 1;
        case 'dragonsmaw':
            return move.typeSlug === 'dragon' ? 1.5 : 1;
        case 'analytic':
            return 1.3;
        case 'defeatist':
        case 'slowstart':
            return 0.5;
        case 'technician':
            return move.power <= 60 ? 1.5 : 1;
        case 'refrigerate':
            return move.typeSlug === 'ice' ? 1.2 : 1;
        case 'pixilate':
            return move.typeSlug === 'fairy' ? 1.2 : 1;
        case 'aerilate':
            return move.typeSlug === 'flying' ? 1.2 : 1;
        case 'galvanize':
            return move.typeSlug === 'electric' ? 1.2 : 1;
        default:
            return 1;
    }
}

/** 防御方特性倍率（与 calculator.rs::calc_defender_ability_mod 对齐） */
export function defenderAbilityFactor(move: MatrixMove, ability: string, isSuperEffective: boolean): number {
    switch (ability) {
        case 'thickfat':
            return move.typeSlug === 'fire' || move.typeSlug === 'ice' ? 0.5 : 1;
        case 'filter':
        case 'solidrock':
        case 'prismarmor':
            return isSuperEffective ? 0.75 : 1;
        case 'multiscale':
        case 'shadowshield':
            return 0.5;
        case 'furcoat':
            return move.category === 'physical' ? 0.5 : 1;
        case 'icescales':
            return move.category === 'special' ? 0.5 : 1;
        case 'fluffy':
            if (move.typeSlug === 'fire') return 2;
            if (move.category === 'physical' && (move.flags & MOVE_FLAG.CONTACT) !== 0) return 0.5;
            return 1;
        case 'heatproof':
            return move.typeSlug === 'fire' ? 0.5 : 1;
        default:
            return 1;
    }
}

/**
 * 计算某招式在某场景下的期望因子。
 * 消化了引擎里的压制关系：破格类无视守方特性、化学变化气体压制双方特性、
 * 无关天气/气闸压制天气、毅力覆盖烧伤。
 */
export function expectedFactors(move: MatrixMove, scenario: Scenario): FactorBreakdown {
    const rawAtk = normalizeAbility(scenario.attackerAbility);
    const rawDef = normalizeAbility(scenario.defenderAbility);

    const ngas = rawAtk === 'neutralizinggas' || rawDef === 'neutralizinggas';
    const atk = ngas ? '' : rawAtk;
    const def = ngas ? '' : rawDef;
    const ignoreDefAbility = atk === 'moldbreaker' || atk === 'turboblaze' || atk === 'teravolt';
    const ignoreWeather = (atk === 'cloudnine' || atk === 'airlock') && !ngas;

    const typeEff = typeEffectiveness(move.typeSlug, scenario.defenderType1, scenario.defenderType2);
    const isSuperEffective = typeEff >= 2;

    const stab = stabFactor(move, scenario.attackerType1, scenario.attackerType2, atk);
    const weather = ignoreWeather ? 1 : weatherFactor(scenario.weather, move.typeSlug);
    const terrain = terrainFactor(scenario.terrain, move.typeSlug);
    const crit = scenario.critical ? 1.5 : 1;

    // 毅力覆盖烧伤；化学变化气体压制毅力后烧伤重新生效
    const hasGuts = atk === 'guts';
    const burn = scenario.isBurned && move.category === 'physical' && !hasGuts ? 0.5 : 1;

    const atkAbility = attackerAbilityFactor(move, atk);
    const defAbility = ignoreDefAbility || ngas ? 1 : defenderAbilityFactor(move, def, isSuperEffective);

    let item = (scenario.itemMod ?? 100) / 100;
    if (scenario.defenderItem === 3 && isSuperEffective) item *= 0.5;

    return { stab, typeEff, weather, terrain, crit, burn, atkAbility, defAbility, item };
}

export function factorTotal(f: FactorBreakdown): number {
    return f.stab * f.typeEff * f.weather * f.terrain * f.crit * f.burn * f.atkAbility * f.defAbility * f.item;
}

// ─── 行判定 ────────────────────────────────────────────

export interface EvaluationInput {
    expectedTotal: number;
    actualTotal: number;
    baselineDamage: number;
    variantMaxDamage: number;
}

export interface Evaluation {
    verdict: Verdict;
    delta: number;
    reason?: string;
}

/**
 * 行判定。顺序：
 * 1. 基准伤害过小 / 伤害触顶 → SKIP；
 * 2. 期望为 0（免疫）→ 实测必须精确为 0；
 * 3. 其余按相对容差比较。
 */
export function evaluateRow(input: EvaluationInput): Evaluation {
    const { expectedTotal, actualTotal, baselineDamage, variantMaxDamage } = input;
    const delta = actualTotal - expectedTotal;

    if (!Number.isFinite(actualTotal) || baselineDamage <= 0) {
        return { verdict: 'SKIP', delta, reason: '基准伤害不可用' };
    }
    if (baselineDamage < MIN_BASE_DAMAGE) {
        return { verdict: 'SKIP', delta, reason: `基准伤害 ${baselineDamage.toFixed(1)} < ${MIN_BASE_DAMAGE}` };
    }
    if (variantMaxDamage >= DAMAGE_CAP) {
        return { verdict: 'SKIP', delta, reason: '伤害触顶 65535' };
    }

    if (expectedTotal === 0) {
        return actualTotal === 0
            ? { verdict: 'PASS', delta: 0 }
            : { verdict: 'FAIL', delta, reason: `免疫应为 0，实测 ${actualTotal.toFixed(4)}` };
    }

    const tolerance = Math.max(REL_TOLERANCE * Math.abs(expectedTotal), 1 / baselineDamage);
    if (Math.abs(delta) <= tolerance) return { verdict: 'PASS', delta };

    return {
        verdict: 'FAIL',
        delta,
        reason: `期望 ${expectedTotal.toFixed(4)}，实测 ${actualTotal.toFixed(4)}，差 ${delta.toFixed(4)} > ${tolerance.toFixed(4)}`,
    };
}

// ─── 筛选与分页 ────────────────────────────────────────

export interface MatrixFilter {
    /** 招式 id / 名称 / 属性 / 场景名，大小写不敏感 */
    query?: string;
    group?: ScenarioGroup | '';
    verdict?: Verdict | '';
}

export function filterRows(rows: readonly MatrixRow[], filter: MatrixFilter): MatrixRow[] {
    const q = filter.query?.trim().toLowerCase();
    return rows.filter((row) => {
        if (filter.group && row.scenario.group !== filter.group) return false;
        if (filter.verdict && row.verdict !== filter.verdict) return false;
        if (q) {
            const hay = `${row.move.id} ${row.move.name} ${row.move.typeSlug} ${row.scenario.label}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
}

export function paginateRows(rows: readonly MatrixRow[], page: number, size: number): MatrixRow[] {
    const start = Math.max(0, (page - 1) * size);
    return rows.slice(start, start + size);
}

export function pageCount(total: number, size: number): number {
    return Math.max(1, Math.ceil(total / size));
}

// ─── 分组一致性 ────────────────────────────────────────

export interface GroupAnomaly {
    key: string;
    scenarioId: string;
    scenarioLabel: string;
    values: number[];
    spread: number;
}

/**
 * 同组（属性/分类/flags + 场景 + 期望倍率）的实测倍率应一致。
 * 把期望倍率并入键，避免「技术高手」这类依赖威力的规则产生假阳性。
 */
export function checkGroupConsistency(rows: readonly MatrixRow[]): GroupAnomaly[] {
    const groups = new Map<string, { ids: Set<string>; values: number[]; label: string }>();
    for (const row of rows) {
        if (row.verdict === 'SKIP') continue;
        const key = `${moveGroupKey(row.move)}|${row.scenario.id}|${row.expectedTotal.toFixed(3)}`;
        let entry = groups.get(key);
        if (!entry) {
            entry = { ids: new Set(), values: [], label: row.scenario.label };
            groups.set(key, entry);
        }
        if (!entry.ids.has(row.move.name)) {
            entry.ids.add(row.move.name);
            entry.values.push(row.actualTotal);
        }
    }

    const anomalies: GroupAnomaly[] = [];
    for (const [key, entry] of groups) {
        if (entry.values.length < 2) continue;
        const min = Math.min(...entry.values);
        const max = Math.max(...entry.values);
        const spread = max - min;
        const tolerance = Math.max(GROUP_TOLERANCE * max, GROUP_TOLERANCE);
        if (spread > tolerance) {
            const parts = key.split('|');
            anomalies.push({
                key,
                scenarioId: parts[3] ?? '',
                scenarioLabel: entry.label,
                values: entry.values,
                spread,
            });
        }
    }
    return anomalies;
}

// ─── 序列化 ────────────────────────────────────────────

export const CSV_HEADERS = [
    'moveId',
    'moveName',
    'type',
    'category',
    'power',
    'flags',
    'scenarioId',
    'scenarioGroup',
    'scenarioLabel',
    'weather',
    'terrain',
    'critical',
    'burned',
    'attackerAbility',
    'defenderAbility',
    'itemMod',
    'defenderItem',
    'attackerType1',
    'attackerType2',
    'defenderType1',
    'defenderType2',
    'stab',
    'typeEff',
    'weatherFactor',
    'terrainFactor',
    'critFactor',
    'burnFactor',
    'atkAbilityFactor',
    'defAbilityFactor',
    'itemFactor',
    'expectedTotal',
    'actualTotal',
    'delta',
    'basePower',
    'relativeDamage',
    'verdict',
    'reason',
] as const;

function csvCell(value: unknown): string {
    const s = value === undefined || value === null ? '' : String(value);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function rowToCsvCells(row: MatrixRow): string[] {
    const m = row.move;
    const s = row.scenario;
    const f = row.factors;
    return [
        m.id,
        m.name,
        m.typeSlug,
        m.category,
        m.power,
        m.flags,
        s.id,
        s.group,
        s.label,
        s.weather ?? '',
        s.terrain ?? '',
        s.critical ? '1' : '',
        s.isBurned ? '1' : '',
        s.attackerAbility ?? '',
        s.defenderAbility ?? '',
        s.itemMod ?? 100,
        s.defenderItem ?? 0,
        s.attackerType1 ?? '',
        s.attackerType2 ?? '',
        s.defenderType1 ?? '',
        s.defenderType2 ?? '',
        f.stab,
        f.typeEff,
        f.weather,
        f.terrain,
        f.crit,
        f.burn,
        f.atkAbility,
        f.defAbility,
        f.item,
        row.expectedTotal,
        row.actualTotal,
        row.delta,
        row.basePower,
        row.relativeDamage,
        row.verdict,
        row.reason ?? '',
    ].map(csvCell) as string[];
}

/** CSV 文本（含 UTF-8 BOM，Excel 打开中文不乱码） */
export function rowsToCsv(rows: readonly MatrixRow[]): string {
    const lines = [CSV_HEADERS.join(',')];
    for (const row of rows) lines.push(rowToCsvCells(row).join(','));
    return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export interface MatrixExportMeta {
    generatedAt: string;
    tolerance: number;
    notCovered: readonly string[];
    rowCount: number;
}

export function rowsToJson(rows: readonly MatrixRow[], meta: Omit<MatrixExportMeta, 'rowCount'>): string {
    return JSON.stringify(
        {
            meta: { ...meta, rowCount: rows.length },
            rows: rows.map((row) => ({
                move: row.move,
                scenario: row.scenario,
                factors: row.factors,
                expectedTotal: row.expectedTotal,
                actualTotal: row.actualTotal,
                delta: row.delta,
                basePower: row.basePower,
                relativeDamage: row.relativeDamage,
                verdict: row.verdict,
                reason: row.reason,
            })),
        },
        null,
        2,
    );
}
