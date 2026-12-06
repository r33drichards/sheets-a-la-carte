# Sheets à la Carte

An interactive version of the spreadsheet examples in [Build Systems à la Carte: Theory and Practice](https://doi.org/10.1017/S0956796820000088) by Andrey Mokhov, Neil Mitchell, and Simon Peyton Jones.

[Open the demo](https://r33drichards.github.io/sheets-a-la-carte/)

The editor opens blank and saves changes in this browser. Use **Examples** to load a paper example and **Build trace** to inspect the dependency graph and rebuild order.

- **Dynamic reference (§2.2):** change C1 from 1 to 2. B1 switches from reading A1 to reading A2.
- **Conditional order (§3.5):** change C1 to reverse the build order of B1 and B2 without creating a runtime cycle.
- **Early cutoff (§2.3 and §5.2):** change A1; B1 rebuilds to the same output, so C1 and D1 stay cached.

AG Grid Community edits inputs. GHC compiles the Haskell parser, scheduler, and verifying-trace rebuilder into a WASI reactor; the browser only translates input and renders results. A formula receives a monadic fetch callback. Its actual reads become a trace. On the next edit the scheduler reuses the result when the formula and each traced value match. Checking the trace in fetch order lets a changed IF guard or INDIRECT address invalidate the branch before visiting obsolete dependencies. This is an educational combination of a suspending scheduler and verifying traces, not a reimplementation of Excel's restarting scheduler and conservative dirty bits.

Supports numbers, text, booleans, A1–H12 references, arithmetic, equality, string concatenation, IF, INDIRECT, and formula/cycle/reference errors. Edits stay in local storage; there is no backend. This is not a general-purpose Excel clone.

## Develop

Use Node 24+ and the [GHC Wasm toolchain](https://github.com/haskell-wasm/ghc-wasm-meta). The build uses only GHC boot libraries; it does not download Haskell packages. On a machine with Nix:

    nix shell github:haskell-wasm/ghc-wasm-meta/e2cd7357782a82d8a700088f527c83a3d67e9852#wasm32-wasi-ghc-9_14
    npm ci
    npm run build:wasm
    npm test
    npm run dev

Or install the toolchain using the upstream instructions, source its environment, and run the npm commands. Browser tests: `npx playwright install chromium` then `npm run test:browser`. The GitHub Actions workflow compiles and tests the real Wasm and deploys the built static site on main. In a fork, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.
