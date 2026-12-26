// Opens a few pages of the built site in Firefox and WebKit: is there a picture, do the controls answer, and what is
// left when the graphics card is gone? WebKit here is not Safari on an iPhone, but it is the nearest that CI has.
// Usage: pnpm build:site && pnpm smoke [firefox webkit chromium]
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import * as playwright from "playwright";

const root = path.resolve(import.meta.dirname, "../apps/site/dist");
const kinds = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp" };
const server = http.createServer((q, r) => {
  let file = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname));
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!file.startsWith(root) || !fs.existsSync(file)) return r.writeHead(404).end();
  r.writeHead(200, { "content-type": kinds[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(r);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${server.address().port}`;

/** What a reader sees of the first scene: how much of the canvas is painted, or how many shapes the SVG has, and names. */
const seen = () => {
  const canvas = document.querySelector("[data-slot=stem-canvas]");
  const small = Object.assign(document.createElement("canvas"), { width: 32, height: 32 }).getContext("2d");
  small.drawImage(canvas, 0, 0, 32, 32);
  const dots = small.getImageData(0, 0, 32, 32).data.filter((v, i) => i % 4 === 3 && v > 20).length;
  const svg = document.querySelector("[data-slot=stem-canvas] ~ [data-slot=stem-still] svg");
  const over = svg && document.querySelector("[data-slot=stem-canvas] ~ [data-slot=stem-still] ~ [data-slot=stem-labels]");
  return {
    canvas: getComputedStyle(canvas).display === "none" ? 0 : dots,
    svg: svg ? svg.querySelectorAll("*").length : 0,
    names: svg && !over ? 0 : document.querySelectorAll("[data-slot=stem-label]").length,
    wide: document.documentElement.scrollWidth - innerWidth,
  };
};
/** Before the page runs: no WebGL at all, or a card that the test can take away. */
const without = () => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, o) {
    return type.startsWith("webgl") ? null : get.call(this, type, o);
  };
};
const keep = () => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, o) {
    const c = get.call(this, type, o);
    if (type === "webgl2" && c) window.card = c.getExtension("WEBGL_lose_context");
    return c;
  };
};

async function run(name) {
  const bad = [];
  const browser = await playwright[name].launch();
  const open = async (where, width, script, then) => {
    const label = `${name} ${width} /${where}${script === without ? " without WebGL" : ""}`;
    const phone = width < 600;
    // Playwright's Firefox has no phones
    const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: phone, isMobile: phone && name !== "firefox" ? true : undefined, reducedMotion: "reduce" });
    // Nothing from outside: a test must not depend on it
    await context.route((url) => url.origin !== base, (r) => r.abort());
    const page = await context.newPage();
    const need = (ok, what) => ok || bad.push(`${label}: ${what}`);
    // WebKit says this once when the small second picture appears. The next frame settles it
    page.on("pageerror", (e) => need(e.message.startsWith("ResizeObserver loop"), e.message));
    try {
      if (script) await page.addInitScript(script);
      await page.goto(`${base}/${where}`);
      await page.waitForSelector("[data-slot=stem-scene][data-live]", { timeout: 20_000 });
      const picture = async (what, ok) => {
        const end = Date.now() + 8000;
        let now = await page.evaluate(seen);
        while (!ok(now) && Date.now() < end) {
          await page.waitForTimeout(100);
          now = await page.evaluate(seen);
        }
        need(ok(now), `${what}: ${JSON.stringify(now)}`);
      };
      await picture("no picture", (s) => s.canvas > 50 || s.svg > 20);
      await then?.({ page, need, picture });
      need((await page.evaluate(seen)).wide <= 0, "the page is wider than the window");
    } catch (e) {
      need(false, e.message.split("\n")[0]);
    }
    await context.close();
  };
  await Promise.all([
    open("", 390),
    open("elements/flow", 1280),
    // Without a block the Studio starts with its list, which has no scene
    open("studio?block=gyroscope", 1280),
    open("blocks/projectile-independence", 390, null, async ({ page, need }) => {
      const input = page.locator("[data-slot=stem-control] input[type=range]").first();
      const rail = page.locator("[data-slot=stem-control] [data-slot=slider-control]").first();
      // To the lower edge of the window. In the middle the slider may lie half behind the scene, which stays in view: a tap on
      // the very edge of that goes to the slider in one browser and to the scene in another. A reader taps what can be seen
      await rail.evaluate((e) => e.scrollIntoView({ block: "end" }));
      const was = await input.inputValue();
      const box = await rail.boundingBox();
      await page.touchscreen.tap(box.x + box.width * 0.9, box.y + box.height / 2);
      await page.waitForTimeout(600);
      need((await input.inputValue()) !== was, "a tap on a slider does nothing");
    }),
    open("blocks/diffusion", 1280, keep, async ({ page, picture }) => {
      // Firefox on a machine without a driver has no card to lose
      if (!(await page.evaluate(() => !!window.card))) return;
      await page.evaluate(() => window.card.loseContext());
      await picture("no picture after the card is lost", (s) => s.svg > 20 && s.names > 0);
      await page.evaluate(() => window.card.restoreContext());
      await picture("no picture after the card is back", (s) => s.canvas > 50 && s.names > 0);
    }),
  ]);
  await open("blocks/diffusion", 390, without, ({ picture }) => picture("no vector picture or no names", (s) => s.svg > 20 && s.names > 0));
  await browser.close();
  console.log(`${name}: ${bad.length ? "failed" : "good"}`);
  return bad;
}
const names = process.argv.slice(2);
const bad = (await Promise.all((names.length ? names : ["firefox", "webkit"]).map(run))).flat();
for (const b of bad) console.error(`  ${b}`);
server.close();
process.exit(bad.length ? 1 : 0);
