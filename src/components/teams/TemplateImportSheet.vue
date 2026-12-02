<template>
    <view v-if="visible" class="tpl-import-root">
        <view class="tpl-import-mask" @click="close" @touchmove.stop.prevent></view>

        <view class="tpl-import-panel" @touchmove.stop>
            <view class="tpl-import-header">
                <text class="tpl-import-title">{{ t('teams.addFromTemplate') }}</text>
                <button class="tpl-import-cancel" @click="close">{{ t('common.cancel') }}</button>
            </view>
            <text class="tpl-import-hint">{{ t('teams.templateImportHint') }}</text>

            <view v-if="store.needsLogin" class="tpl-import-login">
                <text class="tpl-import-login__text">{{ t('teams.templateImportLogin') }}</text>
                <button class="tpl-import-login__btn" @click="authGate.open()">
                    {{ t('templates.loginAction') }}
                </button>
            </view>

            <scroll-view scroll-y class="tpl-import-list">
                <TemplateListRow
                    v-for="rec in records"
                    :key="rec.id"
                    :record="rec"
                    :preview="store.previews[rec.id] ?? null"
                    show-ruleset
                    :disabled="isDisabled(rec)"
                    @select="onSelect(rec)"
                />
                <view v-if="!records.length && !loading" class="tpl-import-empty">
                    <text>{{ t('teams.templateImportEmpty') }}</text>
                </view>
                <view v-else-if="loading" class="tpl-import-empty">
                    <view class="tpl-import-spinner"></view>
                </view>
            </scroll-view>
        </view>
    </view>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import TemplateListRow from '@/components/templates/TemplateListRow.vue';
import { useTemplatesStore, type TemplateRecord } from '@/store/templates';
import { usePokemonStore } from '@/store/pokemon';
import { authGate } from '@/services/session/authGate';
import { resolvePokemonIdentity } from '@/services/pokemon';
import { identityFromModel, toTeamMember } from '@/services/teams/template-import';
import type { TeamMember, TeamRuleset } from '@/services/teams/team-model';
import type { TemplatePayload } from '@/services/templates/template-model';

const props = defineProps<{ visible: boolean; ruleset: TeamRuleset }>();
const emit = defineEmits<{
    'update:visible': [value: boolean];
    pick: [member: TeamMember];
}>();

const { t } = useI18n();
const store = useTemplatesStore();
const pokemonStore = usePokemonStore();

const loading = ref(false);
const resolvingId = ref<string | null>(null);

const records = computed(() => store.records);

function close(): void {
    emit('update:visible', false);
}

/** 已知 payload 且规则不一致 → 置灰（未知时点击后再判定）。 */
function payloadOf(rec: TemplateRecord): TemplatePayload | null {
    return rec.payload ?? store.previews[rec.id] ?? null;
}
function isDisabled(rec: TemplateRecord): boolean {
    const payload = payloadOf(rec);
    return payload !== null && payload.ruleset !== props.ruleset;
}

watch(
    () => props.visible,
    async (open) => {
        if (!open) return;
        loading.value = true;
        try {
            await store.load();
        } catch {
            uni.showToast({ title: t('teams.errorGeneric'), icon: 'none' });
        } finally {
            loading.value = false;
        }
    },
);

async function onSelect(rec: TemplateRecord): Promise<void> {
    if (resolvingId.value) return;
    resolvingId.value = rec.id;
    try {
        const template = await store.resolvePayload(rec.id);
        if (!template) {
            uni.showToast({ title: t('templates.errBadCode'), icon: 'none' });
            return;
        }
        if (template.ruleset !== props.ruleset) {
            uni.showToast({ title: t('teams.templateRulesetMismatch'), icon: 'none' });
            return;
        }
        const model = pokemonStore.getById(template.pokemon_id);
        const identity = model
            ? identityFromModel(model)
            : await resolvePokemonIdentity(template.pokemon_id);
        if (!identity) {
            uni.showToast({ title: t('teams.templateIdentityError'), icon: 'none' });
            return;
        }
        emit('pick', toTeamMember(template, identity));
        close();
    } catch {
        uni.showToast({ title: t('teams.errorGeneric'), icon: 'none' });
    } finally {
        resolvingId.value = null;
    }
}
</script>

<style lang="scss" scoped>
.tpl-import-root {
    position: fixed;
    inset: 0;
    z-index: 60;
}

.tpl-import-mask {
    position: absolute;
    inset: 0;
    background: rgba(20, 24, 34, 0.42);
}

.tpl-import-panel {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    display: flex;
    flex-direction: column;
    max-height: 72vh;
    padding: 14px 12px calc(12px + env(safe-area-inset-bottom));
    border-radius: 22px 22px 0 0;
    background: #ffffff;
    box-shadow: 0 -12px 32px rgba(28, 32, 44, 0.16);
    animation: tpl-import-slide-up 0.26s ease-out;
}

.tpl-import-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 4px;
}

.tpl-import-title {
    font-size: 16px;
    font-weight: 900;
    color: #24262b;
}

.tpl-import-cancel {
    margin: 0;
    padding: 4px 6px;
    color: #6f7682;
    font-size: 13px;
    font-weight: 700;
    background: transparent;

    &::after {
        border: none;
    }
}

.tpl-import-hint {
    display: block;
    padding: 4px 4px 8px;
    color: #9aa0ab;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.5;
}

.tpl-import-login {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin: 0 4px 8px;
    padding: 10px 12px;
    border-radius: 14px;
    background: #f6f7fa;
}

.tpl-import-login__text {
    flex: 1;
    min-width: 0;
    color: #6f7682;
    font-size: 12px;
    font-weight: 700;
}

.tpl-import-login__btn {
    flex-shrink: 0;
    margin: 0;
    padding: 6px 12px;
    border-radius: 999px;
    color: #ffffff;
    font-size: 12px;
    font-weight: 800;
    background: linear-gradient(135deg, #ff8a7e, #e04f47);

    &::after {
        border: none;
    }

    &:active {
        opacity: 0.85;
    }
}

.tpl-import-list {
    flex: 1;
    min-height: 120px;
    overflow: hidden;
}

.tpl-import-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 40px 0;
    color: #9aa0ab;
    font-size: 13px;
    font-weight: 600;
}

.tpl-import-spinner {
    width: 22px;
    height: 22px;
    border: 2px solid #e5e8ef;
    border-top-color: #e04f47;
    border-radius: 50%;
    animation: tpl-import-spin 0.8s linear infinite;
}

@keyframes tpl-import-slide-up {
    from {
        transform: translateY(24px);
        opacity: 0.6;
    }
    to {
        transform: translateY(0);
        opacity: 1;
    }
}

@keyframes tpl-import-spin {
    to {
        transform: rotate(360deg);
    }
}
</style>
