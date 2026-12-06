import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
async function ready() {
  await page.waitForFunction(
    () =>
      !document.getElementById("save").disabled &&
      document.getElementById("document-title").textContent,
  );
}
async function exported() {
  const wait = page.waitForEvent("download");
  await page.click("#export");
  const d = await wait;
  const doc = JSON.parse(await readFile(await d.path(), "utf8"));
  await ready();
  return doc;
}
async function apply() {
  await page.click("#apply");
  await page.waitForFunction(() => !document.getElementById("editor").open);
  await ready();
}
try {
  await page.goto(process.env.BASE_URL || "http://127.0.0.1:7435");
  await ready();
  assert.equal(await page.locator(".day").count(), 42);
  assert((await page.locator(".event.conflict").count()) > 0);
  await page
    .getByRole("button", { name: "Edit Inspect press alignment", exact: true })
    .click();
  await page.fill("#field-date", "2026-10-16");
  await apply();
  assert.equal(await page.locator(".event.conflict").count(), 0);
  await page.click("#undo");
  await ready();
  assert((await page.locator(".event.conflict").count()) > 0);
  await page.click("#redo");
  await ready();
  await page.fill("#month", "2026-11");
  await page.locator("#month").blur();
  assert.match(await page.textContent("#workspace"), /November 2026/);
  assert(
    (await page
      .getByRole("button", { name: /Check storage condition, 2026-11-01/ })
      .count()) > 0,
  );
  await page
    .getByRole("button", { name: "Edit Inspect air filters", exact: true })
    .click();
  await page.fill("#field-count", "53");
  await page.click("#apply");
  await page.locator("#dialog-error:not([hidden])").waitFor();
  await page.click("#cancel");
  await page.fill("#month", "2026-10");
  await page.locator("#month").blur();

  const expected = await exported();
  await page.click("#save");
  await page.waitForFunction(
    () =>
      document.getElementById("status").textContent ===
      "Saved revision 1 locally.",
  );
  await ready();
  const key = await page.inputValue("#library");
  assert(key);
  await page.reload();
  await ready();
  await page.selectOption("#library", key);
  await page.click("#open");
  await page.waitForFunction(
    () =>
      document.getElementById("status").textContent ===
      "Saved document opened.",
  );
  assert.deepEqual(await exported(), expected);
  await page.getByRole("button", { name: "Edit Inspect air filters", exact: true }).click();
  await page.fill("#field-note", " \n\t ");
  await apply();
  const blankNoteDocument = await exported();
  assert.equal(blankNoteDocument.events.find((event) => event.title === "Inspect air filters").note, "—");
  await page.click("#undo");
  await ready();
  assert.deepEqual(await exported(), expected);
  const stale = await page.evaluate(async (key) => {
    const r = await (await fetch("/api/documents/" + key)).json();
    return (
      await fetch("/api/save", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "Workspace",
        },
        body: JSON.stringify({ ...r, revision: 0 }),
      })
    ).status;
  }, key);
  assert.equal(stale, 409);
  const forbidden = await page.evaluate(
    async () =>
      (
        await fetch("/api/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
      ).status,
  );
  assert.equal(forbidden, 403);
  await page.setInputFiles("#import", {
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":99}'),
  });
  await page.locator("#error:not([hidden])").waitFor();
  await ready();
  assert.deepEqual(await exported(), expected);
  assert.equal(await page.inputValue("#library"), key);
  await page.setInputFiles("#import", "examples/sample.json");
  await page.waitForFunction(
    () =>
      document.getElementById("status").textContent ===
      "Document imported. Save to add it to the library.",
  );
  await ready();
  assert.equal(await page.inputValue("#library"), "");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1050 });
    await page.selectOption("#library", key);
    await page.locator("#open").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("status").textContent === "Saved document opened.");
    await ready();
    assert.equal(await page.inputValue("#library"), key);
    assert.deepEqual(await exported(), expected);
    await page.locator("#new").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("status").textContent === "Fictional sample ready.");
    await ready();
    assert.equal(await page.inputValue("#library"), "");
    assert.equal(await page.locator("#library option:checked").textContent(), "Select a document");
  }
  const filterDocument = {
    version: 1,
    title: "Equipment filter regression",
    events: [
      { id: "literal-all", title: "Inspect named equipment", resource: "all", date: "2026-10-15", duration: 1, repeat: "once", count: 1, note: "Check alignment" },
      { id: "other", title: "Inspect other equipment", resource: "Press", date: "2026-10-15", duration: 1, repeat: "once", count: 1, note: "Check alignment" },
    ],
  };
  await page.setInputFiles("#import", {
    name: "equipment-filter.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(filterDocument)),
  });
  await page.waitForFunction(
    () => document.getElementById("document-title").textContent === "Equipment filter regression",
  );
  await ready();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1050 });
    await page.fill("#search", "No matching schedule");
    assert.equal(await page.locator("tbody tr").count(), 0);
    await page.getByText("No schedules match your search and equipment filter.", { exact: false }).waitFor();
    if (process.env.UI_SCREENSHOTS) {
      await mkdir(process.env.UI_SCREENSHOTS, { recursive: true });
      await page.locator("#workspace > section").last().screenshot({ path: `${process.env.UI_SCREENSHOTS}/filtered-${width}.png` });
    }
    assert.deepEqual(await exported(), filterDocument);
    await page.locator("#search").focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Backspace");
    assert.equal(await page.locator("tbody tr").count(), 2);
    assert.equal(await page.getByText("No schedules match your search and equipment filter.", { exact: false }).count(), 0);
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1050 });
    await page.selectOption("#tool-equipment", "all");
    assert.equal(await page.locator("tbody tr").count(), 1);
    assert.equal(await page.locator(".event").count(), 1);
    assert.match(await page.locator("tbody").textContent(), /Inspect named equipment/);
    await page.locator("#tool-equipment").focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("tbody tr").count(), 2);
    assert.equal(await page.locator(".event").count(), 2);
  }
  await page.selectOption("#tool-equipment", "all");
  await page.getByRole("button", { name: "Edit Inspect named equipment", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.fill("#field-note", "Alignment checked");
  await apply();
  assert.equal(await page.locator("tbody tr").count(), 1);
  assert.equal((await exported()).events[0].note, "Alignment checked");
  await page.click("#undo");
  await ready();
  assert.equal(await page.locator("tbody tr").count(), 1);
  assert.deepEqual(await exported(), filterDocument);
  await page.selectOption("#tool-equipment", "");
  assert.equal(await page.locator("tbody tr").count(), 2);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1050 });
    const remove = page.getByRole("button", { name: "Remove Inspect other equipment", exact: true });
    await remove.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1);
    await ready();
    assert.deepEqual((await exported()).events, [filterDocument.events[0]]);
    await page.click("#undo");
    await ready();
    assert.deepEqual(await exported(), filterDocument);
    await page.getByRole("button", { name: "Edit Inspect other equipment", exact: true }).focus();
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#field-title"), "Inspect other equipment");
    await page.keyboard.press("Escape");
  }
  await page.click("#settings");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#editor").evaluate((x) => x.open), false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "No page-level overflow at narrow width",
  );
  const emptyDocument = { version: 1, title: "Empty schedule", events: [] };
  await page.setInputFiles("#import", {
    name: "empty.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(emptyDocument)),
  });
  await page.waitForFunction(() => document.getElementById("document-title").textContent === "Empty schedule");
  await ready();
  await page.getByText("No schedules yet. Use Add to create your first schedule.", { exact: true }).waitFor();
  assert.deepEqual(await exported(), emptyDocument);
  await page.locator("#add").focus();
  await page.keyboard.press("Enter");
  await apply();
  assert.equal(await page.locator("tbody tr").count(), 1);
  assert.equal(await page.getByText("No schedules yet.", { exact: false }).count(), 0);
  await page.click("#undo");
  await ready();
  await page.getByText("No schedules yet.", { exact: false }).waitFor();
  assert.deepEqual(await exported(), emptyDocument);
  if (process.env.UI_SCREENSHOTS) {
    await mkdir(process.env.UI_SCREENSHOTS, { recursive: true });
    await page.screenshot({
      path: process.env.UI_SCREENSHOTS + "/mobile.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.screenshot({
      path: process.env.UI_SCREENSHOTS + "/desktop.png",
      fullPage: true,
    });
  }
  assert.deepEqual(errors, []);
  console.log(
    "Browser workflows, preservation checks, persistence, imports and responsive layout passed.",
  );
} finally {
  await browser.close();
}
