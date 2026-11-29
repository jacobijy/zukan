/**
 * 启动预取入口
 *
 * 由 `App.vue onLaunch` fire-and-forget 调用。职责：
 * 1. 并行拉 `<assetBase>/data/current.json`（release）与 `/api/v1/zukan/key`（DEK）
 * 2. release 与本地持久值不一致 → 清旧版本字节 + 写新值（`dek_version` 不参与）
 * 3. 预取最新一代的 gen bundle（缓存命中则 fetchDecrypted 内部 skip）
 *
 * release 未就绪（首次离线）时跳过所有远端资源预取；页面按既有网络错误路径降级。
 */
import { getKey } from '@/services/session/key';
import { isAuthenticated } from '@/services/session';
import { ensureEntryLayoutLoaded } from '@/services/entryLayout';
import { getAssetRelease, loadAssetRelease } from '@/services/resources/assetRelease';
import { resourceManager } from '@/services/resources/resourceManager';
import { resolveContentLang } from '@/services/i18n/languages';
import { useI18nStore } from '@/store/i18n';
import { usePokemonStore } from '@/store/pokemon';

/** 当前最新一代；后续加代次时同步 bump 或改成从后端下发 */
const LATEST_GEN_ID = 9;

export async function bootPrefetch(): Promise<void> {
    // 收藏已改为纯后端：清掉「本地优先」时代遗留的本地收藏 key（幂等，离线也执行）。
    uni.removeStorageSync('pokemonFavorites');

    // release 与 DEK 并行：两者互不依赖，release 决定远端路径 / 缓存前缀。
    const previousRelease = getAssetRelease();
    const releasePromise = loadAssetRelease();
    const keyPromise = getKey();

    try {
        const release = await releasePromise;

        // release 变化（含首次获取）→ 清旧 release 的字节缓存，再写新值。
        // `dek_version` 变化不影响这里。
        if (release && release !== previousRelease) {
            await resourceManager.pruneOtherVersions(release);
        }

        await keyPromise;

        // 已登录则从后端拉取账号收藏（未登录不发请求；点星触发登录后由 LoginModal 刷新）。
        if (isAuthenticated()) {
            usePokemonStore()
                .loadFavorites()
                .catch((err) => console.warn('[boot] favorites load failed', err));
        }

        // 入口卡片布局：主域公开 JSON，本地优先渲染，版本不一致才下载（永不 reject）。
        void ensureEntryLayoutLoaded();

        // release 未就绪（首次离线）：远端资源一个都不预取，页面按网络错误降级。
        if (!release) return;

        // 预取最新世代 + 用户内容语言名称组（inflight 去重；错误静默）。
        // 两者并发，互不依赖；i18n store 内部会用同一份内存缓存把名称映射到宝可梦列表。
        resourceManager.prefetchPokemonGen(LATEST_GEN_ID);
        // 全代进化树单文件 ~30KB，详情页必用；旧后端未产出时 404 被 silence 吞掉
        resourceManager.prefetchEvolution();
        const lang = resolveContentLang();
        resourceManager.prefetchI18nNames(lang);
        // 若首选语言非英文，同时预取英文基线（回落叠加需要）
        if (lang !== 'en') resourceManager.prefetchI18nNames('en');

        // 加载 i18n 查找表（命中上面的预取），完成后由 store/pokemon 侧 watch
        // i18n.lookup 自动把宝可梦占位名替换为真实名称。
        // 用静态引入（不能用动态 import）：小程序端动态 import 被错编成 `await "字符串"`，
        // 解构得到 undefined，`ensureLoaded()` 从未执行 → 名称组永不加载、卡片全是占位名。
        useI18nStore()
            .ensureLoaded()
            .catch((err) => console.warn('[boot] i18n 加载失败', err));
    } catch (err) {
        console.warn('[boot] prefetch skipped', err);
    }
}
