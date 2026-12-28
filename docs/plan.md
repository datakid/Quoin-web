# Functionality plan

Ordered by value against risk. Each item can ship on its own.

## 1. Editable DAX where the format allows it

`model.bim` expressions can be edited and saved from the DAX dialog. Every other source is read-only. The other writable sources below are still to do.

| Source | Can it be written | How |
| --- | --- | --- |
| `model.bim` | Yes | Change only the edited `expression` in the JSON and keep its string or array form |
| `.pbit` | Yes | Same edit in `DataModelSchema`, keep the original encoding, rewrite that part, and remove `SecurityBindings` with its `[Content_Types].xml` entry, or Power BI Desktop may reject the file |
| DAX connection commands in `.xlsx` | Yes | Change the `command` attribute in `xl/connections.xml` through the existing save path |
| Power Pivot `item.data` | No | Binary model, stays read-only and says so |
| `.pbix` | No | Binary model, stays unsupported and says to export a template |

Next: connection commands, then `.pbit`.

How editing is split:

- `src/core/dax.js` reads each source and names its writer.
- `src/core/dax-write.js` splices `model.bim` text, and `src/core/dax-text.js` keeps its encoding.
- `src/core/dax-document.js` holds drafts, revert and save, with no DOM.
- `src/ui/dax.js` only draws the dialog.

`.pbit` can add its own writer behind the same document. Connection commands must not: they belong to the open workbook, so they need an edit type in the workbook session to appear in the changes list, the diff and the workbook save. Update the read-only wording in the README and in `src/ui/strings.js` as each source becomes editable.

- Move DAX out of the dialog into the navigator and editor tabs, next to queries and macros.
- Add DAX highlighting and completion for tables, columns and measures.
- Reuse Changes, Revert and the unsaved edits warning.
- Check brackets, strings and unknown references. Do not promise results: there is no DAX engine here.
- Test by saving, reopening, and confirming that only the edited expression differs.

## 2. Queries and macros

- Create, duplicate, rename and delete a query in the open workbook. Recipes already list add, remove and rename for `inject`, so check that path first and reuse it.
- Rename a query everywhere it is referenced, with a preview.
- Add, rename and delete VBA modules. Keep running macros out of scope.

## 3. Results

- Work through the 32 unsupported M functions in `docs/m-coverage.md`, most used first.
- Let a chosen local file be remembered for the session and replaced in one place.
- Offer a sample row limit before running a large query.

## 4. Panels

- Remember panel sizes, open panels and the last dock tab. This needs a new entry in the allowed storage keys in `tests/lint/checks.js`.
- Show steps in one place: keep the inspector list and drop the duplicate strip above the result.
- Hide dock tabs that have nothing in them behind a More menu.

## 5. Recipes

- Build a recipe with a form instead of writing JSON, then save it as the same file format.

## 6. Repo upkeep

- Review the screenshots in `tests/__visual__`. CI regenerated them after the workbench redesign and only a sample was checked by eye.
- Rename `T-V-06`. Its title still says the panes float with a gutter, but it now checks a 1 px seam. Update the name in `docs/merge` in the same commit.
- Move the CI actions to releases that run on Node 24. The current ones target Node 20, which GitHub has deprecated.
- Let the `baselines` job in `.github/workflows/ci.yml` run from a manual dispatch. It now runs only for a `[update-baselines]` commit on `fable`.
- Fold `styles/workbench.css` into the stylesheets it overrides, so each rule lives in one place.
