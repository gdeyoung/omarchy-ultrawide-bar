// Merge risk 4 of the bar sweep. The stock draws bar icons through
// OpticalGlyph / BarIconContent, and the fork's own indicator (Dictation) and
// its microphone widget are built on the stock's button chain:
//
//     Ui/BarIndicator.qml -> Ui/BarIconButton.qml -> Ui/WidgetButton.qml
//
// A member that chain renames or drops would leave the fork's file assigning
// into nothing — the bar loads, the indicator is dead. So every member the
// fork sets on that chain is checked against the INSTALLED stock's source.
// After an Omarchy upgrade this fails here, before the shell is restarted.
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const read = rel => fs.readFileSync(path.join(root, rel), "utf8")
const stockUi = "/usr/share/omarchy/shell/Ui"
const CHAIN = ["BarIndicator.qml", "BarIconButton.qml", "WidgetButton.qml"]
const hasStock = CHAIN.every(f => fs.existsSync(path.join(stockUi, f)))

// What QQuickItem itself brings, which a file may set without declaring.
const ITEM_PROPS = new Set([
  "anchors", "clip", "enabled", "focus", "height", "implicitHeight", "implicitWidth",
  "objectName", "opacity", "parent", "rotation", "scale", "smooth", "state", "states",
  "transform", "transitions", "visible", "width", "x", "y", "z",
])
const ITEM_SIGNALS = new Set(["childrenChanged"])

// ---------------------------------------------------------------- stock side
function chainMembers(stockDir) {
  const props = new Set(), signals = new Set(), fns = new Set()
  for (const f of CHAIN) {
    const src = fs.readFileSync(path.join(stockDir, f), "utf8")
    for (const m of src.matchAll(/^\s*(?:readonly\s+)?property\s+\S+\s+(\w+)/gm)) props.add(m[1])
    for (const m of src.matchAll(/^\s*signal\s+(\w+)/gm)) signals.add(m[1])
    for (const m of src.matchAll(/^\s*function\s+(\w+)/gm)) fns.add(m[1])
  }
  return { props, signals, fns }
}

// --------------------------------------------------------------- fork side
// Direct members of every object whose type is one of `types`, wherever it
// sits in the file. Brace depth decides what is direct; strings and comments
// in these files keep their braces balanced.
function objectsOfType(src, types) {
  const out = []
  let depth = 0
  const stack = []
  src.split("\n").forEach((line, i) => {
    const header = new RegExp(`^\\s*(${types.join("|")})\\s*\\{\\s*$`).exec(line)
    if (header) {
      const obj = { type: header[1], line: i + 1, members: [] }
      out.push(obj)
      stack.push({ depth: depth + 1, obj })
      depth++
      return
    }
    const opens = (line.match(/\{/g) || []).length
    const closes = (line.match(/\}/g) || []).length
    // A line belongs to the object that is open at the START of the line: a
    // member may open a brace of its own (`property var x: {`, a handler's
    // body) and still be a member of the object it sits in.
    const owner = [...stack].reverse().find(s => s.depth === depth)
    if (owner && line.trim()) owner.obj.members.push(line)
    depth += opens - closes
    while (stack.length && depth < stack[stack.length - 1].depth) stack.pop()
  })
  return out
}

// The members an object sets that nothing in the chain declares.
function unknownMembers(obj, chain) {
  const own = new Set()
  for (const line of obj.members) {
    let m = /^\s*(?:readonly\s+)?property\s+\S+\s+(\w+)/.exec(line)
    if (m) { own.add(m[1]); continue }
    m = /^\s*function\s+(\w+)/.exec(line)
    if (m) { own.add(m[1]); continue }
    m = /^\s*signal\s+(\w+)/.exec(line)
    if (m) own.add(m[1])
  }
  const bad = []
  for (const line of obj.members) {
    const t = line.trim()
    if (t.startsWith("//") || /^\w+\s*\{\s*$/.test(t)) continue
    let m = /^\s*on([A-Z]\w*)\s*:/.exec(line)
    if (m) {
      const raw = m[1]
      // `onFooChanged` is a property's change notification; `onFoo` is a
      // signal the chain declares.
      const isChange = raw.endsWith("Changed")
      const stem = isChange ? raw.slice(0, -"Changed".length) : raw
      const name = stem[0].toLowerCase() + stem.slice(1)
      if (name === "component") continue
      const known = isChange
        ? chain.props.has(name) || own.has(name)
        : chain.signals.has(name) || own.has(name)
      if (!known)
        bad.push(`${obj.type} L${obj.line}: handler on${raw}, ${isChange ? "no such property" : "no such signal"}`)
      continue
    }
    m = /^\s*(\w+)\s*:/.exec(line)
    if (!m || m[1] === "id") continue
    if (!chain.props.has(m[1]) && !own.has(m[1]) && !ITEM_PROPS.has(m[1]))
      bad.push(`${obj.type} L${obj.line}: sets "${m[1]}", not declared by the stock chain`)
  }
  return bad
}

const indicatorFiles = fs.readdirSync(path.join(root, "indicators")).filter(f => f.endsWith(".qml")).sort()

test("the installed stock exposes the button chain this test reads", t => {
  if (!hasStock) return t.skip("skip: /usr/share/omarchy/shell/Ui is not installed")
  const chain = chainMembers(stockUi)
  for (const name of ["active", "text", "tooltipText", "dimmed", "concealed", "bar"])
    assert.ok(chain.props.has(name), `WidgetButton.${name}`)
  for (const name of ["activeText", "inactiveText", "activeTooltipText", "inactiveTooltipText", "indicatorHost", "effectiveActive"])
    assert.ok(chain.props.has(name), `BarIndicator.${name}`)
  assert.ok(chain.signals.has("pressed") && chain.signals.has("wheelMoved"))
  assert.ok(chain.fns.has("extractData"))
})

test("the checker sees a member the chain does not declare", () => {
  if (!hasStock) return
  const chain = chainMembers(stockUi)
  const src = 'import qs.Ui\n\nBarIndicator {\n  id: root\n  activeTooltipTextTypo: "x"\n  onPoked: function() {}\n}\n'
  const [obj] = objectsOfType(src, ["BarIndicator"])
  assert.deepEqual(unknownMembers(obj, chain), [
    'BarIndicator L3: sets "activeTooltipTextTypo", not declared by the stock chain',
    "BarIndicator L3: handler onPoked, no such signal",
  ])
})

for (const file of indicatorFiles) test(`indicators/${file} sets only what the stock BarIndicator chain declares`, t => {
  if (!hasStock) return t.skip("skip: stock shell not installed")
  const src = read(`indicators/${file}`)
  assert.match(src, /^import qs\.Ui$/m)
  const chain = chainMembers(stockUi)
  const objects = objectsOfType(src, ["BarIndicator"])
  assert.ok(objects.length >= 1, "root type is BarIndicator")
  assert.deepEqual(objects.flatMap(o => unknownMembers(o, chain)), [])
})

test("the microphone widget sets only what the stock button chain declares", t => {
  if (!hasStock) return t.skip("skip: stock shell not installed")
  const chain = chainMembers(stockUi)
  const objects = objectsOfType(read("widgets/Microphone.qml"), ["BarIconButton", "WidgetButton"])
  assert.ok(objects.length >= 1, "finds the widget's BarIconButton")
  assert.deepEqual(objects.flatMap(o => unknownMembers(o, chain)), [])
})

test("the fork's indicators are glyphs: one code point each, no image content", () => {
  for (const file of indicatorFiles) {
    const src = read(`indicators/${file}`)
    // OpticalGlyph draws exactly one glyph; nothing here goes through the
    // Image-capable BarIconContent, so there is nothing to re-base.
    assert.doesNotMatch(src, /\biconComponent\s*:/, `indicators/${file}: iconComponent`)
    assert.doesNotMatch(src, /^\s*Image\s*\{/m, `indicators/${file}: Image`)
    for (const m of src.matchAll(/"([^""]*)"/g)) {
      const literal = m[1]
      if (![...literal].some(ch => ch.codePointAt(0) >= 0xe000)) continue
      assert.equal([...literal].length, 1, `indicators/${file}: icon literal "${literal}" must be one glyph`)
    }
  }
})
