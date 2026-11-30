#!/usr/bin/env node
// surface.test.mjs — the bar surface keeps the stock premise the shell's
// popup math depends on (v1.4.2).
//
// Issue #1: with a partial-width bar every KeyboardPanel popup (omarchy-spotify,
// sticky notes, …) landed one flank to the LEFT of its icon. The stock
// KeyboardPanel places the card at the anchor's bar-content x because "the bar
// window spans the full screen on that axis" — a centered narrow surface breaks
// that, and the popup's click forwarding with it. The fix is structural: the
// surface stays full width, the visible bar is a centered strip inside it
// (masked for input), and a separate spacer surface carries the centered
// exclusion zone. Pinned here as source contracts.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bar = readFileSync(join(root, 'Bar.qml'), 'utf8');
const win = bar.slice(bar.indexOf('component BarPanel: PanelWindow'));

test('the bar surface spans the screen horizontally — the stock popup premise (issue #1)', () => {
  const a = win.indexOf('anchors {');
  assert.ok(a > 0);
  const block = win.slice(a, a + 260);
  assert.match(block, /left: root\.position === "left" \|\| !root\.vertical/);
  assert.match(block, /right: root\.position === "right" \|\| !root\.vertical/);
  assert.doesNotMatch(block, /panelWidthPercent/);
  assert.match(win, /implicitWidth: root\.vertical \? panelBarSize : 0/);
});

test('partial width is a centered strip painted inside the surface, masked for input, not reserved by it', () => {
  assert.match(win, /readonly property bool partialWidth: !root\.vertical && panelWidthPercent < 100/);
  assert.match(win, /exclusionMode: effectiveHidden \|\| partialWidth \? ExclusionMode\.Ignore : ExclusionMode\.Auto/);
  assert.match(win, /mask: partialWidth \? barContentRegion : null/);
  assert.match(win, /Region \{\s*id: barContentRegion\s*item: barContent\s*\}/);
  // the strip paints its own background: the window color would flood the flanks
  assert.match(win, /color: partialWidth \|\| root\.transparent \? "transparent" : root\.background/);
  const rect = /Rectangle \{\s*id: barContent\n/.exec(win);
  assert.ok(rect, 'no barContent strip');
  const content = win.slice(rect.index, rect.index + 600);
  assert.match(content, /x: Math\.round\(\(parent\.width - width\) \/ 2\)/);
  assert.match(content, /width: partialWidth \? partialBarWidth : parent\.width/);
  assert.match(content, /color: root\.transparent \? "transparent" : root\.background/);
});

test('the centered exclusion zone comes from a spacer surface that reserves and nothing else', () => {
  const s = win.indexOf('id: spacerWindow');
  assert.ok(s > 0, 'no spacer surface');
  const sp = win.slice(s, s + 1200);
  assert.match(sp, /exclusionMode: ExclusionMode\.Auto/);
  assert.match(sp, /implicitWidth: barWindow\.partialBarWidth/);
  assert.match(sp, /implicitHeight: barWindow\.panelBarSize/);
  assert.match(sp, /visible: barWindow\.visible && barWindow\.partialWidth && !barWindow\.effectiveHidden/);
  assert.match(sp, /color: "transparent"/);
  assert.match(sp, /mask: Region \{\}/);
});
