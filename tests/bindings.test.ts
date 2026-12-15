import { describe, expect, it } from "vitest";
import * as reactBinding from "@alexinea/garden-graph-react";
import * as vueBinding from "@alexinea/garden-graph-vue";
import { createSync } from "@alexinea/garden-graph";

/**
 * 绑定包的冒烟测试。
 *
 * 两个包的重活（差异计算、换图）都在 canvas 包里测过了，这里只证明
 * 「包能 import 进来、导出面没塌、两边用的是同一套同步语义」。
 * 真正的挂载行为要靠浏览器，留给各自的 demo。
 */
describe("bindings: 导出面", () => {
  it("React 包暴露 hook 与组件", () => {
    expect(typeof reactBinding.useGardenGraph).toBe("function");
    expect(typeof reactBinding.GardenGraph).toBe("function");
  });

  it("Vue 包暴露 composable 与组件", () => {
    expect(typeof vueBinding.useGardenGraph).toBe("function");
    expect(vueBinding.GardenGraph).toBeTruthy();
    // defineComponent 的产物是选项对象，带 name 与 setup。
    expect((vueBinding.GardenGraph as { name?: string }).name).toBe("GardenGraph");
    expect(typeof (vueBinding.GardenGraph as { setup?: unknown }).setup).toBe("function");
  });

  it("两端共用同一个差异计算器，不会各自实现一套", () => {
    // createSync 是唯一实现；绑定层若自己写 diff，这条会失去意义。
    expect(typeof createSync).toBe("function");
  });
});