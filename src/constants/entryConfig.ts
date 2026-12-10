/**
 * 功能 tab / 资料 tab 入口卡片注册表（条目内容）。
 *
 * 所有入口卡片**只定义一次**（`ENTRY_REGISTRY`）：title/desc/meta 存 i18n key
 * （页面层 `t()` 解析），动态计数（招式/特性/道具/蛋组真实条目数）用
 * `EntryCountMeta.countOf` 描述，由页面基于 i18nStore.lookup 解析并回落。
 * 跳转统一走 `navigateToAuto`（内置 tabBar 判断，无需标记是否 tab 页）。
 *
 * **布局不在这里**：分区组成与条目顺序由 `src/static/config/entry-layout.json`
 * 描述（程序包内置 + 运行时按版本向服务器资源同步），见
 * `src/services/entryLayout.ts`。同一条目可被多个分区引用（如 `news` 游戏新闻
 * 同时进功能列表与资料页的「资讯」分区）。
 */
import type { HubIconName } from '@/components/shared/HubIcon.vue';

/** 真实条目计数 meta：`i18nStore.lookup[countOf].size` 未就绪为空时落回 fallback */
export interface EntryCountMeta {
    countOf: 'moves' | 'abilities' | 'items' | 'eggGroups';
    fallback: string;
}

/** 一条入口卡片（注册表条目），key 全局唯一，只定义一次 */
export interface EntryRowConfig {
    key: string;
    /** i18n key */
    titleKey: string;
    /** i18n key */
    descKey: string;
    /** 第三列：i18n key（meta / 静态 value）或真实条目计数（countOf） */
    meta?: string | EntryCountMeta;
    icon: HubIconName;
    /** 既有 list-row__icon--* 配色变体（src/static/styles/global.css） */
    iconClass: string;
    url: string;
}

/**
 * 分区布局（`entry-layout.json` 的 shape）：只通过 key 引用注册表条目，
 * 行序即显示序。
 *
 * `rows` 是运行时数据，编译期**无法**约束成 `EntryKey`；解析时由
 * `resolveSections` 丢掉未登记 / 重复的 key（见 `src/services/entryLayout.ts`
 * 的校验与 `tests/entryConfig.spec.ts` 对内置布局的覆盖）。
 */
export interface EntrySectionConfig {
    key: string;
    /** 分区标题 i18n key（功能页固定显示「常用工具」，资料页三分区各自标题） */
    labelKey: string;
    rows: readonly string[];
}

/** 共享解析后结构：页面拿它渲染，不再关心注册表 */
export interface ResolvedSection {
    key: string;
    labelKey: string;
    rows: readonly EntryRowConfig[];
}

// ── 注册表：功能 8 条 + 资料 7 条（新闻 news 只有一份，两页分区共用） ──

export const ENTRY_REGISTRY = [
    // 功能 tab
    {
        key: 'calc',
        titleKey: 'features.calc.title',
        descKey: 'features.calc.desc',
        meta: 'features.calc.meta',
        icon: 'hub-damage',
        iconClass: 'list-row__icon--green',
        url: '/pages/calc/calc',
    },
    {
        key: 'statcalc',
        titleKey: 'features.statcalc.title',
        descKey: 'features.statcalc.desc',
        meta: 'features.statcalc.meta',
        icon: 'hub-stat',
        iconClass: 'list-row__icon--blue',
        url: '/pages/statcalc/statcalc',
    },
    {
        key: 'simulate',
        titleKey: 'features.simulate.title',
        descKey: 'features.simulate.desc',
        meta: 'features.simulate.meta',
        icon: 'hub-battle',
        iconClass: 'list-row__icon--gray',
        url: '/pages/simulate/simulate',
    },
    {
        key: 'teams',
        titleKey: 'features.teams.title',
        descKey: 'features.teams.desc',
        meta: 'features.teams.meta',
        icon: 'hub-team',
        iconClass: 'list-row__icon--gold',
        url: '/pages/teams/teams',
    },
    {
        key: 'teamCommunity',
        titleKey: 'features.teamCommunity.title',
        descKey: 'features.teamCommunity.desc',
        meta: 'features.teamCommunity.meta',
        icon: 'hub-community',
        iconClass: 'list-row__icon--gold',
        url: '/pages/community/teams',
    },
    {
        key: 'templates',
        titleKey: 'features.templates.title',
        descKey: 'features.templates.desc',
        meta: 'features.templates.meta',
        icon: 'hub-template',
        iconClass: 'list-row__icon--violet',
        url: '/pages/templates/templates',
    },
    {
        key: 'stats',
        titleKey: 'features.stats.title',
        descKey: 'features.stats.desc',
        meta: 'features.stats.meta',
        icon: 'hub-stats',
        iconClass: 'list-row__icon--violet',
        url: '/pages/data/data',
    },
    // 资料 tab · 数据概览（pokemon/types 静态数，moves/abilities/items/eggGroups 真实计数）
    {
        key: 'pokemon',
        titleKey: 'data.overview.total',
        descKey: 'data.overview.totalDesc',
        meta: 'data.overview.pokemonMeta',
        icon: 'data-dex',
        iconClass: 'list-row__icon--gray',
        url: '/pages/index/index',
    },
    {
        key: 'types',
        titleKey: 'data.overview.types',
        descKey: 'data.overview.typesDesc',
        meta: 'data.overview.typesMeta',
        icon: 'data-type',
        iconClass: 'list-row__icon--gold',
        url: '/pages/archive/types',
    },
    {
        key: 'moves',
        titleKey: 'data.overview.moves',
        descKey: 'data.overview.movesDesc',
        meta: { countOf: 'moves', fallback: '400+' },
        icon: 'data-move',
        iconClass: 'list-row__icon--blue',
        url: '/pages/archive/moves',
    },
    {
        key: 'abilities',
        titleKey: 'data.overview.abilities',
        descKey: 'data.overview.abilitiesDesc',
        meta: { countOf: 'abilities', fallback: '300+' },
        icon: 'data-ability',
        iconClass: 'list-row__icon--red',
        url: '/pages/archive/abilities',
    },
    {
        key: 'items',
        titleKey: 'data.overview.items',
        descKey: 'data.overview.itemsDesc',
        meta: { countOf: 'items', fallback: '—' },
        icon: 'data-item',
        iconClass: 'list-row__icon--green',
        url: '/pages/archive/items',
    },
    {
        key: 'eggGroups',
        titleKey: 'data.overview.eggGroups',
        descKey: 'data.overview.eggGroupsDesc',
        meta: { countOf: 'eggGroups', fallback: '15' },
        icon: 'data-egg',
        iconClass: 'list-row__icon--violet',
        url: '/pages/archive/egg-groups',
    },
    // 资料 tab · 对战数据
    {
        key: 'battleMeta',
        titleKey: 'meta.entryTitle',
        descKey: 'meta.entryDesc',
        icon: 'data-meta',
        iconClass: 'list-row__icon--violet',
        url: '/pages/meta/meta',
    },
    // 资料 tab · 资讯（同时也是功能列表的「游戏新闻」——同一条目两处引用）
    {
        key: 'news',
        titleKey: 'data.news',
        descKey: 'data.newsDesc',
        icon: 'data-notice',
        iconClass: 'list-row__icon--blue',
        url: '/pages/news/news',
    },
] as const satisfies readonly EntryRowConfig[];

/** 注册表条目 key 的字面量联合（运行时布局 JSON 的合法引用集合） */
export type EntryKey = (typeof ENTRY_REGISTRY)[number]['key'];

// ── 解析：key → 配置（找不到的 key / 重复 key 丢弃，防止脏配置整页崩溃或重复渲染） ──

const REGISTRY_BY_KEY = new Map<string, EntryRowConfig>(ENTRY_REGISTRY.map((entry) => [entry.key, entry] as const));

export function resolveSections(sections: readonly EntrySectionConfig[]): readonly ResolvedSection[] {
    return sections.map((section) => {
        const seen = new Set<string>();
        const rows: EntryRowConfig[] = [];
        for (const key of section.rows) {
            if (seen.has(key)) continue;
            const entry = REGISTRY_BY_KEY.get(key);
            if (!entry) continue;
            seen.add(key);
            rows.push(entry);
        }
        return { key: section.key, labelKey: section.labelKey, rows };
    });
}
