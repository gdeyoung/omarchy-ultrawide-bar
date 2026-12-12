// Shared by the tests that run lifted QML under the qml runtime.
//
// The real shell cannot be imported there (Quickshell's types live inside the
// quickshell binary), so a block is lifted out of its file verbatim and run
// against stand-ins for the stock singletons it reads.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export const QML = ["/usr/lib/qt6/bin/qml", "qml"].find((p) =>
  spawnSync("sh", ["-c", `command -v ${JSON.stringify(p)}`], { statusOnly: true }).status === 0);

export const NO_QML = QML ? false : "the qml runtime is not available";

// Style and Util under their own names; Color as StockColor (see `stubsFor`).
export const writeStockStubs = (dir) => {
  const commons = path.join(dir, "Stock", "Commons");
  mkdirSync(commons, { recursive: true });
  const files = {
    qmldir: "module Stock.Commons\nsingleton Style 1.0 Style.qml\nsingleton Util 1.0 Util.qml\n"
      + "singleton StockColor 1.0 StockColor.qml\n",
    "Style.qml": `pragma Singleton
import QtQuick

QtObject {
  property QtObject font: QtObject { property int body: 12 }
  property QtObject spacing: QtObject { property int hairline: 1 }
  function space(n) { return n }
}
`,
    "Util.qml": `pragma Singleton
import QtQuick

QtObject {
  function alpha(c, a) { return c }
}
`,
    "StockColor.qml": `pragma Singleton
import QtQuick

QtObject {
  property QtObject bar: QtObject { property color text: "#ffffff" }
}
`,
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(commons, name), text);
};

// `Color` is also what the bare qml runtime calls Qt's colour value type, and
// it resolves that before any import; the shell's engine resolves the
// qs.Commons singleton first. Renaming the reference is the one change the
// harness makes to a lifted block.
export const againstStubs = (qml) => qml.replace(/\bColor\./g, "StockColor.");

// Offscreen, and with QML's logging forced to stderr: without that the qml
// tool prints nothing at all, console.log included.
export const runQml = (dir) => {
  const r = spawnSync(QML, ["-platform", "offscreen", "-I", dir, path.join(dir, "Main.qml")], {
    cwd: dir,
    encoding: "utf8",
    timeout: 30_000,
    env: { ...process.env, QT_QPA_PLATFORM: "offscreen", QT_FORCE_STDERR_LOGGING: "1" },
  });
  return (r.stdout || "") + (r.stderr || "");
};

// A harness report line: `qml: <tag> <label> <fields>` -> the fields.
export const report = (out, tag, label) => {
  const m = new RegExp(`^(?:qml: )?${tag} ${label} (.*)$`, "m").exec(out);
  return m ? m[1] : null;
};
