// The pages at the widths of Android's window classes and with the largest text, with made-up data.
import { beforeEach, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import { Overview } from "clashmate-core";
import { dir, empty, fresh, now, online, save } from "./testing";
import theme from "../theme.json";

const PAGES = ["Overview", "Upgrades", "Heroes", "Timers"];

async function start(options: { width: number; height?: number; fontScale?: number; safeArea?: { bottom: number } }): Promise<App> {
  const app = await open("../App.tsx", { platform: "android", network: online, height: 900, ...options });
  await app.waitFor("Player stats");
  return app;
}

/** The views of a role that are on screen. */
function* all(app: App, role: string) {
  for (let i = 0; ; i++) {
    const at = app.layout(`role:${role} >> nth=${i}`);
    if (!at) return;
    if (!at.hidden) yield at;
  }
}

/** What is too small to press, and what stands out of the screen. */
function problems(app: App, width: number): string[] {
  const found: string[] = [];
  for (const role of ["button", "tab", "radio", "switch", "checkbox"]) {
    for (const v of all(app, role)) {
      // What a scrolled view cuts is whole once it is scrolled to.
      if (!v.clipped && (v.width < 48 || v.height < 48)) found.push(`${role} at ${v.x},${v.y} is ${v.width} x ${v.height}`);
      if (role !== "tab" && (v.x < 0 || v.x + v.width > width + 0.5)) found.push(`${role} at ${v.x},${v.y} is ${v.width} wide`);
    }
  }
  return found;
}

/** Everything that can be pressed or set has a name. */
function unnamed(node: ReturnType<App["accessibility"]>): string[] {
  if (!node) return [];
  const own = node.role && ["button", "tab", "radio", "switch", "checkbox", "header"].includes(node.role) && !node.name.trim() ? [node.role] : [];
  return [...own, ...node.children.flatMap(unnamed)];
}

beforeEach(async () => {
  await fresh();
  await save({
    buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 90000 }, { data: 1000008, lvl: 2 }, { data: 1000010, lvl: 1, cnt: 4 }],
    buildings2: [{ data: 1000034, lvl: 9 }],
    heroes: [{ data: 28000000, lvl: 2 }, { data: 28000001, lvl: 3 }],
  });
  Overview.setBuilders(dir, 5);
});

test("the first start fits a small phone with the largest text, a phone on its side and a tablet", async () => {
  const text = JSON.stringify({ tag: "#P0Y8", timestamp: now() - 60, buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 90000 }] });
  for (const size of [{ width: 320, height: 640, fontScale: 2 }, { width: 800, height: 360 }, { width: 1000, height: 700 }]) {
    empty();
    const app = await open("../App.tsx", { platform: "android", network: online, clipboard: text, ...size });
    const check = () => {
      expect(problems(app, size.width)).toEqual([]);
      expect(unnamed(app.accessibility())).toEqual([]);
    };
    await app.waitFor("Get started");
    check();
    await app.press("Get started");
    check();
    await app.press("Paste from clipboard");
    await app.waitFor("Add profile");
    await app.press("Add profile");
    // The player's own next upgrade shows what a reminder is for.
    await app.waitFor("Get notified");
    // On its side a phone has no room for it.
    expect(app.shows("Next to finish")).toBe(size.height > 480);
    check();
  }
});

test("the navigation is a bar below 600dp and a rail from there", async () => {
  const phone = await start({ width: 599 });
  const last = phone.layout("label:Timers page")!;
  expect(last.y > 800 && last.y === phone.layout("label:Overview page")!.y).toBe(true);
  const tablet = await start({ width: 600 });
  const [first, second] = ["Overview", "Upgrades"].map((p) => tablet.layout(`label:${p} page`)!);
  expect(first.x === second.x && first.y < second.y && first.x + first.width <= 80).toBe(true);
  await tablet.press("label:Heroes page");
  expect(tablet.layout("label:Sort and filter")!.x > 80).toBe(true);
});

test("the bars on Timers have one length, whatever the time beside them", async () => {
  await fresh();
  await save({
    buildings: [{ data: 1000001, lvl: 14 }, { data: 1000008, lvl: 3, timer: 90000 }],
    heroes: [{ data: 28000000, lvl: 2, timer: 36000 + 40 * 60 }],
  });
  const app = await start({ width: 390 });
  await app.press("label:Timers page");
  await app.press("label:Sort and filter");
  await app.press("label:Name");
  await app.press("Apply");
  const [first, second] = [0, 1].map((i) => app.layout(`id:timer-bar >> nth=${i}`)!);
  expect(first.width > 200 && first.width === second.width && first.x === second.x).toBe(true);
});

test("a phone on its side has room for the whole rail, and a lower window scrolls it", async () => {
  const phone = await start({ width: 800, height: 360 });
  const last = phone.layout("label:Timers page")!;
  expect(last.y + last.height <= 360).toBe(true);
  const app = await start({ width: 800, height: 230 });
  await app.press("label:Timers page");
  expect(app.shows("role:header[Timers]")).toBe(true);
});

test("the pages of a phone on its side have one width, title included", async () => {
  const app = await start({ width: 900, height: 400 });
  const at: number[][] = [];
  for (const page of ["Upgrades", "Heroes", "Timers"]) {
    await app.press(`label:${page} page`);
    const title = app.layout(`role:header[${page}]`)!;
    const village = app.layout("role:tab[Home Village]")!;
    at.push([title.x, village.x]);
  }
  expect(at[0][0] > 100).toBe(true);
  expect(at).toEqual([at[0], at[0], at[0]]);
});

test("the other village starts at its top, on every page", async () => {
  const app = await start({ width: 412, height: 320 });
  for (const page of ["Heroes", "Overview"]) {
    await app.press(`label:${page} page`);
    const top = app.layout("role:tab[Builder Base]")!.y;
    await app.scroll(`id:${page.toLowerCase()}`, 40);
    expect(app.layout("role:tab[Builder Base]")!.y).toBe(top - 40);
    await app.press("Builder Base");
    expect(app.layout("role:tab[Builder Base]")!.y).toBe(top);
    await app.press("Home Village");
  }
});

test("without timers, a phone on its side shows what helps at once", async () => {
  await fresh();
  await save({ buildings: [{ data: 1000001, lvl: 14 }], buildings2: [{ data: 1000034, lvl: 9 }] });
  const app = await start({ width: 800, height: 360 });
  await app.press("label:Timers page");
  const last = app.layout("role:button[Start a timer]")!;
  expect(last.y + last.height <= 360 && last.height >= 48).toBe(true);
});

test("the Overview has two columns once there is room, and a page keeps its width", async () => {
  const beside = (app: App) => app.layout("Progress")!.x > app.layout("Next to finish")!.x + 200;
  expect(beside(await start({ width: 900 }))).toBe(false);
  const wide = await start({ width: 1100 });
  expect(beside(wide)).toBe(true);
  await wide.press("label:Timers page");
  const title = wide.layout("role:header[Timers]")!;
  const more = wide.layout("label:More options")!;
  // 592 in the middle of what the rail leaves; the button's own margin stands out.
  expect([title.x, more.x + more.width]).toEqual([80 + 1020 / 2 - 296, 80 + 1020 / 2 + 296 + 12]);
});

test("sheets stay in the middle of a wide window", async () => {
  const app = await start({ width: 1100 });
  await app.press("label:Heroes page");
  await app.press("text:Archer Queen >> nth=0");
  await app.waitFor("Builder time");
  const button = app.layout("role:button[Start timer]")!;
  expect([button.x + button.width / 2, button.width]).toEqual([550, 592]);
});

for (const [width, fontScale] of [[360, 1], [360, 2], [412, 2], [700, 2], [1100, 1]])
  test(`everything can be pressed and has a name at ${width}dp with text at ${fontScale * 100}%`, async () => {
    const app = await start({ width, fontScale });
    const found: string[] = [];
    const check = (where: string) => {
      // The filters of History scroll sideways.
      const wide = problems(app, width).filter((p) => where !== "History" || !p.endsWith("wide"));
      found.push(...wide.map((p) => `${where}: ${p}`), ...unnamed(app.accessibility()).map((r) => `${where}: a ${r} has no name`));
    };
    for (const page of PAGES) {
      await app.press(`label:${page} page`);
      check(page);
    }
    await app.press("label:Heroes page");
    await app.press("text:Archer Queen >> nth=0");
    await app.waitFor("Builder time");
    check("Hero sheet");
    // The page behind a sheet cannot be pressed until it has slid away.
    await app.back();
    await app.waitUntil(() => !app.shows("Builder time"));
    await app.press("label:Sort and filter");
    check("Sort and filter");
    await app.back();
    await app.waitUntil(() => !app.shows("SORT BY"));
    await app.press("label:Overview page");
    await app.press("label:Profiles, #P0Y8");
    await app.waitFor("Add profile");
    check("Profiles");
    await app.back();
    await app.waitUntil(() => !app.shows("Add profile"));
    for (const [page, shows] of [["Settings", "System"], ["History", "Home Village"]]) {
      await app.press(`label:${page}`);
      await app.waitFor(`text:${shows}`);
      check(page);
      await app.back();
    }
    expect(found).toEqual([]);
  });

test("a screen reader hears what the colours and icons say", async () => {
  const app = await start({ width: 412 });
  await app.press("label:Upgrades page");
  const names: string[] = [];
  const walk = (n: ReturnType<App["accessibility"]>) => {
    if (!n) return;
    names.push(n.name);
    n.children.forEach(walk);
  };
  walk(app.accessibility());
  expect(names.some((n) => /^Cannon #1, level 3\. Upgrading, 1 day( \d+ hours?)? left$/.test(n))).toBe(true);
  expect(names.some((n) => /^Cannon #2, level 2\. [\d,.KM]+/.test(n))).toBe(true);
});

test("nothing is under the system bars or a camera cutout, also with less motion", async () => {
  const app = await open("../App.tsx", { platform: "android", network: online, width: 412, height: 900, safeArea: { top: 40, bottom: 24 }, reducedMotion: true });
  for (const page of PAGES) {
    await app.press(`label:${page} page`);
    for (const role of ["button", "header"])
      for (const v of all(app, role)) if (!v.clipped) expect([page, v.y >= 40, v.y + v.height <= 900 - 24]).toEqual([page, true, true]);
  }
  const wide = await open("../App.tsx", { platform: "android", network: online, width: 900, height: 412, safeArea: { left: 48, right: 48 } });
  const inside = [...all(wide, "button"), ...all(wide, "tab")];
  expect(inside.length).toBeGreaterThan(0);
  expect(inside.filter((v) => v.x < 48 || v.x + v.width > 900 - 48)).toEqual([]);
});

test("the first upgrade starts below the header, and nothing of the header covers it", async () => {
  for (const fontScale of [1, 2]) {
    const app = await start({ width: 390, fontScale });
    await app.press("label:Upgrades page");
    // The tabs of the categories end the header; the pages at the bottom are tabs too.
    const tab = app.layout("role:tab >> text:Traps")!;
    const heading = app.layout("id:upgrades >> role:header >> nth=0")!;
    expect(heading.y).toBeGreaterThan(tab.y + tab.height);
  }
});

test("with slightly larger text, the progress rows stand below the ring in the full width", async () => {
  const width = async (fontScale: number) => (await start({ width: 390, height: 2400, fontScale })).layout("role:button >> text:Defenses >> nth=0");
  const [beside, below] = [await width(1), await width(1.3)];
  expect(beside!.x).toBeGreaterThan(144);
  expect(below!.x).toBeLessThan(60);
});

test("on a narrow phone the progress has room for the names of its parts", async () => {
  const app = await start({ width: 360 });
  await app.waitFor("Defenses");
  // "Defenses" is 63 wide in Geist, which these tests don't measure with.
  const { width } = app.layout("text:Defenses")!;
  if (width < 66) throw new Error(`only ${width}`);
});

test("on a tablet the title of a page over the others stands above its content", async () => {
  const app = await start({ width: 1280, height: 800 });
  await app.press("label:Settings");
  await app.waitFor("Appearance");
  const [back, content] = [app.layout("label:Back")!, app.layout("text:Appearance")!];
  expect(back.x + 12).toBe(content.x);
});

test("a switch says what its second line says", async () => {
  const app = await start({ width: 412 });
  await app.press("label:Settings");
  await app.waitFor("label:Timer finished, For timers with a reminder turned on");
});

test("the buttons at the end of a row are whole, not cut off by the views around them", async () => {
  const app = await start({ width: 390 });
  await app.press("label:Upgrades page");
  const timer = app.layout("label:Start timer for Cannon #2")!;
  expect([timer.width, timer.x + timer.width]).toEqual([48, 390 - 24]);
  await app.press("label:Overview page");
  await app.press("role:button >> text:#P0Y8");
  await app.waitFor("Add profile");
  const options = app.layout("label:Options for #P0Y8")!;
  expect([options.width, options.x + options.width]).toEqual([48, 390 - 24]);
});

test("a drag on the handle of a sheet closes it", async () => {
  const app = await start({ width: 390 });
  await app.press("role:button >> text:#P0Y8");
  await app.waitFor("Add profile");
  await app.drag("handle", { y: 400 });
  await app.waitUntil(() => !app.shows("Add profile"));
});

test("on a tablet a message stands above Android's gesture bar", async () => {
  const app = await start({ width: 800, height: 1280, safeArea: { bottom: 24 } });
  await app.press("label:Upgrades page");
  await app.press("label:Start timer for Cannon #2");
  await app.press("start-timer");
  await app.waitFor("Timer started for Cannon #2");
  const message = app.layout("role:status >> nth=0")!;
  expect(message.y + message.height).toBeLessThanOrEqual(1280 - 24 - 12);
});

test("the bar floats over the page, and the end of every page can be scrolled clear of it", async () => {
  const HEIGHT = 380;
  const app = await start({ width: 390, height: HEIGHT, safeArea: { bottom: 24 } });
  const bar = app.layout("role:tablist >> label:Overview page")!;
  // 72 high, 28 above the edge, and the page goes on behind it.
  expect([bar.y > HEIGHT - 28 - 72, bar.y + bar.height < HEIGHT - 28]).toEqual([true, true]);
  type Node = ReturnType<App["layoutTree"]>[number];
  const find = (nodes: Node[], id: string): Node | undefined => nodes.find((n) => n.testID === id) ?? nodes.map((n) => find(n.children, id)).find(Boolean);
  const ends = (n: Node): number[] => [...(n.type === "text" ? [n.frame.y + n.frame.height] : []), ...n.children.flatMap(ends)];
  for (const page of PAGES) {
    await app.press(`label:${page} page`);
    const id = page.toLowerCase();
    expect([page, app.layout(`id:${id}`)!.y + app.layout(`id:${id}`)!.height]).toEqual([page, HEIGHT]);
    await app.scroll(`id:${id}`, 4000);
    const last = Math.max(...ends(find(app.layoutTree(), id)!));
    expect([page, last > 100, last <= HEIGHT - 28 - 72]).toEqual([page, true, true]);
  }
});

test("a message stands above the floating bar", async () => {
  const app = await start({ width: 390, safeArea: { bottom: 24 } });
  await app.press("label:Upgrades page");
  await app.press("label:Start timer for Cannon #2");
  await app.press("start-timer");
  await app.waitFor("Timer started for Cannon #2");
  const message = app.layout("role:status >> nth=0")!;
  expect(message.y + message.height).toBe(900 - 28 - 72 - 12);
});

test("the names in the bar can be read whatever is behind the glass", () => {
  type Rgba = [number, number, number, number];
  const parse = (c: string): Rgba =>
    c[0] === "#"
      ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) as Rgba
      : c.match(/[\d.]+/g)!.map(Number) as Rgba;
  const over = (top: Rgba, below: number[]) => below.map((b, i) => top[i] * top[3] + b * (1 - top[3]));
  const light = (c: number[]) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: number[], b: number[]) => {
    const [x, y] = [light(a), light(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  for (const vars of [theme.cssVars.light, theme.cssVars.dark]) {
    // NSH's clear glass only makes what is behind it lighter, up to white, as a plain blur can be too.
    for (const page of [[0, 0, 0], [255, 255, 255], parse(vars.background).slice(0, 3)]) {
      const bar = over(parse(vars.glass), page);
      const chosen = over(parse(vars["glass-selected"]), bar);
      // Beside the strokes of a name, its halo covers at least a fifth: measured, with the 4px of the bar.
      const halo = parse(vars["glass-halo"]);
      expect(halo[3]).toBeGreaterThanOrEqual(0.9);
      const around = over([halo[0], halo[1], halo[2], 0.2], bar);
      expect(contrast(parse(vars["glass-text"]).slice(0, 3), around)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(parse(vars["text-high"]).slice(0, 3), around)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(parse(vars["glass-text"]).slice(0, 3), bar)).toBeGreaterThanOrEqual(3);
      // The icon stands on the mark of the chosen page.
      expect(contrast(parse(vars["on-accent-container"]).slice(0, 3), chosen)).toBeGreaterThanOrEqual(3);
    }
  }
});
