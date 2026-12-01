# CSV import fixtures

- `btc-usd.csv` is a copy of the project's real price file (`/mnt/project-files/btc-usd.csv`).
  Its last row has an empty close price as exported, which the importer must skip.
- Every other file is a small hand-written sample that imitates a common export layout
  (Yahoo-style, Nasdaq-style `Close/Last`, CoinGecko millisecond timestamps, a German
  semicolon file, and so on). Their numbers are illustrative only and are never used
  as price data by the app.
