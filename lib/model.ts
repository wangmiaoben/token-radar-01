// Launch Radar's model: one sealed DefiLlama snapshot in, one ranked board out.
//
// The question this board answers: if a protocol that records no token launched one today, what
// would the market most likely say it is worth, and what should a reader do to be farming it
// before that day? Every number below is derived from the snapshot's own ten fields. No protocol
// name is special-cased anywhere: the same functions score every row.
//
// The value model is a peer multiple, fitted inside the snapshot itself:
//
//   peers(category)  = the snapshot's live-token protocols in the category (mcap and TVL both
//                      recorded); each peer's multiple is mcap_usd / tvl_usd.
//   multiple(cat)    = the peers' median multiple when the category has 5 or more peers; the
//                      average of the category median and the global median with 3 or 4 peers;
//                      the global median (every live peer, whatever its category) otherwise.
//   growthMult       = 1 + clamp(change_7d, -50, 100) / 100 x 0.6   (unreported change: 0)
//   seasonMult       = 0.75 + 0.35 x min(age_days, 1460) / 1460     (unknown listing day: 365)
//   implied_value    = max(1, round(tvl_usd x multiple x growthMult x seasonMult))
//
// A flat multiple for every protocol (the obvious first model) says a lending market and a DEX
// with the same TVL are worth the same. The snapshot disagrees: its own live peers price Dexs at
// a median 0.34 of TVL and Liquid Staking at 0.04. Fitting the multiple per category, from the
// same file the board ranks, is the whole idea of this entry.
//
// The board's universe is the snapshot's 758 protocols, every one accounted for:
//   - live:     records a token (market cap, CoinGecko id or symbol present). Set aside, never
//               ranked; the dashboard shows the largest with the market's own values.
//   - ranked:   records no token and passes the product test below. These are the board's rows.
//   - held out: records no token but fails the product test, each with its reason (an exchange,
//               a wrapped, staked or bridged product of a token that trades, or a versioned
//               pool of another protocol). Counted on the dashboard, never ranked.
// The product test is the watchlist's own rule, applied to the whole universe rather than only
// above the $50M floor: the watchlist is the floor of the board, never its ceiling, and every
// watchlist slug is ranked whatever the test says (the house kept it; the gate requires it).
//
// Beside the value, each row carries a launch-readiness score from 1 to 99: how strongly the
// record suggests a launch is a live question for this protocol. It never moves the rank (rank
// is value alone); it tells the farmer where attention pays first. Its parts, all from the
// snapshot: the category's own token rate (of the category's protocols, the share that already
// record a token), the protocol's age with no token, its scale, and its 7-day momentum.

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

/** The model's constants, stated on the dashboard exactly as the code runs them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  season_floor: number;
  season_range: number;
  season_days: number;
  unknown_age_days: number;
  peer_min_full: number;
  peer_min_blend: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  season_floor: 0.75,
  season_range: 0.35,
  season_days: 1460,
  unknown_age_days: 365,
  peer_min_full: 5,
  peer_min_blend: 3,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'peer-multiple-2';

/** How many pre-token protocols beyond the watchlist the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** Why a pre-token protocol is held out of the ranking. */
export type HoldOutReason = 'exchange' | 'wrapped-or-staked product' | 'versioned pool';

/** One lane of the universe ledger: how many protocols, and why. */
export interface LedgerLane {
  lane: 'ranked' | 'live' | 'held out';
  reason: string;
  count: number;
}

/** A category's fitted peer multiple. */
export interface CategoryMultiple {
  category: string;
  peers: number;
  multiple: number;
  basis: 'category median' | 'category/global blend' | 'global median';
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
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    multiple_basis: 'category median' | 'category/global blend' | 'global median';
    growth_pct: number;
    growth_multiplier: number;
    season_multiplier: number;
  };
  readiness: number;
  readiness_parts: {
    category_token_rate: number;
    age_points: number;
    scale_points: number;
    momentum_points: number;
  };
  farm: FarmEconomics;
  farm_steps: string[];
}

/** What one protocol's farm plan costs, in cash, capital and attention. */
export interface FarmEconomics {
  capital_usd: number;
  cash_cost_usd: number;
  attention_hours: number;
  hold_days: number;
  verdict: 'Priority farm' | 'Worth farming' | 'Watchlist only';
}

/** The dashboard's view of one board row: the board row itself, nothing re-derived. */
export interface RadarRow extends BoardRow {}

/** A live-token protocol: it already trades, so the page shows the market's own value. */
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

/** Everything the dashboard renders: the board, the live set, the ledger and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  category_multiples: CategoryMultiple[];
  universe_total: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  ledger: LedgerLane[];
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

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const bySlugAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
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

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of another asset by construction. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);

/** Names that begin with an exchange's own name: the exchange's product, not a launch candidate. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * The product test, the watchlist's rule restated from the record alone (the snapshot carries no
 * parentProtocol field, so that one clause of the house rule cannot be re-run here; the dashboard
 * says so). Returns the reason a pre-token protocol is held out, or null when it may be ranked.
 */
export function holdOutReason(p: SnapshotProtocol): HoldOutReason | null {
  if (p.category === 'CEX' || EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return 'exchange';
  if ((p.category !== null && PRODUCT_CATEGORIES.has(p.category)) || /\b(wrapped|staked|staking)\b/i.test(p.name)) {
    return 'wrapped-or-staked product';
  }
  if (VERSIONED.test(p.name)) return 'versioned pool';
  return null;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Every live peer's multiple in one category, and the global list across categories. */
function peerMultiples(snapshot: Snapshot): { byCategory: Map<string, number[]>; global: number[] } {
  const byCategory = new Map<string, number[]>();
  const global: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const m = p.mcap_usd / p.tvl_usd;
    global.push(m);
    if (p.category !== null) {
      const list = byCategory.get(p.category) ?? [];
      list.push(m);
      byCategory.set(p.category, list);
    }
  }
  return { byCategory, global };
}

/** The fitted multiple for one category, with the basis the dashboard states. */
export function fitMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { global: number; categories: CategoryMultiple[]; lookup: Map<string, CategoryMultiple> } {
  const { byCategory, global } = peerMultiples(snapshot);
  const globalMedian = median(global);
  const categories: CategoryMultiple[] = [];
  const lookup = new Map<string, CategoryMultiple>();
  const names = new Set<string>();
  for (const p of snapshot.protocols) if (p.category !== null) names.add(p.category);
  for (const category of [...names].sort(bySlugAsc)) {
    const peers = byCategory.get(category) ?? [];
    let entry: CategoryMultiple;
    if (peers.length >= model.peer_min_full) {
      entry = { category, peers: peers.length, multiple: round4(median(peers)), basis: 'category median' };
    } else if (peers.length >= model.peer_min_blend) {
      entry = { category, peers: peers.length, multiple: round4((median(peers) + globalMedian) / 2), basis: 'category/global blend' };
    } else {
      entry = { category, peers: peers.length, multiple: round4(globalMedian), basis: 'global median' };
    }
    categories.push(entry);
    lookup.set(category, entry);
  }
  return { global: round4(globalMedian), categories, lookup };
}

/** Of a category's protocols, the share that already record a token (0 when the category is unnamed). */
function categoryTokenRate(snapshot: Snapshot, category: string | null): number {
  if (category === null) return 0;
  let total = 0;
  let live = 0;
  for (const p of snapshot.protocols) {
    if (p.category !== category) continue;
    total++;
    if (!isPreToken(p)) live++;
  }
  return total === 0 ? 0 : live / total;
}

/** The three multipliers, the implied value and the readiness one protocol gets under `model`. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  fit: { global: number; lookup: Map<string, CategoryMultiple> },
  tokenRate: number,
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; peers: number; basis: CategoryMultiple['basis']; growthPct: number; growthMult: number; seasonMult: number; age: number | null; readiness: number; readinessParts: BoardRow['readiness_parts'] } {
  const age = ageDays(asOf, p.listed_at);
  const cat = p.category !== null ? fit.lookup.get(p.category) : undefined;
  const multiple = cat !== undefined ? cat.multiple : fit.global;
  const peers = cat !== undefined ? cat.peers : 0;
  const basis: CategoryMultiple['basis'] = cat !== undefined ? cat.basis : 'global median';
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const seasonMult = model.season_floor + (Math.min(Math.max(age ?? model.unknown_age_days, 0), model.season_days) / model.season_days) * model.season_range;
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * seasonMult));

  const scale = Math.min(1, Math.max(0, (Math.log10(Math.max(p.tvl_usd, 1)) - Math.log10(5_000_000)) / (Math.log10(2_000_000_000) - Math.log10(5_000_000))));
  const momentum = 5 + Math.max(-20, Math.min(20, finite(p.change_7d, 0))) / 4;
  const agePoints = 20 * (Math.min(age ?? model.unknown_age_days, 1095) / 1095);
  const readiness = Math.max(1, Math.min(99, Math.round(55 * tokenRate + agePoints + 15 * scale + momentum)));
  const readinessParts = {
    category_token_rate: round4(55 * tokenRate),
    age_points: round4(agePoints),
    scale_points: round4(15 * scale),
    momentum_points: round4(momentum),
  };
  return { implied, multiple, peers, basis, growthPct, growthMult, seasonMult, age, readiness, readinessParts };
}

/** The protocols the board ranks, strongest first, with ranks 1..n, plus the universe ledger. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; ledger: LedgerLane[]; fit: { global: number; categories: CategoryMultiple[]; lookup: Map<string, CategoryMultiple> } } {
  const fit = fitMultiples(snapshot, model);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlist = new Set(snapshot.watchlist);

  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other pre-token protocol that passes the product test, by TVL. Most
  // sit below the floor; a few sit above it, left off the house list by the parent-protocol
  // record this snapshot does not carry. The rules call the list a floor, never a ceiling, and
  // a subject the list leaves out no worse a subject, so they are ranked on the record available.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isPreToken(p) && holdOutReason(p) === null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const rates = new Map<string, number>();
  const scored = [...chosen.values()].map((p) => {
    if (!rates.has(p.category ?? '')) rates.set(p.category ?? '', categoryTokenRate(snapshot, p.category));
    const s = scoreProtocol(p, snapshot.as_of, fit, rates.get(p.category ?? '')!, model);
    return { p, ...s };
  });
  scored.sort((a, b) => b.implied - a.implied || bySlugAsc(a.p.slug, b.p.slug));

  const board = scored.map((s, i) => {
    const farm = farmPlan(s.p, s.age, s.readiness);
    return {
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
      token_status: 'pre-token' as const,
      watchlist: watchlist.has(s.p.slug),
      age_days: s.age,
      implied_value_usd: s.implied,
      model: {
        peer_multiple: s.multiple,
        peer_count: s.peers,
        multiple_basis: s.basis,
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.growthMult),
        season_multiplier: round4(s.seasonMult),
      },
      readiness: s.readiness,
      readiness_parts: s.readinessParts,
      farm: farm.economics,
      farm_steps: farm.steps,
    };
  });

  // The ledger: every protocol in exactly one lane, so the counts sum to the universe.
  let live = 0;
  const held = new Map<HoldOutReason, number>();
  for (const p of snapshot.protocols) {
    if (chosen.has(p.slug)) continue;
    if (!isPreToken(p)) {
      live++;
      continue;
    }
    const reason = holdOutReason(p);
    if (reason !== null) held.set(reason, (held.get(reason) ?? 0) + 1);
  }
  const unrankedPre = snapshot.protocols.filter((p) => !chosen.has(p.slug) && isPreToken(p) && holdOutReason(p) === null).length;
  const ledger: LedgerLane[] = [
    { lane: 'ranked', reason: 'records no token and passes the product test; ranked by implied value', count: board.length },
    { lane: 'live', reason: 'already records a token; set aside and shown at the market\u2019s own value', count: live },
    ...[...held.entries()].sort((a, b) => bySlugAsc(a[0], b[0])).map(([reason, count]): LedgerLane => ({ lane: 'held out', reason, count })),
  ];
  if (unrankedPre > 0) {
    ledger.push({ lane: 'held out', reason: 'pre-token and rankable, past the board\u2019s row cap', count: unrankedPre });
  }
  return { board, ledger, fit };
}

/** Capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator')) return `Deposit $${capital} of USDC into a ${n} vault on ${chain}; vault shares are the position most points and reward programs count.`;
  if (c.includes('lend') || c.includes('collateral')) return `Supply $${capital} of USDC to ${n} on ${chain} and leave the supply open; add a small borrow only if the app tracks borrowers too.`;
  if (c.includes('cdp')) return `Deposit $${capital} of collateral in ${n} on ${chain} and mint a small amount of its debt asset against it.`;
  if (c.includes('dex')) return `Provide $${capital} split evenly across both sides of ${n}'s main stable pool on ${chain} and keep the LP position open.`;
  if (c.includes('yield') && c.includes('aggregator')) return `Deposit $${capital} of USDC into ${n}'s highest-TVL vault on ${chain} and keep the vault shares.`;
  if (c.includes('yield')) return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`;
  if (c.includes('derivative') || c.includes('perpetual')) return `Deposit $${capital} of USDC as margin on ${n} and hold one small hedged position (long and short of equal size) so volume counts without directional risk.`;
  if (c.includes('basis')) return `Open the $${capital} basis position ${n} offers on ${chain} (spot long, perp short of the same size) and keep both legs open.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${n}'s yield asset on ${chain} and hold it in the farming wallet.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${n} and use it in the chain's own apps: one swap and one deposit in its largest lending market.`;
  if (c.includes('staking pool') || c === 'restaking' || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${n} and keep the receipt token in the wallet.`;
  if (c.includes('prediction')) return `Fund $${capital} and hold one position in ${n}'s most liquid market until it settles.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${n} on ${chain} and keep the policy for its full term.`;
  if (c.includes('leveraged farm') || c.includes('farm')) return `Open $${capital} of liquidity in ${n}'s main farm on ${chain} at the lowest leverage it offers and keep it open.`;
  if (c.includes('liquidity manager')) return `Deposit $${capital} of USDC into ${n}'s managed vault on ${chain} and keep the shares.`;
  if (c.includes('index')) return `Mint $${capital} of ${n}'s largest index on ${chain} and hold it.`;
  if (c.includes('option')) return `Deposit $${capital} into ${n}'s main options vault on ${chain} and keep the shares through one full epoch.`;
  if (c.includes('payment') || c.includes('card')) return `Fund ${n} with $${capital} and route one real payment or card transaction through it each week.`;
  if (c.includes('stablecoin')) return `Mint or deposit $${capital} of the stable asset through ${n} on ${chain} and hold it.`;
  if (c.includes('btc')) return `Deposit $${capital} of BTC (or its wrapped form on ${chain}) into ${n} and keep the position open.`;
  if (c.includes('privacy')) return `Deposit $${capital} of USDC into ${n} on ${chain} and make one private transfer to your own second wallet.`;
  if (c.includes('otc')) return `Complete one $${capital} trade through ${n}'s marketplace on ${chain} and keep the settlement record.`;
  if (c.includes('governance')) return `Hold $${capital} of the asset ${n} tracks on ${chain} and vote in its next governance round.`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`;
}

/** The weekly qualifying action, matched to the category so the position keeps counting. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Check the position's health factor once a week and top up collateral if it drifts; one small deposit a month keeps the account active.`;
  if (c.includes('dex') || c.includes('liquidity') || c.includes('farm')) return `Rebalance the liquidity once a week if the pool drifts out of range, and claim and re-deposit any fees it earns.`;
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('basis')) return `Roll or re-hedge the position once a week so the two legs stay the same size, and log the funding paid or earned.`;
  if (c.includes('chain')) return `Make one transaction a week on the chain itself (a swap, a transfer or a contract call) so the wallet reads as a real user, not a bridge tourist.`;
  return `Make one qualifying action each week in the app (a deposit, a swap, a claim or a vote) so the wallet never reads as dormant.`;
}

/**
 * A protocol's farm plan and its economics. The steps are derived from the protocol's own record
 * (category, chains, TVL, age) and every step states what it costs and how long it takes; the
 * economics sum the same figures, so the page's totals are the plan's totals, not new numbers.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null, readiness: number): { steps: string[]; economics: FarmEconomics } {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const gasOpen = capital >= 150 ? 8 : 4;
  const gasWeek = 2;
  const bridgeGas = p.chains.length > 1 ? 6 : 0;
  const cash = gasOpen + gasWeek * weeks + bridgeGas + 3;
  const attention = Math.round(((20 + 10 * weeks + (p.chains.length > 1 ? 15 : 0)) / 60) * 10) / 10;
  const verdict: FarmEconomics['verdict'] = readiness >= 60 && cash <= 80 ? 'Priority farm' : readiness >= 40 ? 'Worth farming' : 'Watchlist only';

  const steps: string[] = [
    `Set up a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline. Cost: under $3 of gas for the first transaction. Time: 5 minutes.`,
    `Fund the wallet with $${capital + cash} of USDC on ${chain}: the position's capital plus its whole gas budget, so the farm never stalls mid-plan. Cost: $${cash} of gas across the plan. Time: 10 minutes.`,
    `${actionFor(p, capital, chain)} Cost: $${capital} of capital and about $${gasOpen} of gas. Time: 15 minutes to set up.`,
  ];
  if (p.chains.length > 1) {
    steps.push(
      `Repeat a smaller $${Math.max(25, Math.floor(capital / 2))} position on ${p.chains[1]}: ${p.name} counts ${p.chains.length} chains, and multi-chain wallets are the ones snapshot-based programs usually weight most. Cost: about $6 of bridge and gas fees. Time: 15 minutes.`,
    );
  }
  steps.push(
    `${weeklyFor(p)} Cost: about $2 of gas a week. Time: 10 minutes a week, ${weeks} weeks in all.`,
    `Hold the position for at least ${hold} days so the activity appears in more than one weekly snapshot of the protocol. Cost: the $${capital} stays in the position. Time: ${hold} days.`,
    `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; never pay a third party to claim for you. Cost: no fee to check. Time: 10 minutes.`,
    `Log the wallet, the dates and every transaction hash, then unwind: withdraw, bridge back to ${chain} and sweep the wallet clean. Cost: about $3 of gas. Time: 15 minutes.`,
  );
  return { steps: steps.map(trimStep), economics: { capital_usd: capital, cash_cost_usd: cash, attention_hours: attention, hold_days: hold, verdict } };
}

/** A step trimmed to the gate's 20..600 characters. */
function trimStep(s: string): string {
  if (s.length > 600) return `${s.slice(0, 596)}...`;
  if (s.length < 20) return `${s} Hold the position and log it.`;
  return s;
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const { board, ledger, fit } = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: fit.global,
    category_multiples: fit.categories,
    universe_total: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    live_size: live.length,
    ledger,
    rows: board,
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, farm steps, values. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows: the gate wants at least 100`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears on the board twice';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters once trimmed`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
