# Installing gadse

A small desktop cat for **Windows 10/11** and **macOS** (Apple Silicon and Intel).

gadse has no window and no taskbar or Dock icon: **the cat is the app**.
Everything is in her right-click menu.

## Install

### Windows

1. Run **`gadse_0.1.0_x64-setup.exe`**.
2. If Windows shows *"Windows protected your PC"*: click **More info → Run anyway**.
   (The app isn't code-signed, so Windows doesn't recognise the publisher.)
3. Click through the installer. Her parcel appears in the middle of your screen (see *First start*).

### macOS

1. Open **`gadse_0.1.0_universal.dmg`** and drag **gadse** into **Applications**.
2. Open gadse from Applications. macOS says it can't check the developer → click **Done**.
3. Open **System Settings → Privacy & Security**, scroll down, click **Open Anyway** and confirm.
   (You only need to do this once. The app isn't signed with an Apple Developer ID.)
4. No **Open Anyway** there, or it still says *"gadse" can't be opened*? Open **Terminal**
   (**⌘ Space**, type `Terminal`, Enter), run this and open gadse again:

   ```
   xattr -dr com.apple.quarantine /Applications/gadse.app
   ```

## First start

- The cat arrives in a parcel: click it open and give her a name.
- **Click** to pet her, **drag** to move her, **right-click** for settings.
- She starts with your computer by default (right-click → *Start with computer* to turn it off).

## Starting gadse again

After you quit her, or if *Start with computer* is off:

- **Windows:** open the **Start menu**, type `gadse` and press Enter.
- **macOS:** press **⌘ Space**, type `gadse` and press Enter (or open it from **Applications**).

## Can't find her?

- **Behind your windows?** With *Always on top* off she stays on the desktop.
  Show the desktop (**Win + D** on Windows, **F11** or **fn + F11** on a Mac) to see her.
- **Off screen or lost?** Start gadse again the same way as above. She's still running,
  so no second cat appears: she's back in the bottom-right corner.

## Quit

Right-click the cat → **Quit gadse**.

## Start over

To see the parcel again and give her a new name: quit gadse, delete her settings file, start gadse again.

- **Windows** (PowerShell): `Remove-Item "$env:APPDATA\com.gadse.desktopcat\settings.json"`
- **macOS** (Terminal): `rm ~/Library/Application\ Support/com.gadse.desktopcat/settings.json`

This resets all her settings to the defaults, and *Start with computer* is on again.

## Uninstall

First right-click the cat → turn off **Start with computer** → **Quit gadse**. Then:

- **Windows:** *Settings → Apps → Installed apps → gadse → Uninstall*.
- **macOS:** move **gadse** from Applications to the Trash.
