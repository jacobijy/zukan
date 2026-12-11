/**
 * 名称表就绪竞态（`src/store/pokemon.ts::fetchPokemon`）。
 *
 * 复现顺序：`fetchPokemon()` 在 i18n 未就绪时发起（names=null）→ 请求挂起期间
 * i18n.lookup 就绪（`watch` 触发时 `allPokemons` 还是空的，重映射落空）→ 数据
 * merge 回来后必须自动补一次带名称的重映射，否则卡片永远停在占位名。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { ref } from 'vue';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ctrl = vi.hoisted<Record<string, any>>(() => ({}));

vi.mock('@/store/i18n', () => ({
    useI18nStore: () => ({
        get lookup() {
            return ctrl.lookupRef?.value ?? null;
        },
        get ready() {
            return (ctrl.lookupRef?.value ?? null) !== null;
        },
        speciesName: (id: number) => `sp-${id}`,
        speciesGenus: () => null,
        formLabel: () => null,
        abilityName: () => null,
        eggGroupName: () => null,
    }),
}));

vi.mock('@/services/pokemon', () => ({
    fetchPokemonList: (...a: unknown[]) => ctrl.fetchPokemonList(...a),
}));

vi.mock('@/services/api', () => ({
    favoritesApi: {
        listFavorites: () => Promise.resolve([]),
        addFavorite: () => Promise.resolve(),
        removeFavorite: () => Promise.resolve(),
    },
}));

vi.mock('@/services/session', () => ({
    isAuthenticated: () => false,
    ensureFreshSession: () => Promise.resolve(false),
    confirmLogin: () => Promise.resolve(true),
}));

function roster(): IPokemonBaseModel[] {
    return [
        {
            id: 1,
            speciesId: 1,
            isDefault: true,
            name: 'placeholder',
            types: ['grass'],
            abilities: [],
            hiddenAbility: '',
            eggGroups: [],
            image: '',
            description: '',
            moves: [],
            evolutionChain: [],
            stats: [],
        } satisfies IPokemonBaseModel,
    ];
}

function deferred<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
}

beforeEach(() => {
    vi.resetModules();
    setActivePinia(createPinia());
    vi.stubGlobal('uni', {
        getStorageSync: () => '',
        setStorageSync: () => undefined,
    });
    ctrl.lookupRef = ref<unknown>(null);
    ctrl.fetchPokemonList = vi.fn(
        (_genId: number, names: { species: (id: number) => string | null } | null) => {
            const rows = roster();
            if (names) rows[0].name = names.species(rows[0].speciesId ?? rows[0].id) ?? rows[0].name;
            return Promise.resolve(rows);
        },
    );
});

describe('名称表晚于 merge 就绪', () => {
    it('lookup 在请求挂起期间就绪 → merge 后自动补一次带名称的重映射', async () => {
        const gate = deferred<IPokemonBaseModel[]>();
        ctrl.fetchPokemonList.mockReturnValueOnce(gate.promise).mockImplementation(
            (_genId: number, names: { species: (id: number) => string | null } | null) => {
                const rows = roster();
                if (names) rows[0].name = names.species(rows[0].speciesId ?? rows[0].id) ?? rows[0].name;
                return Promise.resolve(rows);
            },
        );

        const { usePokemonStore } = await import('@/store/pokemon');
        const store = usePokemonStore();

        const pending = store.fetchPokemon(9);
        // 首轮发起时 i18n 未就绪
        expect(ctrl.fetchPokemonList).toHaveBeenCalledTimes(1);
        expect(ctrl.fetchPokemonList.mock.calls[0][1]).toBeNull();

        // 请求挂起期间名称表就绪：watch 触发时 allPokemons 仍为空，重映射落空
        ctrl.lookupRef.value = { ready: true };
        await Promise.resolve();
        expect(ctrl.fetchPokemonList).toHaveBeenCalledTimes(1);

        gate.resolve(roster());
        await pending;
        await vi.waitFor(() => expect(ctrl.fetchPokemonList).toHaveBeenCalledTimes(2));

        // 第二次带名称解析器，且最终列表换成真实名称
        expect(ctrl.fetchPokemonList.mock.calls[1][1]).not.toBeNull();
        await vi.waitFor(() => expect(store.allPokemons[0].name).toBe('sp-1'));
    });
});
