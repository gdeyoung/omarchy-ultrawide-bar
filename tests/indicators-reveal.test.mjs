#!/usr/bin/env node
// indicators-reveal.test.mjs — the revealed toggles are legible (v1.6.0).
//
// The stock BarIndicator dims an inactive indicator to 0.45 opacity (2.68:1 on
// the stock background) and distinguishes "on" by opacity alone. The sweep
// asks for 0.70 (4.64:1) on the revealed ones and an accent-tinted pill
// behind the active one.
//
// The catch is in the stock's implementation: BarIndicator.syncIndicatorOpacity()
// assigns `root.opacity` imperatively on six change signals, and a direct
// assignment in QML removes whatever binding was on that property. A binding
// installed from outside therefore survives only until the next stock sync —
// which is the hover reveal itself, the one moment the value matters.
//
// So the fork re-asserts its binding after every one of the stock's syncs.
// These tests run the real code: the stock's Ui/BarIndicator.qml (properties,
// sync and handlers, lifted verbatim from the installed shell) and the fork's
// own widgets/Indicators.qml (the loader's injectProps, its opacity binding
// and its Connections block, lifted verbatim), under qml offscreen.
// Run: node --test tests/indicators-reveal.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const forkIndicators = readFileSync(path.join(root, "widgets/Indicators.qml"), "utf8");
const STOCK_BAR_INDICATOR = "/usr/share/omarchy/shell/Ui/BarIndicator.qml";
const STOCK_WIDGET_BUTTON = "/usr/share/omarchy/shell/Ui/WidgetButton.qml";
const QML = ["/usr/lib/qt6/bin/qml", "qml"].find((p) => {
  const r = spawnSync("sh", ["-c", `command -v ${JSON.stringify(p)}`], { encoding: "utf8" });
  return r.status === 0;
});

// ---------------------------------------------------------------------------
// lifting real code out of a QML file
// ---------------------------------------------------------------------------

const liftLine = (src, re, what) => {
  const m = re.exec(src);
  assert.ok(m, `not found: ${what || re}`);
  return m[0];
};

// A block that starts with `startRe` and ends at the closing brace on the
// same indent as the block's own first line.
const liftBlock = (src, startRe, what) => {
  const m = startRe.exec(src);
  assert.ok(m, `not found: ${what || startRe}`);
  const indent = m[0].match(/^[ \t]*/)[0];
  const rest = src.slice(m.index);
  const end = new RegExp(`\\n${indent}\\}`).exec(rest);
  assert.ok(end, `unterminated block: ${what || startRe}`);
  return rest.slice(0, end.index + end[0].length);
};

const liftFunction = (src, name) =>
  liftBlock(src, new RegExp(`^[ \\t]*function ${name}\\(\\) \\{\\n`, "m"), `function ${name}()`);

const liftConnections = (src) =>
  liftBlock(src, /^[ \t]*Connections \{\n/m, "the Connections block");

// ---------------------------------------------------------------------------
// the source contracts
// ---------------------------------------------------------------------------

test("the loader has its own revealed opacity, and it is 0.7", () => {
  assert.match(forkIndicators, /property real revealedOpacity: 0\.7/);
});

test("the active indicator sits on an accent pill, declared before the indicator it backs", () => {
  const loader = forkIndicators.slice(forkIndicators.indexOf("component IndicatorLoader: Item {"));
  const pill = loader.indexOf("Rectangle {");
  const source = loader.indexOf("id: indicatorSource");
  assert.ok(pill > 0 && source > pill, "the pill must be declared before the indicator source");
  const block = loader.slice(pill, source);
  assert.match(block, /anchors\.fill: parent/);
  assert.match(block, /anchors\.margins: Style\.space\(2\)/);
  assert.match(block, /radius: Style\.cornerRadius/);
  assert.match(block, /color: Style\.selectedAccentFill/);
  assert.match(block, /visible: .*indicatorBlock === "active".*/);
  assert.match(block, /visible: .*effectiveActive/);
});

test("the opacity binding is the fork's, and the stock's syncs cannot take it away", () => {
  const fn = liftFunction(forkIndicators, "syncRevealedOpacity");
  assert.match(fn, /Qt\.binding\(/);
  assert.match(fn, /revealedOpacity/);
  assert.match(fn, /hasVisualContent/);
  assert.match(fn, /concealed/);
  assert.match(fn, /dimmed/);

  // Every signal the stock syncs on is re-asserted after it.
  const connections = liftConnections(forkIndicators);
  for (const signal of ["onActiveChanged", "onEffectiveActiveChanged", "onBarChanged",
    "onBelongsInBlockChanged", "onInactiveRevealedChanged", "onIndicatorBlockChanged"]) {
    assert.match(connections, new RegExp(`function ${signal}\\(\\)`), `no re-assert on ${signal}`);
  }
  assert.match(connections, /function onInactiveRevealedChanged\(\) \{[^}]*syncRevealedOpacity\(\)/);
});

// ---------------------------------------------------------------------------
// the runtime: the stock's indicator and the fork's loader, for real
// ---------------------------------------------------------------------------

const harness = () => {
  const stock = readFileSync(STOCK_BAR_INDICATOR, "utf8");
  const widgetButton = readFileSync(STOCK_WIDGET_BUTTON, "utf8");

  const stockProps = [
    liftLine(stock, /^[ \t]*property string indicatorBlock: .*$/m, "indicatorBlock"),
    liftLine(stock, /^[ \t]*property var indicatorHost: .*$/m, "indicatorHost"),
    liftLine(stock, /^[ \t]*property var activeOverride: .*$/m, "activeOverride"),
    liftLine(stock, /^[ \t]*property bool revealWhenInactive: .*$/m, "revealWhenInactive"),
    liftLine(stock, /^[ \t]*readonly property bool effectiveActive: .*$/m, "effectiveActive"),
    liftLine(stock, /^[ \t]*readonly property bool belongsInBlock: .*$/m, "belongsInBlock"),
    liftLine(stock, /^[ \t]*readonly property bool inactiveRevealed: .*$/m, "inactiveRevealed"),
  ].join("\n");
  const stockSync = liftFunction(stock, "syncIndicatorOpacity");
  const stockHandlers = [...stock.matchAll(/^[ \t]*(?:on\w+Changed|Component\.onCompleted): syncIndicatorOpacity\(\)$/gm)]
    .map((m) => m[0]).join("\n");
  const stockBindings = [
    liftLine(stock, /^[ \t]*dimmed: .*$/m, "dimmed"),
    liftLine(stock, /^[ \t]*concealed: .*$/m, "concealed"),
  ].join("\n");

  const buttonOpacity = liftLine(widgetButton, /^[ \t]*opacity: !hasVisualContent \|\| concealed.*$/m, "WidgetButton opacity");
  const buttonBehavior = liftBlock(widgetButton, /^[ \t]*Behavior on opacity \{\n/m, "WidgetButton opacity behavior")
    .replace(/Style\.duration\(140\)/, "140");

  const forkOpacity = liftLine(forkIndicators, /^[ \t]*property real revealedOpacity: .*$/m, "revealedOpacity");
  const forkInject = liftFunction(forkIndicators, "injectProps");
  const forkSync = liftFunction(forkIndicators, "syncRevealedOpacity");
  const forkConnections = liftConnections(forkIndicators);
  const forkSyncActive = liftFunction(forkIndicators, "syncActiveState");

  // The pill's own visibility rule, lifted from the fork's Rectangle.
  const loaderSrc = forkIndicators.slice(forkIndicators.indexOf("component IndicatorLoader: Item {"));
  const pillVisible = liftLine(loaderSrc, /^[ \t]*visible: .*effectiveActive.*$/m, "the pill's visible binding");

  return `import QtQuick

Item {
  id: root
  width: 10
  height: 10
  property var bar: null
  property bool revealInactiveIndicators: false

  // ---- the stock WidgetButton, the parts opacity goes through ----
  component StockButton: Item {
    id: button
    property var bar: null
    property bool active: false
    property bool dimmed: false
    property bool concealed: false
    readonly property bool hasVisualContent: true
    ${buttonOpacity}
    ${buttonBehavior}
  }

  // ---- the stock BarIndicator: its properties, its sync, its handlers ----
  component StockIndicator: StockButton {
    id: indicator
    ${stockProps}
    ${stockBindings}
    ${stockSync}
    ${stockHandlers}
  }

  // ---- the fork's IndicatorLoader: its code, verbatim ----
  Item {
    id: indicatorSlot
    ${forkOpacity}
    property string indicatorBlock: "inactive"
    readonly property string indicatorId: "NightLight"
    readonly property var indicatorSettings: ({})
    property var indicatorsModule: null
    property bool reportActiveState: false
    property bool activeStateObserved: false

    Loader {
      id: indicatorSource
      sourceComponent: Component { StockIndicator { } }
      onLoaded: { indicatorSlot.injectProps() }
    }

    Rectangle {
      id: pill
      width: 10
      height: 10
      ${pillVisible}
    }

    ${forkConnections}
    ${forkInject}
    ${forkSync}
    ${forkSyncActive}
  }

  property int step: 0

  function report(label) {
    var item = indicatorSource.item
    console.log("R " + label
      + " opacity=" + item.opacity.toFixed(3)
      + " pill=" + (pill.visible ? "1" : "0")
      + " active=" + item.effectiveActive
      + " concealed=" + item.concealed)
  }

  Timer {
    interval: 260
    repeat: true
    running: true
    onTriggered: {
      if (root.step === 0) { root.report("loaded-concealed"); root.revealInactiveIndicators = true }
      else if (root.step === 1) { root.report("revealed"); indicatorSource.item.active = true }
      else if (root.step === 2) { root.report("active"); indicatorSource.item.active = false }
      else if (root.step === 3) { root.report("deactivated-revealed"); root.revealInactiveIndicators = false }
      else if (root.step === 4) { root.report("concealed"); indicatorSlot.indicatorBlock = "active"; indicatorSlot.injectProps() }
      else if (root.step === 5) { root.report("active-block"); indicatorSource.item.bar = ({ id: "bar" }) }
      else if (root.step === 6) { root.report("after-bar-change"); Qt.exit(0) }
      root.step++
    }
  }
}
`;
};

test("the revealed indicator reads 0.70, the active one 1.0, the hidden one 0.0",
  { skip: QML && existsSync(STOCK_BAR_INDICATOR) && existsSync(STOCK_WIDGET_BUTTON)
    ? false
    : "qml or the installed stock Ui is not available" },
  () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ultrawide-indicators-"));
    try {
      writeFileSync(path.join(dir, "Main.qml"), harness());
      const r = spawnSync(QML, ["-platform", "offscreen", path.join(dir, "Main.qml")], {
        cwd: dir,
        encoding: "utf8",
        timeout: 30_000,
        env: { ...process.env, QT_QPA_PLATFORM: "offscreen", QT_FORCE_STDERR_LOGGING: "1" },
      });
      const out = (r.stdout || "") + (r.stderr || "");
      const line = (label) => {
        const m = new RegExp(`^(?:qml: )?R ${label} (.*)$`, "m").exec(out);
        assert.ok(m, `no report for ${label}:\n${out}`);
        return m[1];
      };
      assert.doesNotMatch(out, /TypeError|ReferenceError|is not a type|failed to load|is not a function/,
        `the harness threw:\n${out}`);
      assert.match(line("loaded-concealed"), /opacity=0\.000/);
      assert.match(line("revealed"), /opacity=0\.700/);
      assert.match(line("active"), /opacity=1\.000/);
      assert.match(line("deactivated-revealed"), /opacity=0\.700/);
      assert.match(line("concealed"), /opacity=0\.000/);
      assert.match(line("active-block"), /opacity=1\.000/);
      assert.match(line("active-block"), /pill=1/);
      assert.match(line("after-bar-change"), /opacity=1\.000/);
      // The pill belongs to the active indicator only.
      assert.match(line("revealed"), /pill=0/);
      assert.match(line("loaded-concealed"), /pill=0/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
