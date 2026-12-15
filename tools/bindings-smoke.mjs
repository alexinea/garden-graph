/**
 * 真浏览器烟测：把两个绑定 demo 挂进 headless Chrome，点按钮，读引擎状态。
 *
 * jsdom 那份测试（`tests/bindings.dom.test.ts`）验的是「props 变化有没有落到引擎上」，
 * 用的是假 2D 上下文；这里补的是另一半——真 canvas、真布局、真重绘。
 *
 * 依赖 Node 22 自带的 `fetch` 与 `WebSocket`，不引第三方包。
 * 前置：`pnpm build && pnpm demos && node tools/serve.mjs`。
 *
 *   node tools/bindings-smoke.mjs [baseUrl]
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.argv[2] ?? "http://127.0.0.1:4173";
const PORT = 9333;

const problems = [];
const check = (ok, label) => {
  if (ok) console.log(`  PASS ${label}`);
  else {
    console.log(`  FAIL ${label}`);
    problems.push(label);
  }
};

function launchChrome() {
  const profile = mkdtempSync(join(tmpdir(), "gg-smoke-"));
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
  // 调试端口要几帧才起得来。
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

/** 极简 CDP 客户端：够发命令、收结果就行。 */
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

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** 打开一个 demo，等引擎就绪。 */
async function open(cdp, path) {
  await cdp.send("Page.navigate", { url: `${BASE}${path}` });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await sleep(200);
    const ready = await cdp.eval("Boolean(globalThis.__garden && globalThis.__garden.scene.nodes.length)");
    if (ready) {
      await sleep(400); // 让入场动画与首次 fit 落定
      return;
    }
  }
  throw new Error(`${path} 里的引擎没就绪`);
}

const RECTS = "globalThis.__garden.scene.nodes.filter((n) => n.shape === 'rect').length";
const NODES = "globalThis.__garden.scene.nodes.length";
const CLICK = (id) => `document.getElementById('${id}').click(); true`;

async function runBinding(cdp, label, path) {
  console.log(`\n${label}`);
  await open(cdp, path);

  check((await cdp.eval(NODES)) === 41, "载入 41 个节点");
  check((await cdp.eval(RECTS)) === 0, "初始是点图");

  await cdp.eval(CLICK("cards"));
  await sleep(500);
  const rects = await cdp.eval(RECTS);
  check(rects === 41, `点「卡片」后全部变矩形（${rects}）`);
  check(
    await cdp.eval("globalThis.__garden.scene.nodes.every((n) => n.shape !== 'rect' || (n.w > 0 && n.h > 0))"),
    "卡片带正尺寸",
  );
  check(
    await cdp.eval("globalThis.__garden.scene.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))"),
    "坐标无 NaN",
  );

  // 卡片态下切模式不该退回点图。
  for (const mode of ["constellation", "array"]) {
    await cdp.eval(`document.querySelectorAll('button').forEach((b) => {
      if (b.textContent.trim() === '${mode === "array" ? "列阵" : "星座"}') b.click();
    }); true`);
    await sleep(500);
    check((await cdp.eval(RECTS)) === 41, `卡片态切到${mode === "array" ? "列阵" : "星座"}仍是卡片`);
    check((await cdp.eval(`globalThis.__garden.mode`)) === mode, `引擎 mode = ${mode}`);
  }

  // 换肤：底色落在 status 与主题上，能读到的只有 status 文案，但至少证明 prop 下去了。
  await cdp.eval(CLICK("theme"));
  await sleep(300);
  const themed = await cdp.eval("document.getElementById('status').textContent");
  check(themed.includes("深色"), `换肤后状态行标深色（实际：${themed}）`);
  check((await cdp.eval(RECTS)) === 41, "换肤不影响卡片");

  // 换子集：卡片态下换图要跟着重排。
  await cdp.eval(`document.querySelectorAll('button').forEach((b) => {
    if (b.textContent.trim() === '换子集') b.click();
  }); true`);
  await sleep(600);
  const subsetNodes = await cdp.eval(NODES);
  check(subsetNodes === 20, `换子集后 20 个节点（${subsetNodes}）`);
  check((await cdp.eval(RECTS)) === 20, "子集也是卡片");

  // 关掉卡片要回点图。
  await cdp.eval(CLICK("cards"));
  await sleep(500);
  check((await cdp.eval(RECTS)) === 0, "关掉卡片回到点图");
}

const { child, profile } = launchChrome();
let cdp;
try {
  cdp = await Cdp.connect(await pageSocket());
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await runBinding(cdp, "React 绑定（真浏览器）", "/sample/bindings/react.html?mode=force");
  await runBinding(cdp, "Vue 绑定（真浏览器）", "/sample/bindings/vue.html?mode=force");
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