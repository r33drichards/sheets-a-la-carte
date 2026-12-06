# Sheets à la Carte

An interactive version of the spreadsheet examples in [Build Systems à la Carte: Theory and Practice](https://doi.org/10.1017/S0956796820000088) by Andrey Mokhov, Neil Mitchell, and Simon Peyton Jones.

[Open the demo](https://r33drichards.github.io/sheets-a-la-carte/)

The editor opens blank and saves changes in this browser. Use **Examples** to load a paper example and **Build trace** to inspect the dependency graph and rebuild order.

- **Dynamic reference (§2.2):** change C1 from 1 to 2. B1 switches from reading A1 to reading A2.
- **Conditional order (§3.5):** change C1 to reverse the build order of B1 and B2 without creating a runtime cycle.
- **Early cutoff (§2.3 and §5.2):** change A1; B1 rebuilds to the same output, so C1 and D1 stay cached.

AG Grid Community edits inputs. GHC compiles the Haskell parser, scheduler, and verifying-trace rebuilder into a WASI reactor; the browser only translates input and renders results. A formula receives a monadic fetch callback. Its actual reads become a trace. On the next edit the scheduler reuses the result when the formula and each traced value match. Checking the trace in fetch order lets a changed IF guard or INDIRECT address invalidate the branch before visiting obsolete dependencies. This is an educational combination of a suspending scheduler and verifying traces, not a reimplementation of Excel's restarting scheduler and conservative dirty bits.

Supports sparse A1–XFD1048576 references, numbers, text, booleans, arithmetic, equality, string concatenation, IF, INDIRECT, and formula/cycle/reference errors. Edits stay in local storage; there is no backend. This is not a general-purpose Excel clone.

## Develop

Use Node 24+ and the [GHC Wasm toolchain](https://github.com/haskell-wasm/ghc-wasm-meta). The build uses only GHC boot libraries; it does not download Haskell packages. On a machine with Nix:

    nix shell github:haskell-wasm/ghc-wasm-meta/e2cd7357782a82d8a700088f527c83a3d67e9852#wasm32-wasi-ghc-9_14
    npm ci
    npm run build:wasm
    python3 -m pip wheel --no-deps --wheel-dir public/python hy==1.3.1 funcparserlib==1.0.1
    npm test
    npm run dev

Or install the toolchain using the upstream instructions, source its environment, and run the npm commands. Browser tests: `npx playwright install chromium` then `npm run test:browser`. The GitHub Actions workflow compiles and tests the real Wasm and deploys the built static site on main. In a fork, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.

## Hy and pandas

Click **ƒx** to open the Hy console. It evaluates real [Hy](https://github.com/hylang/hy) in a [Pyodide](https://pyodide.org/) worker. Hy and pandas load together on the first run; pandas is always available as `pd`, with no toggle. The sheet still uses the Haskell engine for ordinary formulas and recalculation.

```hy
(.write grid "A1" [["Item" "Count"] ["Tea" 2] ["Coffee" 5]])
(.put Sheet1 "C1" "=B2+B3")
(.values grid "A1:C3")

;; pandas is available by default:
(setv df (.frame grid "A1:B3" :headers True))
(.write-frame grid "E1" (.sort-values df "Count"))
```

`grid` is the active sheet, `Sheet1` and other tab names are variables, and `grids` maps names to those objects. Use `.get` for a computed value, `.raw` for a formula or raw string, `.put` for a single cell, and `.values` or `.write` for ranges. `.frame` returns a copy; use `.write-frame` to commit it. New formulas from a run recalculate after it finishes, not inside the Python session. Failed, stopped, or stale runs discard staged cell edits. Stop resets the in-memory Hy session; workbook edits persist independently.

The grid grows as you scroll. Type an address such as `AA2000` in the address box and press Enter to jump there directly. The address range is Excel-sized, not literally unlimited; only nonempty inputs are stored, references are sheet-local, and up to eight sheets are kept in the workbook. A script may read or write 10,000 cells per operation/run. Workbooks are saved locally. Only run scripts you trust: the worker isolates execution from UI responsiveness, not from browser network access. Code does not run automatically.

Delete a sheet with the **×** beside its tab. The editor asks first, keeps the other sheets, and opens a fresh blank sheet if you delete the last one. Sheet numbers are not reused.

### Hy in cells

Type `=hy (+ 2 3)` into a cell or the formula bar and commit it. The return value becomes the cell value and ordinary formulas can reference it. For example, with a numeric A1, `=hy (* 2 (.get grid "A1"))` reads A1, and `=hy (.sum (pd.Series [1 2 3]))` uses pandas. Cell scripts can read sheets but cannot write other cells; use the console for workbook edits. Re-apply a Hy formula to evaluate it again after its inputs change. The workbook saves its last result and never executes saved code on reload.
