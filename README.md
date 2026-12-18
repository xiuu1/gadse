# gadse

A small chunky desktop cat for Windows and macOS.

- **Click** the cat to pet it, **drag** it to move it around.
- It blinks, wanders around and falls asleep when ignored.
- The first time it's started it arrives in a parcel: tap it open and give the cat a name.
- **Right-click** the cat for settings. Tap a setting to change it (ticks go on and off, a choice goes on to the next one); the menu stays open until you click somewhere else or press Escape:
  - **Give *(her name)* a cucumber** (not while she's asleep or has a letter in her mouth): a piece of cucumber appears on your mouse and she follows it around. Click her with it and she eats it (held close, she reaches for it with a paw). The same item puts it away again.
  - **Mode**:
    - **Stay put**: she stays where you put her
    - **Roam freely** (default): now and then she gets up and strolls a bit somewhere on her screen, in any direction
  - **Bring letters**: now and then she goes off and comes back with a little letter for you (on by default)
  - **Size**: Large, Medium (default), Small or Tiny
  - **Always on top**: on = above all windows, off = stays on the desktop behind your windows
  - **Start with computer**: autostart on login (on by default)
  - **Quit gadse**
- Lost the cat? Start the app again and she's back in the bottom-right corner.

## Development (Windows)

Requires Node.js, Rust and the Visual Studio C++ Build Tools.

```
npm install
npm run dev        # run with live reload
npm run dev:panel  # same, plus the dev panel
npm run build      # build the installer (src-tauri/target/release/bundle/nsis),
                   # from a copy of src/ without its comments (dist/, see tools/strip.mjs)
```

### Dev panel

Start the app with `--dev` (or set `GADSE_DEV=1`) to open a small dev window next to the cat.
It has all settings, buttons to trigger every emotion, pose and action, sliders for energy and
affection, and live stats (mood, current emotion, time to the next decision, rig parameters).
Triggering a state puts her in it for as long as she'd stay in it on her own; then she carries on
by herself. **Pause** stops her own decisions until you resume them.

The emotion sheet at `design/sheet.html` (served by `node tools/serve.mjs`) shows every state side by side.

## Builds

Every push to `main` builds a Windows installer and a universal macOS `.dmg`
via GitHub Actions (see the *Actions* tab → latest run → *Artifacts*).

### Opening the macOS build

The app is not signed with an Apple Developer ID, so macOS blocks it the first time:

1. Open the `.dmg` and drag **gadse** into **Applications**.
2. Open gadse once. macOS will say it can't verify the developer → click **Done**.
3. Go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.
