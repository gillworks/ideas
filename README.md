<div align="center">

<img src="docs/icon.png" width="128" alt="Ideas app icon: a light bulb with a check mark inside">

# Ideas

**A cozy home for your notes, plans and half-baked schemes.**<br>
Pages, databases and boards in a Mac app that keeps everything on your own computer.

![Platform: macOS](https://img.shields.io/badge/platform-macOS-2f9c91?style=flat-square)
![Electron 45](https://img.shields.io/badge/Electron-45-125a55?style=flat-square)
![React 19](https://img.shields.io/badge/React-19-f2c14e?style=flat-square)
![Accounts needed: 0](https://img.shields.io/badge/accounts_needed-0-e8744f?style=flat-square)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png">
  <img src="docs/home-light.png" alt="A page in Ideas for an imaginary café, with a cover, an octopus icon, a to-do list and some house rules">
</picture>

<sub>The Tidepool Café is imaginary. The octopus is management.</sub>

</div>

## 💡 The bright idea

Good ideas show up in the shower, on the bus and at 2 a.m. They deserve somewhere nice to live.

Ideas opens straight to your pages. There's no sign-up, no loading spinner and no "you're offline" banner, because your work is already sitting on your Mac.

## ✨ What's inside

### Write like nobody's formatting

Type `/` and pick a block: headings, to-dos, toggles, callouts, columns, tables, code, equations, images, embeds and more. Then drag things around until they feel right.

<img src="docs/recipe.png" alt="A focaccia recipe with a callout, two columns, an equation and a code block">

### One database, six outfits

The same rows can be a **table**, **board**, **gallery**, **list**, **calendar** or **timeline**. Filter them, sort them, group them, link them to each other, and do sums with 92 formula functions.

<img src="docs/board.png" alt="A board of café dishes sorted into Daydream, Testing and On the menu">

<table>
  <tr>
    <td width="50%"><img src="docs/table.png" alt="The same dishes as a table with costs, prices and margins"></td>
    <td width="50%"><img src="docs/gallery.png" alt="The same dishes as a gallery of colorful cards"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Table</b>, for the sensible</sub></td>
    <td align="center"><sub><b>Gallery</b>, for the dreamers</sub></td>
  </tr>
</table>

<img src="docs/timeline.png" alt="The same dishes on a timeline of tasting dates">

### And the little things

- 🔎 **Search everything** with <kbd>⌘</kbd> <kbd>K</kbd>
- 🗂️ **Tabs**, favorites, recents and pages inside pages inside pages
- 🔗 **Mentions**: type `@` to link a page or drop in a date
- 🕰️ **Page history**, plus a Trash that forgives you
- 🌗 **Light and dark**, following your Mac or your mood
- 📋 **Markdown** in and out: paste it, type it, export it

## 🚀 Get it running

You'll need a Mac and [Node.js](https://nodejs.org) 22.18 or newer.

```bash
git clone https://github.com/gillworks/ideas.git
cd ideas
npm install
npm start
```

Want a real app in your Applications folder?

```bash
npm run package
```

That builds `release/Ideas.app` for your Mac's chip. Drag it into Applications and you're done.

## ⌨️ Shortcuts worth knowing

| Press | To |
| --- | --- |
| <kbd>⌘</kbd> <kbd>K</kbd> | Search |
| <kbd>⌘</kbd> <kbd>N</kbd> | Start a new page |
| <kbd>⌘</kbd> <kbd>T</kbd> | Open a new tab |
| <kbd>⌘</kbd> <kbd>F</kbd> | Find in the page |
| <kbd>⌘</kbd> <kbd>\\</kbd> | Hide or show the sidebar |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>L</kbd> | Flip between light and dark |

Markdown habits work too. At the start of a line, type one of these and then a space:

| Type | Get |
| --- | --- |
| `#` `##` `###` | Headings |
| `-` or `1.` | Lists |
| `[]` | A to-do |
| `>` | A toggle |
| `"` | A quote |

## 🔒 Where your stuff lives

Everything is in one folder on your Mac:

```text
~/Library/Application Support/Ideas
├── ideas.db     your pages and databases (SQLite)
├── files/       pictures and attachments
└── backups/     one database backup per day you use it, newest 14 kept
```

- **No account, no analytics, no cloud.** Ideas only goes online for things you put on a page, such as link previews, embeds and images hosted on the web.
- **Daily backups cover your pages, not your files.** Include the whole folder in Time Machine or whatever you use.
- **It lives on one Mac.** There's no sync or live collaboration.

## 🛠️ Under the hood

Electron for the window, React for the interface, and SQLite (built into Node) for storage. There's no server.

```text
src/main/       window, menus, storage, files and backups
src/renderer/   editor, databases, formulas, search and styles
src/shared/     types used by both
scripts/        build and package
tests/          the safety net
```

| Command | What it does |
| --- | --- |
| `npm start` | Build and run |
| `npm test` | Run the tests |
| `npm run typecheck` | Check the types |
| `npm run package` | Build `Ideas.app` |

To experiment without touching your real pages, point Ideas at a different folder:

```bash
IDEAS_DATA_DIR=/tmp/ideas-playground npm start
```

---

<div align="center">

**Now go write down that thing you were about to forget.** 💭

</div>
