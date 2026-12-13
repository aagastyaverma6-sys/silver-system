# NebulaX v3.0 — Pro Cloud IDE

NebulaX v3.0 is a zero-build, Vercel-ready browser IDE powered by Monaco Editor, Judge0 CE, Gemini AI Copilot, and a real virtual POSIX shell.

## What's New in v3.0

- **Professional IDE Layout**: Titlebar Command Center, Activity Bar, Collapsible Resizable Sidebar (Explorer, Global Search, AI Copilot, Power Tools), Editor Tabs with dirty indicators & close buttons, Breadcrumbs, Live Preview with Desktop/Tablet/Mobile viewports, and Status Bar.
- **Proper SVG Icon System (`icons.js`)**: Crisp inline SVG icons for every tool, activity item, and file extension.
- **55+ Keyboard Shortcuts (`shortcuts.js`)**: Full shortcut engine + searchable Shortcuts Reference modal (`Alt+K`).
- **5 Built-in Themes**: Nebula Midnight, Tokyo Night, Dracula, GitHub Dark, and Light Pro.
- **Real Virtual Terminal (`terminal.js`)**: Multi-session POSIX-like shell synced with workspace VFS (`ls`, `cd`, `pwd`, `mkdir`, `touch`, `cat`, `echo >`, `rm`, `mv`, `cp`, `grep`, `tree`, `find`, `node`/`js`, `run`, `neofetch`, Tab autocomplete, command history, `&&` chaining).

## Deploy on Vercel

This project is 100% static HTML/CSS/JS with `vercel.json` included. Push to GitHub and import into Vercel — no build step required.
