#!/usr/bin/env bash
# Pins the bundled indicator set (v1.5.0 sync with the stock 4.6 bar):
#  - the default entries resolve to indicator files and to manifest options
#  - every indicator glyph is ONE code point (the bar button text contract)
#  - no single-file QML imports; Io types carry `import Quickshell.Io`
# Prints drift against the installed stock indicators (informational only):
# after an Omarchy bump, re-sync the drifted files from plugins/bar/indicators.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
command -v node >/dev/null || { echo "SKIP: node not installed"; exit 0; }
node - "$ROOT" <<'JS'
const fs = require("fs")
const path = require("path")
const assert = require("assert")

const root = process.argv[2]
const read = p => fs.readFileSync(path.join(root, p), "utf8")

// -- default entries: the stock 4.6 order, with the fork's Dictation first --
const host = read("widgets/Indicators.qml")
const list = /defaultIndicatorEntries:\s*\[([^\]]*)\]/.exec(host)
assert.ok(list, "defaultIndicatorEntries not found")
const entries = [...list[1].matchAll(/"([^"]+)"/g)].map(m => m[1])
assert.deepStrictEqual(entries, [
  "Dictation", "PasswordlessSudo", "PasswordlessLogin", "ScreenRecording",
  "RemoteSession", "Reminder", "NightLight", "Dnd", "StayAwake",
])

// -- every entry has a file, and the manifest offers it in the same order --
for (const id of entries)
  assert.ok(fs.existsSync(path.join(root, "indicators", id + ".qml")), `missing indicators/${id}.qml`)
const manifest = JSON.parse(read("widgets/Indicators.manifest.json"))
const options = manifest.barWidget.schema[0].options.map(o => o.value)
assert.deepStrictEqual(options, entries, "manifest options should match the default entries")

// -- one code point per glyph (BarIconButton renders exactly one) --
let glyphCount = 0
for (const id of entries) {
  const src = read(`indicators/${id}.qml`)
  for (const key of ["activeText", "inactiveText"]) {
    const m = new RegExp(`\\b${key}:\\s*"([^"]*)"`).exec(src)
    if (!m) continue
    assert.strictEqual([...m[1]].length, 1, `${id}.qml ${key} must be exactly one glyph`)
    glyphCount++
  }
}

// -- security indicators never sit among the hover-revealed inactive ones --
for (const id of ["PasswordlessSudo", "PasswordlessLogin", "RemoteSession"])
  assert.match(read(`indicators/${id}.qml`), /revealWhenInactive:\s*false/, `${id} must hide while inactive`)

// -- loader guards across every QML file in the plugin --
function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    if (name === ".git") continue
    if (fs.statSync(p).isDirectory()) walk(p, out)
    else if (name.endsWith(".qml")) out.push(p)
  }
  return out
}
const files = walk(root)
assert.ok(files.length > 5, "expected QML files")
for (const file of files) {
  const src = fs.readFileSync(file, "utf8")
  const rel = path.relative(root, file)
  assert.doesNotMatch(src, /^import\s+"[^"]+\.qml"/m, `${rel}: single-file QML import`)
  if (/\bFileView\b|\bProcess\s*\{/.test(src))
    assert.match(src, /^import Quickshell\.Io$/m, `${rel}: FileView/Process without import Quickshell.Io`)
}

// -- drift report against the installed stock bar (never fails) --
const stockDir = "/usr/share/omarchy/shell/plugins/bar/indicators"
if (fs.existsSync(stockDir)) {
  const drifted = []
  for (const name of fs.readdirSync(stockDir)) {
    const ours = path.join(root, "indicators", name)
    if (!fs.existsSync(ours)) { drifted.push(`${name} (not bundled)`); continue }
    if (fs.readFileSync(ours, "utf8") !== fs.readFileSync(path.join(stockDir, name), "utf8")) drifted.push(name)
  }
  console.log(`stock indicator drift: ${drifted.length ? drifted.join(", ") : "none (all stock files verbatim)"}`)
}
console.log(`indicators-test: ok (${entries.length} indicators, ${glyphCount} glyphs, ${files.length} QML files checked)`)
JS
