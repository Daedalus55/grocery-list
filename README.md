# Grocery List

A personal Whole Foods shopping list: a phone web app plus a "Save to list" Safari bookmark button.

- `index.html`, `app.js`, `style.css`: the list app (Shopping list grouped by aisle, Saved items A to Z).
- `store.js`: syncs items with Firestore at `lists/{listKey}/items/{itemId}`, keeps a local copy for offline use.
- `bookmarklet/save-to-list.js`: runs on a wholefoodsmarket.com item page, reads name, photo, price and aisle, shows the save panel.
- `setup.html`: opened with a personal `#key=…` link; builds the bookmark button and connects a device.

The list key is never stored in this repository.
