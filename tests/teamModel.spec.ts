/**
 * team-model 纯函数用例（normalize / clamp / 校验 / 字节计数）
 *
 * 守的是“跨版本 / 异常数据安全落地”与提交约束。边界要覆盖真正会出错的形状：
 * 成员超上限、招式超上限 + 去重、SP 越界 / 非整数、默认形态 form_id、未知字段透传。
 */
import { describe, expect, it } from 'vitest';
import {
    DEFAULT_NATURE,
    DEFAULT_RULESET,
    LIMITS,
    emptyMember,
    emptyPayload,
    evsFromSpread,
    fullIvs,
    normalizeMember,
    normalizePayload,
    payloadByteSize,
    serializePayload,
    spreadFromEvs,
    switchRuleset,
    utf8ByteLength,
    validateName,
    validateTeam,
    type TeamPayload,
} from '@/services/teams/team-model';

describe('normalizeMember', () => {
    it('species_id 非正整数 / 非对象 → null', () => {
        expect(normalizeMember(null)).toBeNull();
        expect(normalizeMember('x')).toBeNull();
        expect(normalizeMember({ species_id: 0 })).toBeNull();
        expect(normalizeMember({ species_id: -3 })).toBeNull();
        expect(normalizeMember({ species_id: '25' })).toBeNull();
    });

    it('moves：滤非正整数 → 按 id 去重保序 → 限 4 招', () => {
        const m = normalizeMember({ species_id: 25, moves: [25, 25, 133, 0, -7, 9] })!;
        expect(m.moves).toEqual([25, 133, 9]);

        const capped = normalizeMember({ species_id: 1, moves: [1, 2, 3, 4, 5] })!;
        expect(capped.moves).toEqual([1, 2, 3, 4]);
        expect(capped.moves).toHaveLength(LIMITS.maxMoves);
    });

    it('form_id：默认形态（== species_id）/ 非法 → 剔除；非默认保留', () => {
        expect(normalizeMember({ species_id: 25, form_id: 25 })!.form_id).toBeUndefined();
        expect(normalizeMember({ species_id: 25, form_id: 0 })!.form_id).toBeUndefined();
        expect(normalizeMember({ species_id: 25, form_id: 10026 })!.form_id).toBe(10026);
    });

    it('ability/item：非正整数剔除', () => {
        expect(normalizeMember({ species_id: 25, ability_id: 4 })!.ability_id).toBe(4);
        expect(normalizeMember({ species_id: 25, ability_id: 0 })!.ability_id).toBeUndefined();
        expect(normalizeMember({ species_id: 25, item_id: 17 })!.item_id).toBe(17);
        expect(normalizeMember({ species_id: 25, item_id: -1 })!.item_id).toBeUndefined();
    });

    it('nature：合法 slug 保留；被 Champions 移除 / 非字符串 → serious', () => {
        expect(normalizeMember({ species_id: 1, nature: 'adamant' })!.nature).toBe('adamant');
        // hardy 是真实性格但不在 Champions 的 21 种内
        expect(normalizeMember({ species_id: 1, nature: 'hardy' })!.nature).toBe(DEFAULT_NATURE);
        expect(normalizeMember({ species_id: 1, nature: 123 })!.nature).toBe(DEFAULT_NATURE);
    });

    it('standard 规则：25 种性格都合法（含 4 个中性）', () => {
        expect(normalizeMember({ species_id: 1, nature: 'hardy' }, 'standard')!.nature).toBe('hardy');
        expect(normalizeMember({ species_id: 1, nature: 'docile' }, 'standard')!.nature).toBe('docile');
        expect(normalizeMember({ species_id: 1, nature: 'bashful' }, 'standard')!.nature).toBe('bashful');
        expect(normalizeMember({ species_id: 1, nature: 'quirky' }, 'standard')!.nature).toBe('quirky');
        expect(normalizeMember({ species_id: 1, nature: 'nope' }, 'standard')!.nature).toBe(
            DEFAULT_NATURE,
        );
    });

    it('standard 规则：只输出 ivs/evs，不残留 spread', () => {
        const m = normalizeMember(
            {
                species_id: 25,
                spread: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 0 },
                ivs: { hp: 31, atk: 40, def: -1, spa: 0, spd: 30, spe: 31 },
                evs: { hp: 252, atk: 253, def: 2, spa: 0, spd: 0, spe: 0 },
            },
            'standard',
        )!;
        expect(m.spread).toBeUndefined();
        expect(m.ivs).toEqual({ hp: 31, atk: 31, def: 0, spa: 0, spd: 30, spe: 31 });
        // EV：252 保留、253→252、2 向下对齐到 0
        expect(m.evs).toEqual({ hp: 252, atk: 252, def: 0, spa: 0, spd: 0, spe: 0 });
    });

    it('standard 规则：EV 总和压回 ≤510', () => {
        const m = normalizeMember(
            {
                species_id: 1,
                evs: { hp: 252, atk: 252, def: 252, spa: 252, spd: 0, spe: 0 },
            },
            'standard',
        )!;
        const total = Object.values(m.evs!).reduce((a, b) => a + b, 0);
        expect(total).toBeLessThanOrEqual(510);
        expect(total).toBeGreaterThan(500);
    });

    it('未知字段透传，已知字段被归一值覆盖', () => {
        const m = normalizeMember({ species_id: 25, custom: 'keep', moves: ['x', 7] })!;
        expect((m as unknown as Record<string, unknown>).custom).toBe('keep');
        expect(m.moves).toEqual([7]);
    });
});

describe('emptyMember / switchRuleset', () => {
    it('emptyMember：champions 默认带 spread；standard 带满 IV / 零 EV', () => {
        const champion = emptyMember(25);
        expect(champion.spread).toEqual({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
        expect(champion.ivs).toBeUndefined();

        const standard = emptyMember(25, undefined, 'standard');
        expect(standard.spread).toBeUndefined();
        expect(standard.ivs).toEqual(fullIvs());
        expect(standard.evs).toEqual({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
    });

    it('switchRuleset：目标规则无数据时按 Lv50 等效换算（EV÷8 → SP），公共字段与性格规则保留', () => {
        const payload: TeamPayload = {
            format: 'singles',
            ruleset: 'standard',
            members: [
                {
                    species_id: 6,
                    form_id: 10094,
                    ability_id: 65,
                    item_id: 203,
                    nature: 'hardy',
                    moves: [44, 53],
                    ivs: { hp: 30, atk: 31, def: 31, spa: 31, spd: 0, spe: 31 },
                    evs: { hp: 252, atk: 252, def: 4, spa: 0, spd: 0, spe: 0 },
                },
            ],
        };
        const champion = switchRuleset(payload, 'champions');
        expect(champion.ruleset).toBe('champions');
        expect(champion.members[0]).toEqual({
            species_id: 6,
            form_id: 10094,
            ability_id: 65,
            item_id: 203,
            nature: 'serious',
            moves: [44, 53],
            // 252 EV → 31 SP（Lv50 每 8 EV +1 能力）；4 EV → 0
            spread: { hp: 31, atk: 31, def: 0, spa: 0, spd: 0, spe: 0 },
        });

        // 切回 standard：目标规则没有 ivs/evs → 从 SP 换算（SP×8），IV 按满 31
        const standard = switchRuleset(champion, 'standard');
        expect(standard.members[0].spread).toBeUndefined();
        expect(standard.members[0].ivs).toEqual(fullIvs());
        expect(standard.members[0].evs).toEqual({
            hp: 248,
            atk: 248,
            def: 0,
            spa: 0,
            spd: 0,
            spe: 0,
        });
        expect(standard.members[0].nature).toBe('serious');
        expect(standard.members[0].moves).toEqual([44, 53]);
    });

    it('switchRuleset：目标规则已有加点数据时原样保留', () => {
        const payload: TeamPayload = {
            format: 'singles',
            ruleset: 'champions',
            members: [
                {
                    species_id: 25,
                    nature: 'adamant',
                    moves: [],
                    spread: { hp: 30, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
                    ivs: { hp: 0, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
                    evs: { hp: 0, atk: 252, def: 0, spa: 0, spd: 0, spe: 252 },
                },
            ],
        };
        const standard = switchRuleset(payload, 'standard');
        expect(standard.members[0].ivs).toEqual({
            hp: 0,
            atk: 31,
            def: 31,
            spa: 31,
            spd: 31,
            spe: 31,
        });
        expect(standard.members[0].evs).toEqual({
            hp: 0,
            atk: 252,
            def: 0,
            spa: 0,
            spd: 0,
            spe: 252,
        });
        expect(standard.members[0].spread).toBeUndefined();
    });

    it('evsFromSpread / spreadFromEvs：等效换算并按目标规则收边', () => {
        const evs = evsFromSpread({ hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 });
        expect(evs).toEqual({ hp: 252, atk: 252, def: 4, spa: 0, spd: 0, spe: 0 });
        expect(Object.values(evs).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(510);

        expect(
            spreadFromEvs({ hp: 252, atk: 248, def: 4, spa: 0, spd: 0, spe: 0 }),
        ).toEqual({ hp: 31, atk: 31, def: 0, spa: 0, spd: 0, spe: 0 });
    });

    it('switchRuleset：规则相同直接返回原对象', () => {
        const payload = emptyPayload('doubles', 'standard');
        expect(switchRuleset(payload, 'standard')).toBe(payload);
    });
});

describe('normalizeSpread', () => {
    it('六维 clamp：32 保留 / 33→32 / -1→0；字符串·NaN·null·缺失 → 0', () => {
        const m = normalizeMember({
            species_id: 1,
            spread: { hp: 32, atk: 33, def: -1, spa: '5', spd: Number.NaN, spe: null, extra: 1 },
        })!;
        expect(m.spread).toEqual({ hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 0 });
    });
});

describe('normalizePayload', () => {
    it('非对象 → 空 payload（默认 singles）', () => {
        expect(normalizePayload(null)).toEqual(emptyPayload());
        expect(normalizePayload('x').members).toEqual([]);
    });

    it('format：doubles 保留；非法 / 缺失 → singles', () => {
        expect(normalizePayload({ format: 'doubles' }).format).toBe('doubles');
        expect(normalizePayload({ format: 'triples' }).format).toBe('singles');
        expect(normalizePayload({}).format).toBe('singles');
    });

    it('ruleset：standard 保留；非法 / 缺失 → 旧队伍按 champions', () => {
        expect(normalizePayload({ ruleset: 'standard' }).ruleset).toBe('standard');
        expect(normalizePayload({ ruleset: 'champions' }).ruleset).toBe('champions');
        expect(normalizePayload({ ruleset: 'bogus' }).ruleset).toBe(DEFAULT_RULESET);
        expect(normalizePayload({}).ruleset).toBe(DEFAULT_RULESET);
        expect(emptyPayload().ruleset).toBe(DEFAULT_RULESET);
    });

    it('成员按 payload.ruleset 归一（standard 读 ivs/evs，champions 读 spread）', () => {
        const standard = normalizePayload({
            ruleset: 'standard',
            members: [
                {
                    species_id: 25,
                    nature: 'timid',
                    spread: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 0 },
                    ivs: { hp: 31, atk: 0, def: 31, spa: 31, spd: 31, spe: 31 },
                    evs: { hp: 0, atk: 0, def: 4, spa: 252, spd: 0, spe: 252 },
                },
            ],
        });
        expect(standard.members[0].spread).toBeUndefined();
        expect(standard.members[0].evs!.spa).toBe(252);

        const champions = normalizePayload({
            ruleset: 'champions',
            members: [
                {
                    species_id: 25,
                    ivs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
                    spread: { hp: 32, atk: 32, def: 0, spa: 0, spd: 0, spe: 0 },
                },
            ],
        });
        expect(champions.members[0].ivs).toBeUndefined();
        expect(champions.members[0].spread!.hp).toBe(32);
    });

    it('members：7 个 → 留 6；null 成员被过滤', () => {
        const members = Array.from({ length: 7 }, (_, i) => ({ species_id: i + 1 }));
        const p = normalizePayload({ format: 'singles', members });
        expect(p.members).toHaveLength(LIMITS.maxMembers);
        expect(p.members.map((m) => m.species_id)).toEqual([1, 2, 3, 4, 5, 6]);

        const withGarbage = normalizePayload({ members: [{ species_id: 25 }, { species_id: 0 }, null] });
        expect(withGarbage.members.map((m) => m.species_id)).toEqual([25]);
    });

    it('未知顶层字段透传', () => {
        const p = normalizePayload({ format: 'singles', members: [], season: 5 });
        expect((p as unknown as Record<string, unknown>).season).toBe(5);
    });
});

describe('utf8ByteLength', () => {
    it('ASCII=1 / 拉丁=2 / BMP 中文=3 / emoji（代理对）=4', () => {
        expect(utf8ByteLength('A')).toBe(1);
        expect(utf8ByteLength('é')).toBe(2);
        expect(utf8ByteLength('中')).toBe(3);
        expect(utf8ByteLength('😀')).toBe(4);
        expect(utf8ByteLength('A中')).toBe(4);
    });
});

describe('validateName', () => {
    it('trim 后按码点计长，1..50；多字节 / emoji 按 1 个字符', () => {
        expect(validateName('  x  ')).toEqual({ ok: true, trimmed: 'x' });
        expect(validateName('   ').ok).toBe(false);
        expect(validateName('a'.repeat(50)).ok).toBe(true);
        expect(validateName('a'.repeat(51)).tooLong).toBe(true);
        // 50 个 emoji = 50 码点（字节再多也不影响“字符数”）
        expect(validateName('😀'.repeat(50)).ok).toBe(true);
        expect(validateName('中'.repeat(51)).tooLong).toBe(true);
    });
});

describe('validateTeam / payloadByteSize', () => {
    it('名字空 / 超长 → nameError', () => {
        expect(validateTeam('', emptyPayload()).nameError).toBe('required');
        expect(validateTeam('a'.repeat(51), emptyPayload()).nameError).toBe('tooLong');
    });

    it('payload 超 32KiB → tooLarge', () => {
        const oversized = normalizePayload({ note: 'x'.repeat(33000) }) as TeamPayload;
        expect(payloadByteSize(oversized)).toBeGreaterThan(LIMITS.payloadMaxBytes);
        expect(validateTeam('队', oversized).tooLarge).toBe(true);
    });

    it('合法队伍通过，且 trim 掉名字首尾空白', () => {
        const v = validateTeam('  冠军队  ', emptyPayload());
        expect(v.ok).toBe(true);
        expect(v.trimmedName).toBe('冠军队');
        // 序列化结果为 JSON 字符串
        expect(serializePayload(emptyPayload())).toBe(
            '{"format":"singles","ruleset":"champions","members":[]}',
        );
    });
});
