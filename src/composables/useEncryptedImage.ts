/**
 * 加密图片加载生命周期 composable。
 *
 * 把 `EncryptedSprite` 里那套「视口感知懒加载 + 离屏取消 + 引用计数配对」抽成
 * 与种类无关的逻辑，宝可梦立绘（pokemon）与道具图标（item）共用。引擎差异
 * 见 `spriteCache.ts` / `itemImage.ts`；渐进式加载与 404 回落在 `spriteLoader.ts`。
 *
 * 改这里后要 `pnpm dev:mp:watch` 跑一次让 mp-weixin 产物更新；
 * 若 watch 没检测到，`--stop` 后重启（已知偶发漏检）。
 *
 * （远端路径 / 缓存 / 调度）在 `spriteCache` / `itemImage` 里，这里只负责：
 *
 * - 进视口附近（提前 200px）才开始下载解密，首屏不把不可见的图也一起解了；
 * - observer **不是一次性的**：滑出视口且没下完就 abort 让出并发槽，重新进视口再来；
 * - 拿到 Blob URL 后登记引用，卸载 / id 变化时归还（引擎按引用计数决定能否淘汰）；
 * - 不支持 IntersectionObserver（小程序 / 老浏览器）或传 `eager` 时退化为立即加载。
 *
 * 「先低清后高清」与「404 回落链」的编排不在这里，而在
 * `services/resources/spriteLoader.ts`（纯函数，无 Vue 依赖，可在 node 测试环境
 * 直接跑）。本文件只把它的结果映射成渲染状态。道具走同一条路径，只是 plan 退化
 * 为「无 preview、单项 chain」。
 *
 * 返回的状态交给组件渲染：`blobUrl` 有值显示图片；`loading` 为真显示骨架；
 * 两者都否（`failed`）显示组件自己的兜底图 / 占位盒。
 */
import { ref, nextTick, onMounted, onUnmounted, watch, getCurrentInstance, type Ref } from 'vue';
import { acquireSprite, releaseSprite } from '@/services/resources/spriteCache';
import { acquireItemIcon, releaseItemIcon } from '@/services/resources/itemImage';
import { isImageAbortError } from '@/services/resources/imageCache';
import { loadSpriteChain } from '@/services/resources/spriteLoader';
import {
    getSpriteHint,
    recordResolvedVariant,
    recordNoPreview,
    recordNoSprite,
    forgetSprite,
} from '@/services/resources/spriteAvailability';
import { BinaryRequestError } from '@/services/http';
import { isSameImageTarget, type ImageTarget } from '@/services/resources/imageTarget';
import type { ImageKind } from '@/services/resources/imageKind';

export interface EncryptedImageState {
    blobUrl: Ref<string | null>;
    /** 没有最终结果时为真；离屏取消后保持为真（等下次进视口重试，仍显示骨架） */
    loading: Ref<boolean>;
    /** 真失败（含全链 404 无资源）；离屏取消不算 */
    failed: Ref<boolean>;
    /** 挂到根元素上供 IntersectionObserver 观察 */
    wrapperRef: Ref<unknown>;
}

// 视口观察能力：H5 用标准 IntersectionObserver；微信小程序用
// uni.createIntersectionObserver；两者都没有才退化为立即加载。
const supportsIntersectionObserver = typeof IntersectionObserver !== 'undefined';
const supportsWxIntersectionObserver =
    !supportsIntersectionObserver && typeof uni !== 'undefined' && typeof uni.createIntersectionObserver === 'function';

interface UseEncryptedImageOptions {
    kind: ImageKind;
    /** 资源 id（pokemonId / itemId），响应式 */
    id: () => number;
    /** pokemon 的 variant（home/shiny/…）；item 可省略 */
    variant?: () => string;
    /** 关掉懒加载、挂载即下载（详情页主图这类必然可见的场景） */
    eager?: () => boolean;
    /** 低清先行 variant（如 `front`）；返回 null 关掉渐进式 */
    preview?: () => string | null;
    /** 主 variant 404 后的尝试顺序（含主 variant 自身）；缺省只试主 variant */
    chain?: () => string[];
    /** 数据层已知没图（`hasSprite === false`）：不发请求，直接判失败 */
    skip?: () => boolean;
    /** 日志前缀，便于排障 */
    logTag?: string;
    /** 微信视口观察用的根节点 selector（关联组件实例后只在组件内查找，故根节点的静态 class 即可，如 '.sprite-wrapper'） */
    rootSelector?: string;
}

function acquire(
    kind: ImageKind,
    id: number,
    variant: string,
    priority: number,
    signal: AbortSignal | undefined,
): Promise<string> {
    return kind === 'pokemon' ? acquireSprite(id, variant, { signal, priority }) : acquireItemIcon(id, { signal });
}

function release(kind: ImageKind, id: number, variant: string): void {
    if (kind === 'pokemon') releaseSprite(id, variant);
    else releaseItemIcon(id);
}

function isNotFound(err: unknown): boolean {
    return err instanceof BinaryRequestError && err.statusCode === 404;
}

export function useEncryptedImage(options: UseEncryptedImageOptions): EncryptedImageState {
    const {
        kind,
        id: getId,
        variant: getVariant,
        eager: getEager,
        preview: getPreview,
        chain: getChain,
        skip: getSkip,
        rootSelector,
        logTag = 'EncryptedImage',
    } = options;

    const curVariant = (): string => getVariant?.() ?? 'icon';
    const isEager = (): boolean => getEager?.() ?? false;

    const blobUrl = ref<string | null>(null);
    const loading = ref(true);
    const failed = ref(false);
    const wrapperRef = ref<unknown>(null);
    // 组件实例须在 setup 同步期捕获：startWxObserving 经 nextTick 异步执行，
    // 那时再调 getCurrentInstance() 会返回 null
    const currentInstance = getCurrentInstance();
    /**
     * 当前**由本 composable 持有**引用的图。
     *
     * 加载途中的 preview 引用归 `loadSpriteChain` 所有，不进这里 —— 两边都记的话，
     * 「preview 已上屏 → 组件卸载」会走成 `releaseHeld()` 与 `loadSpriteChain` 各
     * 归还一次，把别人的引用扣成 0 导致在屏图被 revoke（裂图）。所有权在
     * `loadSpriteChain` 返回的那一刻单向移交给这里。
     */
    let held: { id: number; variant: string } | null = null;
    /**
     * 上一次**成功加载完成**的目标（非响应式）。观察回调按它判重，而不是按
     * `blobUrl` 是否存在 —— 换目标时旧图刻意保留在 `<image>` 上防闪烁，
     * 用 blobUrl 判重会把新目标误判为「已加载」，永远不换图。
     *
     * 只在三种终态写入：高清到手、仅低清回落（仍算有图）、确认无资源；
     * 解密失败置 null（下次进视口重试）。
     */
    let loadedTarget: ImageTarget | null = null;
    const isCurrentTargetLoaded = (): boolean => isSameImageTarget(loadedTarget, getId(), curVariant());
    // H5 IntersectionObserver 与微信 uni observer 的 observe 签名不同，统一按 any 持有
    let observer: any = null;
    /** 组件已卸载：异步回来后不要再写 ref，也要立刻归还引用 */
    let disposed = false;
    /** 在途请求的取消句柄；null 表示当前没有在跑 */
    let controller: AbortController | null = null;

    function releaseHeld(): void {
        if (!held) return;
        release(kind, held.id, held.variant);
        held = null;
    }

    /** 中止在途下载（滑出视口 / 卸载 / id 变化） */
    function abortInflight(): void {
        controller?.abort();
        controller = null;
    }

    async function load(targetId: number, targetVariant: string): Promise<void> {
        loading.value = true;
        failed.value = false;

        // id 尚未就绪（详情页 onLoad 前 id 为 0）：不起请求，等 watch 带真实 id 再来
        if (!targetId || targetId <= 0) {
            releaseHeld();
            blobUrl.value = null;
            loadedTarget = null;
            return;
        }

        // 数据层已判定这个形态没有正面立绘 —— 直接落兜底，省一次必然 404 的往返
        if (getSkip?.()) {
            releaseHeld();
            blobUrl.value = null;
            failed.value = true;
            loading.value = false;
            loadedTarget = { id: targetId, variant: targetVariant };
            return;
        }

        // 上一轮实测过「整条回落链都没图」（跨刷新记录）—— 同样一个请求都不发。
        // 与 `skip` 的区别：那个来自后端打包时的 hasSprite，这个来自前端运行时实测。
        const hint = kind === 'pokemon' ? getSpriteHint(targetId, targetVariant) : null;
        if (hint?.noSprite) {
            releaseHeld();
            blobUrl.value = null;
            failed.value = true;
            loading.value = false;
            loadedTarget = { id: targetId, variant: targetVariant };
            return;
        }

        const ac = typeof AbortController === 'function' ? new AbortController() : null;
        controller = ac;

        /** 目标变了 / 组件没了：spriteLoader 据此提前收手并归还引用 */
        const isStale = (): boolean => disposed || targetId !== getId() || targetVariant !== curVariant();

        try {
            const result = await loadSpriteChain(
                {
                    preview: getPreview?.() ?? null,
                    chain: getChain?.() ?? [targetVariant],
                },
                {
                    acquire: (variant, priority) => acquire(kind, targetId, variant, priority, ac?.signal),
                    release: (variant) => release(kind, targetId, variant),
                    isStale,
                    // 跨刷新记录只对 sprite 有意义（道具无 variant、无回落链）
                    hint: hint
                        ? {
                              resolved: hint.resolved,
                              noPreview: hint.noPreview,
                              onResolved: (resolved) => recordResolvedVariant(targetId, targetVariant, resolved),
                              onNoPreview: () => recordNoPreview(targetId, targetVariant),
                              onNoSprite: () => recordNoSprite(targetId, targetVariant),
                              forget: () => forgetSprite(targetId, targetVariant),
                          }
                        : undefined,
                    onPreview: (previewRef) => {
                        // 低清先上屏：此刻就收起骨架，整屏在几十毫秒内点亮。
                        // 只改渲染状态，**不碰 `held`** —— 这一段的引用仍归
                        // loadSpriteChain 管，它会在 stale / 换高清时自己归还。
                        blobUrl.value = previewRef.url;
                        loading.value = false;
                    },
                    isNotFound,
                },
            );

            if (result.status === 'stale') {
                // 引用已由 loadSpriteChain 全部归还，这里什么都不持有
                return;
            }

            if (result.status === 'missing') {
                if (result.preview) {
                    // 高清全 404 但低清有（罕见）：留着低清，好过灰占位。
                    // 所有权在此移交，卸载时由 releaseHeld 归还。
                    releaseHeld();
                    held = { id: targetId, variant: result.preview.variant };
                    blobUrl.value = result.preview.url;
                } else {
                    console.warn(`[${logTag}] 无资源:`, kind, targetId, targetVariant);
                    releaseHeld();
                    blobUrl.value = null;
                    failed.value = true;
                }
                // 「确认无资源」也是终态：同一目标重复进视口不再重发整条回落链
                loadedTarget = { id: targetId, variant: targetVariant };
                return;
            }

            // 高清到手：接管它的引用，归还上一轮的旧图与这一轮的 preview
            releaseHeld();
            held = { id: targetId, variant: result.full.variant };
            blobUrl.value = result.full.url;
            if (result.preview) release(kind, targetId, result.preview.variant);
            loadedTarget = { id: targetId, variant: targetVariant };
            // 拿到图了，不必再观察
            observer?.disconnect();
            observer = null;
        } catch (err) {
            if (disposed) return;
            // 主动取消是正常路径（滑出视口）：保持骨架屏，等下次进视口重来
            if (isImageAbortError(err) || (err instanceof BinaryRequestError && err.aborted)) return;
            console.error(`[${logTag}] 解密失败:`, kind, targetId, targetVariant, err);
            releaseHeld();
            blobUrl.value = null;
            failed.value = true;
            // 真失败不记目标，下次进视口重新尝试
            loadedTarget = null;
        } finally {
            if (controller === ac) controller = null;
            // 取消后仍留在 loading 态（骨架屏），只有成功 / 真失败才收起
            if (!disposed && (blobUrl.value || failed.value)) loading.value = false;
        }
    }

    /** 拿到真实 DOM 元素；uni-app 的 `view` 在 H5 下是组件包装，需取 `$el` */
    function resolveEl(): HTMLElement | null {
        const raw = wrapperRef.value;
        if (!raw) return null;
        if (raw instanceof HTMLElement) return raw;
        const el = (raw as { $el?: unknown }).$el;
        return el instanceof HTMLElement ? el : null;
    }

    /**
     * 微信小程序：观察组件根节点。
     *
     * **必须走组件实例自带的 createIntersectionObserver**（uni-mp-weixin 的
     * `initComponentInstance` 把 MP_METHODS 直接绑到组件 ctx，闭包里的
     * `ctx.$scope` 是 wx 原生 Component 实例；调它等价于
     * `this.createIntersectionObserver(...)`，选择器作用域限定在本组件）。
     *
     * 两种「不这么写」的坑，都踩过：
     * - 传 Vue proxy：uni 的 API wrapper 会先跑 `processArgs()`，对
     *   `PublicInstanceProxy` 做 `for (const key in ...)` 枚举，触发 Vue 的
     *   `Avoid app logic that relies on enumerating keys on a component
     *   instance` 警告；生产模式 ownKeys 返回空数组，proxy 被当成空对象传给
     *   wx，observer 找不到节点。
     * - 传 null（页面级）：wx 页面级 observer 的选择器跨不过自定义组件边界，
     *   选不到组件根 `.sprite-wrapper`，回调永不触发（现象：
     *   `Node ".sprite-wrapper" is not found`，懒加载彻底失效）。
     */
    function startWxObserving(): void {
        // uni-mp-weixin 把 `createIntersectionObserver` 直接绑到组件 ctx
        // （initComponentInstance），调它等价于 `this.createIntersectionObserver(...)`，
        // 选择器作用域限定在本组件。ctx 是 Vue 内部字段，用 cast 断言。
        const ctx: {
            createIntersectionObserver?: (options: { thresholds: number[] }) => any;
        } | null = currentInstance ? (currentInstance as unknown as { ctx: Record<string, unknown> }).ctx : null;

        const ob: any =
            typeof ctx?.createIntersectionObserver === 'function'
                ? ctx.createIntersectionObserver({ thresholds: [0, 0.01] })
                : (uni as any).createIntersectionObserver(null, {
                      thresholds: [0, 0.01],
                      enablePageScrollObserver: true,
                  });

        // 提前 200px 起跑，滚动时看不到骨架
        ob.relativeToViewport({ top: 200, bottom: 200 });
        if (!rootSelector) throw new Error('微信视口观察需要 rootSelector');
        ob.observe(rootSelector, (res: { intersectionRatio: number }) => {
            if (res.intersectionRatio > 0) {
                // 当前目标已加载（旧图可能还在屏上）或已有在途请求 → 不重复起跑
                if (isCurrentTargetLoaded() || controller) return;
                void load(getId(), curVariant());
            } else {
                // 划走且还没下完 —— 让出槽位
                abortInflight();
            }
        });
        observer = ob;
    }

    function startObserving(): void {
        // 微信小程序 IntersectionObserver（按 selector，需等节点就绪）
        if (supportsWxIntersectionObserver) {
            void nextTick(() => startWxObserving());
            return;
        }

        const el = resolveEl();

        // 老浏览器 / 无任何观察能力：退化为立即加载
        if (!el || !supportsIntersectionObserver) {
            void load(getId(), curVariant());
            return;
        }

        observer = new IntersectionObserver(
            (entries) => {
                const visible = entries.some((e) => e.isIntersecting);
                if (visible) {
                    // 已有当前目标的图或已在跑就别重复起跑；旧目标留下的 blobUrl 不算
                    if (isCurrentTargetLoaded() || controller) return;
                    void load(getId(), curVariant());
                } else {
                    // 划走了且还没下完 —— 让出槽位给当前视口
                    abortInflight();
                }
            },
            // 提前 200px 起跑，滚动时不至于看到骨架屏
            { rootMargin: '200px' },
        );
        observer.observe(el);
    }

    onMounted(() => {
        if (isEager()) {
            void load(getId(), curVariant());
            return;
        }
        startObserving();
    });

    // 列表复用同一组件实例时（key 变化以外的场景）跟着目标重新加载
    watch(
        () => [getId(), curVariant()] as const,
        ([nextId, nextVariant], [prevId, prevVariant]) => {
            if (nextId === prevId && nextVariant === prevVariant) return;
            // 关键：**不**立刻清空 blobUrl、**不** releaseHeld。
            // mp-weixin 把 scoped-slot 内容编译成父侧 wx:for 且 wx:key 固定为位置索引 i0
            // （与子组件 <slot> 上的 :key 无关），故虚拟列表滚动时同一 <image> 实例会
            // 连续换 id。若这里置 null，<image> 被拆成骨架、下一帧再换新图 = 闪烁；
            // 保留旧 url，原生 <image> 会一直显示旧内容直到新图就绪，load() 成功时才
            // releaseHeld() 旧图并替换 url，全程没有空白帧。旧引用由 held 保留、不会被 revoke。
            abortInflight();
            failed.value = false;
            // 已在观察中的话让新的一轮接管
            observer?.disconnect();
            observer = null;
            if (isEager()) {
                void load(nextId, nextVariant);
            } else {
                startObserving();
            }
        },
    );

    onUnmounted(() => {
        disposed = true;
        observer?.disconnect();
        observer = null;
        // 在途下载没意义了，中止以腾出槽位给还在屏上的卡片
        abortInflight();
        // 归还引用 —— 缓存条目保留（下次秒开），refs 归零后才允许被 LRU 撤销
        releaseHeld();
    });

    return { blobUrl, loading, failed, wrapperRef };
}
