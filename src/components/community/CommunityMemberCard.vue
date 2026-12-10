<template>
    <view class="community-member">
        <EncryptedSprite
            :pokemon-id="formId"
            variant="front"
            :preview="false"
            :has-sprite="speciesModel?.hasSprite"
            img-class="h-9 w-9"
            skeleton-class="h-9 w-9"
        />
        <view class="community-member__body">
            <view class="community-member__identity">
                <view class="community-member__head">
                    <text class="community-member__name">{{ displayName }}</text>
                    <text v-if="formText" class="community-member__form">{{ formText }}</text>
                </view>
                <text class="community-member__nature">{{ natureText || t('teams.none') }}</text>
            </view>
            <view v-if="member.moves.length" class="community-member__moves">
                <SelectedMoveChip v-for="m in member.moves" :key="m" :move-id="m" :type="typeOfMove(m)" :bordered="false" />
            </view>
            <text v-else class="community-member__empty">{{ t('teams.none') }}</text>
        </view>
    </view>
</template>

<script lang="ts" setup>
/**
 * 公开队伍详情的紧凑成员卡：立绘小图标 + 名称 / 形态 / 性格 / 招式，
 * 不展示加点。名称与性格按当前语言从 bundle 解析（数据里只存稳定 id / slug）。
 */
import { computed, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import EncryptedSprite from '@/components/sprite/EncryptedSprite.vue';
import SelectedMoveChip from '@/components/teams/SelectedMoveChip.vue';
import { useI18nStore } from '@/store/i18n';
import { usePokemonStore } from '@/store/pokemon';
import { loadMovePoolForForm } from '@/services/teams/member-options';
import { NATURES } from '@/pages/statcalc/statcalc-options';
import type { TeamMember } from '@/services/teams/team-model';

const props = defineProps<{ member: TeamMember }>();

const { t } = useI18n();
const i18nStore = useI18nStore();
const pokemonStore = usePokemonStore();

const formId = computed(() => props.member.form_id ?? props.member.species_id);
const speciesModel = computed(() => pokemonStore.getById(formId.value));
const displayName = computed(
    () => i18nStore.speciesName(props.member.species_id) ?? `#${props.member.species_id}`,
);
const formText = computed(() => (props.member.form_id ? i18nStore.formLabel(props.member.form_id) : null) ?? '');

const natureText = computed(() => {
    const n = NATURES.find((x) => x.slug === props.member.nature);
    return n ? (i18nStore.natureName(n.pokeId) ?? '') : '';
});

// 招式属性用于 chip 配色；按形态懒加载一次，失败时回落 normal。
const pool = shallowRef<MoveRecord[]>([]);
let loadedFor: number | null = null;

async function ensurePool(id: number): Promise<void> {
    if (loadedFor === id) return;
    loadedFor = id;
    try {
        pool.value = await loadMovePoolForForm(id);
    } catch {
        loadedFor = null;
    }
}
watch(formId, (id) => void ensurePool(id), { immediate: true });

function typeOfMove(id: number): string | undefined {
    return pool.value.find((r) => r.id === id)?.type;
}
</script>

<style lang="scss" scoped>
.community-member {
    display: flex;
    align-items: center;
    gap: 7px 8px;
    padding: 6px 12px;
    border: 1px solid #eef0f4;
    border-radius: 14px;
    background: #ffffff;
    box-shadow: 0 4px 12px rgba(48, 55, 72, 0.04);
}

.community-member__body {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.community-member__identity {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
}

.community-member__head {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
}

.community-member__name {
    overflow: hidden;
    min-width: 0;
    font-size: 14px;
    font-weight: 800;
    color: #24262b;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.community-member__form {
    overflow: hidden;
    min-width: 0;
    font-size: 10px;
    font-weight: 700;
    color: #9aa0ab;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.community-member__nature {
    align-self: flex-start;
    padding: 1px 8px;
    border-radius: 8px;
    font-size: 11px;
    font-weight: 700;
    color: #6f7682;
    background: #f4f6f9;
}

.community-member__moves {
    display: grid;
    flex: 0 1 auto;
    max-width: 72%;
    grid-template-columns: repeat(2, minmax(0, max-content));
    gap: 7px 8px;
    align-content: center;
    align-items: start;
}

.community-member__empty {
    font-size: 11px;
    font-weight: 600;
    color: #9aa0ab;
}
</style>
