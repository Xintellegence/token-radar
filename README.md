# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Xintellegence/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Xintellegence/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A launch radar for protocols that record no token. It reads a sealed DefiLlama snapshot and ranks every
pre-token protocol by an implied value: its TVL, priced at the median market-cap-to-TVL multiple of the
live protocols in its own category (shrunk toward the universe median by peer count), then adjusted for
seven-day TVL growth and for how long the protocol has run without a token. Each row carries a farm plan
with what every step costs and how long it takes. The dashboard is static: a board, a detail view for each
protocol, a live-token view, and filters by search, category and chain.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

The program writes `out/board.json`, `out/data.js`, a copy of `dashboard/` and `screenshots/`, and
`out/dossier.json`. Open `out/dashboard/index.html` beside `out/data.js` to read the board.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
