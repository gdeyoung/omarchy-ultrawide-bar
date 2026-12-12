function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function normalizePosition(value) {
  var next = String(value || "").trim()
  return /^(top|bottom|left|right)$/.test(next) ? next : "top"
}

function entrySettings(entry) {
  if (!isPlainObject(entry)) return {}
  var copy = {}
  for (var key in entry) {
    if (key === "id") continue
    copy[key] = entry[key]
  }
  return copy
}

function entryId(entry) {
  if (typeof entry === "string") return entry
  if (isPlainObject(entry)) {
    var id = entry["id"]
    if (id !== undefined && id !== null && String(id) !== "") return String(id)
  }
  return ""
}

function pinTrayToInner(entries, section) {
  var trayEntry = null
  var result = []
  var values = Array.isArray(entries) ? entries : []
  for (var i = 0; i < values.length; i++) {
    if (entryId(values[i]) === "omarchy.tray") trayEntry = values[i]
    else result.push(values[i])
  }
  if (trayEntry) {
    if (section === "right") result.unshift(trayEntry)
    else result.push(trayEntry)
  }
  return result
}

// ---- Omarchy 4.6 sections ------------------------------------------------
// The 4.6 shell and its CLI lay the bar out in six sections (Util.barSections:
// left, centerBegin, center, centerEnd, right, tray); a widget enabled with no
// placement lands in centerEnd (PluginRegistry.defaultBarWidgetSection). The
// fork draws three lanes, so the other three fold into the nearest one rather
// than drop off the bar: centerBegin and centerEnd run at the start and the
// end of the center lane, and the tray section's widgets sit at the right
// lane's inner edge, beside the tray (the stock draws them in the tray's
// drawer, which the fork's own tray widget has no room for).
//
// The sections a lane draws, in the order the lane runs. The lane's own
// section is always among them.
function laneSections(region) {
  if (region === "center") return ["centerBegin", "center", "centerEnd"]
  if (region === "right") return ["tray", "right"]
  return ["left"]
}

// Six normalized sections -> the three lanes. Entries are used as they are
// (Util.normalizeLayout already deep-cloned them).
function foldSections(sections) {
  var source = isPlainObject(sections) ? sections : {}
  var lane = function (names) {
    var out = []
    for (var n = 0; n < names.length; n++) {
      var list = source[names[n]]
      if (!Array.isArray(list)) continue
      for (var i = 0; i < list.length; i++) out.push(list[i])
    }
    return out
  }
  return {
    left: lane(laneSections("left")),
    center: lane(laneSections("center")),
    right: lane(laneSections("right"))
  }
}

// ---- drag-to-reorder across the folded sections --------------------------
// Where a lane's entry sits in shell.json: its own section, or one of the
// sections folded into the lane. {section, index}, or null when the lane does
// not draw an entry of that name.
function laneEntryLocation(layout, region, name) {
  if (!isPlainObject(layout)) return null
  var names = laneSections(region)
  for (var i = 0; i < names.length; i++) {
    var index = entryIndex(layout[names[i]], name)
    if (index !== -1) return { section: names[i], index: index }
  }
  return null
}

// The end of a lane in shell.json terms: after the last entry of the last
// section that has any, or the start of the lane's own section when the lane
// is empty.
function laneEnd(layout, region) {
  var names = laneSections(region)
  var end = { section: region, index: 0 }
  for (var i = 0; i < names.length; i++) {
    var list = layout[names[i]]
    if (Array.isArray(list) && list.length > 0) end = { section: names[i], index: list.length }
  }
  return end
}

function rawSection(layout, name) {
  if (!Array.isArray(layout[name])) layout[name] = []
  return layout[name]
}

// Move one bar entry inside shell.json's layout: out of the section it sits in
// (found among the ones its lane draws) and into the section its drop
// neighbour sits in — or the end of the lane when it is dropped after
// everything. The move is written to the real sections, so the stock bar would
// draw the same order. Returns false when nothing would change: a no-op drop,
// or an entry that lane does not draw.
function moveLayoutEntry(layout, fromRegion, fromName, toRegion, beforeName) {
  if (!isPlainObject(layout) || !fromRegion || !fromName || !toRegion) return false

  var from = laneEntryLocation(layout, fromRegion, fromName)
  if (!from) return false

  var toSection = toRegion
  var toIndex = -1
  if (beforeName) {
    var neighbour = laneEntryLocation(layout, toRegion, beforeName)
    if (neighbour) {
      toSection = neighbour.section
      toIndex = neighbour.index
    }
  }
  if (toIndex < 0) {
    var end = laneEnd(layout, toRegion)
    toSection = end.section
    toIndex = end.index
  }

  var fromEntries = rawSection(layout, from.section)
  var toEntries = rawSection(layout, toSection)

  if (from.section === toSection && from.index === toIndex) return false

  var movedEntry = fromEntries[from.index]
  fromEntries.splice(from.index, 1)

  if (from.section === toSection && from.index < toIndex) toIndex -= 1
  if (toIndex < 0) toIndex = 0
  if (toIndex > toEntries.length) toIndex = toEntries.length
  if (from.section === toSection && from.index === toIndex) {
    fromEntries.splice(from.index, 0, movedEntry)
    return false
  }

  toEntries.splice(toIndex, 0, movedEntry)
  return true
}

// ---- group hairlines -----------------------------------------------------
// A `group` tag on a layout entry (`omarchy bar set <id> group <name> --json
// '"meters"') names the group a widget belongs to. A lane draws a hairline
// ahead of the first widget of each group: an entry that carries a tag its
// left neighbour does not. An untagged entry, and the lane's first entry,
// never open one — no tags anywhere, no separators.
function groupTag(entry) {
  if (!isPlainObject(entry)) return ""
  var tag = entry.group
  return tag === undefined || tag === null ? "" : String(tag)
}

function startsGroup(entries, index) {
  if (!Array.isArray(entries) || !(index > 0) || index >= entries.length) return false
  var tag = groupTag(entries[index])
  return tag !== "" && tag !== groupTag(entries[index - 1])
}

function moduleString(entry, key, fallback) {
  var settings = entrySettings(entry)
  var value = settings[key]
  return value === undefined || value === null ? fallback : String(value)
}

function entryIndex(entries, name) {
  if (!Array.isArray(entries)) return -1
  for (var i = 0; i < entries.length; i++) {
    if (entryId(entries[i]) === name) return i
  }
  return -1
}

function entriesBefore(entries, name) {
  var index = entryIndex(entries, name)
  return index <= 0 ? [] : entries.slice(0, index)
}

function entriesAfter(entries, name) {
  var index = entryIndex(entries, name)
  return index === -1 ? [] : entries.slice(index + 1)
}

// A shell.json write that only changes inline widget settings (the battery
// percentage toggle, a clock format change) must not rebuild the bar.
// Compare two normalized layouts: when the structure is unchanged — same
// entry ids in the same order per region — return the settings-only changes
// as {region, index, entry}. Return null when the change is structural, or
// touches an entry a live settings push cannot safely reach: custom modules
// read their entry directly rather than an injected settings property, and
// a duplicated id makes the push ambiguous.
function inlineSettingsDelta(current, next) {
  if (!isPlainObject(current) || !isPlainObject(next)) return null
  var regions = ["left", "center", "right"]
  var counts = {}
  for (var r = 0; r < regions.length; r++) {
    var entries = Array.isArray(next[regions[r]]) ? next[regions[r]] : []
    for (var i = 0; i < entries.length; i++) {
      var id = entryId(entries[i])
      counts[id] = (counts[id] || 0) + 1
    }
  }
  var changes = []
  for (var s = 0; s < regions.length; s++) {
    var region = regions[s]
    var a = Array.isArray(current[region]) ? current[region] : []
    var b = Array.isArray(next[region]) ? next[region] : []
    if (a.length !== b.length) return null
    for (var j = 0; j < a.length; j++) {
      if (entryId(a[j]) !== entryId(b[j])) return null
      if (JSON.stringify(a[j]) === JSON.stringify(b[j])) continue
      if (customModuleType(a[j]) || customModuleType(b[j])) return null
      if (counts[entryId(b[j])] > 1) return null
      changes.push({ region: region, index: j, entry: b[j] })
    }
  }
  return changes
}

function expandPath(value, home) {
  var path = String(value || "")
  if (path === "") return ""
  if (path.indexOf("~/") === 0) return home + path.substring(1)
  if (path.indexOf("$HOME/") === 0) return home + path.substring(5)
  return path
}

function customModuleSafeName(name) {
  var value = String(name || "")
  return value !== "" && value.indexOf("..") === -1 && value[0] !== "/"
}

function customModuleType(entry) {
  var settings = entrySettings(entry)
  var type = String(settings.type || "")
  if (type) return type
  if (settings.exec) return "command"
  if (settings.source) return "qml"
  return ""
}

function customModulePath(entry, home, configDir) {
  var settings = entrySettings(entry)
  var name = entryId(entry)
  var source = settings.source ? expandPath(settings.source, home) : ""
  if (!source && customModuleSafeName(name))
    source = String(configDir || "") + "/bar/modules/" + String(name) + ".qml"
  return source
}

// A center module is mounted twice once an anchor is set: the copy that is
// actually drawn, and a zero-size placeholder holding its place in the flow
// beside the anchor. Panel routing has to pick the drawn one — it is the only
// one that can anchor a popup, carry the open-panel mark, or be found again
// by switchPanelFrom — and fall back to the placeholder only when nothing is
// on screen. The order the two are registered in is not stable across a live
// bar reconfiguration, so picking the first match is not good enough.
function isDrawnSlot(slot) {
  return !!slot && slot.visible === true && slot.width > 0 && slot.height > 0
}

function pickDrawnSlot(slots) {
  var placeholder = null
  var list = slots || []
  for (var i = 0; i < list.length; i++) {
    if (!list[i]) continue
    if (isDrawnSlot(list[i])) return list[i]
    if (!placeholder) placeholder = list[i]
  }
  return placeholder
}

// A bar surface is built per monitor, so a panel hotkey has several live
// copies of the same widget to route to, and the panel opens on whichever
// monitor's copy answers. Candidates are `{ slot, screenName, opened }`.
//
// An open copy wins first: hide and toggle have to reach the panel the user
// can actually see, wherever it was opened from. Otherwise the focused
// monitor's copy wins, so a summon lands where the user is working instead of
// on whichever output registered its slot first. Neither narrowing applies on
// a single monitor, or when the focused output has no bar of its own.
function pickPanelSlot(candidates, focusedScreen) {
  var rows = Array.isArray(candidates) ? candidates : []
  var pool = rows.filter(function(row) { return row && row.opened === true })
  if (pool.length === 0) pool = rows.filter(function(row) { return !!row })

  var focused = String(focusedScreen || "")
  if (focused) {
    var onFocused = pool.filter(function(row) { return row.screenName === focused })
    if (onFocused.length > 0) pool = onFocused
  }

  return pickDrawnSlot(pool.map(function(row) { return row.slot }))
}

// Resolve a pointer anywhere along the bar to the closest insertion edge.
// Requiring the pointer to sit inside another widget makes the empty space
// around a centered group a dead zone, even though it visually reads as the
// most natural place to drop.
function nearestDropTarget(candidates, point, vertical) {
  var rows = Array.isArray(candidates) ? candidates : []
  var axis = vertical ? Number(point && point.y) : Number(point && point.x)
  if (!isFinite(axis)) return null

  var best = null
  var bestDistance = Infinity
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i]
    if (!row || !row.slot) continue

    var start = Number(vertical ? row.y : row.x)
    var size = Number(vertical ? row.height : row.width)
    if (!isFinite(start) || !isFinite(size) || size <= 0) continue

    var beforeDistance = Math.abs(axis - start)
    var afterDistance = Math.abs(axis - (start + size))
    var after = afterDistance < beforeDistance
    var distance = after ? afterDistance : beforeDistance
    if (distance < bestDistance) {
      best = { slot: row.slot, after: after }
      bestDistance = distance
    }
  }
  return best
}

if (typeof module !== "undefined") {
  module.exports = {
    isDrawnSlot: isDrawnSlot,
    pickDrawnSlot: pickDrawnSlot,
    pickPanelSlot: pickPanelSlot,
    nearestDropTarget: nearestDropTarget,
    normalizePosition: normalizePosition,
    entrySettings: entrySettings,
    entryId: entryId,
    pinTrayToInner: pinTrayToInner,
    laneSections: laneSections,
    foldSections: foldSections,
    laneEntryLocation: laneEntryLocation,
    moveLayoutEntry: moveLayoutEntry,
    groupTag: groupTag,
    startsGroup: startsGroup,
    moduleString: moduleString,
    entryIndex: entryIndex,
    entriesBefore: entriesBefore,
    entriesAfter: entriesAfter,
    inlineSettingsDelta: inlineSettingsDelta,
    expandPath: expandPath,
    customModuleSafeName: customModuleSafeName,
    customModuleType: customModuleType,
    customModulePath: customModulePath
  }
}
