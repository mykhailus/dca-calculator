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

## CSV import

`src/import/csv.ts` exports `parsePriceCsv(text, options?)` and
`readPriceCsvFile(file, options?)`, which turn a price CSV into the sorted
`PricePoint[]` that `simulateDca` takes. Parsing uses Papa Parse.

It detects, per file:

- **Delimiter**: comma, semicolon, tab or pipe.
- **Header row**: if the first row already holds a date, the file is read as
  headerless and columns are named `column 1`, `column 2`, ...
- **Date column**: `Date`, `Day`, `Timestamp`, `snapped_at`, anything containing
  "date" or "time" (plus `Datum`, `Fecha`, `Data`); else the first column full of dates.
- **Price column**: `Close` / `Close/Last` / `close_price_usd` first, then
  `Adj Close`, then `Price`; else the only other numeric column.
- **Date format**: `YYYY-MM-DD` (also `/` or `.`), `DD/MM/YYYY` or `MM/DD/YYYY`,
  month names (`Nov 1, 2026`, `01-Nov-2026`), and Unix seconds or milliseconds.
  Times are ignored and the calendar date is taken as written. Day/month order
  comes from a value over 12, else from whichever reading keeps rows sorted,
  else dot-separated dates are read day-first; otherwise it asks for `dateOrder`.
- **Decimal mark**: `1,234.56`, `1.234,56`, `1 234,56`, `1'234.56`, `$1,234`.
  A lone `1,234` is read as 1234 and noted.

Rows with an unreadable date, an empty, non-numeric or non-positive price, or a
date already seen are skipped and listed in `issues` with their file line
number. Guesses are listed in `notes`. The whole file is rejected with a
`PriceCsvError` only when nothing usable is left or a choice is ambiguous; the
message says which option (`dateColumn`, `priceColumn`, `dateOrder`,
`decimalMark`) settles it.

## Web page

`index.html` + `src/main.ts` is the calculator page: upload a price CSV, set the
amount per buy, frequency and date range, and it shows a summary (total
invested, portfolio value, return, average cost), a chart of portfolio value
against amount invested, and a table of every buy. It recalculates as you type
and runs entirely in the browser. The pure pieces behind it live in `src/ui/`
(`series.ts`, `form.ts`, `chart.ts`, `format.ts`) and are unit-tested.

## Deploy

`.github/workflows/deploy.yml` builds the site and publishes `dist/` to GitHub
Pages on every push to `main` (or by hand from the Actions tab). One-time setup:
**Settings → Pages → Build and deployment → Source: GitHub Actions**.
