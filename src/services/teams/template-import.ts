/**
 * 个人模板 → 队伍成员（纯函数 + 形态身份映射）。
 *
 * 模板与队伍的字段口径不同（见 docs/data/templates.md 与 docs/data/teams.md）：
 * - 模板用单个 `pokemon_id`（已含形态 10000+），队伍拆 `species_id + form_id`；
 * - 模板 `nature` 是 PokeAPI id，队伍是 slug；
 * - 模板 `item` 可为 null，队伍 `item_id` 可缺省；
 * - 模板没有特性，导入后 `ability_id` 留空由用户补。
 *
 * 只做**同规则**转换：调用方先校验 `template.ruleset === payload.ruleset`。
 * 零平台依赖（不 import Vue / uni），可直接在 node 测试环境运行。
 */
import { NATURES } from '@/pages/statcalc/statcalc-options';
import { DEFAULT_NATURE, type TeamMember } from './team-model';
import type { TemplatePayload } from '@/services/templates/template-model';

/** pokemon id → species / form 身份（与 services/pokemon 的 PokemonIdentity 同形）。 */
export interface PokemonIdentity {
    speciesId: number;
    formId?: number;
}

/** 由宝可梦模型取 species/form 身份；默认形态不带 formId。 */
export function identityFromModel(model: Pick<IPokemonBaseModel, 'id' | 'speciesId'>): PokemonIdentity {
    const speciesId = model.speciesId ?? model.id;
    return model.id === speciesId ? { speciesId } : { speciesId, formId: model.id };
}

/** PokeAPI nature id → 性格 slug；未知 id 回落 serious。 */
export function natureSlugFromPokeId(pokeId: number): string {
    return NATURES.find((n) => n.pokeId === pokeId)?.slug ?? DEFAULT_NATURE;
}

/** 把一份模板配置转成队伍成员。调用方负责保证 ruleset 一致与形态身份已解析。 */
export function toTeamMember(template: TemplatePayload, identity: PokemonIdentity): TeamMember {
    const member: TeamMember = {
        species_id: identity.speciesId,
        nature: natureSlugFromPokeId(template.nature),
        moves: [...template.moves],
    };
    if (identity.formId !== undefined) member.form_id = identity.formId;
    if (template.item !== null) member.item_id = template.item;

    if (template.ruleset === 'champions') {
        member.spread = { ...template.sp };
    } else {
        member.ivs = { ...template.ivs };
        member.evs = { ...template.evs };
    }
    return member;
}
