# Logic backlog

Small tasks found while checking the M engine against what the README says. Each one stands alone. Do one per commit, in order.

## Rules for every task

1. Read the function named under **Where** before editing it. Change only what the task names.
2. Add the cases under **Test** to `tests/unit/m-criteria.test.js`. They must fail before the change and pass after it.
3. No comments in `.js` or `.css` files. The lint fails on them.
4. If you add, remove or rename a library function or a parameter, run `node scripts/build-names.mjs` and `npm run docs:coverage`, and update the counts in `README.md`.
5. Run `npm run test:lint` and `npm run test:unit`. Run `npm run build` before you commit, so that `asset-manifest.json` has a new version.
6. If a task says **Check in Excel first**, do not guess the behaviour. Ask the owner to run the line in Power Query and paste the result.

Helpers that already exist: `sameBy(criteria)` in `library/list.js` turns optional criteria into an equality function. `keyOfComparer(comparer)` in `library/table.js` returns a key function, or `null` when the comparer has to be called for each pair.

## 3. MissingField.UseNull is treated as Ignore

- **Where:** `src/core/m/library/table.js`, `Table.TransformColumns`, `Table.RenameColumns`.
- **Check in Excel first:** `Table.TransformColumns(#table({"A"}, {{1}}), {{"Z", each 5}}, null, MissingField.UseNull)` and `Table.RenameColumns(#table({"A"}, {{1}}), {{"Z","Y"}}, MissingField.UseNull)`.
- **Do:** match what Excel returns.

## 4. Splitters ignore startAtEnd

- **Where:** `src/core/m/library/misc.js`, `Splitter.SplitTextByAnyDelimiter`, `SplitTextByPositions`, `SplitTextByLengths`, `SplitTextByRepeatedLengths`.
- **Check in Excel first:** `Splitter.SplitTextByRepeatedLengths(2, true)("abcde")` and one line for each other splitter.
- **Do:** match Excel for each one.

## 5. Extra values are dropped without a word

- **Where:** `src/core/m/library/table.js`, `Table.SplitColumn` (`extraColumns`) and `Table.FromList` (`default`, `extraValues`).
- **Problem:** when a row splits into more parts than there are columns, the rest is lost even with `ExtraValues.Error`.
- **Check in Excel first:** `Table.FromList({"a,b,c"}, null, {"X","Y"}, null, ExtraValues.Error)` and the same with `ExtraValues.List`.
- **Do:** honour the three `ExtraValues` modes and the default value.
- **Also:** with no splitter, `Table.FromList` does not split on commas. Confirm against Excel.

## 6. Text.BetweenDelimiters with no end delimiter

- **Where:** `src/core/m/library/text.js`, `Text.BetweenDelimiters`.
- **Problem:** `Text.BetweenDelimiters("a[b", "[", "]")` raises an error in Quoin. This was left as it was because Excel's result is not confirmed.
- **Check in Excel first**, then match it.

## 7. Wrong argument types give bad values

- **Where:** library functions that do not check their arguments.
- **Problem:** `Number.Abs("a")` returns `NaN` instead of an error. `DateTimeZone.RemoveZone(#table(...))` fails only when the value is shown.
- **Do:** raise `Expression.Error` for wrong types, one library file per commit.

## Not in this list

Bigger product ideas are in [`plan.md`](plan.md). What was left out on purpose is in [`decisions.md`](decisions.md) under *Not built*.
