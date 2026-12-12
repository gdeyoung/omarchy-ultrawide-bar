#!/usr/bin/env node
// workspaces-number.test.mjs — the active workspace keeps its number (v1.6.0).
//
// The widget replaced the active workspace's number with a filled-square
// glyph, so "which is active" meant counting from the left, and the fork lost
// both the number and the stock's per-mode glyph. The number stays now, lit
// in the urgent colour on the focused monitor, and each cell is at least
// 24 px wide, the WCAG 2.5.8 minimum target (it was 18 px).
//
// The binding expressions are lifted out of the widget's QML and evaluated
// against the state table below, so the test pins behaviour, not layout.
// Run: node --test tests/workspaces-number.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const qml = readFileSync(path.join(root, "plugins/gdeyoung.workspaces/Workspaces.qml"), "utf8");

const Model = new Function(
  readFileSync(path.join(root, "plugins/gdeyoung.workspaces/WorkspacesModel.js"), "utf8")
  + "; return { slotLabel };")();

// `name: expression` on its own line, once in the file.
const binding = (name) => {
  const hits = [...qml.matchAll(new RegExp(`^[ \\t]*${name}: (.*)$`, "gm"))];
  assert.equal(hits.length, 1, `Workspaces.qml: expected exactly one \`${name}:\` binding, found ${hits.length}`);
  return hits[0][1].trim();
};
const evaluate = (expression) =>
  new Function("Model", `return function (root, modelData, shown, Style) { return (${expression}) }`)(Model);

test("the slot's text is its number — never the filled-square glyph", () => {
  const expression = binding("text");
  assert.equal(expression, "Model.slotLabel(root.first, modelData)");
  // Neither the escape nor the character is still in the file.
  assert.doesNotMatch(qml, /\\uDB85\\uDCFB|\\u\{?f83fb\}?|\u{f83fb}/u);
});

test("the text binding, evaluated: focused, other monitor, empty, guest", () => {
  const text = evaluate(binding("text"));
  assert.equal(text({ first: 1, monitorFocused: true }, 5, true, null), "5");    // focused + active
  assert.equal(text({ first: 1, monitorFocused: true }, 7, false, null), "7");   // focused, not active
  assert.equal(text({ first: 1, monitorFocused: false }, 3, true, null), "3");   // active on another monitor
  assert.equal(text({ first: 11, monitorFocused: true }, 22, false, null), "(2)"); // a guest workspace
  assert.equal(text({ first: 11, monitorFocused: true }, 20, false, null), "0");   // the block's tenth slot
});

test("the active number is lit only on the focused monitor; empty cells keep 0.5", () => {
  assert.equal(binding("active"), "shown && root.monitorFocused");
  assert.equal(binding("opacity"), "shown || occupied ? 1 : 0.5");
  // The stock WidgetButton lights an active label with bar.urgent by default;
  // the widget does not switch that off.
  assert.doesNotMatch(qml, /useActiveColor\s*:/);
  const widgetButton = "/usr/share/omarchy/shell/Ui/WidgetButton.qml";
  if (existsSync(widgetButton))
    assert.match(readFileSync(widgetButton, "utf8"), /property bool useActiveColor: true/);
});

test("every cell is at least 24 px wide on a horizontal bar, the bar's thickness on a vertical one", () => {
  const expression = binding("fixedWidth");
  assert.equal(expression, "root.vertical ? root.barSize : Math.max(24, Style.space(20))");
  const width = new Function("root", "Style", `return (${expression})`);
  const space = (px) => px;                         // unscaled theme: 20 px
  assert.equal(width({ vertical: false, barSize: 24 }, { space }), 24);
  assert.equal(width({ vertical: false, barSize: 24 }, { space: () => 16 }), 24);   // a small theme still gets the minimum
  assert.equal(width({ vertical: false, barSize: 24 }, { space: () => 30 }), 30);   // a large one keeps its scale
  assert.equal(width({ vertical: true, barSize: 36 }, { space }), 36);
  assert.equal(binding("fixedHeight"), "root.barSize");
});
