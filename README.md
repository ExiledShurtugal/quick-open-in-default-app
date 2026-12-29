# Quick Open in Default App

[![Tests](https://github.com/ExiledShurtugal/quick-open-in-default-app/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/ExiledShurtugal/quick-open-in-default-app/actions/workflows/test.yml)

Opens pictures, and the folders they are in, outside VS Code: in the app your system uses for them.

A screenshot in a VS Code tab is often too small to read, and attaching it somewhere means finding its folder first. This gives you two quicker ways to get to it:

- **A link in the Claude Code chat.** When Claude mentions a screenshot, click a link beside it to open the picture, copy it, or open its folder. The links need [some setup](#links-in-the-claude-chat).
- **A list.** Find any picture under one folder you choose, starting with the folders changed last, and open it.

![The list, inside a folder: its path in the text box, and below it the folders and pictures it holds](docs/list.png)

## Set it up

1. Install the extension (see [Install it](#install-it)).
2. In the settings, search for **Quick Open in Default App** and fill in **Folder** with the full path of the folder that holds your pictures. The folders inside it are included.
3. Run **Quick Open in Default App** from the command palette.

There is no shortcut by default. To add one, open **Preferences: Open Keyboard Shortcuts (JSON)** and add:

```json
{ "key": "ctrl+alt+q", "command": "quickOpenInDefaultApp.open" }
```

## The list

It works like walking through folders. The first line is the folder you are in. Below it is what that folder holds: first the folders, with the newest pictures at the top, then its own pictures by name.

- **Pick a folder** to go into it. The text box changes to its path. To go back, delete the end of the path.
- **Pick a picture** to open it.
- **Pick the first line** to open the folder you are in.

Type to filter what the folder holds. When only one folder matches, you see what is inside it right away. When nothing matches, the search goes on in the folders below: `before` finds every `before` folder, and `login before` only those with `login` in their path too.

Below the first level, a folder with no pictures of its own shares a line with the folders inside it, so there is less to click through. A folder whose name starts with a date, such as `2026-01-31_1530`, always has its own line.

It finds `.png`, `.jpg`, `.jpeg`, `.gif` and `.webp`.

In a WSL or SSH window it still lists the pictures on your own computer.

## Links in the Claude chat

A link in the chat of the Claude Code extension can act on a picture directly:

| Link | What it does |
|---|---|
| `http://quick-open.invalid/open/<path>` | Opens the picture |
| `http://quick-open.invalid/copy/<path>` | Copies the picture (not `.webp`) |
| `http://quick-open.invalid/folder/<path>` | Opens the folder the picture is in |

`<path>` is the path of the picture inside your folder, with `/` between folders and `%20` for a space. Only pictures that exist inside your folder are accepted.

On Linux, copying needs `wl-clipboard` (Wayland) or `xclip` (X11), and works only for PNG pictures.

Claude does not write these links by itself. To get them, add something like this to your `CLAUDE.md`:

```
When you mention a picture in <your folder>, link it as [open](http://quick-open.invalid/open/<path>),
where <path> is its path inside that folder, with / between folders and %20 for a space.
```

**The links need one more step.** They use an experimental VS Code API, `externalUriOpener`, which is off unless you allow it:

1. Run **Preferences: Configure Runtime Arguments**, which opens `argv.json`.
2. Add `"enable-proposed-api": ["shurtugal.quick-open-in-default-app"]`.
3. Close every VS Code window and start it again.

Without this the links go to the browser, which cannot open them. The list works either way. An update of VS Code can change or remove this API.

The list uses another one, `sortByLabel`, which needs no extra step. If VS Code removes it, the list still opens, but can change order while you type.

## Install it

The extension is not on the Marketplace, which does not accept extensions that use experimental APIs. Install it from a file:

1. Download the `.vsix` file from the [latest release](https://github.com/ExiledShurtugal/quick-open-in-default-app/releases/latest).
2. In VS Code, run **Extensions: Install from VSIX...** and pick that file.

It does not update by itself. For a new version, do the same again.

## Work on it

There is nothing to install and no build step.

- **F5** opens a second VS Code window with the extension loaded and the links allowed.
- `npm test` runs the tests. They open nothing on the screen and leave your clipboard alone. Some of them really copy a picture: on a Mac they run only on GitHub, and on Linux only with `xvfb`, `xclip`, `sway` and `wl-clipboard` installed.

On Linux, opening uses `xdg-open`.

To build the file yourself and install it, with [Node.js](https://nodejs.org) 22 or later:

```
npx @vscode/vsce package
code --install-extension quick-open-in-default-app-0.1.0.vsix
```

Do the same again after changing the code: the installed copy does not follow this folder.

## License

[MIT](LICENSE)
