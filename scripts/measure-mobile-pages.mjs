import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const [target, detailPath, reportPath] = process.argv.slice(2);
const chrome = process.env.CHROME_PATH;
if (!target || !detailPath?.startsWith("/property/") || !reportPath || !chrome) {
  throw new Error("Set CHROME_PATH and pass the base URL, a property detail path, and a JSON output path.");
}
const base = new URL(target);
const publicPaths = ["/", "/properties-for-sale", "/properties-for-rent", "/paying-guest", detailPath];
const selectedPath = process.env.IMAGE_AUDIT_PATH;
if (selectedPath && !publicPaths.includes(selectedPath)) throw new Error("Unsupported audit path.");
const pages = selectedPath ? [selectedPath] : publicPaths;
const width = Number(process.env.IMAGE_AUDIT_VIEWPORT_WIDTH || 390);
const height = Number(process.env.IMAGE_AUDIT_VIEWPORT_HEIGHT || 844);
const checkKeyboard = process.env.IMAGE_AUDIT_KEYS === "1";
await mkdir("outputs", { recursive: true });
const profile = await mkdtemp(resolve("outputs/mobile-audit-chrome-"));
const browser = spawn(chrome, [
  "--headless=new", "--no-first-run", "--disable-extensions",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
], { stdio: "ignore", windowsHide: true });

function checkedPath(url) {
  try {
    const parsed = new URL(url);
    return parsed.origin + parsed.pathname;
  } catch {
    return "";
  }
}

async function measure(debugOrigin, path) {
  const tab = await (await fetch(`${debugOrigin}/json/new?about:blank`, { method: "PUT" })).json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((done, reject) => {
    socket.addEventListener("open", done, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  const pending = new Map();
  const requests = new Map();
  const errors = new Set();
  let sequence = 0;
  const call = (method, params = {}) => new Promise((done, reject) => {
    const id = ++sequence;
    pending.set(id, { done, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.addEventListener("message", (event) => {
    const { id, result, error, method, params } = JSON.parse(event.data);
    const task = pending.get(id);
    if (task) {
      pending.delete(id);
      if (error) task.reject(new Error(error.message));
      else task.done(result);
    }
    if (method === "Network.requestWillBeSent") {
      requests.set(params.requestId, { url: checkedPath(params.request.url), bytes: 0 });
    }
    const request = requests.get(params?.requestId);
    if (request && method === "Network.responseReceived") {
      request.type = params.type;
      request.status = params.response.status;
    }
    if (request && method === "Network.loadingFinished") request.bytes = params.encodedDataLength;
    if (method === "Runtime.exceptionThrown") {
      errors.add(checkedPath(params.exceptionDetails.url) || "Uncaught runtime exception");
    }
    if (method === "Runtime.consoleAPICalled" && params.type === "error") {
      errors.add(checkedPath(params.stackTrace?.callFrames?.[0]?.url) || "console.error");
    }
  });
  try {
    await call("Page.enable");
    await call("Network.enable");
    await call("Runtime.enable");
    await call("Network.setCacheDisabled", { cacheDisabled: true });
    await call("Emulation.setDeviceMetricsOverride", {
      mobile: width <= 900, width, height, deviceScaleFactor: 2,
    });
    await call("Emulation.setCPUThrottlingRate", { rate: 4 });
    await call("Network.emulateNetworkConditions", {
      offline: false, latency: 150, downloadThroughput: 200_000,
      uploadThroughput: 93_750, connectionType: "cellular4g",
    });
    await call("Page.addScriptToEvaluateOnNewDocument", { source: `
      window.__imageAudit = { shiftEntries: [], lcp: null };
      new PerformanceObserver(list => {
        const entry = list.getEntries().at(-1);
        window.__imageAudit.lcp = {
          ms: entry.startTime, element: entry.element?.tagName, url: entry.url
        };
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) {
          window.__imageAudit.shiftEntries.push([entry.startTime, entry.value]);
        }
      }).observe({ type: "layout-shift", buffered: true });
    ` });
    await call("Page.navigate", { url: new URL(path, base).href });
    await delay(9_000);
    const { result } = await call("Runtime.evaluate", {
      returnByValue: true,
      expression: `(() => {
        const audit = window.__imageAudit;
        let cls = 0, session = 0, start = -5000, previous = -1000;
        for (const [time, shift] of audit?.shiftEntries ?? []) {
          if (time - start >= 5000 || time - previous >= 1000) {
            session = 0;
            start = time;
          }
          session += shift;
          previous = time;
          cls = Math.max(cls, session);
        }
        return {
          lcp: audit?.lcp, cls, overflow: document.documentElement.scrollWidth > innerWidth,
          responseStartMs: performance.getEntriesByType('navigation')[0]?.responseStart,
          canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
          renderedCards: document.querySelectorAll("main article.property-card").length,
          listingWarning: Boolean(document.querySelector("main .config-warning, main .error-state")),
          brokenVisibleImages: [...document.images].filter(img => img.complete && img.currentSrc && !img.naturalWidth).length,
        };
      })()`,
    });
    const data = [...requests.values()];
    const bytes = (type) => data.filter((item) => !type || item.type === type)
      .reduce((sum, item) => sum + item.bytes, 0);
    const page = result.value || {};
    if (page.lcp?.url) page.lcp.url = checkedPath(page.lcp.url);
    const keyboard = {};
    if (checkKeyboard) {
      const evaluate = async (expression) => (await call("Runtime.evaluate", { expression, returnByValue: true })).result.value;
      const press = async (key, code) => {
        const windowsVirtualKeyCode = { ArrowRight: 39, Enter: 13, Escape: 27 }[key];
        await call("Input.dispatchKeyEvent", {
          type: "keyDown", key, code, windowsVirtualKeyCode,
          ...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}),
        });
        await call("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode });
        await delay(500);
      };
      if (path === "/") {
        const before = await evaluate("document.querySelector('.slider-dots [aria-selected=true]')?.id");
        await evaluate("document.querySelector('.hero-slider input[name=locality]')?.focus()");
        await press("ArrowRight", "ArrowRight");
        keyboard.searchArrowPreservesSlide = before === await evaluate("document.querySelector('.slider-dots [aria-selected=true]')?.id");
        await evaluate("document.querySelector('.slider-dots [aria-selected=true]')?.focus()");
        await press("ArrowRight", "ArrowRight");
        const after = await evaluate("document.querySelector('.slider-dots [aria-selected=true]')?.id");
        keyboard.carouselArrowMovesFocus = Boolean(after && after !== before && after === await evaluate("document.activeElement?.id"));
      }
      if (path === detailPath && await evaluate("Boolean(document.querySelector('.gallery-main'))")) {
        await evaluate("document.querySelector('.gallery-main').focus()");
        await press("Enter", "Enter");
        keyboard.galleryOpens = await evaluate("Boolean(document.querySelector('.gallery-lightbox[role=dialog]'))");
        await press("Escape", "Escape");
        keyboard.galleryClosesAndRestoresFocus = keyboard.galleryOpens &&
          await evaluate("!document.querySelector('.gallery-lightbox') && document.activeElement?.classList.contains('gallery-main')");
      }
    }
    return {
      path, ...page, transferBytes: bytes(), imageBytes: bytes("Image"),
      scriptBytes: bytes("Script"), requests: data.length,
      failedResponses: data.filter((item) => item.status >= 400),
      consoleErrors: [...errors],
      ...(checkKeyboard ? { keyboard } : {}),
    };
  } finally {
    socket.close();
    await fetch(`${debugOrigin}/json/close/${tab.id}`);
  }
}

const report = [];
try {
  let port;
  for (let attempt = 0; attempt < 40 && !port; attempt += 1) {
    await delay(250);
    try {
      port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0];
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  if (!port) throw new Error("Chrome did not publish a loopback debugging port.");
  for (const path of pages) {
    const result = await measure(`http://127.0.0.1:${port}`, path);
    report.push(result);
    console.log(JSON.stringify(result));
  }
  await writeFile(reportPath, JSON.stringify(report, null, 2));
} finally {
  const closed = once(browser, "exit").catch(() => {});
  browser.kill();
  await Promise.race([closed, delay(3000)]);
}
