# Functionality plan

Ordered by value against risk. Each item can ship on its own.

## 1. Editable DAX where the format allows it

Today `src/core/dax.js` reads expressions and `src/ui/dax.js` shows them in a dialog. Nothing is written back.

| Source | Can it be written | How |
| --- | --- | --- |
| `model.bim` | Yes | Change only the edited `expression` in the JSON and keep its string or array form |
| `.pbit` | Yes | Same edit in `DataModelSchema`, keep the original encoding, rewrite that one zip part |
| DAX connection commands in `.xlsx` | Yes | Change the `command` attribute in `xl/connections.xml` through the existing save path |
| Power Pivot `item.data` | No | Binary model, stays read-only and says so |
| `.pbix` | No | Binary model, stays unsupported and says to export a template |

- Give each item from `collect()` a source path, so an edit knows where it goes.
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
