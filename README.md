# <picture><source media="(prefers-color-scheme: dark)" srcset="docs/mark-dark.svg"><img src="docs/mark.svg" width="32" height="32" align="absmiddle" alt=""></picture> Quoin

The working parts of a workbook.

Quoin opens an Excel `.xlsx` or `.xlsm` file in your browser and shows its Power Query queries and VBA macros. You can edit them, run the queries, compare the result with what Excel last loaded, and download a workbook that differs from the original only in the parts you changed.

![Quoin showing a query, its M code and its result](docs/screenshot.png)

**Try it:** https://power-query-manager.vercel.app · **Sample file:** [`examples/mixed.xlsm`](examples/mixed.xlsm) (three queries, three VBA modules; *Try a sample workbook* on the start screen opens a copy)

## What it does

**Read**
- Choose or drop one workbook to inspect DAX in supported Power Pivot XML models and DAX connection commands. Use the DAX button next to the file name; the reader opens automatically for DAX-only workbooks. It searches names and expressions and never executes DAX. In a workbook, DAX connection commands can be edited. They appear in the changes list and are saved with the workbook. Power Pivot measures are read-only.
- Choose or drop a `model.bim` file to edit its DAX expressions. Saving downloads a copy in which only the edited expressions change. Power BI templates (`.pbit`) can be edited the same way. The saved copy leaves out the template's `SecurityBindings` part, which would no longer match.
- The same picker opens a Power BI template (`.pbit`, DataModelSchema) or `model.bim` in the reader without replacing any open workbook. Binary-only `.pbix` models and XPress9-compressed Power Pivot models are not decoded. For Power BI, export a template first. This feature does not change multi-file sets, storage, or workbook edits.
- Lists every Power Query query in the workbook. Functions carry an ƒ badge, and each query shows where it loads: a table, the data model, or connection only.
- Lists every VBA module (standard modules, classes, and the workbook and sheet modules), with an outline of its procedures and types. A macro's `.Connections("Query - ...").Refresh` references are listed with what they resolve to, and *Run these queries* runs the resolvable ones in order; the rest is never executed.
- Shows file details: format, size, number of queries, modules, sheets and tables.

**Edit**
- A code editor for M and VBA with line numbers, syntax highlighting and find (next, previous, match case). A soft band across the active line, with a marker at the gutter edge, tracks the caret. Step inspection reuses the prepared section for queries without a top-level `let`.
- Marks edited items, lets you revert each one or everything at once (after a confirmation that names the count), and warns before you leave or open another file with unsaved edits.
- Download stays disabled until something is edited, then shows the number of changes. *Review changes* lists each changed query or macro as a unified diff.
- Blocks a download whose macro text cannot be saved (a character outside the project's code page, a line over 1,023 characters, a typed `Attribute` line) and says which line and why.
- Downloads the workbook with only your edits applied. Where the browser offers a file picker, quoin writes through it, reads the file back and compares it byte for byte before it says the file was saved; elsewhere it downloads the file and says only that. Queries you edited are set to refresh when Excel opens the file, unless you turn that off.

**Work in the workbench**
- Queries and macros open in tabs, and the editor can be split into two groups side by side. Keys move to the next or previous tab, go to the nth tab, close the current one, and split or join the groups.
- The result dock under the editor has tabs for Result, Pinned, Compare, Find, Problems, References, Queue, Graph and Changes. A result can be pinned, and two results are compared in two panes that scroll together. A column's menu offers its sort, filter and tools.
- Layout presets Write, Debug and Review choose which rails and which dock tab are open; they need a window at least 1,100 pixels wide. The top bar holds the file name, the Run button with its menu and the search button, and the status line shows counts and the last note.
- The command palette (Ctrl K) searches queries, macros, procedures and steps and runs commands. Start with `>` for commands, `@` for procedures, `#` for steps or `:` for a line number.
- Find and replace works across the workbook, in all queries and macros, in queries only, in macros only, in the open item or in the selected items, with match case, whole word and regular expression.
- The M editor completes names, shows the parameters of a library function with the current one marked, and lists in the References tab where the step or query name under the caret is used.
- Macro analysis: an outline of each module, structure checks (they do not block saving), a call graph in the Graph tab, links from macros to the queries they refresh, and a run plan for those queries.
- Every drop-down list is drawn by quoin, not by the browser. The arrow keys move through the options and stop at the first and the last, and Escape closes only the open list.

**Run**
- Run modes: the open query (Ctrl+Enter), everything (Ctrl+Alt+Enter), only what is out of date (Ctrl+Shift+Enter), or a selection and its downstream. A batch fills a queue that shows each query's status, rows and time, and can be cancelled; what is left is marked cancelled.
- The selected row in the navigator, steps and outline carries a small square in its bottom right corner, like the fill handle of an Excel cell. The navigator groups queries by section, name or layer, sorts by name, last run, duration or row count, filters by chips (edited, errors, stale, never run, function, macro-linked), and searches fuzzily. A query with an error-level problem shows the error bead before it ever runs, and a row shows how many of its steps are bypassed.
- The dependency graph shows a query's upstream and downstream with status beads, and can run, pin or open from a node.
- The Problems tab lists parse errors, unresolved names, reference cycles, structure findings and last-run mismatches, with counts in the status bar; clicking one opens the query at that line.
- Runs queries in a worker with a purpose-built M interpreter: lexer, parser, lazy evaluator and a library of 547 entries (513 full, 2 partial, 32 unsupported). The list is in [`docs/m-coverage.md`](docs/m-coverage.md).
- Shows the result as a grid, with the steps listed above it. You can sort, drill into records, lists and tables, and copy column names. A header's sort and filter can be kept as a view (the query is unchanged and the chip says what the view does) or inserted as a step, and any view can be written out as steps with *Insert view steps*.
- The steps panel above the editor lists each step with its kind and row delta, follows the caret, and peeks a step's stored result. F10 / Shift+F10 walk the stored step results without a new run. Steps can be renamed, duplicated, bypassed, deleted or moved (with a rewiring preview you confirm or cancel); moving a step rewires what it references. A step that the expression after `in` reads is not shown as bypassed, and renaming or deleting it rewrites that expression too. Structural edits mark the query and its downstream stale, and *Run stale* runs exactly those. Sorting is limited to 200,000 rows.
- Runs have a time limit and a row cap, and can be cancelled. The culture used for dates and numbers is a setting.
- `Excel.CurrentWorkbook` reads the open workbook. `File.Contents` and `Web.Contents` stop the run and ask you to choose a local file.

**Compare**
- Checks each result against the table Excel last loaded for that query. It reports a row count mismatch, differing columns, or the number of differing cells, and highlights them.
- Queries that depend on the clock or on random numbers, directly or through another query, are marked and are not compared.
- *View differences* lists the first 200 differing cells with the Excel value and quoin's value. quoin's engine is not Excel's, so a difference is information, not a failure.

**Export**
- Result: CSV (UTF-8, or UTF-8 with BOM for Excel), TSV, JSON records, or a new `.xlsx`. A guard against formula injection in CSV is on by default.
- A new `.xlsx` has a frozen header row and fitted columns, and is a real Excel table when the column names allow one. *Run queries into one workbook* runs the queries you tick and writes each to its own sheet of one file.
- Code: one query as `.m`, all queries as a zip of `.m` files, one module as `.bas` or `.cls`, all modules as a zip, or everything as one zip.

**Print**
- A print preview with paper (A4, A3, Letter, Legal, Tabloid, Executive), orientation, margins, rows per page, scale, a repeated header, repeated first and last rows, column choice and bands for wide tables, a running head and `Page N of M`, and a choice of result, code, code and result, or the changes as a diff. quoin builds the pages itself, so repeated bottom rows and page numbers work in every browser.
- What a browser cannot do while printing (printer, tray, duplex, the paper picked in the dialog, the page count) is listed in [`docs/observations.md`](docs/observations.md). Use Save as PDF in the print dialog for a PDF.

**Around it**
- Light, dark and system themes. Keyboard shortcuts, with a help sheet (`?`), including open, save, run, print, find and stepping through matches.
- Installable, and cached for offline use by a service worker.
- Accessibility checks with axe-core run in the test suite.

## Working with several workbooks

### Getting files in

Drop two or more workbooks, or a folder, onto the page to build a set. A folder is read recursively. Dropping one workbook opens it exactly as before. On the start screen, *Choose files* takes one workbook or several (one opens, two or more build a set) and *Open a folder* reads a folder. A dropped file that is not an `.xlsx`, `.xlsm`, `.xltx` or `.xltm` workbook is listed as Skipped with its reason. The workbooks you drop are only read; none is ever opened for writing.

### The set screen

- **Files.** A filter box and one row for each file, with a badge (Reading, Ready, Edited, Skipped, Refused or Failed) and its reason. Each file is indexed in a pool of background workers, up to four, fewer on a machine with few cores or little memory. The top bar shows the number of files and queries. Choosing a file opens it beside the list exactly as a single dropped workbook opens, with an All files button back.
- **Recipe.** Load recipe, Preview, Get, and Get into a folder where the browser has a folder picker. Save in this browser, Download recipe file and a Saved recipes list with Use and Delete. A Tokens list names the placeholders a recipe may use.
- **Versions.** Every query and module grouped by name and content, with how many files hold each version. Choosing a version shows its diff against the most common one.
- **Result.** After a run, a table with a row for every action. Rows whose verdict is unchanged are hidden: a line above the table says how many, and Show unchanged rows brings them back. The report file still holds every row. Selecting a row shows the text that would change. The table works from the keyboard: the arrow keys, Home and End, PageUp and PageDown, Ctrl+Home and Ctrl+End, Shift with any of them to extend a range, Ctrl+A for every cell, and Ctrl+C to copy the range as tab separated text.
- **Run bar.** The state of the run, and Export everything.

Below 900 pixels wide the panes stack and the screen scrolls. Selection and focus keep an outline or a rule as well as their colour, so they stay visible in forced colours and in the dark theme.

### Recipes

Load recipe takes a `.quoin-recipe.json` file of at most 256 KB. A recipe file dropped together with a folder or workbooks loads the recipe, indexes the files and goes straight to Preview; dropped alone onto an open set it only loads. Dropped alone with no set open, or while a single workbook is open, it is refused with a message. Every recipe has a `recipe` kind and `"v": 1`; `name` is optional. A field Quoin does not know is ignored with a warning.

| Kind | What it does | Needs |
| --- | --- | --- |
| `collect` | Reads every query and module into an index. Changes nothing. | nothing |
| `inject` | Adds, replaces, removes or renames a query or a module. | an `inject` object |
| `replace` | Replaces text in query or module code. | a `replace` object |
| `align` | Makes a query or module the same in every file by naming the version to keep, by its SHA-256. | an `align` object |
| `transform` | Runs a query over each sheet or table and writes the results. | a `query` block, and an `output` block for it to write anything |

Fields that several kinds share:

- `scope`: left out, it means the whole workbook. `type` is `workbook`, `sheets` or `tables`. `match` is `all`, `pattern` (with `pattern` and `patternKind` of `glob` or `regex`) or `position` (`first`, `last`, `index` or a `range` from and to, counted from 1). `onlyNonEmpty`, `onlyWithHeader`, `excludeHidden` (true unless you say otherwise) and `exclude` narrow it.
- `overrides`: a list of `{ "file", "path", "units" }` that names the units to use in one particular file.
- `output`: `mode` is `newFile`, `newSheet`, `combined` or `inPlace`, with an optional `name` and, for `inPlace`, a `range`.
- `compute`: `quoin`, or `excel`.
- `more`: `culture`, `encoding`, `csvGuard`, and `limits` with `timeoutMs` (30,000 by default) and `maxRows` (1,000,000 by default).

Names in a recipe may use `{file.name}` (the workbook's name without its extension), `{file.folder}`, `{unit.name}` and `{unit.index}`.

Each of these is accepted by the recipe parser with no warnings (`src/batch/recipe/recipe.js`, tested in `tests/unit/batch-recipe.test.js`), one per kind:

```json
{ "recipe": "collect", "v": 1 }
```

```json
{ "recipe": "inject", "v": 1, "name": "Rebuild the student query",
  "inject": { "target": "query", "op": "replace", "match": "name", "name": "StudentResults",
              "source": "inline", "text": "let\n    Source = 2\nin\n    Source", "refreshOnLoad": false } }
```

```json
{ "recipe": "replace", "v": 1,
  "replace": { "in": ["m", "vba"], "find": "DateTime", "with": "MyDateTime", "kind": "text", "matchCase": true } }
```

```json
{ "recipe": "transform", "v": 1,
  "scope": { "type": "tables", "match": "all" },
  "query": { "source": "inline", "m": "let Source = 1 in Source" },
  "output": { "mode": "newFile", "name": "{file.name}__{unit.name}" } }
```

```json
{ "recipe": "align", "v": 1,
  "align": { "target": "module", "name": "ThisWorkbook", "hash": "<the full SHA-256 of the version to keep, 64 lower case hex digits>" } }
```

### Running a recipe

Preview lists every action in every file with the verdict it would get, and writes nothing. Get writes the workbooks that changed. Export everything writes the Collect output. In every case the dropped files are never opened for writing.

| Run | What you get | What it guarantees |
| --- | --- | --- |
| Preview | The result table. Nothing is written. | Every action in every file, with the verdict it would get: changed, unchanged, skipped, refused, failed, cancelled or not saved. |
| Get | `Inject <date>.zip`, `Replace <date>.zip`, `Align <date>.zip` or `Transform <date>.zip`, holding `report.csv` and the workbooks that changed, or the same files in a folder you choose. | A workbook is only released after it has been rebuilt, read back and checked to differ from the original in exactly the parts the recipe names, and it has the same bytes Preview described; if not, the row says not saved on screen and `not-released` in `report.csv`, and the file is not written. Stopping a Get leaves only complete files. When a set holds signed macro projects, Get asks once for the whole set before removing the signatures. |
| Export everything | `Collect <date>.zip`: `index.xlsx`, `report.csv`, and a folder for each workbook holding its queries (`queries/`, as `.m` files) and modules (`modules/`, as `.bas`, `.cls` or `.frm` files). | Every query and module of every workbook that could be read, with a hash. A file that was skipped or failed is a row in the report with its reason. |

What a `transform` recipe writes depends on `output.mode`:

- `newFile`: one new file for each unit, named `{file.name}__{unit.name}.xlsx` by default, with one sheet, Result, holding the values.
- `newSheet`: a copy of each workbook, named `{file} (edited)`, with every original sheet kept and one new sheet for each unit.
- `combined`: one workbook for the whole set, `Combined.xlsx`, with a sheet for each unit.
- `inPlace`: a copy of each workbook, named `{file} (edited)`, with the values of each unit written into the cells of its own sheet from the cell in `range` (`A1`, or a range such as `A1:C20` that the result must fit). Only those cells change; every other part of the file keeps its bytes. A range that overlaps a table, merged cells or cells with formulas is refused, and so are two results that would write to the same cells. Until the in-place case X03 of the Excel kit has been run by hand in desktop Excel, treat this mode as opt-in and check the copy yourself.
- `compute` set to `excel`, with `inPlace`: nothing is computed in Quoin. The query text is put into an existing query that already loads to a table or the data model, named by `output.name`, and the connection is set to refresh when the file is opened. Excel computes the values. It does not add a load target, and a query that has none is refused. Every row says `excel` in the `compute` column. The same hold applies until X03 has been run.

`index.xlsx` has the columns file, name, kind, load target and hash.

### The report

`report.csv` has one row for each action and for each file that was skipped, with these columns, in this order: `run_id`, `file`, `folder`, `unit`, `unit_index`, `recipe`, `action`, `compute`, `verdict`, `reason_code`, `reason`, `old_hash`, `new_hash`, `output`, `verified`, `signature_removed`, `duration_ms`.

### What is refused, and what the person sees

Each file or action that is refused, skipped or failed carries a code and a message. The braces in a message, `{name}`, `{detail}` and `{n}`, stand for a name, a detail or a count filled in at run time.

<details>
<summary>All 124 codes and messages</summary>

| Code | What the person sees |
| --- | --- |
| `file.tooLarge` | This file is too large to open safely. It is over 200 MB, or it holds more data than Quoin can handle once opened. |
| `file.notWorkbook` | This is not an Excel workbook. |
| `file.encrypted` | This workbook is encrypted. Remove the password in Excel first. |
| `file.xls` | Legacy .xls files are not supported. Save as .xlsx or .xlsm in Excel. |
| `file.xlsb` | Binary workbooks (.xlsb) are not supported. Save a copy as .xlsx or .xlsm in Excel. |
| `file.unsupportedExtension` | Skipped. Quoin opens .xlsx, .xlsm, .xltx and .xltm files. |
| `file.lockFile` | Skipped. This is the temporary file Excel keeps while a workbook is open. |
| `pool.cancelled` | Cancelled. No output was written for this file. |
| `output.zipTooLarge` | These outputs exceed what one zip can hold. Choose a folder or fewer files. |
| `recipe.newer` | This recipe is from a newer version of Quoin and was not opened. |
| `recipe.token` | Unknown token {token}. |
| `recipe.invalid` | This recipe could not be read. {detail} |
| `recipe.tooLarge` | This recipe file is larger than 256 KB and was not opened. |
| `recipe.unreadable` | This recipe file could not be read. |
| `recipe.binary` | This is not a text file, so it was not opened as a recipe. |
| `recipe.name` | Give the recipe a name before saving it. |
| `recipe.storeFull` | Quoin cannot keep more recipes in this browser. Delete one, or download it as a file. |
| `pq.none` | This workbook has no Power Query queries, and Quoin cannot create the first one. Nothing was changed. |
| `file.strict` | Strict Open XML workbooks are not supported. |
| `file.ods` | OpenDocument spreadsheets are not supported. |
| `xml.doctype` | This workbook contains XML features that Quoin does not open. Open it in Excel, save a copy and try that copy. |
| `pq.format` | The query data in this workbook is damaged or in a form Quoin cannot change. Nothing was changed. |
| `vba.unreadable` | Could not read the macros (the VBA project). |
| `vba.locked` | The macros in this workbook are locked in Excel, so Quoin cannot change them. Nothing was changed. |
| `vba.codepage` | This character is not in the character set (code page {cp}) the macros are stored in, so it cannot be saved. |
| `vba.nul` | Line {line}, column {col}: a null character cannot be saved in a macro. |
| `vba.surrogate` | Line {line}, column {col}: this is half of a symbol (such as an emoji), which cannot be saved. Remove it or use the whole symbol. |
| `vba.encoding` | Line {line}, column {col}: {char} is not in the character set (code page {cp}) the macros are stored in, so it cannot be saved. Replace or remove it. |
| `vba.lineLength` | Line {line} is {n} characters long. VBA allows {max} on a line. |
| `vba.attribute` | Line {line} starts with Attribute. Those lines are kept out of the editor; remove this one. |
| `vba.tooLarge` | This macro is larger than {max} bytes. |
| `vba.signature` | The VBA project was signed. Editing removes the signature. |
| `m.parse` | {message} |
| `m.timeout` | Stopped: the {s}-second time limit was reached. |
| `m.rows` | Stopped at {n} rows. |
| `m.depth` | Stopped: this needed more steps than Quoin allows. If the query calls itself, make sure it ends. If you searched with a pattern, make the pattern simpler. |
| `zip.eocd`, `zip.central`, `zip.local`, `zip.range`, `zip.size`, `zip.crc`, `zip.inflate`, `zip.name`, `zip.duplicate` | The file is damaged and could not be read. Open it in Excel, save a copy and try that copy. |
| `zip.method` | This file uses a compression method Quoin does not read. Open it in Excel and save a copy. |
| `zip.zip64` | This file uses ZIP64 storage, which Quoin does not read. Open it in Excel and save a copy. |
| `zip.encrypted` | This file is password protected. Remove the password in Excel first. |
| `zip.write` | The workbook could not be assembled. Nothing was downloaded; try again. |
| `limit.total`, `limit.entry`, `limit.cfb`, `limit.ratio`, `limit.entries` | This file is too large or too deeply compressed to open safely. Remove large parts in Excel and try again. |
| `cfb.loop`, `cfb.range`, `cfb.header`, `cfb.short`, `cfb.type`, `cfb.root`, `cfb.chain` | The macro project is damaged and could not be read. The rest of the workbook is not affected. |
| `cfb.write`, `vba.write` | The macro project could not be written. Nothing was downloaded. |
| `ovba.chunk`, `ovba.offset`, `ovba.signature` | The macro code is damaged and could not be read. The rest of the workbook is not affected. |
| `vba.dir` | The macro project index is damaged and could not be read. |
| `vba.unknown` | A macro in the project was not found. Reopen the file and try again. |
| `vba.compress` | The macro code could not be compressed. Nothing was downloaded. |
| `check.vba`, `check.query`, `check.part` | The saved file did not match the edits, so nothing was downloaded. Use Copy details and report them. |
| `xml.parse` | A part of the workbook is not valid XML and could not be read. Open the file in Excel, save a copy and try that copy. |
| `xml.edit` | A part of the workbook could not be edited safely. Nothing was changed. |
| `pq.unknown`, `pq.section`, `pq.package`, `pq.length` | This workbook's query data could not be read. The queries are not shown. |
| `opc.contentTypes` | The workbook index is damaged and could not be read. |
| `cells.sheet` | A sheet needed for the Excel comparison could not be read. |
| `cells.ref` | A cell reference in the workbook could not be read. |
| `write.verify` | The saved file did not read back the same as what was written, so it may be damaged. Save it again or download it instead. |
| `write.selfcheck` | The file could not be written safely. Nothing was downloaded. |
| `skip.notApplicable` | Nothing in this file matches the recipe. The file was left as it is. |
| `skip.noMatchingUnit` | No sheet or table in this file matches the scope. The file was left as it is. |
| `refused.exists` | This name is already used in the file. Nothing was changed. |
| `refused.name` | This name cannot be used. Nothing was changed. |
| `refused.duplicate` | The recipe targets the same query or module twice in this file. Nothing was changed. |
| `refused.moduleKind` | This module cannot be removed here. Only standard modules and class modules can be removed; the code of a sheet or of ThisWorkbook can be edited but not removed. Nothing was changed. |
| `refused.noMacros` | This file has no macro project, and Quoin cannot create one. Nothing was changed. |
| `refused.unsupported` | Renaming a module is not supported. Nothing was changed. |
| `refused.loaded` | This query's results are in the workbook (in a table or a connection), so it cannot be removed. Nothing was changed. |
| `refused.usedBy` | Other queries use this one, so it cannot be removed. Nothing was changed. |
| `refused.renameLoaded` | This query's results are in the workbook (in a table or a connection), so it cannot be renamed. Nothing was changed. |
| `refused.referenced` | Other queries refer to this name, so it cannot be renamed. Nothing was changed. |
| `refused.tooLarge` | This table has more rows or columns than a sheet holds. Nothing was written. |
| `refused.cellTooLong` | A cell holds more text than a sheet cell can. Nothing was written. |
| `refused.cellInvalid` | A cell or a column name holds text that a sheet cannot store. Nothing was written. |
| `refused.sheetUnit` | Excel can refresh a table or a query, not a whole sheet. Nothing was written. |
| `refused.noName` | The recipe does not name the query for Excel to refresh. Nothing was written. |
| `refused.noQuery` | This file has no query with that name, so Excel has nothing to refresh. Nothing was written. |
| `refused.noLoadTarget` | This query is not loaded to a table or the data model, so there is nothing for Excel to refresh. Nothing was written. |
| `refused.overlap` | Another result in this file would use the same place. Nothing was written for this one. |
| `refused.rangeTooSmall` | The result is larger than the output range. Nothing was written. |
| `refused.noSheet` | The sheet for this result is not in the file. Nothing was written. |
| `refused.empty` | The result has no columns, so there is nothing to write. Nothing was written. |
| `refused.outOfSheet` | The result would run past the edge of the sheet. Nothing was written. |
| `refused.overlapsTable` | The output range overlaps a table in the sheet. Nothing was written. |
| `refused.unsupportedSheet` | Quoin cannot write cells into this sheet safely. Nothing was written. |
| `refused.overlapsMerge` | The output range overlaps merged cells. Nothing was written. |
| `refused.overlapsFormula` | The output range overlaps cells that hold formulas. Nothing was written. |
| `skip.missingColumn` | A column or field this query reads is not in this sheet or table, so it was skipped. The other sheets and tables are not affected. |
| `unit.parse` | The query could not be parsed for this sheet or table. Nothing was written. |
| `unit.error` | The query failed for this sheet or table. Nothing was written. |
| `unit.notTable` | The query returned a value of type {detail}, not a table, so there is nothing to write for this sheet or table. |
| `unit.binding` | The query needs the source {detail}, which Quoin cannot open itself when it runs on many files. Nothing was written. |
| `unit.nameCollision` | The sheet {detail} has the same name as a table or query in the workbook, so Quoin cannot read it. Nothing was written. |
| `unit.missing` | The sheet or table {detail} is no longer in the file. Nothing was written for it. |
| `scope.headerOnSheets` | The option to use only sheets with a header row works on tables, not sheets. Turn it off or scope the recipe to tables. |
| `scope.needsInspect` | Quoin is still reading some files to find their data sheets. Wait, then preview again. |
| `scope.pattern` | The pattern {detail} is not a valid regular expression. Correct it in the scope. Nothing was changed. |
| `output.nameTaken` | This output has the same name as a table in the workbook, so later sheets and tables cannot read it. This one was written. |
| `output.range` | The output range must be a cell address such as A1, or a range such as A1:C20. Nothing was changed. |
| `output.rangeRequired` | Writing in place needs an output range such as A1. Nothing was changed. |
| `output.inPlaceScope` | Writing in place needs the scope to be sheets or tables, not the whole workbook. Nothing was changed. |
| `output.overlap` | Two results in this file would write to the sheet {detail}. Nothing was changed. |
| `output.nameRequired` | Letting Excel compute on open needs the name of the query to refresh as the output name. Nothing was changed. |
| `output.excelMode` | Letting Excel compute on open works on the workbook itself, so the output must be in place. Nothing was changed. |
| `align.sourceChanged` | The version that every file should match has changed. Preview again. |
| `align.unreadable` | The version that every file should match could not be read. Nothing was changed. |
| `align.noSource` | No file in this set holds the version that every file should match. Add the file that has it. |
| `verify.readBack` | The result did not read back the same as what was written, so it was not saved. |
| `pool.failed` | Quoin stopped working on this file before it finished, so nothing was written for it. Run it again. |
| `plan.invalid` | This recipe cannot be applied to this set. Nothing was changed. |
| `plan.stale` | The files or the recipe changed after the preview. Preview again before you run it. |
| `verify.planDrift` | Not saved. The output differs from its preview. Report this file. |
| `vba.confirmNeeded` | Running removes the signature from {count} signed macro projects. Confirm to continue. |
| `recipe.patternAdd` | A recipe cannot add a query or module by pattern. Name the one to add. |
| `output.failed` | The outputs could not be written. Nothing was downloaded. |
| `output.folderFailed` | Writing to the folder stopped. Files written before it stopped are kept; the rest were not written. |

</details>

### Limits

| What | Limit |
| --- | --- |
| One workbook | 200 MB |
| Parts inside one workbook | 20,000; 1 GiB unpacked in all; 512 MiB for one part; a part over 10 MiB unpacked that is more than 200 times its compressed size is refused |
| Rows a query may produce | 1,000,000 by default; a recipe sets its own in `more.limits.maxRows` |
| Time for one query | 30,000 ms by default; a recipe sets its own in `more.limits.timeoutMs` |
| Query nesting | 2,000 levels |
| One VBA module | 4 MiB; 1,023 characters in a line |
| Sorting a result | 200,000 rows |
| Print | A warning at 20,000 rows; refused at 200,000 |
| A recipe file | 256 KB |
| Saved recipes | 50, and 1,000,000 characters in all; a set name up to 80 characters |
| Rows and columns Quoin writes | 1,048,576 rows, 16,384 columns, 32,767 characters in a cell |
| A sheet name | 31 characters |
| A released file name | 120 characters |
| One output zip | 1 GiB compressed and 65,534 entries; past either, the run says the outputs exceed what one zip can hold and suggests a folder or fewer files |
| Workers | Up to four, one fewer than the cores; two when the device reports 4 GB of memory or less; a memory budget of 768 MiB, or 384 MiB on a small device |


## What it does not do

- It never runs VBA. VBA is shown and edited only.
- It makes no network requests after load. Database and web connectors stop with an error that names the function, and the 32 unsupported library entries do the same.
- It does not read the data model (`xl/model`).
- It opens `.xlsx`, `.xlsm`, `.xltx` and `.xltm`. It does not open `.xls`, `.xlsb`, OpenDocument, Strict Open XML and password-protected workbooks, and says so for each file with a message, in the Files list and in `report.csv`: a file skipped by its name (an extension Quoin does not open, an Excel lock file) is `skipped`, a file Quoin refuses to open (damaged, encrypted, too large, a workbook of another kind) is `refused`.
- A VBA project that is locked for viewing, uses an unsupported code page, or does not parse cleanly is shown read-only. Editing a signed project removes its signature, after you confirm.
- Real Excel has been tried, but not case by case. On 2026-11-24 a person opened the 13 files of the Excel pack in desktop Excel, and on 2026-12-05 the files of the Excel kit and of a second set on a Windows machine: no file showed a repair message, and the outputs looked right to them on 2026-12-05; on 2026-11-24 the person did not review the contents. They had little time and did not try everything by hand, no `RESULTS.csv` came back, and the checks in [`docs/observations.md`](docs/observations.md) are still not ticked one by one. Whether in-place output or Excel computing on open keeps macros, queries, pivot tables and charts working was not exercised by hand.
- Writing in place and Excel compute are built, but nobody has yet opened their output by hand in desktop Excel: case X03 of the Excel kit is still to be run. Treat both as opt-in until it has. Excel compute only reuses a load target that is already in the file.
- What was left out on purpose, so nobody tries it later, is listed in [`docs/decisions.md`](docs/decisions.md) under *Not built* (sections 14, 23 and 39): VBA execution, adding or renaming queries, a visual query designer, an M formatter, a cross-run cache, parallel workers for one query, breakpoints, saved layout, AI features, network sources and printing features a browser cannot offer.
- The browser suite runs on Chromium, Firefox and WebKit in continuous integration (`.github/workflows/browsers.yml`). Firefox and WebKit run there and nowhere else. WebKit means Playwright's own WebKit build on Linux, driven headless: nobody has opened Quoin by hand in any WebKit browser, and it has not been run in Safari on a Mac, an iPhone or an iPad, or in any browser on a phone or tablet. Safari support is therefore unverified, whatever the green WebKit run says about the engine. A few tests are skipped on an engine that cannot run them: the PDF test off Chromium, the touch test on Firefox, offline start on WebKit, the real Ctrl+C test on WebKit, the forced colours test off Chromium, the clear-pseudo-element and scrollbar tests off Chromium, and the catastrophic-pattern stop on WebKit. The visual, memory and performance specs run on Chromium only. [`docs/fable/lanes/NOTES-harness.md`](docs/fable/lanes/NOTES-harness.md) lists each skip and why.

## Privacy

Your file never leaves the tab. Quoin makes no network requests after the page and its assets load, sets a Content Security Policy that forbids them, and stores two small things in local storage: your theme choice (`quoin.theme`) and recipes you choose to save (`quoin.recipes`, the recipe text only). A third key, `quoin.recent`, is allowed for a list of recently opened set names (a short name and never a path), but nothing writes it yet. It never stores a workbook, a query from a workbook, or a file path. There are no cookies, no analytics, and no databases.

## Built with

- **No runtime dependencies.** Plain ES modules, no framework and no bundler. `npm run build` only refreshes `asset-manifest.json` for the service worker.
- **Written from scratch:** the ZIP reader and writer, an XML scanner that records byte spans so edits are text splices, the Open Packaging Conventions layer, a compound file (CFB) reader and writer, OVBA compression, the DataMashup reader and writer, and the M lexer, parser and evaluator. The reasons are in [`docs/decisions.md`](docs/decisions.md).
- **Browser features:** `CompressionStream` and `DecompressionStream`, module workers, `<dialog>`, and a service worker.
- **Fonts:** Atkinson Hyperlegible Next and Commit Mono, self-hosted, under the SIL Open Font License. The licence texts are in `public/fonts/`.
- **Development only:** Playwright 1.56.0 for browser tests, axe-core for accessibility checks, acorn for the lint checks.

## How it works

The file is opened as a ZIP in memory. Power Query lives in a `DataMashup` binary and VBA in a `vbaProject.bin` compound file. Both are parsed, shown, and rewritten in place. Untouched parts are copied as their original compressed bytes. After writing, Quoin reads its own output back and checks every edit and every untouched part before offering the download. If the check fails, nothing is downloaded.

Queries run in a worker. An interpreter that cannot wait for a file stops with a signal, the page asks you for the file, and the run starts again with the file in place. Time values hold 100 ns ticks as `BigInt`.

Limits against hostile files are in `src/core/limits.js`: archives with more than 20,000 entries, more than 1 GB inflated, an implausible compression ratio, or a file over 200 MB are refused, as is XML that declares a DOCTYPE or entities.

Known gaps, written as small tasks, are in [`docs/logic-backlog.md`](docs/logic-backlog.md).

The full specification is [`docs/QUOIN_SPEC.md`](docs/QUOIN_SPEC.md). Where the build differs from it, [`docs/decisions.md`](docs/decisions.md) says why.

## Run locally

```
npm install
npm run serve
```

Then open `http://localhost:5173`. The app needs an origin because it uses a module worker and a service worker, so opening `index.html` from `file://` does not work.

To deploy, see [`docs/deploying.md`](docs/deploying.md).

## Tests

```
npm test             lint, unit, and browser tests
npm run test:unit    node --test, no browser needed
npm run test:lint    no comments, no remote imports, tokens-only CSS, strings rules
npm run test:browser Playwright (Chromium)
npm run fixtures     regenerate the synthetic fixtures
node scripts/make-icons.mjs   regenerate the PNG icons from the SVG sources
```

Visual baselines are in `tests/__visual__` (Chromium on Linux). After a deliberate change to the look, run `npx playwright test tests/e2e/visual.spec.js --update-snapshots` and look at the new images before committing them.

To add a fixture, put the workbook under `tests/fixtures/` and describe where it came from in `tests/fixtures/workbooks/README.md`. Prefer workbooks saved by real Excel.

## Layout

```
index.html, sw.js, manifest.webmanifest, _headers
src/core        pure logic: zip, xml, opc, cfb, ovba, power query, m engine, exports, diff, print layout
src/ui          editor, grid, dialogs, strings
src/app         session, workspace, runner, main
src/workers     the M worker
styles          tokens, component styles and print.css
tests           unit, e2e, a11y, lint, fixtures
docs            the spec, decisions, observations, generated M coverage, deploying
examples        a sample workbook
```

## License

MIT. See `LICENSE`. Bundled third-party components keep their own licences.
