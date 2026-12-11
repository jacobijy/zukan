import { describe, expect, it } from 'vitest';
import { ENTRY_REGISTRY, resolveSections, type EntrySectionConfig } from '@/constants/entryConfig';
import layout from '@/static/config/entry-layout.json';

const FEATURES = layout.features as EntrySectionConfig[];
const DATA = layout.data as EntrySectionConfig[];

describe('entryConfig 注册表', () => {
    it('条目 key 全局唯一', () => {
        const keys = ENTRY_REGISTRY.map((e) => e.key);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('注册表每条都有 icon 与 url', () => {
        for (const entry of ENTRY_REGISTRY) {
            expect(entry.icon).toBeTruthy();
            expect(entry.url.startsWith('/pages/')).toBe(true);
        }
    });
});

describe('内置布局 entry-layout.json', () => {
    it('版本号为 x.xxxx 字符串，两页分区数组都存在', () => {
        expect(layout.version).toMatch(/^\d+\.\d{4}$/);
        expect(Array.isArray(layout.features)).toBe(true);
        expect(Array.isArray(layout.data)).toBe(true);
    });

    it('功能页两分区 · 常用工具 7 + 资讯 1，顺序即配置', () => {
        const sections = resolveSections(FEATURES);
        expect(sections.map((s) => s.key)).toEqual(['tools', 'news']);
        expect(sections[0].rows.map((r) => r.key)).toEqual([
            'calc',
            'statcalc',
            'simulate',
            'teams',
            'teamCommunity',
            'templates',
            'stats',
        ]);
        expect(sections[1].rows.map((r) => r.key)).toEqual(['news']);
        expect(sections[1].labelKey).toBe('features.sectionNews');
        const calc = sections[0].rows[0];
        expect(calc.titleKey).toBe('features.calc.title');
        expect(calc.meta).toBe('features.calc.meta');
    });

    it('资料页两分区 · 概览 6 + 对战数据 1', () => {
        const sections = resolveSections(DATA);
        expect(sections.map((s) => s.key)).toEqual(['overview', 'battle']);
        expect(sections[0].rows.map((r) => r.key)).toEqual([
            'pokemon',
            'types',
            'moves',
            'abilities',
            'items',
            'eggGroups',
        ]);
        expect(sections[1].rows).toHaveLength(1);
    });

    it('内置布局的条目 key 全部能在注册表解析（无脏引用）', () => {
        for (const section of [...FEATURES, ...DATA]) {
            const resolved = resolveSections([section])[0];
            expect(resolved.rows.map((r) => r.key)).toEqual(section.rows);
        }
    });

    it('新闻条目只在功能页资讯分区引用（注册表只定义一次）', () => {
        const feature = resolveSections(FEATURES)[1].rows.map((r) => r.key);
        const data = resolveSections(DATA).flatMap((s) => s.rows.map((r) => r.key));
        expect(feature).toContain('news');
        expect(data).not.toContain('news');
        expect(ENTRY_REGISTRY.filter((e) => e.key === 'news')).toHaveLength(1);
    });
});

describe('resolveSections 脏配置防御', () => {
    it('未知 key 丢弃、重复 key 去重，不抛错', () => {
        const sections: EntrySectionConfig[] = [
            { key: 'x', labelKey: 'x', rows: ['calc', '__unknown__', 'news', 'calc'] },
        ];
        const resolved = resolveSections(sections);
        expect(resolved[0].rows.map((r) => r.key)).toEqual(['calc', 'news']);
    });
});
