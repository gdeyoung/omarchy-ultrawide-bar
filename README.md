# Ultrawide Bar (gdeyoung.ultrawide-bar)

Fork of the stock Omarchy bar built for ultrawide monitors — partial-width
centered bar, per-monitor geometry, height control, fullscreen auto-hide with
edge-peek, and a built-in settings popup.

## What it changes

Nothing, by default. At `widthPercent: 100` (or unset) it is behaviorally
identical to the stock `omarchy.bar` — same anchoring, same exclusion strip,
same rendering.

### Width

Set `bar.widthPercent` in `~/.config/omarchy/shell.json` to shrink the bar to
that fraction of screen width, **centered on the screen's horizontal
midpoint**: at 50%, 25% of the screen on each side of center is bar-free.

    { "bar": { "widthPercent": 60 } }

Or from the CLI (writes the same key, live reloads):

    ultrawide-bar-width 60

Range is clamped to 20–100. Vertical bars ignore it. Popups anchored to bar
icons (the shell's `KeyboardPanel`) land under their icon at any width.

**Per-monitor widths and heights**: `bar.widthByMonitor` /
`bar.heightByMonitor` override the global width and height per screen —
full-width 26px bar on the laptop panel, 60% 40px bar on a docked ultrawide,
at the same time:

    { "bar": { "widthPercent": 100, "widthByMonitor": { "DP-1": 60 },
               "heightByMonitor": { "DP-1": 40 } } }

### Height

`bar.barHeight` sets bar thickness in pixels (16–64), for big monitors where
the 26px default feels thin — or small screens where every pixel counts:

    { "bar": { "barHeight": 40 } }

Unset = theme default (26px horizontal / 28px vertical).

### Fullscreen auto-hide with edge-peek

Always on for partial-width bars: when a window on the bar's screen goes
truly fullscreen, the bar parks itself leaving a 2-pixel strip at the screen
edge and drops its exclusion zone so the window owns the whole display. Move
the pointer to that edge strip and the bar slides back in as an overlay (the
fullscreen window keeps its space); move away and it re-parks. Maximized
windows do **not** trigger it — only real fullscreen. At 100% width the
stock behavior (bar drawn over fullscreen) is unchanged unless
`bar.fullscreenAutoHide` is set.

### Settings popup

**Right-click empty bar space** (or click the hover-revealed gear: right of
the centered group, or left of the clock when `bar.centerAnchor` names a
widget that is on the bar) for a themed settings panel:

- **Position** — top / bottom / left / right
- **Size** — width, per-monitor width, bar height, per-monitor height
- **Behavior** — transparent bar, fullscreen auto-hide

Everything the popup writes is a documented shell.json key, so all of it is
also scriptable. Toggle it from a keybind too:

    omarchy-shell omarchy.bar toggleSettings

### Per-monitor workspaces widget

Ships the bar's Workspaces widget as its own plugin, `gdeyoung.workspaces`
(the `omarchy.*` widget namespace is reserved for first-party plugins); it
replaces the stock widget in the bar. Every monitor gets its own workspaces
1–10: `Super+1..0` acts on the monitor you're on, and each monitor's bar
shows only its own block, labeled 1–9, 0, lit while that monitor has focus.

Since Omarchy 4.5 the per-monitor engine is **native** — the widget reads the
platform's own `~/.local/state/omarchy/monitor-workspaces` block file
directly. Window rules that name a workspace number use the real id: `15` is
the second monitor's 5. (Pre-4.5 this fork also backported the engine via
`hypr/` files behind a `--full` install path; v1.4.1 removed both. Modeled on
[vladgabrielboca/omarchy-monitor-workspaces](https://github.com/vladgabrielboca/omarchy-monitor-workspaces)
and [omacom/omarchy#10372](https://github.com/omacom/omarchy/issues/10372).)

## Why a fork

The stock bar anchors both horizontal edges of its layer-shell surface —
full width is structural, not a setting. This fork un-anchors the left/right
edges when a partial width is requested; an explicit width then makes the
compositor center the surface. Everything else is upstream code, so rebasing
onto stock bar updates stays small.

## Works with Display+

The [**Display+** plugin](https://github.com/gdeyoung/omarchy-displayplus)
(gdeyoung.hyprmoncfg) can drive this bar: its Windows tab exposes a live width
slider when both plugins are installed. Neither
plugin requires the other; each works standalone.

## Install

    git clone https://github.com/gdeyoung/omarchy-ultrawide-bar.git
    cd omarchy-ultrawide-bar
    ./install.sh          # bar + width CLI + workspaces widget

Requires Omarchy 4.x with the Quickshell shell. No external dependencies
beyond Omarchy itself (hyprctl, jq, python3 — all in a stock install).

Compatibility: **v1.4.2** is the first release that loads on Omarchy 4.6 — it
removed `ScreenMoveRemap` (Hyprland 0.57 moves layer surfaces with their
monitor) and the center-hover-reveal members of `PluginBarApi`, and moved the
per-monitor engine's state file to `omarchy/monitors/workspaces`. On 4.6 an
older release fails to load and the shell is left with no bar at all. On
4.5 and earlier, use v1.4.1.

Indicators (v1.5.0): the bundled indicator set now matches the stock 4.6
bar file for file. `PasswordlessSudo`, `PasswordlessLogin` and
`RemoteSession` join the defaults and show only while active; screen
recording reads the recorder's own status verb and glows with the
microphone it captures; tooltips come from the shell's translation
catalog. Dictation stays fork-only and first. After an Omarchy upgrade,
`tests/indicators-test.sh` prints any drift against the installed stock
files.

v1.6.0, from the bar usability sweep:

- **Popups land under their icon at any width** (#1). The bar window keeps
  the full screen width; the visible bar is a centred strip inside it, and a
  separate spacer surface reserves that strip. Windows no longer tile under
  the invisible flanks.
- **Every one-shot command runs under a deadline** (#16029). The three the
  fork starts itself — the transparency colour lookup (3 s), the bar-off
  flag test (2 s) and a custom module's `exec` (30 s) — run under
  `timeout -k 1`. A hung command used to freeze its feature until the shell
  restarted; now it dies at its deadline, descendants included. The stock
  widget and indicator copies are untouched.
- **All six 4.6 sections render.** `omarchy bar put <id>` with no placement
  lands in `centerEnd`, which the fork used to drop along with
  `centerBegin` and `tray`. `centerBegin` and `centerEnd` now run at the
  start and the end of the center group, and the `tray` section at the right
  group's inner edge; press-and-hold drag-to-reorder follows an entry back
  into the section it lives in.
- **The active workspace keeps its number**, lit in the urgent colour on
  the focused monitor; every cell is at least 24 px wide.
- **Revealed indicators sit at 0.70 opacity** (were 0.45) with an accent
  pill behind the active one. `[bar] status-slot = 24` in
  `~/.config/omarchy/shell.toml` widens each slot to match (a `Style.bar`
  token; the installed stock's default is 21).
- **The settings gear is there on every bar hover**: right of the centered
  group, or left of the clock when `bar.centerAnchor` names a widget that is
  on the bar.
- **Optional group hairlines.** Tag a widget's group with
  `omarchy bar set <id> group <name> --json '"meters"'` and a hairline opens
  each group. No tags anywhere, no separators.

Run the tests with `node --test tests/`, `bash tests/workspaces-model-test.sh`
and `bash tests/indicators-test.sh`.

Then restart the shell: `omarchy restart shell`.

## What this plugin runs

No sudo, no network calls, no package installs. Everything stays in
`~/.config` and `~/.local`:

| Piece | What it executes |
| --- | --- |
| `install.sh` | `cp` of QML files, `omarchy plugin enable/add`, `omarchy bar use`, one PATH symlink |
| Bar + widgets (Quickshell) | Hyprland IPC via Quickshell's Hyprland service; reads `$XDG_STATE_HOME/omarchy/monitors/workspaces` (plain text; `omarchy/monitor-workspaces` before Omarchy 4.6); width/height settings via `omarchy bar set` |
| `bin/ultrawide-bar-width` | `hyprctl`/`jq` one-shot writing the bar width key |

## Remove

Everything the installer touches, in reverse:

    ultrawide-bar-width 100                 # restore full width first
    omarchy bar reset                       # back to the stock bar
    rm -f ~/.local/bin/ultrawide-bar-width
    rm -rf ~/.config/omarchy/plugins/gdeyoung.ultrawide-bar
    # companion widget: back to the stock workspaces widget
    omarchy plugin enable omarchy.workspaces
    omarchy plugin remove gdeyoung.workspaces --yes
    omarchy bar put omarchy.workspaces --after omarchy.menu
    omarchy restart shell

Legacy residue from ≤1.4.0 `--full` installs (window-mode helper and the
pre-4.5 workspaces backport — both superseded by Omarchy 4.5's native
floating workspaces and per-monitor engine):

    rm -f ~/.local/bin/ultrawide-mode ~/.config/hypr/ultrawide-mode.lua
    rm -rf ~/.local/state/ultrawide-mode
    rm -f ~/.config/hypr/monitor-workspaces.lua ~/.config/hypr/monitor-workspaces-hook.lua
    # delete the "ultrawide"/"monitor-workspaces" include lines from
    # ~/.config/hypr/hyprland.lua and the Super+U line from
    # ~/.config/hypr/bindings.lua, then: hyprctl reload

## License

MIT — upstream code © Omarchy, modifications © Greg DeYoung.
See UPSTREAM-README.md for the original bar documentation.
