/**
 * PokemonGenBundle → IPokemonBaseModel[] 映射
 *
 * 解码后的 bundle 由五张并行表组成（`baseEntries` / `statEntries` /
 * `typeEntries` / `abilityEntries` / `eggGroupEntries`），按 `id` join
 * 组成 UI 消费的宝可梦模型。
 *
 * 名称来自 i18n 名称组 bundle（PKNM），通过 `NameResolvers` 注入：
 * i18n 未就绪时传 null，退回占位符；i18n 加载完成后 store 会重映射一次。
 * Ability 在 i18n 表中是 ability_id；这里用解析器查名，查不到回落数字。
 * 图片走 `EncryptedSprite` 独立通道。
 */
import { appImage } from '@/services/resources/assetRelease';
import { resourceManager } from '@/services/resources/resourceManager';
import { typeStrs } from '@/utils/helpers';
import { GENERATIONS } from '@/constants/generations';
import type { PokemonGenBundle } from '@/infra/wasm';

const HP = 'HP';
const ATK = '攻击';
const DEF = '防御';
const SPA = '特攻';
const SPD = '特防';
const SPE = '速度';

function typeName(id: number): string | null {
    return id ? (typeStrs[id] ?? null) : null;
}

/** i18n 名称解析器；由调用方（store 层）注入，传 null 时各字段回落占位符 */
export interface NameResolvers {
    species: (speciesId: number) => string | null;
    genus: (speciesId: number) => string | null;
    form: (formId: number) => string | null;
    ability: (abilityId: number) => string | null;
    eggGroup: (eggGroupId: number) => string | null;
}

function mergeBundleToModel(bundle: PokemonGenBundle, names: NameResolvers | null): IPokemonBaseModel[] {
    const statById = new Map(bundle.statEntries.map((s) => [s.id, s]));
    const typeById = new Map(bundle.typeEntries.map((t) => [t.id, t]));
    const abilityById = new Map(bundle.abilityEntries.map((a) => [a.id, a]));
    const eggGroupById = new Map(bundle.eggGroupEntries.map((e) => [e.id, e]));

    const resolveAbility = (id: number): string => names?.ability(id) ?? String(id);

    return bundle.baseEntries.map((b): IPokemonBaseModel => {
        const s = statById.get(b.id);
        const t = typeById.get(b.id);
        const a = abilityById.get(b.id);
        const e = eggGroupById.get(b.id);

        const types: string[] = [];
        if (t) {
            const t1 = typeName(t.type1Id);
            if (t1) types.push(t1);
            const t2 = typeName(t.type2Id);
            if (t2) types.push(t2);
        }

        const abilities: string[] = [];
        const abilityIds: number[] = [];
        if (a) {
            if (a.ability1Id) {
                abilities.push(resolveAbility(a.ability1Id));
                abilityIds.push(a.ability1Id);
            }
            if (a.ability2Id) {
                abilities.push(resolveAbility(a.ability2Id));
                abilityIds.push(a.ability2Id);
            }
        }
        const hiddenAbility = a?.abilityHiddenId ? resolveAbility(a.abilityHiddenId) : '';
        const hiddenAbilityId = a?.abilityHiddenId ?? 0;

        // 蛋组：egg_group_1 恒有值（未发现组=15），egg_group_2 为 0 表示无第二蛋组。
        // eggGroupIds 与名字严格同序同长（名字解析失败同步跳过），供 UI zip 渲染跳转 chip。
        const eggGroups: string[] = [];
        const eggGroupIds: number[] = [];
        if (e) {
            const g1 = e.eggGroup1Id ? (names?.eggGroup(e.eggGroup1Id) ?? null) : null;
            if (g1) {
                eggGroups.push(g1);
                eggGroupIds.push(e.eggGroup1Id);
            }
            const g2 = e.eggGroup2Id ? (names?.eggGroup(e.eggGroup2Id) ?? null) : null;
            if (g2) {
                eggGroups.push(g2);
                eggGroupIds.push(e.eggGroup2Id);
            }
        }

        const stats: { name: string; value: number }[] = s
            ? [
                  { name: HP, value: s.hp },
                  { name: ATK, value: s.attack },
                  { name: DEF, value: s.defense },
                  { name: SPA, value: s.specialAttack },
                  { name: SPD, value: s.specialDefense },
                  { name: SPE, value: s.speed },
              ]
            : [];

        // 物种名：i18n 未就绪时回落 `pokemon-<id>` 占位（供无加载态的消费方），
        // 卡片据 nameReady=false 渲染三点加载动画而不显示该占位。
        const name = names?.species(b.speciesId) ?? `pokemon-${b.id}`;
        const nameReady = names !== null;
        // 分类（genus，如「种子宝可梦」）：查 i18n species.genus
        const category = names?.genus(b.speciesId) ?? '';
        // 形态名（切换胶囊用）：默认形态无标签；非默认形态取 i18n 完整形态名
        // （form_name，缺失时 store getter 回落 pokemon_name，如「超级妙蛙花」
        // 「攻击形态」「Totem Alolan Raticate」），中文缺失由 overlay 回落英文；
        // i18n 未就绪回落 form-<id>
        const formLabel = b.isDefault ? '' : (names?.form(b.id) ?? `form-${b.id}`);

        return {
            id: b.id,
            speciesId: b.speciesId,
            isDefault: b.isDefault,
            hasSprite: b.hasSprite,
            formLabel,
            name,
            nameReady,
            types,
            abilities,
            abilityIds,
            hiddenAbility,
            hiddenAbilityId,
            eggGroups,
            eggGroupIds,
            image: appImage('default.png'),
            stats,
            description: '',
            moves: [],
            evolutionChain: [],
            height: b.height,
            weight: b.weight,
            category,
            genderRate: b.genderRate,
        };
    });
}

/**
 * 根据宝可梦全国编号推算所属世代。
 * 号段来自 `@/constants/generations` 单一数据源 —— 这里曾复制过一份
 * if-else 阶梯，与常量表各自漂移（gen9 两边都写成 1010）。
 * 未匹配返回 `null`（无效 id 或未来世代）。
 */
export function genForPokemonId(id: number): number | null {
    if (id <= 0) return null;
    const gen = GENERATIONS.find((g) => id >= g.start && id <= g.end);
    if (!gen) return null;
    // 'gen9' → 9
    const n = Number.parseInt(gen.value.replace('gen', ''), 10);
    return Number.isFinite(n) ? n : null;
}

/**
 * 拉指定世代的宝可梦列表。缓存命中时 `resourceManager` 内部直接返回，
 * 首次访问才实际网络下载 + 解密 + 解码。
 *
 * `names` 由调用方（store 层）从 i18n store 组装注入；传 null 回落占位名。
 * 本模块刻意不 import store —— 否则 `store/i18n ⇄ services/pokemon` 成环
 * （store/pokemon → services/pokemon → store/i18n → store/pokemon），
 * 而小程序端动态 import 被错编成 `await "字符串"`，无法用动态 import 断环。
 */
export async function fetchPokemonList(
    genId: number,
    names: NameResolvers | null = null,
): Promise<IPokemonBaseModel[]> {
    const bundle = await resourceManager.getPokemonGen(genId);
    return mergeBundleToModel(bundle, names);
}
