# wsl-image-hover

A Claude Code mod for WSL. When Claude names image files in a reply, it lists them under that reply:

- **Hover** a name to see the picture, sharp, in a Windows window by the pointer. The window takes no
  focus and lets clicks through.
- **Click** a name to open the file in Windows.

It also makes links, in the text of the reply, of the folders and images Claude names that exist:

- **Click** a folder to open it in Windows Explorer, an image to open it in its Windows app. Code blocks
  are left as they are, and so are paths that are not there.

It finds PNG, JPEG, WebP, GIF and BMP files by absolute, relative, `~`, `file://` or `C:\` path, up to
8 per reply.

## Install

At the prompt of a terminal session:

```
/plugin install wsl-image-hover --marketplace EnekoSC/wsl-image-hover
```

Answer `y` to add the marketplace, then choose a scope. Or from a shell:

```
claude plugin install wsl-image-hover --marketplace EnekoSC/wsl-image-hover
```

## Needs

- Claude Code with mods, in fullscreen mode (`/tui fullscreen`). Built and tested on 2.1.357.
- WSL on Windows 11, in a terminal that reports the pointer. Tested in Windows Terminal.
- `ffmpeg`, only for the fallback: where the window cannot show, the picture is drawn in the terminal
  in colored cells.

## What it runs

- `powershell.exe` with `hooks/preview.ps1`, one per session with images, using `-ExecutionPolicy Bypass`
  for that process alone. About 80 MB and 1% of a core at rest; it ends after 5 idle minutes.
- `wslpath`, `explorer.exe` and `ffmpeg`.
- It sets `FORCE_HYPERLINK` in Claude Code where nothing did, as terminals Claude Code does not know (tmux,
  herdr) otherwise show a link's address beside it. The commands Claude runs do not get it. To have no
  links, start Claude Code with `FORCE_HYPERLINK=0`.
- It writes one small file in the Windows temp folder, and sends nothing over the network.

## Develop

```
claude plugin validate .
claude plugin test .
```

## Credits

The pointer window and the hover detection are adapted from image-preview in
[claude-code-kit](https://github.com/profax/claude-code-kit) by Oleg Smirnov, itself based on work by
Miguel Ángel Durán (midudev). MIT, see [LICENSE](LICENSE).
