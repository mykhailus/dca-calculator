# dca-calculator

A dollar-cost averaging (DCA) calculator that runs on historical price CSV files.

## Development

```sh
npm install
npm test          # Vitest
npm run typecheck # tsc --noEmit
npm run lint      # ESLint
npm run dev       # Vite dev server
```

## Engine

`src/engine/dca.ts` exports `simulateDca(input)`, a pure function. Given a price
series, an amount per buy, a frequency (`daily`, `weekly`, `monthly`) and an
inclusive date range, it returns the buys, units held, total invested, final
value, return and average cost.

Rules:

- **Daily** buys on every trading day in the series within the range.
- **Weekly** buys every 7 calendar days from the start date.
- **Monthly** buys on the start date's day of month, clamped to the month's
  last day (Jan 31 → Feb 29 → Mar 31).
- A scheduled date with no price uses the **next trading day**. If that day is
  after the end date, the buy is skipped.
- Holdings are valued at the last price on or before the end date.
- `returnPct` is a fraction (0.25 = +25%). `returnPct` and `averageCost` are
  `null` when nothing was bought.
- Invalid input (non-positive amount or price, bad or duplicate dates, start
  after end) throws a `RangeError`.
