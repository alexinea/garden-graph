/**
 * 拖拽 / 钉住的真浏览器烟测：headless Chrome 里打开 sample/live.html，
 * 用 CDP 发真实的鼠标事件把一个节点拖走，再双击把它解除。
 *
 * 依赖 Node 22 自带的 `fetch` 与 `WebSocket`，不引第三方包。
 * 前置：`pnpm build && node tools/serve.mjs`。
 *
 *   node tools/interaction-smoke.mjs [baseUrl]
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.argv[2] ?? "http://127.0.0.1:4173";
const PORT = 9334;

const problems = [];
const check = (ok, label) => {
  if (ok) console.log(`  PASS ${label}`);
  else {
    console.log(`  FAIL ${label}`);
    problems.push(label);
  }
};

function launchChrome() {
  const profile = mkdtempSync(join(tmpdir(), "gg-drag-smoke-"));
  const child = spawn(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--window-size=1200,860",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  return { child, profile };
}

async function pageSocket() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
      const page = list.find((item) => item.type === "page");
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      // 还没起来，继续等。
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("chrome 调试端口没起来");
}

class Cdp {
  #ws;
  #id = 0;
  #pending = new Map();

  static async connect(url) {
    const client = new Cdp();
    client.#ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      client.#ws.addEventListener("open", resolve, { once: true });
      client.#ws.addEventListener("error", reject, { once: true });
    });
    client.#ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      const entry = client.#pending.get(message.id);
      if (!entry) return;
      client.#pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message));
      else entry.resolve(message.result);
    });
    return client;
  }

  send(method, params = {}) {
    const id = ++this.#id;
    this.#ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }));
  }

  async eval(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  }

  close() {
    this.#ws.close();
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function mouse(cdp, type, x, y, clickCount = 1) {
  await cdp.send("Input.dispatchMouseEvent", {
    type,
    x,
    y,
    button: "left",
    buttons: type === "mouseReleased" ? 0 : 1,
    clickCount,
  });
}

/** 节点中心在页面坐标里的位置（画布有页眉，所以加 rect 偏移）。 */
function nodeScreen(cdp, id) {
  return cdp.eval(`(() => {
    const g = globalThis.__garden;
    const r = g.canvas.getBoundingClientRect();
    const n = g.scene.byId.get(${JSON.stringify(id)});
    return { x: r.left + g.camera.x + n.x * g.camera.scale, y: r.top + g.camera.y + n.y * g.camera.scale };
  })()`);
}

function nodeWorld(cdp, id) {
  return cdp.eval(`(() => {
    const n = globalThis.__garden.scene.byId.get(${JSON.stringify(id)});
    return { x: n.x, y: n.y };
  })()`);
}

const { child, profile } = launchChrome();
let cdp;
try {
  cdp = await Cdp.connect(await pageSocket());
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Page.navigate", { url: `${BASE}/sample/live.html` });

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await sleep(200);
    if (await cdp.eval("Boolean(globalThis.__garden && globalThis.__garden.scene.nodes.length)")) {
      ready = true;
      break;
    }
  }
  if (!ready) throw new Error("live.html 里的引擎没就绪");
  await sleep(500);

  const id = await cdp.eval(
    "globalThis.__garden.scene.nodes.slice().sort((a, b) => b.degree - a.degree)[0].id",
  );
  console.log(`\n拖拽与钉住（真浏览器，节点 ${id}）`);

  const before = await nodeWorld(cdp, id);
  const cameraBefore = await cdp.eval("({ ...globalThis.__garden.camera })");
  const start = await nodeScreen(cdp, id);

  // 悬停：宿主 DOM 浮层跟着 onHover 出现；按下指针即收起
  await mouse(cdp, "mouseMoved", start.x, start.y);
  await sleep(250);
  const tipVisible = await cdp.eval("document.getElementById('tip').classList.contains('is-visible')");
  const tipText = await cdp.eval("document.getElementById('tip').textContent");
  check(tipVisible, "悬停节点时浮层出现");
  check(tipText.length > 0 && tipText.includes("度"), `浮层内容来自命中的节点（${tipText}）`);

  await mouse(cdp, "mouseMoved", 12, 120);
  await sleep(200);
  check(
    !(await cdp.eval("document.getElementById('tip').classList.contains('is-visible')")),
    "移到空白处浮层收起",
  );

  await mouse(cdp, "mouseMoved", start.x, start.y);
  await sleep(200);
  await mouse(cdp, "mousePressed", start.x, start.y);
  await sleep(120);
  check(
    !(await cdp.eval("document.getElementById('tip').classList.contains('is-visible')")),
    "按下指针开始拖拽时浮层收起",
  );
  await mouse(cdp, "mouseMoved", start.x + 30, start.y + 20);
  await mouse(cdp, "mouseMoved", start.x + 60, start.y + 40);
  await mouse(cdp, "mouseReleased", start.x + 60, start.y + 40);
  await sleep(400);

  const dragged = await nodeWorld(cdp, id);
  const cameraAfter = await cdp.eval("({ ...globalThis.__garden.camera })");
  const scale = cameraBefore.scale;
  check(await cdp.eval(`globalThis.__garden.pinned.has(${JSON.stringify(id)})`), "拖动后节点被钉住");
  check(
    Math.abs(dragged.x - before.x - 60 / scale) < 0.01 && Math.abs(dragged.y - before.y - 40 / scale) < 0.01,
    `节点落在指针放下的位置（Δworld ${(dragged.x - before.x).toFixed(4)}, ${(dragged.y - before.y).toFixed(4)}）`,
  );
  check(
    Math.abs(cameraAfter.x - cameraBefore.x) < 1e-6 &&
      Math.abs(cameraAfter.y - cameraBefore.y) < 1e-6 &&
      Math.abs(cameraAfter.scale - cameraBefore.scale) < 1e-9,
    "拖节点时相机不动",
  );
  check(
    (await cdp.eval("document.getElementById('meta').textContent")).includes("已钉住 1"),
    "状态栏显示已钉住 1",
  );

  // 切到列阵：钉住的节点留在原地，其余节点重排。
  await cdp.eval(`document.querySelectorAll('button').forEach((b) => {
    if (b.textContent.trim() === '列阵') b.click();
  }); true`);
  await sleep(500);
  const afterMode = await nodeWorld(cdp, id);
  check(
    Math.abs(afterMode.x - dragged.x) < 1e-4 && Math.abs(afterMode.y - dragged.y) < 1e-4,
    "切到列阵后钉住坐标不变",
  );

  // 双击节点：解除钉住，回到布局坐标。
  const target = await nodeScreen(cdp, id);
  await mouse(cdp, "mouseMoved", target.x, target.y);
  await mouse(cdp, "mousePressed", target.x, target.y, 1);
  await mouse(cdp, "mouseReleased", target.x, target.y, 1);
  await mouse(cdp, "mousePressed", target.x, target.y, 2);
  await mouse(cdp, "mouseReleased", target.x, target.y, 2);
  await sleep(400);

  check((await cdp.eval("globalThis.__garden.pinned.size")) === 0, "双击解除钉住");
  const released = await nodeWorld(cdp, id);
  check(
    Math.abs(released.x - dragged.x) > 0.01 || Math.abs(released.y - dragged.y) > 0.01,
    "解除后节点回到布局位置",
  );

  // 头像与 overlay 钩子（回移 #3）：宿主画头像与 0.9s 扩散气泡，引擎负责裁圆、半径与压暗。
  console.log("\n头像与 overlay（真浏览器）");
  const beforeAvatars = await cdp.eval("({ ...window.__avatarDemo })");
  await cdp.eval(`(() => {
    const button = document.getElementById('avatars');
    button.click();
    return button.getAttribute('aria-pressed');
  })()`);
  await sleep(160);
  const during = await cdp.eval(
    "({ ...window.__avatarDemo, pressed: document.getElementById('avatars').getAttribute('aria-pressed') })",
  );
  check(during.pressed === "true", "头像开关按下");
  check(
    during.avatarPolls > beforeAvatars.avatarPolls,
    `avatar 钩子逐节点被询问（+${during.avatarPolls - beforeAvatars.avatarPolls}）`,
  );
  check(during.bubbleRings > 0, `drawOverlay 画出了扩散气泡环（${during.bubbleRings} 个）`);

  const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(resolve("artifacts/live-avatars.png"), Buffer.from(shot.data, "base64"));
  console.log("  saved artifacts/live-avatars.png");

  await sleep(1000); // 气泡 0.9s 结束
  const settledA = await cdp.eval("window.__avatarDemo.bubbleRings");
  await sleep(250);
  const settledB = await cdp.eval("window.__avatarDemo.bubbleRings");
  check(settledA === settledB, "0.9 秒后气泡环停止扩散（宿主停止重绘）");

  // 小地图（回移 #2）：左下角独立 canvas 画全图缩略与视口矩形，点击导航主图相机。
  console.log("\n小地图（真浏览器）");
  await sleep(300);
  const minimapInfo = await cdp.eval(`(() => {
    const canvas = document.querySelector('#minimap-body canvas');
    const rect = canvas.getBoundingClientRect();
    return {
      note: document.getElementById('minimap-note').textContent,
      width: canvas.width,
      height: canvas.height,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      nodes: globalThis.__minimap?.metrics?.nodes ?? -1,
    };
  })()`);
  check(minimapInfo.width > 0 && minimapInfo.height > 0, `小地图 canvas 已按 DPR 铺开（${minimapInfo.width}×${minimapInfo.height}）`);
  check(minimapInfo.nodes === 41, `小地图读到全部节点（${minimapInfo.nodes}）`);
  check(/\d+ 节点 · \d+%/.test(minimapInfo.note), `鸟瞰读数有节点数与倍率（${minimapInfo.note}）`);
  check(minimapInfo.rect.left < 200 && minimapInfo.rect.width > 100, "小地图挂在左下角");

  const cameraBeforeMini = await cdp.eval("({ ...globalThis.__garden.camera })");
  const targetX = minimapInfo.rect.left + minimapInfo.rect.width * 0.25;
  const targetY = minimapInfo.rect.top + minimapInfo.rect.height * 0.25;
  await mouse(cdp, "mousePressed", targetX, targetY);
  await mouse(cdp, "mouseReleased", targetX, targetY);
  await sleep(250);
  const cameraAfterMini = await cdp.eval("({ ...globalThis.__garden.camera })");
  check(
    Math.abs(cameraAfterMini.x - cameraBeforeMini.x) > 1 || Math.abs(cameraAfterMini.y - cameraBeforeMini.y) > 1,
    `点击小地图把主图相机移走（Δ ${(cameraAfterMini.x - cameraBeforeMini.x).toFixed(1)}, ${(cameraAfterMini.y - cameraBeforeMini.y).toFixed(1)}）`,
  );
  check(Math.abs(cameraAfterMini.scale - cameraBeforeMini.scale) < 1e-9, "小地图导航不改倍率");

  const shot2 = await cdp.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(resolve("artifacts/live-minimap.png"), Buffer.from(shot2.data, "base64"));
  console.log("  saved artifacts/live-minimap.png");
} finally {
  cdp?.close();
  child.kill();
  if (existsSync(profile)) {
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      // Chrome 可能还压着文件，留着也无所谓（临时目录）。
    }
  }
}

console.log("");
if (problems.length > 0) {
  console.log(`烟测失败 ${problems.length} 项：`);
  for (const item of problems) console.log(`  - ${item}`);
  process.exitCode = 1;
} else {
  console.log("烟测全绿。");
}