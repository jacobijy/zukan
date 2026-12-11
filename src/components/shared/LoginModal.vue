<template>
    <!--
        登录 / 注册弹窗。

        用法：
            <LoginModal v-model:visible="showLogin" @success="onLoggedIn" />

        - 通过 v-model:visible 或 :visible + @update:visible 双向绑定显示状态
        - 登录成功后触发 @success，父组件可关闭弹窗、刷新用户态
        - 注册成功后自动切换到登录 tab，并预填用户名（用户仅需再输一次密码）
    -->
    <view
        v-if="visible"
        class="login-mask"
        @touchmove.stop="preventTouchMove"
        @click.self="handleMaskClick"
    >
        <view class="login-modal" @click.stop>
            <!-- 关闭按钮 -->
            <view class="login-modal__close" @click="close">
                <!-- #ifdef MP-WEIXIN -->
                <text class="ic text-[16px]">{{ glyph('x') }}</text>
                <!-- #endif -->
                <!-- #ifndef MP-WEIXIN -->
                <svg data-ic="x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
                <!-- #endif -->
            </view>

            <!-- 顶部品牌 -->
            <view class="login-modal__brand">
                <PokeballLogo :size="56" variant="gold" class="login-modal__logo" />
                <text class="login-modal__title">{{ mode === 'login' ? t('login.welcomeTitle') : t('login.registerTitle') }}</text>
                <text class="login-modal__subtitle">
                    {{ mode === 'login' ? t('login.welcomeSub') : t('login.registerSub') }}
                </text>
            </view>

            <!-- 微信优先视图（仅微信小程序）：一键微信登录/注册，账号方式手动切换 -->
            <view v-if="view === 'wechat'" class="login-modal__wechat">
                <button
                    class="login-modal__wechat-btn"
                    :disabled="wechatBusy"
                    @click="onWechatLogin"
                >
                    <!-- #ifdef MP-WEIXIN -->
                    <text class="ic text-[20px]">{{ glyph('brand-weixin') }}</text>
                    <!-- #endif -->
                    <text>{{ wechatBusy ? t('common.processing') : t('login.wechatPrimary') }}</text>
                </button>
                <text class="login-modal__wechat-hint">{{ t('login.wechatHint') }}</text>

                <!-- 错误提示（微信视图仅小程序可达，图标只用小程序字体 glyph） -->
                <view v-if="wechatError" class="login-modal__error">
                    <!-- #ifdef MP-WEIXIN -->
                    <text class="ic shrink-0 text-[16px]">{{ glyph('info') }}</text>
                    <!-- #endif -->
                    <text>{{ wechatError }}</text>
                </view>

                <view class="login-modal__foot login-modal__foot--wechat">
                    <text class="login-modal__link" @click="switchToForm">{{ t('login.accountLogin') }}</text>
                </view>
            </view>

            <!-- 账号表单视图（其他平台默认；小程序下由「用户名 / 邮箱登录」切入） -->
            <template v-else>
            <!-- Tab 切换 -->
            <view class="login-modal__tabs">
                <view
                    class="login-modal__tab"
                    :class="mode === 'login' ? 'login-modal__tab--active' : ''"
                    @click="switchMode('login')"
                >
                    {{ t('login.tabLogin') }}
                </view>
                <view
                    class="login-modal__tab"
                    :class="mode === 'register' ? 'login-modal__tab--active' : ''"
                    @click="switchMode('register')"
                >
                    {{ t('login.tabRegister') }}
                </view>
                <view
                    class="login-modal__tab-indicator"
                    :style="{ transform: mode === 'login' ? 'translateX(0%)' : 'translateX(100%)' }"
                ></view>
            </view>

            <!-- 表单 -->
            <view class="login-modal__body">
                <!-- 用户名 / 邮箱 -->
                <view class="login-field">
                    <text class="login-field__label">{{ mode === 'login' ? t('login.identifierLabel') : t('login.usernameLabel') }}</text>
                    <input
                        v-model.trim="form.identifier"
                        class="login-field__input"
                        :placeholder="mode === 'login' ? t('login.idPlaceholder') : t('login.usernamePlaceholder')"
                        :disabled="loading"
                        maxlength="64"
                    />
                </view>

                <!-- 邮箱（仅注册） -->
                <view v-if="mode === 'register'" class="login-field">
                    <text class="login-field__label">{{ t('login.emailLabel') }}</text>
                    <input
                        v-model.trim="form.email"
                        class="login-field__input"
                        :placeholder="t('login.emailPlaceholder')"
                        :disabled="loading"
                        maxlength="128"
                        type="email"
                    />
                </view>

                <!-- 密码 -->
                <view class="login-field">
                    <text class="login-field__label">{{ t('login.passwordLabel') }}</text>
                    <view class="relative">
                        <input
                            v-model="form.password"
                            class="login-field__input login-field__input--with-suffix"
                            :placeholder="mode === 'login' ? t('login.passwordPlaceholderLogin') : t('login.passwordPlaceholderRegister')"
                            :password="!showPassword"
                            :disabled="loading"
                            maxlength="128"
                        />
                        <view class="login-field__suffix" @click="showPassword = !showPassword">
                            <!-- #ifdef MP-WEIXIN -->
                            <text v-if="showPassword" class="ic text-[16px]">{{ glyph('eye') }}</text>
                            <text v-else class="ic text-[16px]">{{ glyph('eye-off') }}</text>
                            <!-- #endif -->
                            <!-- #ifndef MP-WEIXIN -->
                            <svg v-if="showPassword" data-ic="eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4">
                                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                                <circle cx="12" cy="12" r="3"></circle>
                            </svg>
                            <!-- #endif -->
                            <!-- #ifndef MP-WEIXIN -->
                            <svg v-else data-ic="eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4">
                                <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a19.77 19.77 0 0 1 4.22-5.94"></path>
                                <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a19.77 19.77 0 0 1-3.17 4.19"></path>
                                <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"></path>
                                <line x1="1" y1="1" x2="23" y2="23"></line>
                            </svg>
                            <!-- #endif -->
                        </view>
                    </view>
                </view>

                <!-- 错误提示 -->
                <view v-if="errorMsg" class="login-modal__error">
                    <!-- #ifdef MP-WEIXIN -->
                    <text class="ic shrink-0 text-[16px]">{{ glyph('info') }}</text>
                    <!-- #endif -->
                    <!-- #ifndef MP-WEIXIN -->
                    <svg data-ic="info" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4 shrink-0">
                        <path d="M12 8h.01"></path>
                        <path d="M11 12h1v4h1"></path>
                        <circle cx="12" cy="12" r="9"></circle>
                    </svg>
                    <!-- #endif -->
                    <text>{{ errorMsg }}</text>
                </view>

                <!-- 提交按钮 -->
                <button
                    class="login-modal__submit"
                    :class="loading ? 'login-modal__submit--loading' : ''"
                    :disabled="loading || !canSubmit"
                    @click="onSubmit"
                >
                    <text v-if="!loading">{{ mode === 'login' ? t('login.submitLogin') : t('login.submitRegister') }}</text>
                    <text v-else>{{ t('common.processing') }}</text>
                </button>

                <!-- 第三方快捷登录（仅渲染平台支持且后端已启用的方式） -->
                <SocialLoginButtons :providers="visibleProviders" @success="onSocialSuccess" />

                <!-- 底部辅助 -->
                <view class="login-modal__foot">
                    <text v-if="mode === 'login'">
                        {{ t('login.noAccount') }}
                        <text class="login-modal__link" @click="switchMode('register')">{{ t('login.registerNow') }}</text>
                    </text>
                    <text v-else>
                        {{ t('login.haveAccount') }}
                        <text class="login-modal__link" @click="switchMode('login')">{{ t('login.loginNow') }}</text>
                    </text>
                </view>
            </view>
            </template>
        </view>
    </view>
</template>

<script lang="ts" setup>
import { computed, reactive, ref, watch } from 'vue';
import { preventTouchMove } from '@/utils/touch';
import { glyph } from '@/components/icon/glyphs';
import { useI18n } from 'vue-i18n';
import { authApi, AuthApiError } from '@/services/api';
import PokeballLogo from '@/components/shared/PokeballLogo.vue';
import SocialLoginButtons from '@/components/shared/SocialLoginButtons.vue';
import { detectPlatform } from '@/infra/platform';
import { selectVisibleProviders } from '@/services/platform/providerConfig';
import { getPlatformManager } from '@/services/platform/managers';
import { usePokemonStore } from '@/store/pokemon';
import { resetAccountScopedState } from '@/composables/useAccountScopedState';
import { notifySessionChange } from '@/services/session/sessionChange';

const { t } = useI18n();

type Mode = 'login' | 'register';

const props = withDefaults(
    defineProps<{
        visible: boolean;
        /** 默认打开哪个 tab；默认 'login' */
        defaultMode?: Mode;
        /** 点击遮罩是否关闭；默认 true */
        maskClosable?: boolean;
    }>(),
    { defaultMode: 'login', maskClosable: true }
);

const emit = defineEmits<{
    (e: 'update:visible', v: boolean): void;
    (e: 'success', payload: { mode: Mode; identifier: string }): void;
}>();

const mode = ref<Mode>(props.defaultMode);
const showPassword = ref(false);
const loading = ref(false);
const errorMsg = ref('');

const form = reactive({
    identifier: '',
    email: '',
    password: ''
});

// 打开时重置状态
watch(
    () => props.visible,
    (v) => {
        if (v) {
            mode.value = props.defaultMode;
            errorMsg.value = '';
            loading.value = false;
            showPassword.value = false;
            view.value = preferWechat ? 'wechat' : 'form';
            wechatError.value = '';
            wechatBusy.value = false;
        }
    }
);

const canSubmit = computed(() => {
    if (!form.identifier || !form.password) return false;
    if (mode.value === 'register' && !form.email) return false;
    return true;
});

// 平台在弹层生命周期内不变；探测一次即可。
// mp-weixin 的 weixin 为平台内建入口（见 providerConfig），该平台弹层默认微信优先。
const platform = detectPlatform();
const visibleProviders = selectVisibleProviders(platform);
const preferWechat = platform === 'mp-weixin' && visibleProviders.includes('weixin');

// wechat：微信一键优先视图（仅小程序）；form：账号密码表单（其余平台默认）。
const view = ref<'wechat' | 'form'>(preferWechat ? 'wechat' : 'form');
const wechatBusy = ref(false);
const wechatError = ref('');

/**
 * 登录 / 注册 / 第三方登录成功的统一出口：先重置账号域缓存，再从后端刷新账号收藏
 * （纯后端唯一来源，集中在此以覆盖所有登录入口与所有挂载页），最后通知父组件并关闭弹层。
 */
function reportSuccess(payload: { mode: Mode; identifier: string }) {
    // 必须早于 loadFavorites(true)：否则新账号的收藏会被旧账号数据覆盖，
    // 游客期间缓存的社区详情也会带着旧 viewer 进入新账号。
    resetAccountScopedState();
    void usePokemonStore().loadFavorites(true);
    // 广播会话变化：保活页面的登录态快照（如 NavBar 头像）据此刷新
    notifySessionChange();
    emit('success', payload);
    emit('update:visible', false);
}

// 第三方登录成功：token 已在 client 内落盘，复用与表单一致的成功/关闭流程。
function onSocialSuccess() {
    reportSuccess({ mode: mode.value, identifier: '' });
}

// 微信一键登录（小程序微信优先视图）：manager 拿 code → /auth/weixin，成功出口与表单一致。
async function onWechatLogin() {
    if (wechatBusy.value) return;
    wechatError.value = '';
    wechatBusy.value = true;
    try {
        await getPlatformManager().login('weixin');
        reportSuccess({ mode: mode.value, identifier: '' });
    } catch (err) {
        wechatError.value =
            err instanceof AuthApiError && err.code === 'UPSTREAM_UNAVAILABLE'
                ? t('account.upstreamError')
                : ((err as Error)?.message ?? t('login.fallbackError'));
    } finally {
        wechatBusy.value = false;
    }
}

function switchToForm() {
    if (wechatBusy.value) return;
    view.value = 'form';
    wechatError.value = '';
}

function switchMode(next: Mode) {
    if (loading.value || mode.value === next) return;
    mode.value = next;
    errorMsg.value = '';
}

function close() {
    if (loading.value || wechatBusy.value) return;
    emit('update:visible', false);
}

function handleMaskClick() {
    if (!props.maskClosable) return;
    close();
}

async function onSubmit() {
    if (loading.value || !canSubmit.value) return;

    // 前端预校验：与服务端 400 规则保持一致，避免多一次往返
    if (mode.value === 'register' && [...form.password].length < 8) {
        errorMsg.value = t('login.passwordTooShort');
        return;
    }

    errorMsg.value = '';
    loading.value = true;

    try {
        if (mode.value === 'register') {
            await authApi.register({
                username: form.identifier,
                email: form.email,
                password: form.password
            });
            // 注册成功 → 直接用同一凭据登录
            await authApi.login({
                identifier: form.identifier,
                password: form.password
            });
        } else {
            await authApi.login({
                identifier: form.identifier,
                password: form.password
            });
        }

        reportSuccess({ mode: mode.value, identifier: form.identifier });
    } catch (err) {
        if (err instanceof AuthApiError) {
            errorMsg.value = err.message;
        } else {
            errorMsg.value = (err as Error)?.message ?? t('login.fallbackError');
        }
    } finally {
        loading.value = false;
    }
}
</script>

<style lang="scss" scoped>
.login-mask {
    position: fixed;
    inset: 0;
    z-index: 2000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(24, 27, 34, 0.42);
    backdrop-filter: blur(6px);
    animation: fadeIn 0.18s ease-out;
}

.login-modal {
    position: relative;
    width: 100%;
    max-width: 380px;
    padding: 22px 22px 20px;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.82);
    border-radius: 28px;
    background: rgba(255, 255, 255, 0.96);
    box-shadow: 0 30px 60px rgba(24, 27, 34, 0.28),
                inset 0 1px 0 rgba(255, 255, 255, 0.9);
    animation: modalIn 0.24s cubic-bezier(0.2, 0.9, 0.3, 1.2);
}

.login-modal__close {
    position: absolute;
    top: 14px;
    right: 14px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 999px;
    color: #6f7481;
    background: #f1f3f8;
    cursor: pointer;
    transition: background-color 0.18s ease, transform 0.18s ease;
}

.login-modal__close:active {
    background: #e4e7ef;
    transform: scale(0.94);
}

.login-modal__brand {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-bottom: 16px;
    text-align: center;
}

.login-modal__logo {
    margin-bottom: 12px;
}

.login-modal__title {
    font-size: 20px;
    font-weight: 900;
    letter-spacing: -0.03em;
    color: #24262b;
}

.login-modal__subtitle {
    margin-top: 4px;
    font-size: 12px;
    font-weight: 600;
    color: #8a8f99;
}

.login-modal__wechat {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.login-modal__wechat-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 9px;
    width: 100%;
    height: 46px;
    margin-top: 2px;
    border: none;
    border-radius: 14px;
    color: #fff;
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 0.02em;
    background: #07c160;
    box-shadow: 0 12px 24px rgba(7, 193, 96, 0.26),
                inset 0 1px 0 rgba(255, 255, 255, 0.24);
    transition: transform 0.14s ease, opacity 0.18s ease;
}

.login-modal__wechat-btn::after {
    display: none;
}

.login-modal__wechat-btn:active:not(:disabled) {
    transform: scale(0.985);
    opacity: 0.92;
}

.login-modal__wechat-btn:disabled {
    opacity: 0.82;
}

.login-modal__wechat-hint {
    font-size: 12px;
    font-weight: 600;
    color: #8a8f99;
    text-align: center;
}

.login-modal__foot--wechat {
    margin-top: 4px;
}

.login-modal__tabs {
    position: relative;
    display: grid;
    grid-template-columns: 1fr 1fr;
    margin-bottom: 16px;
    padding: 4px;
    border-radius: 14px;
    background: #f1f3f8;
}

.login-modal__tab {
    position: relative;
    z-index: 2;
    padding: 8px 0;
    color: #8a8f99;
    font-size: 13px;
    font-weight: 800;
    text-align: center;
    cursor: pointer;
    transition: color 0.2s ease;
}

.login-modal__tab--active {
    color: #24262b;
}

.login-modal__tab-indicator {
    position: absolute;
    top: 4px;
    left: 4px;
    z-index: 1;
    width: calc(50% - 4px);
    height: calc(100% - 8px);
    border-radius: 10px;
    background: #fff;
    box-shadow: 0 2px 8px rgba(48, 55, 72, 0.08),
                inset 0 1px 0 rgba(255, 255, 255, 0.9);
    transition: transform 0.24s cubic-bezier(0.2, 0.9, 0.3, 1.1);
}

.login-modal__body {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.login-field__label {
    display: block;
    margin-bottom: 6px;
    padding-left: 4px;
    color: #6f7481;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
}

.login-field__input {
    width: 100%;
    height: 42px;
    padding: 0 14px;
    border: 1px solid #e1e4eb;
    border-radius: 14px;
    color: #24262b;
    font-size: 14px;
    font-weight: 600;
    background: #f8f9fc;
    box-shadow: inset 0 1px 0 #ffffff;
    outline: none;
    transition: border-color 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease;
}

.login-field__input::placeholder {
    color: #b4b8c0;
    font-weight: 500;
}

.login-field__input:focus {
    border-color: #357df4;
    background: #fff;
    box-shadow: 0 0 0 4px rgba(53, 125, 244, 0.12);
}

.login-field__input:disabled {
    color: #8d929c;
    background: #eef0f5;
    cursor: not-allowed;
}

.login-field__input--with-suffix {
    padding-right: 40px;
}

.login-field__suffix {
    position: absolute;
    top: 50%;
    right: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #8d929c;
    transform: translateY(-50%);
    cursor: pointer;
}

.login-modal__error {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 12px;
    color: #b0241c;
    font-size: 12px;
    font-weight: 700;
    background: rgba(240, 82, 69, 0.1);
    animation: shake 0.32s cubic-bezier(0.36, 0.07, 0.19, 0.97);
}

.login-modal__submit {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 46px;
    margin-top: 4px;
    border: none;
    border-radius: 14px;
    color: #fff;
    font-size: 14px;
    font-weight: 900;
    letter-spacing: 0.02em;
    background: linear-gradient(135deg, #73b7ff 0%, #357df4 58%, #275bd8 100%);
    box-shadow: 0 12px 24px rgba(53, 125, 244, 0.28),
                inset 0 1px 0 rgba(255, 255, 255, 0.36);
    cursor: pointer;
    transition: transform 0.14s ease, box-shadow 0.18s ease, opacity 0.18s ease;
}

.login-modal__submit::after {
    display: none;
}

.login-modal__submit:active:not(:disabled) {
    transform: scale(0.985);
    box-shadow: 0 6px 14px rgba(53, 125, 244, 0.24),
                inset 0 1px 0 rgba(255, 255, 255, 0.36);
}

.login-modal__submit:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}

.login-modal__submit--loading {
    opacity: 0.85;
}

.login-modal__foot {
    margin-top: 2px;
    color: #8a8f99;
    font-size: 12px;
    font-weight: 600;
    text-align: center;
}

.login-modal__link {
    color: #357df4;
    font-weight: 800;
    cursor: pointer;
}

.login-modal__link:active {
    color: #275bd8;
}

@keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
}

@keyframes modalIn {
    from {
        opacity: 0;
        transform: translateY(16px) scale(0.96);
    }
    to {
        opacity: 1;
        transform: translateY(0) scale(1);
    }
}

@keyframes shake {
    10%, 90% { transform: translateX(-1px); }
    20%, 80% { transform: translateX(2px); }
    30%, 50%, 70% { transform: translateX(-3px); }
    40%, 60% { transform: translateX(3px); }
}
</style>
