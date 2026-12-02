/**
 * 自建队伍：前端拥有的 payload 模型、约束常量与纯函数。
 *
 * payload 对后端不透明（见 `docs/data/teams.md`）：后端只原样存取 JSON object，
 * 成员 / 招式等结构由前端自定义。本模块定义这些结构并做边界归一（normalize），
 * 让“老版本 / 异常输入 / 更新版本客户端写入的数据”都能安全落地。
 *
 * 零平台依赖（不 import Vue / uni），可直接在 node 测试环境运行。
 * 性格 / 养成常量复用《能力值计算器》里经核对的单一数据源：
 * - champions 性格用 CHAMPION_ALIGNMENTS（21 种），standard 用 NATURES（25 种）；
 * - IV/EV 上下限与 clamp 用 statcalc-engine 的常量 / 纯函数。
 */
import { CHAMPION_ALIGNMENTS, NATURES } from '@/pages/statcalc/statcalc-options';
import { MAX_EV_TOTAL, MAX_IV, clampEv, clampIv } from '@/pages/statcalc/statcalc-engine';

// ── 约束常量（与 docs/data/teams.md 服务端契约一致） ──────────────
export const LIMITS = {
    nameMin: 1,
    nameMax: 50,
    payloadMaxBytes: 32768, // 32 KiB
    maxTeams: 100,
    maxMembers: 6,
    maxMoves: 4,
    spMin: 0,
    spMax: 32,
} as const;

// ── 类型 ───────────────────────────────────────────────
export type TeamFormat = 'singles' | 'doubles';
/** 队伍规则版本：standard 记 IV/EV，champions 记 SP。 */
export type TeamRuleset = 'standard' | 'champions';
/** 旧队伍没有 ruleset 字段，一律按 Champions 落地。 */
export const DEFAULT_RULESET: TeamRuleset = 'champions';

/** 六维数值（SP / IV / EV 同形） */
export interface TeamStats {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
}

/** Champions SP 加点（每项 0..32；保留改名前的类型名，供现有引用）。 */
export type TeamSpread = TeamStats;

/** 队伍成员；id 一律存稳定标识，展示名在渲染层解析 */
export interface TeamMember {
    /** PokeAPI species / 全国图鉴 species id（必填） */
    species_id: number;
    /** 具体形态 form id；缺省 = 默认形态 */
    form_id?: number;
    ability_id?: number;
    item_id?: number;
    /** 性格 slug（跨语言稳定）：champions 为 Stat Alignment，standard 为 25 种性格 */
    nature: string;
    /** PokeAPI move id，去重保序，≤4 */
    moves: number[];
    /** champions：SP 加点（0..32） */
    spread?: TeamSpread;
    /** standard：个体值（0..31） */
    ivs?: TeamStats;
    /** standard：努力值（单项 0..252、总和 ≤510、按 4 对齐） */
    evs?: TeamStats;
}

export interface TeamPayload {
    format: TeamFormat;
    ruleset: TeamRuleset;
    members: TeamMember[];
}

// ── 性格 ───────────────────────────────────────────────
/** 默认性格：Serious（Champions 唯一中性） */
export const DEFAULT_NATURE = 'serious';
const CHAMPION_NATURE_SLUGS = new Set(CHAMPION_ALIGNMENTS.map((a) => a.slug));
const STANDARD_NATURE_SLUGS = new Set(NATURES.map((n) => n.slug));

function isValidNature(slug: unknown, ruleset: TeamRuleset): slug is string {
    if (typeof slug !== 'string') return false;
    return (ruleset === 'champions' ? CHAMPION_NATURE_SLUGS : STANDARD_NATURE_SLUGS).has(slug);
}

// ── 空结构构造 ─────────────────────────────────────────
const STAT_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;

export function emptySpread(): TeamSpread {
    return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
}

export function fullIvs(): TeamStats {
    return { hp: MAX_IV, atk: MAX_IV, def: MAX_IV, spa: MAX_IV, spd: MAX_IV, spe: MAX_IV };
}

export function emptyMember(speciesId: number, formId?: number, ruleset: TeamRuleset = DEFAULT_RULESET): TeamMember {
    const member: TeamMember = {
        species_id: speciesId,
        nature: DEFAULT_NATURE,
        moves: [],
    };
    if (ruleset === 'standard') {
        member.ivs = fullIvs();
        member.evs = emptySpread();
    } else {
        member.spread = emptySpread();
    }
    if (formId) member.form_id = formId;
    return member;
}

export function emptyPayload(format: TeamFormat = 'singles', ruleset: TeamRuleset = DEFAULT_RULESET): TeamPayload {
    return { format, ruleset, members: [] };
}

// ── 纯函数：归一化 ──────────────────────────────────────
function isPosInt(n: unknown): n is number {
    return typeof n === 'number' && Number.isInteger(n) && n > 0;
}

/** 单项 SP：整数且在 0..32 内保留，其余（非整数 / 越界 / 缺失）收进边界。 */
export function clampSp(n: unknown): number {
    if (typeof n !== 'number' || !Number.isInteger(n)) return 0;
    return Math.max(LIMITS.spMin, Math.min(LIMITS.spMax, n));
}

/** 归一化 SP：六维逐个 clamp。SP 维度固定，不透传额外字段。 */
export function normalizeSpread(input: unknown): TeamSpread {
    const o = (input ?? {}) as Record<string, unknown>;
    return {
        hp: clampSp(o.hp),
        atk: clampSp(o.atk),
        def: clampSp(o.def),
        spa: clampSp(o.spa),
        spd: clampSp(o.spd),
        spe: clampSp(o.spe),
    };
}

/** 归一化 IV：六维 clamp 0..31；非整数 / 缺失 → 0。 */
export function normalizeIvs(input: unknown): TeamStats {
    const o = (input ?? {}) as Record<string, unknown>;
    const out = {} as Record<(typeof STAT_KEYS)[number], number>;
    for (const key of STAT_KEYS) {
        const v = o[key];
        out[key] = typeof v === 'number' && Number.isInteger(v) ? clampIv(v) : 0;
    }
    return out as TeamStats;
}

/** 归一化 EV：逐项 clamp 0..252 → 按 4 对齐 → 总和压回 ≤510。 */
export function normalizeEvs(input: unknown): TeamStats {
    const o = (input ?? {}) as Record<string, unknown>;
    const stats = {} as Record<(typeof STAT_KEYS)[number], number>;
    let total = 0;
    for (const key of STAT_KEYS) {
        const v = o[key];
        const clamped = typeof v === 'number' && Number.isInteger(v) ? clampEv(v) : 0;
        const aligned = clamped - (clamped % 4);
        stats[key] = aligned;
        total += aligned;
    }
    let overflow = total - MAX_EV_TOTAL;
    for (let i = STAT_KEYS.length - 1; i >= 0 && overflow > 0; i--) {
        const key = STAT_KEYS[i];
        const take = Math.min(stats[key], Math.ceil(overflow / 4) * 4);
        stats[key] -= take;
        overflow -= take;
    }
    return stats as TeamStats;
}

/**
 * 归一化单个成员。
 * species_id 非正整数 → 返回 null（上层过滤）；form/ability/item 非正则剔除；
 * moves 滤正整数 → 按 id 去重保序 → slice(0,4)；nature 按规则校验，非法 → serious。
 * 养成字段按 ruleset 归一：champions 只有 spread，standard 只有 ivs/evs。
 * 未知字段保留（前向兼容更新版本客户端），已知字段以归一值覆盖。
 */
const MEMBER_KNOWN_KEYS = new Set([
    'species_id',
    'form_id',
    'ability_id',
    'item_id',
    'nature',
    'moves',
    'spread',
    'ivs',
    'evs',
]);

export function normalizeMember(input: unknown, ruleset: TeamRuleset = DEFAULT_RULESET): TeamMember | null {
    if (typeof input !== 'object' || input === null) return null;
    const o = input as Record<string, unknown>;
    if (!isPosInt(o.species_id)) return null;

    // form_id 仅正整数且 ≠ species_id 时保留（默认形态不写 form_id）
    const formId = isPosInt(o.form_id) && o.form_id !== o.species_id ? o.form_id : undefined;
    const rawMoves = Array.isArray(o.moves) ? o.moves : [];
    const moves = [...new Set(rawMoves.filter(isPosInt))].slice(0, LIMITS.maxMoves) as number[];
    const nature = isValidNature(o.nature, ruleset) ? o.nature : DEFAULT_NATURE;

    const known: Record<string, unknown> = {
        species_id: o.species_id,
        nature,
        moves,
    };
    if (ruleset === 'champions') {
        known.spread = normalizeSpread(o.spread);
    } else {
        known.ivs = normalizeIvs(o.ivs);
        known.evs = normalizeEvs(o.evs);
    }
    if (formId !== undefined) known.form_id = formId;
    if (isPosInt(o.ability_id)) known.ability_id = o.ability_id;
    if (isPosInt(o.item_id)) known.item_id = o.item_id;

    // 只透传“未知字段”；已知键即使非法也不随 ...o 残留（统一由 known 决定去留）
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(o)) {
        if (!MEMBER_KNOWN_KEYS.has(key)) rest[key] = value;
    }
    return { ...rest, ...known } as unknown as TeamMember;
}

/**
 * 归一化整个 payload。非对象 → 空 payload；format 非法 → singles；
 * ruleset 仅 'standard' 保留，其余 / 缺失 → champions（旧队伍兼容）；
 * members 按 ruleset 逐个 normalize 后滤掉 null 并 slice(0,6)；未知顶层字段保留。
 */
export function normalizePayload(input: unknown): TeamPayload {
    if (typeof input !== 'object' || input === null) return emptyPayload();
    const o = input as Record<string, unknown>;

    const format: TeamFormat = o.format === 'doubles' ? 'doubles' : 'singles';
    const ruleset: TeamRuleset = o.ruleset === 'standard' ? 'standard' : 'champions';
    const rawMembers = Array.isArray(o.members) ? o.members : [];
    const members = rawMembers
        .map((m) => normalizeMember(m, ruleset))
        .filter((m): m is TeamMember => m !== null)
        .slice(0, LIMITS.maxMembers);

    return { ...o, format, ruleset, members } as TeamPayload;
}

/**
 * 规则换算常量：Champions 固定 Lv50、IV 满 31，每点 SP 直接 +1 能力；
 * 标准规则 Lv50 下每 8 EV 才 +1 能力（4 EV 只在 Lv100 是 1 点）。
 * 换算取「同等级下能力值等效」，不是简单的点数比例。
 */
const EV_PER_SP = 8;

/** Champions SP → 标准 EV（同 Lv50 等效；超出单项 / 总和上限时按标准规则收边）。 */
export function evsFromSpread(spread: TeamSpread): TeamStats {
    const raw = {
        hp: spread.hp * EV_PER_SP,
        atk: spread.atk * EV_PER_SP,
        def: spread.def * EV_PER_SP,
        spa: spread.spa * EV_PER_SP,
        spd: spread.spd * EV_PER_SP,
        spe: spread.spe * EV_PER_SP,
    };
    return normalizeEvs(raw);
}

/** 标准 EV → Champions SP（同 Lv50 等效，向下取整；IV 差异无法在 Champions 中表达）。 */
export function spreadFromEvs(evs: TeamStats): TeamSpread {
    const raw = {
        hp: Math.floor(evs.hp / EV_PER_SP),
        atk: Math.floor(evs.atk / EV_PER_SP),
        def: Math.floor(evs.def / EV_PER_SP),
        spa: Math.floor(evs.spa / EV_PER_SP),
        spd: Math.floor(evs.spd / EV_PER_SP),
        spe: Math.floor(evs.spe / EV_PER_SP),
    };
    return normalizeSpread(raw);
}

/**
 * 切换规则版本：保留公共字段（宝可梦 / 形态 / 特性 / 道具 / 性格 / 招式）。
 * 目标规则已有加点数据时原样保留；没有时从源规则加减点**换算等价的养成数据**
 * （Champions SP ↔ 标准 IV/EV，按 Lv50 能力值等效）。切到 champions 时
 * 非 Champions 中性性格回落 serious。
 */
export function switchRuleset(payload: TeamPayload, to: TeamRuleset): TeamPayload {
    if (payload.ruleset === to) return payload;
    const members = payload.members.map((member): TeamMember => {
        const base: TeamMember = {
            species_id: member.species_id,
            nature: isValidNature(member.nature, to) ? member.nature : DEFAULT_NATURE,
            moves: [...member.moves],
        };
        if (member.form_id !== undefined) base.form_id = member.form_id;
        if (member.ability_id !== undefined) base.ability_id = member.ability_id;
        if (member.item_id !== undefined) base.item_id = member.item_id;
        if (to === 'standard') {
            base.ivs = member.ivs ?? fullIvs();
            base.evs = member.evs ?? (member.spread ? evsFromSpread(member.spread) : emptySpread());
        } else {
            base.spread = member.spread ?? (member.evs ? spreadFromEvs(member.evs) : emptySpread());
        }
        return base;
    });
    return { ...payload, ruleset: to, members };
}

// ── 纯函数：序列化 / 大小 / 校验 ─────────────────────────
/** 手写 UTF-8 字节计数（不依赖 TextEncoder，小程序 / node 皆可）；for...of 按码点迭代。 */
export function utf8ByteLength(s: string): number {
    let bytes = 0;
    for (const ch of s) {
        const cp = ch.codePointAt(0)!;
        if (cp < 0x80) bytes += 1;
        else if (cp < 0x800) bytes += 2;
        else if (cp < 0x10000) bytes += 3;
        else bytes += 4;
    }
    return bytes;
}

export function serializePayload(payload: TeamPayload): string {
    return JSON.stringify(payload);
}

/** payload 序列化后的 UTF-8 字节数。 */
export function payloadByteSize(payload: TeamPayload): number {
    return utf8ByteLength(serializePayload(payload));
}

export interface NameValidation {
    ok: boolean;
    trimmed: string;
    tooLong?: boolean;
}

/** 名称校验：trim 后按码点（支持多字节 / emoji）计长，1..50。 */
export function validateName(name: string): NameValidation {
    const trimmed = name.trim();
    const len = Array.from(trimmed).length;
    if (len < LIMITS.nameMin) return { ok: false, trimmed };
    if (len > LIMITS.nameMax) return { ok: false, trimmed, tooLong: true };
    return { ok: true, trimmed };
}

export interface TeamValidation {
    ok: boolean;
    trimmedName: string;
    nameError?: 'required' | 'tooLong';
    tooLarge?: boolean;
}

/** 提交前校验：名字合法且 payload ≤ 32KiB。 */
export function validateTeam(name: string, payload: TeamPayload): TeamValidation {
    const v = validateName(name);
    if (!v.ok) {
        return { ok: false, trimmedName: v.trimmed, nameError: v.tooLong ? 'tooLong' : 'required' };
    }
    if (payloadByteSize(payload) > LIMITS.payloadMaxBytes) {
        return { ok: false, trimmedName: v.trimmed, tooLarge: true };
    }
    return { ok: true, trimmedName: v.trimmed };
}
