# Contributing

## Where things are

| File | What it does |
|---|---|
| `hooks/register.tsx` | Draws the reply with its links, and the image names under it |
| `hooks/links.ts` | Finds the files and folders in a reply and makes links of them |
| `hooks/open.ts` | Opens a path in Windows, and decides which files must ask first |
| `hooks/paths.ts` | Finds the images, and makes any path absolute |
| `hooks/chip.tsx` | An image's name: notices the pointer and the click |
| `hooks/viewer.ts` | Starts the preview window and tells it what to show |
| `hooks/preview.ps1` | The preview window itself, in Windows |
| `hooks/pixels.ts` | The preview in colored cells, for when the window cannot show |

## Testing

```
claude plugin validate .
claude plugin test .
```

`validate` warns that `toBase64` and `fromBase64` do not exist. They do where the mod runs.

These tests answer for Windows and for the terminal, so they pass with a window that shows nothing or a link
that takes no click. **Try each change in a real session too:**

```
claude --plugin-dir . --debug-file /tmp/mod.log
```

Ask Claude to name a folder, a file, a file with a space in its name, one that does not exist and an image.
Then check that:

- The text looks as it does without the mod, tables and lists included.
- A click opens each of them, and does nothing on the one that does not exist or inside a code block.
- A `.js` file makes Windows ask, and does not run.
- The pointer on an image's name shows the picture, not an empty window. The log has a line with `shown`.

Do it both in a terminal Claude Code knows, such as Windows Terminal, and in one it does not, such as tmux.

## Pitfalls

- **Links.** In a terminal Claude Code does not know, a link is drawn with its address beside it and takes no
  click, unless `FORCE_HYPERLINK` is set. The mod sets it to a value of its own, which the hook in
  `hooks/hooks.json` takes away from the commands Claude runs. Change the value in both places.
- **Spaces.** WSL quotes an argument with a space in it, and `OpenAs_RunDLL` does not take quotes. That is why
  the path goes in pieces.
- **Exit codes.** `explorer.exe` ends with 1 even when it opens the file.
- **Failures pass.** Starting PowerShell or reading a file can fail once and work the next time. Do not
  remember a failure for the whole session.
- **Hover cards.** The terminal moves a card that does not fit, over whatever is there. Cards open to the right
  of the names so that they never cover them.
- **Two copies.** An installed copy under another name loads as well, and every image is listed twice.

## Security

A reply can name any file, so a click must never run one. When in doubt, add the extension to the list in
`hooks/open.ts`: the worst that happens is that Windows asks. Paths go to other programs as arguments, never as
part of a script.

## Releasing

1. Raise `version` in `.claude-plugin/plugin.json`. Without it, people who have the mod may not get the update.
2. Commit, tag it `vX.Y.Z` and push both.
3. Make the release on GitHub from that tag.
