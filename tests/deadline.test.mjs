#!/usr/bin/env node
// deadline.test.mjs — every one-shot command the fork starts has a hard
// deadline (v1.4.3).
//
// Marketplace review (#16029, on omarchy-sysmon v0.6.0) blocked a plugin
// whose "recurring probe processes have no hard deadline, output cap, or
// timeout cleanup. A stalled helper leaves that probe permanently running;
// the refresh guards then prevent recovery." The same shape was here: the
// transparency lookup sat behind `transparentForegroundProc.running`, the
// bar-off flag probe behind `barHiddenProbe.running`, and the custom module's
// user command behind `runProcess()`'s `!process.running` guard — a hang
// froze each one until the shell restarted. These tests pin the fix:
//   1. Probe.wrap() puts timeout(1) in front of the argv, deadline rounded UP,
//   2. every Process command the fork builds in Bar.qml goes through it,
//   3. a stalled command is TERM'd at its deadline and KILL'd a second later,
//      with the descendants it spawned, and exits non-zero,
//   4. the real transparency lookup finishes far inside its deadline.
// Scope: Bar.qml is the fork's own file. The stock widget copies under
// widgets/ and indicators/ are upstream Omarchy's code, resynced from
// upstream, and are deliberately left untouched.
// Run: node --test tests/deadline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TIMEOUT = "/usr/bin/timeout";
const require = createRequire(import.meta.url);

// Probe.js is a QML JS library (`.pragma library`), not an ES module:
// evaluate it the way the QML engine does — one shared, stateless scope.
const probeSource = path.join(root, "Probe.js");
const Probe = vm.createContext({});
vm.runInContext(
  readFileSync(probeSource, "utf8").replace(/^\.pragma library\s*$/m, ""),
  Probe, { filename: "Probe.js" });

// Probe.js is evaluated in its own realm, so its arrays carry another
// Array.prototype; copy them into this one before a strict deepEqual.
const argv = (a) => [...a];
const run = (argv_, timeout = 20_000) =>
  spawnSync(argv_[0], argv_.slice(1), { encoding: "utf8", timeout });
const now = () => Number(process.hrtime.bigint() / 1000000n);

test("wrap() puts timeout -k 1 in front and rounds the deadline UP to whole seconds", () => {
  assert.deepEqual(argv(Probe.wrap(2500, ["a", "b c"])), [TIMEOUT, "-k", "1", "3", "a", "b c"]);
  assert.deepEqual(argv(Probe.wrap(2000, ["x"])), [TIMEOUT, "-k", "1", "2", "x"]);
  assert.deepEqual(argv(Probe.wrap(2001, ["x"])), [TIMEOUT, "-k", "1", "3", "x"]);
});

test("every fork-owned deadline is at least the 2 s floor", () => {
  for (const name of ["textColor", "barHidden", "custom"]) {
    assert.ok(Number.isInteger(Probe.DEADLINE_MS[name]) && Probe.DEADLINE_MS[name] >= 2000,
      `${name}: ${Probe.DEADLINE_MS[name]}`);
  }
});

test("every Process command built in Bar.qml goes through Probe.wrap()", () => {
  const src = readFileSync(path.join(root, "Bar.qml"), "utf8").split("\n");
  assert.match(src.join("\n"), /^import "Probe\.js" as Probe$/m, "Bar.qml must import Probe.js");
  const sites = [];
  src.forEach((line, i) => {
    // `command: …` (block form) and `<id>.command = …` (assigned form). A
    // local JS `var command = …` has neither shape and is not a Process.
    if (/^\s*(?:command\s*:|[\w.]+\.command\s*=)\s*\S/.test(line)) {
      // An allow-listed site carries an `// unwrapped:` reason within 3 lines above.
      const above = src.slice(Math.max(0, i - 3), i).join("\n");
      sites.push({ line: i + 1, wrapped: /Probe\.wrap\(/.test(line), unwrapped: /\/\/ unwrapped:/.test(above) });
    }
  });
  assert.equal(sites.length, 3, `expected the three Process command sites, found ${sites.length}: ${sites.map((s) => s.line).join(",")}`);
  for (const s of sites) {
    assert.ok(s.wrapped || s.unwrapped, `Bar.qml:${s.line} builds a Process command without Probe.wrap() and no // unwrapped: reason`);
  }
  assert.ok(sites.some((s) => s.wrapped), "no wrapped site found — Probe.wrap() is never used");
});

test("a stalled command is killed at its deadline, descendants included, and exits non-zero", () => {
  // TERM honoured: timeout reports 124.
  let t = now();
  let r = run(Probe.wrap(2000, ["bash", "-c", "sleep 30"]));
  let elapsed = now() - t;
  assert.equal(r.status, 124);
  assert.ok(elapsed < 4000, `took ${elapsed} ms`);

  // TERM ignored: timeout escalates to KILL a second later and takes its own
  // process group with it — so the parent does not see an exit code at all,
  // it sees a SIGKILL death (what QML reports as (9, CrashExit)), and the
  // `sleep` the shell spawned dies with the group.
  t = now();
  r = run(Probe.wrap(2000, ["bash", "-c", "trap '' TERM; sleep 30 & wait"]));
  elapsed = now() - t;
  assert.ok(r.signal === "SIGKILL" || r.status === 137, `signal=${r.signal} status=${r.status}`);
  assert.ok(elapsed < 5000, `took ${elapsed} ms`);
});

test("the real transparency lookup finishes far inside its deadline", (t) => {
  const bin = "/usr/bin/omarchy-bar-text-color";
  if (!existsSync(bin)) { t.skip("omarchy-bar-text-color not installed"); return; }
  const t0 = now();
  const r = run(Probe.wrap(Probe.DEADLINE_MS.textColor,
    [bin, "top", "36", "#f0f0f0", "#101010"]));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "#f0f0f0");
  assert.ok(now() - t0 < Probe.DEADLINE_MS.textColor / 5, "measured runtime is within a fifth of the deadline");
});
