#!/usr/bin/env node
// group-hairline.test.mjs — the right lane's groups can be told apart (v1.6.0).
//
// Seventeen glyphs in one run, every gap the same width: which meter belongs to
// which group is a search. A `group` tag on a layout entry
// (`omarchy bar set <id> group <name>`) names the group a widget is in, and
// the lane draws a hairline ahead of the first widget of each group.
//
// No tags anywhere, no hairlines: today's look is unchanged.
// Run: node --test tests/group-hairline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NO_QML, againstStubs, report, runQml, writeStockStubs } from "./helpers/qml-runtime.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const BarModel = require(path.join(root, "BarModel.js"));
const bar = readFileSync(path.join(root, "Bar.qml"), "utf8");

const entry = (id, group) => (group === undefined ? { id } : { id, group });

test("a tag names the group; no tag is no group", () => {
  assert.equal(BarModel.groupTag(entry("a")), "");
  assert.equal(BarModel.groupTag(entry("a", "meters")), "meters");
  assert.equal(BarModel.groupTag(entry("a", 7)), "7");
  assert.equal(BarModel.groupTag("plain-string"), "");
  assert.equal(BarModel.groupTag(undefined), "");
});

test("the hairline goes ahead of the first widget of each group, and nowhere else", () => {
  const entries = [
    entry("gdeyoung.sysmon", "meters"),
    entry("afruth.omarchy-xr", "session"),
    entry("ubruckhaus.bluetooth-monitor", "link"),
    entry("gdeyoung.powercore", "power"),
  ];
  assert.deepStrictEqual(entries.map((_, i) => BarModel.startsGroup(entries, i)),
    [false, true, true, true]);
});

test("widgets in the same group are not separated", () => {
  const entries = [entry("a", "meters"), entry("b", "meters"), entry("c", "meters")];
  assert.deepStrictEqual(entries.map((_, i) => BarModel.startsGroup(entries, i)), [false, false, false]);
});

test("an untagged widget after a tagged one gets no hairline; a tagged one after an untagged one does", () => {
  const entries = [entry("a", "meters"), entry("b"), entry("c", "link"), entry("d")];
  assert.deepStrictEqual(entries.map((_, i) => BarModel.startsGroup(entries, i)), [false, false, true, false]);
});

test("the lane's first widget never opens a group — there is no neighbour to differ from", () => {
  assert.equal(BarModel.startsGroup([entry("a", "meters")], 0), false);
  assert.equal(BarModel.startsGroup([entry("a"), entry("b", "meters")], 1), true);
});

test("an empty or broken list never starts a group", () => {
  assert.equal(BarModel.startsGroup([], 0), false);
  assert.equal(BarModel.startsGroup(undefined, 0), false);
  assert.equal(BarModel.startsGroup([entry("a", "x")], 3), false);
  assert.equal(BarModel.startsGroup([entry("a", "x")], -1), false);
});

test("the horizontal list draws the hairline, the vertical one does not", () => {
  const horizontal = bar.slice(bar.indexOf("id: horizontalModuleList"));
  const vertical = bar.slice(bar.indexOf("id: verticalModuleList"));
  const hEnd = horizontal.indexOf("id: verticalModuleList");
  const h = horizontal.slice(0, hEnd > 0 ? hEnd : horizontal.length);
  const v = vertical.slice(0, vertical.indexOf("component ModuleSlot: Item {"));

  assert.match(h, /required property int index/);
  assert.match(h, /groupStart: BarModel\.startsGroup\(moduleListRoot\.entries, index\)/);
  assert.doesNotMatch(v, /groupStart/);
});

test("the hairline is the stock's: one hairline wide, inset from the bar's edges, bar text at 18 %", () => {
  const slot = bar.slice(bar.indexOf("component ModuleSlot: Item {"));
  const hairline = slot.slice(slot.indexOf("Rectangle {", slot.indexOf("property bool groupStart")),
    slot.indexOf("id: componentLoader"));
  assert.match(hairline, /visible: slot\.groupStart/);
  assert.match(hairline, /width: Style\.spacing\.hairline/);
  assert.match(hairline, /height: panelBarSize - 2 \* Style\.space\(6\)/);
  assert.match(hairline, /anchors\.verticalCenter: parent\.verticalCenter/);
  assert.match(hairline, /color: Util\.alpha\(Color\.bar\.text, 0\.18\)/);
  // Decorative: it takes no clicks and no hover.
  assert.doesNotMatch(hairline, /MouseArea|HoverHandler/);
});

test("Style.spacing.hairline and Util.alpha exist in the installed stock", () => {
  const style = "/usr/share/omarchy/shell/Commons/Style.qml";
  const util = "/usr/share/omarchy/shell/Commons/Util.qml";
  if (!existsSync(style) || !existsSync(util)) return;
  assert.match(readFileSync(style, "utf8"), /readonly property int hairline/);
  assert.match(readFileSync(util, "utf8"), /function alpha\(/);
});

// ---------------------------------------------------------------------------
// the runtime: the real delegate and the real hairline, verbatim, under qml
// ---------------------------------------------------------------------------

test("the real horizontal list, run: a hairline ahead of each tagged group's first widget, none untagged",
  { skip: NO_QML }, () => {
    const listSrc = bar.slice(bar.indexOf("id: horizontalModuleList"), bar.indexOf("id: verticalModuleList"));
    const delegate = /^[ \t]*ModuleSlot \{\n\s*required property var modelData\n\s*required property int index\n[\s\S]*?\n[ \t]*\}/m
      .exec(listSrc)?.[0];
    assert.ok(delegate, "the horizontal list's ModuleSlot delegate not found");
    const slotSrc = bar.slice(bar.indexOf("component ModuleSlot: Item {"));
    const hairlineSrc = slotSrc.slice(slotSrc.indexOf("Rectangle {", slotSrc.indexOf("property bool groupStart")));
    const hairline = /^Rectangle \{\n[\s\S]*?\n[ \t]*\}/m.exec(hairlineSrc)?.[0];
    assert.ok(hairline, "the hairline Rectangle in ModuleSlot not found");

    const dir = mkdtempSync(path.join(tmpdir(), "ultrawide-hairline-"));
    try {
      writeFileSync(path.join(dir, "BarModel.js"), readFileSync(path.join(root, "BarModel.js")));
      writeStockStubs(dir);
      writeFileSync(path.join(dir, "Main.qml"), `
import QtQuick
import Stock.Commons
import "BarModel.js" as BarModel

Item {
  id: root
  width: 400
  height: 24
  property int panelBarSize: 24

  // The slot, as far as the hairline knows it, with the fork's real hairline in it.
  component ModuleSlot: Item {
    id: slot
    required property var entry
    property string region: ""
    property bool groupStart: false
    width: 20
    height: root.panelBarSize

${againstStubs(hairline)}
  }

  Row {
    id: moduleListRoot
    property var entries: [
      { id: "omarchy.tray" },
      { id: "gdeyoung.timemachine" },
      { id: "gdeyoung.sysmon", group: "meters" },
      { id: "m.cpu", group: "meters" },
      { id: "afruth.omarchy-xr", group: "session" },
      { id: "omarchy.network" },
    ]
    property string region: "right"
    spacing: 0

    Repeater {
      id: repeater
      model: moduleListRoot.entries

${delegate}
    }
  }

  function marks() {
    var out = []
    for (var i = 0; i < repeater.count; i++) {
      var slot = repeater.itemAt(i)
      var line = slot.children[0]
      if (line.visible) out.push(i + ":" + Math.round(line.width) + "x" + Math.round(line.height)
        + "@" + Math.round(slot.x + line.x) + "/h" + Math.round(slot.height))
    }
    return out.length ? out.join(",") : "none"
  }

  property int step: 0

  Timer {
    interval: 200
    repeat: true
    running: true
    onTriggered: {
      if (root.step === 0) {
        console.log("H tagged slots=" + repeater.count + " marks=" + marks()
          + " width=" + Math.round(moduleListRoot.implicitWidth))
        moduleListRoot.entries = [{ id: "a" }, { id: "b" }, { id: "c" }]
      } else if (root.step === 1) {
        console.log("H untagged slots=" + repeater.count + " marks=" + marks()
          + " width=" + Math.round(moduleListRoot.implicitWidth))
        Qt.exit(0)
      }
      root.step++
    }
  }
}
`);
      const out = runQml(dir);
      const h = (label) => {
        const line = report(out, "H", label);
        assert.ok(line, `no report for ${label}:\n${out}`);
        return line;
      };
      assert.doesNotMatch(out, /TypeError|ReferenceError|is not a type|failed to load|is not a function/,
        `the harness threw:\n${out}`);

      // Slot 2 opens "meters" and slot 4 opens "session"; slot 3 is still
      // "meters", the first two and the last are untagged.
      assert.equal(h("tagged"), "slots=6 marks=2:1x12@40/h24,4:1x12@80/h24 width=120");
      assert.equal(h("untagged"), "slots=3 marks=none width=60");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
