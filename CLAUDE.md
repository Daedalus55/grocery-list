# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

A personal Whole Foods shopping list: a phone web app (home-screen PWA on iPhone) plus a "Save to list" Safari bookmarklet used on wholefoodsmarket.com. Plain HTML/CSS/JS with no dependencies, build step, linter or test suite. Every file is served exactly as committed.

## Commands

```sh
python3 -m http.server 8000                 # serve locally, then open http://localhost:8000/
node --check app.js                         # syntax check one file (also store.js, sw.js, bookmarklet/save-to-list.js)
```

- The app shows only a "connect this device" screen until it has a list key. For local work, open `http://localhost:8000/#key=<any 32+ characters from A-Z a-z 0-9 _ ->`. There is no emulator or dev project: any key reads and writes the live Firestore project, so use a throwaway key or stub `firestore.googleapis.com` requests in the browser.
- The service worker registers only over https, so offline behaviour can't be tested on localhost as is.

## Deploying

GitHub Pages serves the root of `main` at https://daedalus55.github.io/grocery-list/, so merging to `main` is a release.

- Bump `?v=N` on all four tags in `index.html` (`style.css`, `config.js`, `store.js`, `app.js`) whenever app files change.
- If you add a file the app needs offline, add it to `SHELL` in `sw.js`.
- The installed bookmark is only a loader (built in `setup.html`) that fetches and evals `bookmarklet/save-to-list.js` from Pages on every click. Changes to that file go live without reinstalling; changes to the loader in `setup.html` require the user to drag the button to the Favorites bar again.

## Architecture

There are two independent clients of one Firestore collection, `lists/{listKey}/items/{ASIN}`, both using the Firestore REST API directly with no SDK or sign-in:

- **The app**: `app.js` (all UI) talks only to `window.store` from `store.js` (`subscribe`, `patch`, `remove`, `ready`). `store.js` applies changes locally first, queues them in localStorage, flushes the queue, and polls every 5 seconds while visible. `subscribe` callbacks trigger a full re-render of the current tab.
- **The bookmarklet**: `bookmarklet/save-to-list.js` runs inside Whole Foods pages, so it can't share code with the app. It has its own copies of the Firestore value conversion and of the "Sort under" word guess (`guess`/`DESC` here, `guessSortWord`/`DESCRIPTORS` in `app.js`). Change both copies together.

**The list key is the only access control.** It is a random string of 32+ characters that arrives in a `#key=` link and is kept in localStorage. The app leaves it in the URL hash on purpose, because an iPhone home-screen copy has separate storage. This repository is public: never commit a key or a setup link.

**Item state** is one document per product. Everything in the collection is a "Saved item"; `onList` puts it on the shopping list and `picked` marks it picked up. "Done shopping" clears both flags and keeps the document. Only deleting from the details sheet removes it. Writes are partial (`updateMask`), so patch only the fields that changed.

**Reading Whole Foods pages** (`readItem`) relies on the JSON-LD `Product` block for name, brand, image, price and stock, and on `[data-testid="aisle-location"]` for the aisle, which depends on the store selected on the site. The address bar can show a `/dp/` URL that later 404s, so code stores the canonical `/grocery/product/` URL and falls back to `/grocery/product/<lowercase asin>`.

## Product constraints

- Do not automate actions on wholefoodsmarket.com, because of the risk to the user's account. "Add to cart" only opens item pages, and the user presses the site's own button. Prices refresh in bulk only when the user presses a refresh button, never automatically.
- Shopping list: grouped by aisle, numbered aisles ascending, then named areas such as Produce. Saved items: sorted by the "Sort under" word, with a header for each starting letter that has items (no empty letters), and no aisles. Row names on both screens read "<Sort under word> - <product name>".
