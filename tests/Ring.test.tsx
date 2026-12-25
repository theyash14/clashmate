import { expect, open, test } from "nsh/test";

test("the ring draws itself in for a village, not for fresh data of the same one", async () => {
  const app = await open("./DrawIn.tsx", { platform: "android", clock: { time: Date.now() } });
  await app.clock!.runFor(2000);
  await app.clock!.pause();
  const drawn = async () => {
    await app.press("Look");
    await app.clock!.runFor(20);
    return Number(app.texts().find((t) => t.startsWith("Drawn: "))!.slice(7));
  };
  expect(await drawn()).toBe(1);
  await app.press("Fresh data");
  expect(await drawn()).toBe(1);
  await app.press("Another village");
  expect(await drawn()).toBeLessThan(0.1);
  await app.clock!.runFor(2000);
  expect(await drawn()).toBe(1);
});
