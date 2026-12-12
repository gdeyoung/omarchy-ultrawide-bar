#!/usr/bin/env node
// settings-gear.test.mjs — the Bar Settings gear can be found (v1.6.0).
//
// The gear only rendered when `bar.centerAnchor` named a widget that is on the
// bar — and the config named one that is not — so the only way into the
// settings popup was a right-click on empty bar space. Now the gear sits
// right of the centered group when no anchor is set, and keeps its place left
// of the anchored clock when there is one.
//
// Run: node --test tests/settings-gear.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NO_QML, againstStubs, report, runQml, writeStockStubs } from "./helpers/qml-runtime.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const bar = readFileSync(path.join(root, "Bar.qml"), "utf8");

// The horizontal center arrangement: everything between the two Components.
const centerSrc = bar.slice(bar.indexOf("id: horizontalCenterModules"));

// The object declared with `id: <name>`: from its opening brace to its matching
// close. (No string or comment in these blocks carries an unbalanced brace.)
const objectWithId = (src, name) => {
  const at = src.indexOf(`id: ${name}`);
  assert.ok(at > 0, `id: ${name} not found`);
  const open = src.lastIndexOf("{", at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}" && (depth -= 1) === 0) return src.slice(open, i + 1);
  }
  assert.fail(`id: ${name}: unbalanced braces`);
};

const gearSrc = objectWithId(centerSrc, "settingsGear");

test("the unanchored center group has an id the gear can hang off", () => {
  const group = /\n(\s*)ModuleList \{\n([\s\S]*?)\n\1\}/.exec(centerSrc.slice(0, centerSrc.indexOf("id: settingsGear")));
  assert.ok(group, "the unanchored ModuleList in horizontalCenterModules not found");
  assert.match(group[2], /id: centerGroup/);
  assert.match(group[2], /visible: !centerRoot\.hasAnchor/);
  assert.match(group[2], /entries: centerRoot\.entries/);
});

test("the gear is not tied to the anchored layout any more", () => {
  assert.doesNotMatch(gearSrc, /visible: centerRoot\.hasAnchor/);
  // Unanchored: right of the centered group. Anchored: left of the clock.
  assert.match(gearSrc, /anchors\.left: centerRoot\.hasAnchor \? undefined : centerGroup\.right/);
  assert.match(gearSrc, /anchors\.right: centerRoot\.hasAnchor \? centerAnchorModule\.left : undefined/);
  assert.match(gearSrc, /anchors\.leftMargin: Style\.space\(4\)/);
  assert.match(gearSrc, /anchors\.rightMargin: Style\.space\(4\)/);
});

test("the gear looks like the one it replaces: ⚙, body size, bar text, 0 -> 0.75 on hover", () => {
  assert.match(gearSrc, /text: "⚙"/);
  assert.match(gearSrc, /font\.pixelSize: Style\.font\.body/);
  assert.match(gearSrc, /color: root\.barForeground/);
  assert.match(gearSrc, /opacity: root\.barHovered \? 0\.75 : 0/);
  assert.match(gearSrc, /Behavior on opacity \{\n\s*NumberAnimation \{ duration: 140/);
});

test("the gear is only there when it can be seen and clicked", () => {
  // An invisible gear must not eat clicks on the bar behind it.
  assert.match(gearSrc, /visible: opacity > 0/);
  assert.match(gearSrc, /cursorShape: Qt\.PointingHandCursor/);
});

test("the gear names what it opens", () => {
  assert.match(gearSrc, /showTooltip\(settingsGear, "Bar Settings"\)/);
  assert.match(gearSrc, /hideTooltip\(settingsGear\)/);
  // The bar's tooltip machinery wants the target to say it is hovered.
  assert.match(gearSrc, /readonly property bool tooltipHovered: .*containsMouse/);
  // The popup it opens is the same one the right-click opens.
  assert.match(gearSrc, /root\.settingsToggledByIpc = !root\.settingsToggledByIpc/);
  assert.match(bar, /text: "Bar Settings"/);
});

test("the anchored arrangement keeps its place: the group before the clock ends at the gear", () => {
  const before = centerSrc.slice(0, centerSrc.indexOf("id: centerAnchorModule"));
  assert.match(before, /anchors\.right: settingsGear\.left/);
});

// ---------------------------------------------------------------------------
// the runtime: the real gear object, verbatim, under qml offscreen
// ---------------------------------------------------------------------------

test("the real gear, run: right of the group when unanchored, left of the clock when anchored, and back",
  { skip: NO_QML }, () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ultrawide-gear-"));
    try {
      writeStockStubs(dir);
      writeFileSync(path.join(dir, "Main.qml"), `
import QtQuick
import Stock.Commons

Item {
  id: root
  width: 600
  height: 24
  // What the gear binds to, standing in for the bar.
  property bool barHovered: false
  property color barForeground: "#ffffff"
  property string fontFamily: "sans-serif"
  property bool settingsToggledByIpc: false
  property int panelBarSize: 24
  property var tips: []
  function showTooltip(target, text) { tips.push(String(text)) }
  function hideTooltip(target) { tips.push("hide") }

  Item {
    id: centerRoot
    property bool hasAnchor: false
    anchors.fill: parent
    // The centered group (x 200..400) and the anchored clock (x 150..450).
    Item { id: centerGroup; anchors.centerIn: parent; width: 200; height: 24 }
    Item { id: centerAnchorModule; anchors.centerIn: parent; width: 300; height: 24 }

    Item ${againstStubs(gearSrc)}
  }

  function report(label) {
    console.log("G " + label
      + " x=" + Math.round(settingsGear.x)
      + " right=" + Math.round(settingsGear.x + settingsGear.width)
      + " visible=" + settingsGear.visible
      + " opacity=" + settingsGear.opacity.toFixed(2)
      + " tip=" + tips.join("|")
      + " hovered=" + settingsGear.tooltipHovered)
  }

  property int step: 0

  Timer {
    interval: 300
    repeat: true
    running: true
    onTriggered: {
      if (root.step === 0) { tips = []; root.report("idle"); root.barHovered = true }
      else if (root.step === 1) { root.report("hover"); gearPointer.entered() }
      else if (root.step === 2) { root.report("tooltip"); gearPointer.exited(); centerRoot.hasAnchor = true }
      else if (root.step === 3) { root.report("anchored"); centerRoot.hasAnchor = false }
      else if (root.step === 4) { root.report("back"); Qt.exit(0) }
      root.step++
    }
  }
}
`);
      const out = runQml(dir);
      const g = (label) => {
        const line = report(out, "G", label);
        assert.ok(line, `no report for ${label}:\n${out}`);
        return line;
      };
      assert.doesNotMatch(out, /TypeError|ReferenceError|is not a type|failed to load|is not a function|Cannot anchor/,
        `the harness threw:\n${out}`);

      // Not hovered: nothing drawn, nothing to click, and already in place.
      assert.match(g("idle"), /^x=404 .*visible=false opacity=0\.00 tip= hovered=false$/);
      // Hovered: fades in where it sits, without moving.
      assert.match(g("hover"), /^x=404 .*visible=true opacity=0\.75 tip= /);
      // It names what it opens, and takes the tooltip away again.
      assert.match(g("tooltip"), /^x=404 .*opacity=0\.75 tip=Bar Settings hovered=false$/);
      // Anchored: its right edge is 4 px left of the clock, and it stays where it was.
      assert.match(g("anchored"), /^x=125 right=146 visible=true opacity=0\.75 tip=Bar Settings\|hide hovered=false$/);
      assert.match(g("back"), /^x=404 .*visible=true opacity=0\.75/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
