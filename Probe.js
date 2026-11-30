.pragma library
// Probe.js — how the bar starts a one-shot command. Pure JS so the command
// shape and the deadlines are unit-tested without QML (tests/deadline.test.mjs).
//
// v1.4.3, marketplace review #16029: one-shot commands had no hard deadline,
// so a stalled helper kept its Process "running" forever and the guards in
// front of it (`transparentForegroundProc.running`, `barHiddenProbe.running`,
// `runProcess()`) never let the next run start. Every one-shot now goes
// through timeout(1):
//
//   timeout -k 1 <deadline> omarchy-bar-text-color <position> <size> …
//   timeout -k 1 <deadline> /bin/bash -c '<flag test>'
//   timeout -k 1 <deadline> /bin/bash -lc '<the custom module's exec>'
//
// timeout puts itself and the command in one process group; at the deadline
// the whole group gets SIGTERM, a second later SIGKILL — a stalled command
// takes its children with it. `Process.running` clears on process death,
// which re-arms the guard for the next trigger.
//
// Deadlines sit at least 5x above the runtime measured on the reference
// machine (omarchy-bar-text-color ~11 ms, the flag test ~1 ms), floor 2 s.
// The custom module runs a user-supplied command that may fetch from the
// network, so it gets a deadline a slow fetch still fits — but a bound.

var TIMEOUT = "/usr/bin/timeout"
var KILL_AFTER_S = 1

// Milliseconds a run may take before it is terminated.
var DEADLINE_MS = {
  textColor: 3000,  // omarchy-bar-text-color — on theme/position/size changes
  barHidden: 2000,  // the bar-off flag test — on toggle and directory change
  custom: 30000     // the custom module's `exec` setting — user command
}

// [timeout, -k, 1, <seconds>, argv…]. The deadline rounds UP to whole seconds.
function wrap(deadlineMs, argv) {
  var out = [TIMEOUT, "-k", String(KILL_AFTER_S), String(Math.ceil(deadlineMs / 1000))]
  for (var i = 0; i < argv.length; i++) out.push(argv[i])
  return out
}

// A script under /bin/bash, its own arguments after the path.
function script(deadlineMs, scriptPath, args) {
  var argv = ["/bin/bash", scriptPath]
  if (args) {
    for (var i = 0; i < args.length; i++) argv.push(args[i])
  }
  return wrap(deadlineMs, argv)
}
