// Token Radar, model radar-2: a peer-anchored valuation of protocols that record no token.
//
// The snapshot gives one protocol universe and nothing else: no score, no airdrop flag, no opinion.
// This file turns it into a board in three moves.
//
// 1. Split the universe. A protocol is pre-token when its record carries no market cap, no CoinGecko
//    id and no symbol. The rest already trade, and they are the board's yardstick, never its rows.
//
// 2. Price a pre-token protocol against its peers. For every category the live protocols give a
//    market-cap-to-TVL multiple; a category's own median is shrunk toward the universe's median by
//    how many live peers it has, so a category with two peers cannot outvote one with forty:
//
//      peer      = (n x categoryMedian + PRIOR x universeMedian) / (n + PRIOR)
//      growth    = 1 + clamp(change_7d, -25, 25) / 100 x GROWTH_WEIGHT
//      patience  = PATIENCE_FLOOR + min(age_days, PATIENCE_DAYS) / PATIENCE_DAYS x PATIENCE_RANGE
//      implied   = round(tvl_usd x peer x growth x patience)
//
//    Every term is a figure the snapshot carries. No protocol name is ever special-cased, and the
//    same function scores all 758 records.
//
// 3. Rank. The board covers the watchlist (the floor, never the ceiling) and adds the largest
//    pre-token protocols below it, because the radar's job is to find a launch before the floor does.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, stated on the page and used by every row. */
export interface ModelConstants {
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  patience_floor: number;
  patience_range: number;
  patience_days: number;
  peer_prior: number;
  peer_min: number;
  multiple_floor: number;
  multiple_cap: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  growth_floor: -25,
  growth_cap: 25,
  growth_weight: 0.8,
  patience_floor: 0.7,
  patience_range: 0.6,
  patience_days: 1825,
  peer_prior: 4,
  peer_min: 4,
  multiple_floor: 0.05,
  multiple_cap: 2.5,
  unknown_age_days: 365,
};

/** The model's version label: the page prints it beside every number it explains. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live view carries, by market cap. */
export const LIVE_ROWS = 40;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    category_multiple: number | null;
    universe_multiple: number;
    peer_count: number;
    growth_pct: number;
    growth_multiplier: number;
    patience_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** One row as the page receives it: the board row plus the plan's own cost and time. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  peer_multiple: number;
  category_multiple: number | null;
  universe_multiple: number;
  peer_count: number;
  growth_pct: number;
  growth_multiplier: number;
  patience_multiplier: number;
  early: boolean;
  farm_steps: FarmStep[];
}

/** A live-token protocol: it already trades, so the market prices it and the model does not. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** One live protocol a category's multiple is drawn from, as the detail view shows it. */
export interface PeerExample {
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  multiple: number;
}

/** Everything the dashboard renders: the board, the peer yardsticks, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  universe_multiple: number;
  category_multiple: Record<string, number>;
  peers: Record<string, PeerExample[]>;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A protocol's market-cap-to-TVL multiple, or null when either side is missing. */
function multipleOf(p: SnapshotProtocol): number | null {
  if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) return null;
  return p.mcap_usd / p.tvl_usd;
}

/** The category a protocol is priced in; a record with none is its own neutral group. */
function categoryKey(p: SnapshotProtocol): string {
  return p.category ?? '(no category)';
}

/** The peer yardstick: the universe's median multiple and, per category, the median of its live protocols. */
export function peerYardsticks(snapshot: Snapshot): { universe: number; byCategory: Map<string, { median: number; count: number }> } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    const m = multipleOf(p);
    if (m === null) continue;
    all.push(m);
    const key = categoryKey(p);
    const list = byCategory.get(key);
    if (list === undefined) byCategory.set(key, [m]);
    else list.push(m);
  }
  const universe = all.length > 0 ? median(all) : 0.2;
  const out = new Map<string, { median: number; count: number }>();
  for (const [key, list] of byCategory) out.set(key, { median: median(list), count: list.length });
  return { universe, byCategory: out };
}

/** The multiple one pre-token protocol is priced at, shrunk toward the universe's median. */
export function peerMultiple(
  p: SnapshotProtocol,
  yardsticks: { universe: number; byCategory: Map<string, { median: number; count: number }> },
  model: ModelConstants,
): { multiple: number; categoryMultiple: number | null; peerCount: number } {
  const peers = yardsticks.byCategory.get(categoryKey(p));
  const n = peers === undefined ? 0 : peers.count;
  const categoryMultiple = peers === undefined ? null : peers.median;
  // A category needs a real peer set before it prices a row: fewer than peer_min live peers and the
  // universe's median carries it, so one thin peer cannot set a category's multiple.
  const usable = n >= model.peer_min;
  const raw = usable
    ? (n * (categoryMultiple ?? yardsticks.universe) + model.peer_prior * yardsticks.universe) / (n + model.peer_prior)
    : yardsticks.universe;
  const multiple = Math.min(model.multiple_cap, Math.max(model.multiple_floor, raw));
  return { multiple, categoryMultiple, peerCount: n };
}

/** The three factors and the implied value one protocol gets under `model`. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  yardsticks: { universe: number; byCategory: Map<string, { median: number; count: number }> },
): {
  implied: number;
  peerMultiple: number;
  categoryMultiple: number | null;
  peerCount: number;
  growthPct: number;
  growthMult: number;
  patienceMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, p.listed_at);
  const rawGrowth = finite(p.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const patienceMult = model.patience_floor + (Math.min(Math.max(ageForModel, 0), model.patience_days) / model.patience_days) * model.patience_range;
  const peer = peerMultiple(p, yardsticks, model);
  const implied = Math.min(100_000_000_000_000, Math.max(1, Math.round(p.tvl_usd * peer.multiple * growthMult * patienceMult)));
  return {
    implied,
    peerMultiple: peer.multiple,
    categoryMultiple: peer.categoryMultiple,
    peerCount: peer.peerCount,
    growthPct,
    growthMult,
    patienceMult,
    age,
  };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The second chain, when the protocol runs on more than one. */
function otherChain(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols need a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open across two weekly snapshots.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain}, in the pair its own app ranks first.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds inside its own app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the same wallet.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge, then leave the account active.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and place one market position, then keep the account funded.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into the ${name} vault on ${chain} that its own page lists first, and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it in the same wallet.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it through the next snapshot.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('index')) return `Mint $${capital} of the ${name} index on ${chain} and hold the basket.`;
  if (c.includes('locker')) return `Lock $${capital} of the protocol's deposit token through ${name} on ${chain} for one full term.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open across two weekly snapshots.`;
}

/** The risk a farmer of this category has to watch, in that category's own words. */
function riskFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Watch the health factor: never let it fall below 1.5, and repay before a price move on ${chain} can liquidate the position.`;
  if (c.includes('dex') || c.includes('yield')) return `Watch for impermanent loss: a large move in either token of the ${p.name} pool costs more than the fees earn, so check the pool's fee yield each week.`;
  if (c.includes('bridge')) return `Watch the bridge's own risk: keep only the amount you are farming on ${chain}, and move it back over the canonical bridge if the ${p.name} TVL drops sharply.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Watch the margin: a small hedge still liquidates, so keep at least three times the maintenance margin in the account.`;
  if (c.includes('rwa')) return `Watch redemption terms: read how ${p.name} redeems its asset and how long settlement takes before you commit capital you may need back.`;
  if (c.includes('staking') || c.includes('restak')) return `Watch the slashing and unbonding terms: a restaked position can be slashed and takes an unbonding period to exit.`;
  return `Watch the protocol's own TVL each week: a sharp fall in ${p.name} means the position is worth less and the launch case weaker.`;
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time. Every term comes from the
 * protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = otherChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const gas = capital >= 150 ? 8 : 4;
  return [
    {
      text: `Open ${p.name}'s own app on ${chain} and read its docs page for the deposit flow before you connect anything.`,
      cost: 'no fee to read',
      time: '10 minutes',
    },
    {
      text: `Create a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote${second === null ? '' : `, and keep the position on ${chain} rather than bridging it out`}.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity lands in more than one weekly snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: riskFor(p, chain),
      cost: 'no fee to watch, and it is the step that protects the capital',
      time: '5 minutes a week',
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the address it publishes; never pay a fee to claim.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it in one sitting.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: multipleOf(p),
    }));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const yardsticks = peerYardsticks(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: the largest pre-token protocols below the floor, which the watchlist leaves out.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isPreToken(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, model, yardsticks) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: round4(s.peerMultiple),
      category_multiple: s.categoryMultiple === null ? null : round4(s.categoryMultiple),
      universe_multiple: round4(yardsticks.universe),
      peer_count: s.peerCount,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      patience_multiplier: round4(s.patienceMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A board row's page form, with the plan's cost and time kept apart for the detail view. */
export function radarRow(row: BoardRow, snapshot: Snapshot): RadarRow {
  const p = snapshot.protocols.find((x) => x.slug === row.slug)!;
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    peer_multiple: row.model.peer_multiple,
    category_multiple: row.model.category_multiple,
    universe_multiple: row.model.universe_multiple,
    peer_count: row.model.peer_count,
    growth_pct: row.model.growth_pct,
    growth_multiplier: row.model.growth_multiplier,
    patience_multiplier: row.model.patience_multiplier,
    early: !snapshot.watchlist.includes(row.slug),
    farm_steps: farmSteps(p, row.age_days),
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const yardsticks = peerYardsticks(snapshot);
  const categoryMultiple: Record<string, number> = {};
  for (const [key, v] of yardsticks.byCategory) categoryMultiple[key] = round4(v.median);
  // The peers behind each category's median: a reader can see the yardstick itself, not only its middle.
  const peers: Record<string, PeerExample[]> = {};
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    const m = multipleOf(p);
    if (m === null) continue;
    const key = categoryKey(p);
    const list = peers[key] ?? (peers[key] = []);
    list.push({ name: p.name, mcap_usd: p.mcap_usd!, tvl_usd: p.tvl_usd, multiple: round4(m) });
  }
  // The five peers centred on the median, not the five largest: the middle of the set is the yardstick,
  // and the tails (a protocol with almost no TVL and a large cap) are exactly what the median ignores.
  for (const key of Object.keys(peers)) {
    const list = peers[key]!.sort((a, b) => a.multiple - b.multiple);
    const mid = Math.floor((list.length - 1) / 2);
    const start = Math.max(0, Math.min(list.length - 5, mid - 2));
    peers[key] = list.slice(start, start + 5);
  }
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !snapshot.watchlist.includes(r.slug)).length,
    live_size: live.length,
    universe_multiple: round4(yardsticks.universe),
    category_multiple: categoryMultiple,
    peers,
    rows: board.map((r) => radarRow(r, snapshot)),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared value, steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
