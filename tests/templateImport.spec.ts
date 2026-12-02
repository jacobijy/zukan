/**
 * 模板 → 队伍成员转换用例（pure functions）。
 *
 * 守的是字段口径映射：pokemon_id → species/form、nature id → slug、
 * item null → 缺省、champions sp → spread / standard ivs+evs、
 * 以及模板没有特性时 ability_id 不被凭空填入。
 */
import { describe, expect, it } from 'vitest';
import {
    identityFromModel,
    natureSlugFromPokeId,
    toTeamMember,
} from '@/services/teams/template-import';
import type { ChampionsTemplate, StandardTemplate } from '@/services/templates/template-model';

describe('identityFromModel', () => {
    it('默认形态：不带 formId', () => {
        expect(identityFromModel({ id: 25 })).toEqual({ speciesId: 25 });
        expect(identityFromModel({ id: 25, speciesId: 25 })).toEqual({ speciesId: 25 });
    });

    it('非默认形态：speciesId 取 species，formId 取 pokemon id', () => {
        expect(identityFromModel({ id: 10094, speciesId: 6 })).toEqual({
            speciesId: 6,
            formId: 10094,
        });
    });
});

describe('natureSlugFromPokeId', () => {
    it('PokeAPI id → slug；未知 id 回落 serious', () => {
        expect(natureSlugFromPokeId(11)).toBe('adamant');
        expect(natureSlugFromPokeId(1)).toBe('hardy');
        expect(natureSlugFromPokeId(999)).toBe('serious');
    });
});

describe('toTeamMember', () => {
    const identity = { speciesId: 6, formId: 10094 };

    it('champions：sp → spread，性格 id → slug，item null → 缺省', () => {
        const template: ChampionsTemplate = {
            ruleset: 'champions',
            pokemon_id: 10094,
            nature: 11,
            moves: [44, 53],
            item: null,
            sp: { hp: 32, atk: 0, def: 0, spa: 32, spd: 0, spe: 2 },
        };
        const member = toTeamMember(template, identity);
        expect(member).toEqual({
            species_id: 6,
            form_id: 10094,
            nature: 'adamant',
            moves: [44, 53],
            spread: { hp: 32, atk: 0, def: 0, spa: 32, spd: 0, spe: 2 },
        });
        expect(member.item_id).toBeUndefined();
        expect(member.ability_id).toBeUndefined();
        // 不共享模板数组 / 对象引用
        expect(member.moves).not.toBe(template.moves);
        expect(member.spread).not.toBe(template.sp);
    });

    it('standard：ivs/evs 直传，item 正整数 → item_id', () => {
        const template: StandardTemplate = {
            ruleset: 'standard',
            pokemon_id: 25,
            nature: 5,
            moves: [85],
            item: 230,
            ivs: { hp: 31, atk: 0, def: 31, spa: 31, spd: 31, spe: 31 },
            evs: { hp: 0, atk: 0, def: 4, spa: 252, spd: 0, spe: 252 },
        };
        const member = toTeamMember(template, { speciesId: 25 });
        expect(member.species_id).toBe(25);
        expect(member.form_id).toBeUndefined();
        expect(member.nature).toBe('timid');
        expect(member.item_id).toBe(230);
        expect(member.ivs).toEqual(template.ivs);
        expect(member.evs).toEqual(template.evs);
        expect(member.spread).toBeUndefined();
    });
});
