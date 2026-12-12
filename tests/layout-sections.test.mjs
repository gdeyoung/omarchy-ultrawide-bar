#!/usr/bin/env node
// layout-sections.test.mjs — every Omarchy 4.6 bar section renders (v1.6.0).
//
// The 4.6 shell and its CLI lay the bar out in six sections (Util.barSections:
// left, centerBegin, center, centerEnd, right, tray). The fork draws three
// lanes and read three keys, so a widget put in the other three was never
// mounted: `omarchy bar put <id>` with no placement lands in centerEnd
// (PluginRegistry.defaultBarWidgetSection), and the widget silently vanished
// — the merge blocker.
//
// The lanes now fold the other sections in: centerBegin / centerEnd run at the
// start / end of the center lane, and the tray section's widgets sit at the
// right lane's inner edge, beside the tray. Press-and-hold drag-to-reorder
// still works for them: the entry is found in, and written back to, whichever
// section it really lives in.
// Run: node --test tests/layout-sections.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const BarModel = require(path.join(root, "BarModel.js"));
const TrayModel = require(path.join(root, "widgets", "TrayModel.js"));
const barQml = readFileSync(path.join(root, "Bar.qml"), "utf8");

const LANES = ["left", "center", "right"];
const STOCK_SECTIONS = ["left", "centerBegin", "center", "centerEnd", "right", "tray"];

// A six-section shell.json layout, as Util.normalizeLayout hands it to the bar.
const layout = (sections) => {
  const out = {};
  for (const name of STOCK_SECTIONS) out[name] = [];
  for (const [name, ids] of Object.entries(sections)) out[name] = ids.map((id) => ({ id }));
  return out;
};
const ids = (entries) => entries.map((e) => e.id);

// ---------------------------------------------------------------------------
// folding: which lane draws a section, and where in it
// ---------------------------------------------------------------------------

test("the three lanes together draw every stock section, none twice", () => {
  const drawn = LANES.flatMap((lane) => BarModel.laneSections(lane));
  assert.deepStrictEqual([...drawn].sort(), [...STOCK_SECTIONS].sort());
  // Checked against the installed shell when there is one, so a rename in a
  // future Omarchy fails here rather than by a widget vanishing.
  const util = "/usr/share/omarchy/shell/Commons/Util.qml";
  if (existsSync(util)) {
    const m = /readonly property var barSections:\s*\[([^\]]*)\]/.exec(readFileSync(util, "utf8"));
    assert.ok(m, "Util.barSections not found in the installed shell");
    const installed = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    assert.deepStrictEqual([...drawn].sort(), [...installed].sort(),
      `the fork does not draw every installed section: ${installed.join(", ")}`);
  }
});

test("each lane lists its own section among the ones it draws, in bar order", () => {
  for (const lane of LANES) assert.ok(BarModel.laneSections(lane).includes(lane), lane);
  assert.deepStrictEqual(BarModel.laneSections("center"), ["centerBegin", "center", "centerEnd"]);
  assert.deepStrictEqual(BarModel.laneSections("right"), ["tray", "right"]);
  assert.deepStrictEqual(BarModel.laneSections("left"), ["left"]);
});

test("centerBegin runs at the start of the center lane and centerEnd at its end", () => {
  const folded = BarModel.foldSections(layout({
    centerBegin: ["cb.weather"], center: ["omarchy.indicators"], centerEnd: ["ce.new"],
  }));
  assert.deepStrictEqual(ids(folded.center), ["cb.weather", "omarchy.indicators", "ce.new"]);
});

test("the tray section's widgets render at the right lane's inner edge, beside the tray", () => {
  const folded = BarModel.foldSections(layout({
    tray: ["in.drawer"], right: ["omarchy.tray", "omarchy.battery"],
  }));
  // The tray stays innermost (pinTrayToInner), the drawer's widgets follow it.
  assert.deepStrictEqual(ids(BarModel.pinTrayToInner(folded.right, "right")),
    ["omarchy.tray", "in.drawer", "omarchy.battery"]);
});

test("a three-section layout folds to itself, entry settings intact", () => {
  const source = layout({ left: ["omarchy.menu"], center: ["gdeyoung.timepiece"], right: ["omarchy.tray"] });
  source.right[0].settings = { span: 12 };
  const folded = BarModel.foldSections(source);
  for (const lane of LANES) assert.deepStrictEqual(folded[lane], source[lane], lane);
  assert.deepStrictEqual(folded.right[0].settings, { span: 12 });
});

test("missing, null and malformed sections fold to empty lanes and never throw", () => {
  for (const bad of [undefined, null, [], "x", { left: "nope", tray: 7, centerBegin: {} }]) {
    const folded = BarModel.foldSections(bad);
    assert.deepStrictEqual(Object.keys(folded).sort(), [...LANES].sort());
    for (const lane of LANES) assert.deepStrictEqual(folded[lane], [], `${JSON.stringify(bad)} ${lane}`);
  }
});

// ---------------------------------------------------------------------------
// Bar.qml reads the layout through the fold
// ---------------------------------------------------------------------------

test("Bar.qml normalizes shell.json's layout through foldSections()", () => {
  const fn = /\n  function normalizeLayout\(layout\) \{\n([\s\S]*?)\n  \}/.exec(barQml);
  assert.ok(fn, "Bar.qml: function normalizeLayout(layout) not found");
  assert.match(fn[1], /BarModel\.foldSections\(/);
  assert.match(fn[1], /Util\.normalizeLayout\(/);
  assert.match(fn[1], /pinTrayToInner\(folded\.right,\s*"right"\)/);
});

// ---------------------------------------------------------------------------
// drag-to-reorder: an entry folded into a lane is found and written back in
// the section it really lives in
// ---------------------------------------------------------------------------

const config = (sections) => ({ bar: { id: "gdeyoung.ultrawide-bar", layout: layout(sections) } });
const move = (cfg, fromRegion, fromName, toRegion, beforeName) =>
  BarModel.moveLayoutEntry(cfg.bar.layout, fromRegion, fromName, toRegion, beforeName);

test("dropping a centerEnd widget before a center one moves it into center, at the neighbour", () => {
  const cfg = config({ center: ["omarchy.indicators", "gdeyoung.timepiece"], centerEnd: ["new.widget"] });
  assert.equal(move(cfg, "center", "new.widget", "center", "gdeyoung.timepiece"), true);
  assert.deepStrictEqual(ids(cfg.bar.layout.center), ["omarchy.indicators", "new.widget", "gdeyoung.timepiece"]);
  assert.deepStrictEqual(cfg.bar.layout.centerEnd, []);
  // Nothing else was touched.
  assert.deepStrictEqual(Object.keys(cfg.bar.layout).sort(), [...STOCK_SECTIONS].sort());
});

test("dropping a left widget before a tray-section widget puts it in the tray section", () => {
  const cfg = config({ left: ["omarchy.menu"], tray: ["in.drawer"] });
  assert.equal(move(cfg, "left", "omarchy.menu", "right", "in.drawer"), true);
  assert.deepStrictEqual(ids(cfg.bar.layout.tray), ["omarchy.menu", "in.drawer"]);
  assert.deepStrictEqual(cfg.bar.layout.left, []);
  assert.deepStrictEqual(cfg.bar.layout.right, []);
});

test("a drop after the lane's last widget appends to the lane's last non-empty section", () => {
  const cfg = config({ left: ["omarchy.menu"], centerBegin: ["cb.weather"], center: [], centerEnd: ["ce.new"] });
  assert.equal(move(cfg, "left", "omarchy.menu", "center", null), true);
  assert.deepStrictEqual(ids(cfg.bar.layout.centerEnd), ["ce.new", "omarchy.menu"]);
  // An empty lane takes the widget in its own section.
  assert.equal(move(cfg, "center", "omarchy.menu", "right", null), true);
  assert.deepStrictEqual(ids(cfg.bar.layout.right), ["omarchy.menu"]);
});

test("reordering inside one folded lane follows the entries across section borders", () => {
  const cfg = config({ centerBegin: ["cb.weather"], center: ["omarchy.indicators"], centerEnd: ["ce.new"] });
  // Drag the weather after the indicators: it leaves centerBegin for the
  // section its drop neighbour (ce.new) lives in.
  assert.equal(move(cfg, "center", "cb.weather", "center", "ce.new"), true);
  assert.deepStrictEqual(cfg.bar.layout.centerBegin, []);
  assert.deepStrictEqual(ids(cfg.bar.layout.center), ["omarchy.indicators"]);
  assert.deepStrictEqual(ids(cfg.bar.layout.centerEnd), ["cb.weather", "ce.new"]);
});

test("a no-op drop returns false and changes nothing", () => {
  const cfg = config({ left: ["x", "y"], center: ["a", "b"] });
  const before = JSON.stringify(cfg);
  assert.equal(move(cfg, "center", "b", "center", null), false);        // b already last
  assert.equal(move(cfg, "center", "a", "center", "b"), false);          // a already before b
  assert.equal(move(cfg, "center", "not.there", "left", null), false);   // not on the bar
  assert.equal(move(cfg, "left", "a", "left", null), false);             // not in that lane
  assert.equal(JSON.stringify(cfg), before);
});

test("an unknown drop neighbour appends instead of failing", () => {
  const cfg = config({ left: ["omarchy.menu"], centerEnd: ["ce.new"] });
  assert.equal(move(cfg, "left", "omarchy.menu", "center", "ghost.widget"), true);
  assert.deepStrictEqual(ids(cfg.bar.layout.centerEnd), ["ce.new", "omarchy.menu"]);
});

test("single-section lanes keep the old move behaviour", () => {
  const cfg = config({ left: ["a", "b", "c"], right: ["x"] });
  assert.equal(move(cfg, "left", "c", "left", "a"), true);
  assert.deepStrictEqual(ids(cfg.bar.layout.left), ["c", "a", "b"]);
  assert.equal(move(cfg, "left", "a", "right", null), true);
  assert.deepStrictEqual(ids(cfg.bar.layout.left), ["c", "b"]);
  assert.deepStrictEqual(ids(cfg.bar.layout.right), ["x", "a"]);
  // The entry moves with its settings.
  cfg.bar.layout.left[0].settings = { span: 9 };
  assert.equal(move(cfg, "left", "c", "right", "a"), true);
  assert.deepStrictEqual(cfg.bar.layout.right[1], { id: "c", settings: { span: 9 } });
});

test("a layout that is missing sections gains them as arrays, never as anything else", () => {
  const cfg = { bar: {} };
  assert.equal(BarModel.moveLayoutEntry(cfg.bar, "left", "a", "center", null), false);
  cfg.bar.layout = { centerEnd: [{ id: "a" }] };
  assert.equal(BarModel.moveLayoutEntry(cfg.bar.layout, "center", "a", "right", null), true);
  assert.deepStrictEqual(cfg.bar.layout.right, [{ id: "a" }]);
  assert.deepStrictEqual(cfg.bar.layout.centerEnd, []);
});

test("Bar.qml moves bar entries through BarModel.moveLayoutEntry()", () => {
  const fn = /\n  function moveModuleInConfig\(config, fromRegion, fromName, toRegion, beforeName\) \{\n([\s\S]*?)\n  \}/.exec(barQml);
  assert.ok(fn, "Bar.qml: function moveModuleInConfig(...) not found");
  assert.match(fn[1], /BarModel\.moveLayoutEntry\(/);
  assert.match(fn[1], /config\.bar\.layout/);
  // The three-key reader is gone: nothing else indexes the layout by lane alone.
  assert.doesNotMatch(barQml, /function rawLayoutSection\(/);
  assert.doesNotMatch(barQml, /function rawEntryIndex\(/);
});

test("the tray agrees with the lanes about what is on the bar, in every section", () => {
  // An app whose widget is on the bar loses its tray icon (the icon would only
  // show the same thing twice). That test must see the sections the lanes now
  // draw, or a widget put in centerEnd shows twice.
  const dropbox = { id: "dropbox-client", title: "Dropbox" };
  for (const section of STOCK_SECTIONS) {
    const cfg = layout({ [section]: ["omarchy.dropbox"] });
    assert.equal(TrayModel.layoutHasWidget(cfg, "omarchy.dropbox"), true, `layoutHasWidget: ${section}`);
    assert.equal(TrayModel.ownedByOmarchy(dropbox, cfg), true, `ownedByOmarchy: ${section}`);
  }
  const without = layout({ right: ["gdeyoung.sysmon"], centerEnd: ["omarchy.spacer"] });
  assert.equal(TrayModel.layoutHasWidget(without, "omarchy.dropbox"), false);
  assert.equal(TrayModel.ownedByOmarchy(dropbox, without), false);
  // LocalSend is hidden whatever the layout says, and a missing layout is no crash.
  assert.equal(TrayModel.ownedByOmarchy({ id: "localsend" }, null), true);
  assert.equal(TrayModel.layoutHasWidget(null, "omarchy.dropbox"), false);
  assert.equal(TrayModel.ownedByOmarchy(dropbox, null), false);
});
