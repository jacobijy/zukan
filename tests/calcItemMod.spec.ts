/**
 * 计算器道具倍率用例（`src/pages/calc/calc-options.ts::getItemMod`）
 *
 * 守护：类别道具（讲究头带/眼镜、力量头带/智慧眼镜）只对对应类别生效，
 * 类别不符时按未持有增伤处理（100 = 1x）；讲究围巾只加速度，伤害倍率恒 100。
 */
import { describe, expect, it } from 'vitest';
import { getItemMod, ITEM_OPTIONS } from '@/pages/calc/calc-options';

describe('getItemMod', () => {
    it('讲究头带只加物理，特殊招式不吃', () => {
        expect(getItemMod('choiceband', 'physical')).toBe(150);
        expect(getItemMod('choiceband', 'special')).toBe(100);
    });

    it('讲究眼镜只加特殊，物理招式不吃', () => {
        expect(getItemMod('choicespecs', 'special')).toBe(150);
        expect(getItemMod('choicespecs', 'physical')).toBe(100);
    });

    it('力量头带只加物理 / 智慧眼镜只加特殊', () => {
        expect(getItemMod('muscleband', 'physical')).toBe(110);
        expect(getItemMod('muscleband', 'special')).toBe(100);
        expect(getItemMod('wiseglasses', 'special')).toBe(110);
        expect(getItemMod('wiseglasses', 'physical')).toBe(100);
    });

    it('讲究围巾不增伤', () => {
        expect(getItemMod('choicescarf', 'physical')).toBe(100);
        expect(getItemMod('choicescarf', 'special')).toBe(100);
    });

    it('不分类别的道具对两类都生效', () => {
        expect(getItemMod('lifeorb', 'physical')).toBe(130);
        expect(getItemMod('lifeorb', 'special')).toBe(130);
        expect(getItemMod('experthand', 'physical')).toBe(120);
        expect(getItemMod('experthand', 'special')).toBe(120);
    });

    it('不传类别时保持原始倍率（光墙折算路径依赖旧行为）', () => {
        expect(getItemMod('choiceband')).toBe(150);
        expect(getItemMod('choicespecs')).toBe(150);
        expect(getItemMod('none')).toBe(100);
    });

    it('未知 id 回落 100', () => {
        expect(getItemMod('no-such-item', 'physical')).toBe(100);
    });

    it('类别道具都带 onlyCategory 声明（防止新道具漏标）', () => {
        for (const item of ITEM_OPTIONS) {
            if (['choiceband', 'choicespecs', 'muscleband', 'wiseglasses'].includes(item.id)) {
                expect(item.onlyCategory).toBeDefined();
            }
        }
    });
});
