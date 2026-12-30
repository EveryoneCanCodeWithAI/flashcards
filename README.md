# Learning Log Flashcards

A small static website for learning words and phrases from your own spreadsheet. No server, no build step, no account.

## Use it

1. Double-click `index.html` (Edge or Chrome).
2. Click **Choose word file** and pick `data\Learning Log - flashcards.xlsx`.
3. Choose a direction and press **Start practising**.

The words are remembered in the browser, so you only load the file once (or again after editing it).

## Features

- **Word → Meaning**, **Meaning → Word** or **Mixed**, with four options per card
- Spaced repetition: a correct answer pushes the card further out (1, 3, 7, 14, 30 days); a miss brings it back in the same session
- **I know it – show less** and **I guessed – show more** buttons, also available in **My words**
- **← Back** to reread earlier cards without being scored again, also from the results screen (**Review cards**)
- Example sentences, pronunciation button, keyboard shortcuts, dark mode

## Word file format

Excel (`.xlsx`, `.xls`, `.ods`), CSV or TSV with a header row. Only the first two columns are required.

| Column | Purpose |
|---|---|
| `Word/Phrase` | The term |
| `Definition` | Meaning or translation |
| `Example` | Sentence shown for context |
| `Wrong 1`, `Wrong 2`, `Wrong 3` | Wrong meanings; if empty they are borrowed from other cards |
| `Wrong words` | Optional wrong terms for Meaning → Word, separated by `;` |
| `Original entry`, `My note` | Your original wording, when the term or definition was tidied up |

Rows without a definition are listed but not quizzed. You can also load your original two-column spreadsheet after the enriched one: examples and options already known for a word are kept, and new words are added. Progress is matched by the word.

Close the file in Excel first if the browser cannot read it.

## Put it on GitHub and your phone

`.gitignore` keeps `data/` and all spreadsheets out of the repository, so only the website code is published.

```powershell
git init -b main
git add .
git status          # check that no word list is listed
git commit -m "Flashcards website"
git remote add origin https://github.com/<your-account>/flashcards.git
git push -u origin main
```

Then on GitHub: **Settings → Pages → Deploy from a branch → `main` / `(root)`**. The site appears at `https://<your-account>.github.io/flashcards/`.

To get your words onto the phone:

1. On the PC, open **Data → Download backup** and save the file to OneDrive.
2. On the phone, open the site, tap **Choose word file** and select the backup.
3. Use the browser menu **Add to Home screen**.

Words and progress are stored separately on each device; there is no automatic sync. Move a backup to transfer them.

## Development

```powershell
node --test tests\
```

`core.js` holds the logic (parsing, scheduling, option picking), `app.js` the interface. Excel files are read with [SheetJS Community Edition](https://sheetjs.com/) 0.20.3 (Apache-2.0, see `lib\xlsx.LICENSE.txt`).
