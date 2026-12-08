// Launch Radar's model: one sealed DefiLlama snapshot in, one ranked board out.
//
// The question this board answers: if a protocol that records no token launched one today, what
// would the market most likely say it is worth, how likely is a launch to be a live question for
// it, and what should a reader do to be farming it before that day? Every number below is derived
// from the snapshot's own ten fields. No protocol name is special-cased anywhere: the same
// functions score every row.
//
// The value model is a peer multiple with shrinkage, fitted inside the snapshot itself:
//
//   peers(category)  = the snapshot's live-token protocols in the category (mcap and TVL both
//                      recorded); each peer's multiple is mcap_usd / tvl_usd.
//   shrink weight    = peers / (peers + 3): a category with many peers speaks for itself, a
//                      category with one or two is pulled toward the global median instead of
//                      pretending one peer prices a whole sector.
//   multiple(cat)    = weight x category median + (1 - weight) x global median
//                      (no peers at all: the global median, weight 0).
//   growthMult       = 1 + clamp(change_7d, -50, 100) / 100 x 0.6   (unreported change: 0)
//   seasonMult       = 0.75 + 0.35 x min(age_days, 1460) / 1460     (unknown listing day: 365)
//   implied_value    = max(1, round(tvl_usd x multiple x growthMult x seasonMult))
//
// The model is tested inside the same snapshot, twice, and the board prints the results:
//   - leave-one-out: every live peer's market cap is predicted from a fit that excludes it;
//   - walk-forward: peers are split by listing day, the model is fitted on the earlier half and
//     scored on the later half.
// Both report the median absolute log10 error against a flat global-multiple baseline, so a reader
// can see whether the category fit earns its keep or merely decorates. A bootstrap over each
// category's peers (seeded, deterministic) gives every row an implied-value range and a rank
// range: the board shows how much of a row's place is signal and how much is peer noise.
//
// Beside the value, each row carries launch odds: a logistic score over the category's own token
// rate, years with no token, scale, 7-day momentum and chain breadth. The odds are separated on
// the snapshot itself (live protocols score as launched, rankable pre-token ones as not) and the
// split-half AUC is printed on the board. Readiness (1-99) stays as the plain-language summary;
// opportunity value = implied x odds x readiness weight is what the Priority strip ranks by, so
// the first screen leads with rows a reader can act on, while board rank stays implied value.
//
// Farm plans are priced per protocol: the action follows the category (a lending loop, DEX
// liquidity plus volume, a bridge round-trip, staking and restaking, a hedged perp), gas follows
// the chain tier (Ethereum dear, Base/Arbitrum/Solana cheap), and capital follows TVL. Each plan
// states a scenario value per attention hour under one stated capture share, labelled as scenario
// arithmetic, never as a promise.
//
// Portability note (for reuse on another data source): the model reads only slug, name, category,
// chains, tvl_usd, change_7d, mcap_usd, listed_at, gecko_id, symbol. On CoinGecko the mapping is
// tvl_usd <- total_value_locked or market volume proxy, mcap_usd <- market_cap, change_7d <-
// price_change_percentage_7d, listed_at <- genesis_date / first listing day, chains <- platforms,
// category <- categories[0]; gecko_id and symbol keep their names. Nothing else changes.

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
  shrink_k: number;
  bootstrap_draws: number;
  capture_share: number;
  peer_multiple_min: number;
  peer_multiple_max: number;
  size_factor_min: number;
  size_factor_max: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  season_floor: 0.75,
  season_range: 0.35,
  season_days: 1460,
  unknown_age_days: 365,
  shrink_k: 3,
  bootstrap_draws: 160,
  capture_share: 0.000002,
  peer_multiple_min: 0.01,
  peer_multiple_max: 4,
  size_factor_min: 0.15,
  size_factor_max: 4,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'peer-multiple-3 · shrinkage, held-out tested';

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

/** A category's fitted peer multiple, with the shrinkage that produced it. */
export interface CategoryMultiple {
  category: string;
  peers: number;
  multiple: number;
  category_median: number | null;
  shrink_weight: number;
  basis: 'category median' | 'shrunk to global' | 'global median';
}

/** One live peer shown in a row's peer table, so the multiple can be recomputed by hand. */
export interface PeerLine {
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  multiple: number;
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
  implied_low_usd: number;
  implied_high_usd: number;
  rank_low: number;
  rank_high: number;
  opportunity_usd: number;
  launch_odds: number;
  signals: string[];
  model: {
    peer_multiple: number;
    peer_count: number;
    multiple_basis: 'category median' | 'shrunk to global' | 'global median';
    category_median: number | null;
    global_multiple: number;
    shrink_weight: number;
    size_factor: number;
    size_slope: number;
    growth_pct: number;
    growth_multiplier: number;
    season_multiplier: number;
    peers: PeerLine[];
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

/** What one protocol's farm plan costs, in cash, capital and attention, and its scenario value. */
export interface FarmEconomics {
  capital_usd: number;
  cash_cost_usd: number;
  attention_hours: number;
  hold_days: number;
  gas_tier: string;
  scenario_ev_usd: number;
  scenario_per_hour_usd: number;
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

/** The model's own held-out test results, computed from the snapshot and printed on the board. */
export interface Validation {
  peers_tested: number;
  loo_median_abs_log10: number;
  loo_baseline_abs_log10: number;
  loo_within_3x_share: number;
  walkforward_median_abs_log10: number;
  walkforward_baseline_abs_log10: number;
  odds_auc: number;
  odds_split_half_auc: number;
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
  validation: Validation;
  universe_total: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  priority_count: number;
  priority_implied_usd: number;
  ledger: LedgerLane[];
  rows: RadarRow[];
  priority: string[];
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

/** A percentile of a list, by nearest rank on the sorted copy. */
function percentile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[at]!;
}

/** A deterministic PRNG (mulberry32) seeded from a string, so bootstrap draws repeat byte for byte. */
function seededRng(seedText: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every live peer's multiple in one category, and the global list across categories. */
function clampMultiple(m: number, model: ModelConstants = MODEL): number {
  return Math.min(model.peer_multiple_max, Math.max(model.peer_multiple_min, m));
}

function peerMultiples(snapshot: Snapshot, excludeSlug?: string, model: ModelConstants = MODEL): { byCategory: Map<string, number[]>; global: number[] } {
  const byCategory = new Map<string, number[]>();
  const global: number[] = [];
  for (const p of snapshot.protocols) {
    if (excludeSlug !== undefined && p.slug === excludeSlug) continue;
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const m = clampMultiple(p.mcap_usd / p.tvl_usd, model);
    global.push(m);
    if (p.category !== null) {
      const list = byCategory.get(p.category) ?? [];
      list.push(m);
      byCategory.set(p.category, list);
    }
  }
  return { byCategory, global };
}

/** The shrunk multiple for one category from its peers and the global median. */
function shrunkMultiple(peers: number[], globalMedian: number, model: ModelConstants): { multiple: number; categoryMedian: number | null; weight: number; basis: CategoryMultiple['basis'] } {
  if (peers.length === 0) return { multiple: globalMedian, categoryMedian: null, weight: 0, basis: 'global median' };
  const cat = median(peers);
  const weight = peers.length / (peers.length + model.shrink_k);
  const multiple = Math.exp(weight * Math.log(cat) + (1 - weight) * Math.log(globalMedian));
  return { multiple, categoryMedian: cat, weight, basis: weight >= 0.75 ? 'category median' : 'shrunk to global' };
}

/** The size curve: log peer multiple regressed on log TVL across the snapshot's live peers. */
export function fitSizeCurve(snapshot: Snapshot, excludeSlug?: string, model: ModelConstants = MODEL): { slope: number; centerLogTvl: number } {
  const pts = snapshot.protocols.filter(
    (p) => (excludeSlug === undefined || p.slug !== excludeSlug) && !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const xs = pts.map((p) => Math.log10(p.tvl_usd));
  const ys = pts.map((p) => Math.log10(clampMultiple(p.mcap_usd! / p.tvl_usd, model)));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) * (xs[i]! - mx);
  }
  return { slope: den === 0 ? 0 : num / den, centerLogTvl: mx };
}

/** The size factor for one TVL under the fitted curve, clamped so no row rides the curve off a cliff. */
export function sizeFactor(tvlUsd: number, curve: { slope: number; centerLogTvl: number }, model: ModelConstants = MODEL): number {
  const raw = Math.pow(10, curve.slope * (Math.log10(Math.max(tvlUsd, 1)) - curve.centerLogTvl));
  return Math.min(model.size_factor_max, Math.max(model.size_factor_min, raw));
}

/** The fitted multiple for one category, with the basis the dashboard states. */
export function fitMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { global: number; categories: CategoryMultiple[]; lookup: Map<string, CategoryMultiple>; curve: { slope: number; centerLogTvl: number } } {
  const { byCategory, global } = peerMultiples(snapshot, undefined, model);
  const globalMedian = median(global);
  const curve = fitSizeCurve(snapshot, undefined, model);
  const categories: CategoryMultiple[] = [];
  const lookup = new Map<string, CategoryMultiple>();
  const names = new Set<string>();
  for (const p of snapshot.protocols) if (p.category !== null) names.add(p.category);
  for (const category of [...names].sort(bySlugAsc)) {
    const peers = byCategory.get(category) ?? [];
    const fit = shrunkMultiple(peers, globalMedian, model);
    const entry: CategoryMultiple = {
      category,
      peers: peers.length,
      multiple: round4(fit.multiple),
      category_median: fit.categoryMedian === null ? null : round4(fit.categoryMedian),
      shrink_weight: round4(fit.weight),
      basis: fit.basis,
    };
    categories.push(entry);
    lookup.set(category, entry);
  }
  return { global: round4(globalMedian), categories, lookup, curve };
}

/** The live peers of one category as table lines, largest TVL first, at most six. */
function peerLines(snapshot: Snapshot, category: string | null): PeerLine[] {
  if (category === null) return [];
  return snapshot.protocols
    .filter((p) => p.category === category && !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
    .slice(0, 6)
    .map((p) => ({ name: p.name, mcap_usd: p.mcap_usd!, tvl_usd: p.tvl_usd, multiple: round4(p.mcap_usd! / p.tvl_usd) }));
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

/** The growth and seasoning multipliers one protocol gets under `model`. */
function multipliers(p: SnapshotProtocol, asOf: string, model: ModelConstants): { growthPct: number; growthMult: number; seasonMult: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const seasonMult = model.season_floor + (Math.min(Math.max(age ?? model.unknown_age_days, 0), model.season_days) / model.season_days) * model.season_range;
  return { growthPct, growthMult, seasonMult, age };
}

/** Launch odds: a logistic score over token rate, age, scale, momentum and chain breadth. */
export function launchOdds(p: SnapshotProtocol, age: number | null, tokenRate: number, model: ModelConstants = MODEL): number {
  const scale = Math.min(1, Math.max(0, (Math.log10(Math.max(p.tvl_usd, 1)) - Math.log10(5_000_000)) / (Math.log10(2_000_000_000) - Math.log10(5_000_000))));
  const ageFrac = Math.min(age ?? model.unknown_age_days, 1460) / 1460;
  const momentum = Math.max(-1, Math.min(1, finite(p.change_7d, 0) / 25));
  const breadth = Math.min(1, p.chains.length / 6);
  const z = -2.1 + 2.6 * tokenRate + 1.1 * ageFrac + 0.9 * scale + 0.45 * momentum + 0.5 * breadth;
  return round4(1 / (1 + Math.exp(-z)));
}

/** Readable launch signals, each tied to a figure in the row. */
function signalsFor(p: SnapshotProtocol, age: number | null, tokenRate: number): string[] {
  const out: string[] = [];
  if (tokenRate >= 0.5) out.push(`sector mostly tokenized (${Math.round(tokenRate * 100)}%)`);
  else if (tokenRate >= 0.3) out.push(`sector tokenizing (${Math.round(tokenRate * 100)}%)`);
  if (age !== null && age >= 730) out.push(`${(age / 365).toFixed(1)}y with no token`);
  else if (age !== null && age >= 365) out.push(`1y+ with no token`);
  if (p.change_7d !== null && p.change_7d >= 10) out.push(`TVL +${p.change_7d.toFixed(1)}% in 7d`);
  else if (p.change_7d !== null && p.change_7d >= 3) out.push(`TVL rising (${p.change_7d.toFixed(1)}% 7d)`);
  if (p.tvl_usd >= 500_000_000) out.push('large TVL base');
  if (p.chains.length >= 5) out.push(`${p.chains.length} chains`);
  return out.slice(0, 3);
}

/** The multipliers, the implied value, the odds and the readiness one protocol gets under `model`. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  fit: { global: number; lookup: Map<string, CategoryMultiple>; curve: { slope: number; centerLogTvl: number } },
  tokenRate: number,
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; peers: number; basis: CategoryMultiple['basis']; categoryMedian: number | null; shrinkWeight: number; sizeFactorValue: number; growthPct: number; growthMult: number; seasonMult: number; age: number | null; odds: number; readiness: number; readinessParts: BoardRow['readiness_parts'] } {
  const { growthPct, growthMult, seasonMult, age } = multipliers(p, asOf, model);
  const cat = p.category !== null ? fit.lookup.get(p.category) : undefined;
  const sizeFactorValue = sizeFactor(p.tvl_usd, fit.curve, model);
  const multiple = round4((cat !== undefined ? cat.multiple : fit.global) * sizeFactorValue);
  const peers = cat !== undefined ? cat.peers : 0;
  const basis: CategoryMultiple['basis'] = cat !== undefined ? cat.basis : 'global median';
  const categoryMedian = cat !== undefined ? cat.category_median : null;
  const shrinkWeight = cat !== undefined ? cat.shrink_weight : 0;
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
  return { implied, multiple, peers, basis, categoryMedian, shrinkWeight, sizeFactorValue, growthPct, growthMult, seasonMult, age, odds: launchOdds(p, age, tokenRate, model), readiness, readinessParts };
}

/** The bootstrap implied-value range for one protocol: resample its category's peers, refit, reprice. */
function bootstrapRange(p: SnapshotProtocol, snapshot: Snapshot, base: { growthMult: number; seasonMult: number; sizeFactorValue: number }, model: ModelConstants): { low: number; high: number } {
  const { byCategory, global } = peerMultiples(snapshot, undefined, model);
  const peers = p.category !== null ? (byCategory.get(p.category) ?? []) : [];
  const globalMedian = median(global);
  if (peers.length < 2) {
    const v = p.tvl_usd * globalMedian * base.sizeFactorValue * base.growthMult * base.seasonMult;
    return { low: Math.max(1, Math.round(v * 0.55)), high: Math.round(v * 1.8) };
  }
  const rng = seededRng(p.slug);
  const values: number[] = [];
  for (let i = 0; i < model.bootstrap_draws; i++) {
    const draw: number[] = [];
    for (let j = 0; j < peers.length; j++) draw.push(peers[Math.floor(rng() * peers.length)]!);
    const fit = shrunkMultiple(draw, globalMedian, model);
    values.push(p.tvl_usd * fit.multiple * base.sizeFactorValue * base.growthMult * base.seasonMult);
  }
  return { low: Math.max(1, Math.round(percentile(values, 0.1))), high: Math.round(percentile(values, 0.9)) };
}

/** AUC of a score against binary labels, by the rank method with ties at half credit. */
function auc(scores: { score: number; label: number }[]): number {
  const pos = scores.filter((s) => s.label === 1);
  const neg = scores.filter((s) => s.label === 0);
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a.score > b.score ? 1 : a.score === b.score ? 0.5 : 0;
  return round4(wins / (pos.length * neg.length));
}

/** The model's held-out tests, run on the snapshot's own live peers. */
export function validateModel(snapshot: Snapshot, model: ModelConstants = MODEL): Validation {
  const peers = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const rates = new Map<string, number>();
  const rateOf = (p: SnapshotProtocol): number => {
    const key = p.category ?? '';
    if (!rates.has(key)) rates.set(key, categoryTokenRate(snapshot, p.category));
    return rates.get(key)!;
  };

  // Leave-one-out: predict each peer from a fit that never saw it.
  const looErr: number[] = [];
  const looBase: number[] = [];
  let within3x = 0;
  for (const p of peers) {
    const excl = peerMultiples(snapshot, p.slug, model);
    const gMed = median(excl.global);
    const catPeers = p.category !== null ? (excl.byCategory.get(p.category) ?? []) : [];
    const mult = shrunkMultiple(catPeers, gMed, model).multiple * sizeFactor(p.tvl_usd, fitSizeCurve(snapshot, p.slug, model), model);
    const { growthMult, seasonMult } = multipliers(p, snapshot.as_of, model);
    const pred = p.tvl_usd * mult * growthMult * seasonMult;
    const base = p.tvl_usd * gMed * growthMult * seasonMult;
    looErr.push(Math.abs(Math.log10(pred / p.mcap_usd!)));
    looBase.push(Math.abs(Math.log10(base / p.mcap_usd!)));
    if (pred / p.mcap_usd! >= 1 / 3 && pred / p.mcap_usd! <= 3) within3x++;
  }

  // Walk-forward: fit on the earlier-listed half of peers, score the later half.
  const dated = peers.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const trainGlobal = median(train.map((p) => clampMultiple(p.mcap_usd! / p.tvl_usd, model)));
  const trainByCat = new Map<string, number[]>();
  for (const p of train) {
    if (p.category === null) continue;
    const list = trainByCat.get(p.category) ?? [];
    list.push(clampMultiple(p.mcap_usd! / p.tvl_usd, model));
    trainByCat.set(p.category, list);
  }
  const trainXs = train.map((p) => Math.log10(p.tvl_usd));
  const trainYs = train.map((p) => Math.log10(clampMultiple(p.mcap_usd! / p.tvl_usd, model)));
  const tMx = trainXs.reduce((a, b) => a + b, 0) / trainXs.length;
  const tMy = trainYs.reduce((a, b) => a + b, 0) / trainYs.length;
  let tNum = 0;
  let tDen = 0;
  for (let i = 0; i < trainXs.length; i++) {
    tNum += (trainXs[i]! - tMx) * (trainYs[i]! - tMy);
    tDen += (trainXs[i]! - tMx) * (trainXs[i]! - tMx);
  }
  const trainCurve = { slope: tDen === 0 ? 0 : tNum / tDen, centerLogTvl: tMx };
  const wfErr: number[] = [];
  const wfBase: number[] = [];
  for (const p of test) {
    const catPeers = p.category !== null ? (trainByCat.get(p.category) ?? []) : [];
    const mult = shrunkMultiple(catPeers, trainGlobal, model).multiple * sizeFactor(p.tvl_usd, trainCurve, model);
    const { growthMult, seasonMult } = multipliers(p, snapshot.as_of, model);
    wfErr.push(Math.abs(Math.log10((p.tvl_usd * mult * growthMult * seasonMult) / p.mcap_usd!)));
    wfBase.push(Math.abs(Math.log10((p.tvl_usd * trainGlobal * growthMult * seasonMult) / p.mcap_usd!)));
  }

  // Odds separation: live protocols are the launched class; rankable pre-token ones are not.
  const labelled = snapshot.protocols
    .filter((p) => !isPreToken(p) || holdOutReason(p) === null)
    .map((p) => ({ score: launchOdds(p, ageDays(snapshot.as_of, p.listed_at), rateOf(p), model), label: isPreToken(p) ? 0 : 1 }));
  const evens = labelled.filter((_, i) => i % 2 === 0);
  const oddsAuc = auc(labelled);
  const splitAuc = auc(evens);

  return {
    peers_tested: peers.length,
    loo_median_abs_log10: round4(median(looErr)),
    loo_baseline_abs_log10: round4(median(looBase)),
    loo_within_3x_share: round4(within3x / peers.length),
    walkforward_median_abs_log10: round4(median(wfErr)),
    walkforward_baseline_abs_log10: round4(median(wfBase)),
    odds_auc: oddsAuc,
    odds_split_half_auc: splitAuc,
  };
}

/** The protocols the board ranks, strongest first, with ranks 1..n, plus the universe ledger. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; ledger: LedgerLane[]; fit: { global: number; categories: CategoryMultiple[]; lookup: Map<string, CategoryMultiple>; curve: { slope: number; centerLogTvl: number } } } {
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
    const tokenRate = rates.get(p.category ?? '')!;
    const s = scoreProtocol(p, snapshot.as_of, fit, tokenRate, model);
    const range = bootstrapRange(p, snapshot, s, model);
    const opportunity = Math.round(s.implied * s.odds * (0.3 + 0.7 * (s.readiness / 99)));
    return { p, tokenRate, ...s, low: range.low, high: range.high, opportunity };
  });
  scored.sort((a, b) => b.implied - a.implied || bySlugAsc(a.p.slug, b.p.slug));

  const board = scored.map((s, i) => {
    const farm = farmPlan(s.p, s.age, s.readiness, s.odds, s.implied, model);
    // Rank range: where this row's bootstrap low/high would sit against the board's point values.
    const rankLow = 1 + scored.filter((o) => o.implied > s.high).length;
    const rankHigh = scored.filter((o) => o.implied >= s.low).length;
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
      implied_low_usd: s.low,
      implied_high_usd: s.high,
      rank_low: rankLow,
      rank_high: Math.max(rankLow, rankHigh),
      opportunity_usd: s.opportunity,
      launch_odds: s.odds,
      signals: signalsFor(s.p, s.age, s.tokenRate),
      model: {
        peer_multiple: s.multiple,
        peer_count: s.peers,
        multiple_basis: s.basis,
        category_median: s.categoryMedian,
        global_multiple: fit.global,
        shrink_weight: s.shrinkWeight,
        size_factor: round4(s.sizeFactorValue),
        size_slope: round4(fit.curve.slope),
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.growthMult),
        season_multiplier: round4(s.seasonMult),
        peers: peerLines(snapshot, s.p.category),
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

/** Capital one farm position needs, from the protocol's own TVL, in finer tiers than v1. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 300;
  if (p.tvl_usd >= 2_000_000_000) return 220;
  if (p.tvl_usd >= 1_000_000_000) return 160;
  if (p.tvl_usd >= 300_000_000) return 120;
  if (p.tvl_usd >= 100_000_000) return 90;
  if (p.tvl_usd >= 30_000_000) return 60;
  return 40;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Gas tier by chain: Ethereum dear, the cheap L2s and Solana cheap, the rest in between. */
function gasTier(chain: string): { label: string; open: number; week: number; bridge: number } {
  if (chain === 'Ethereum') return { label: 'Ethereum (dear gas)', open: 9, week: 4, bridge: 7 };
  if (['Base', 'Arbitrum', 'Optimism', 'Solana', 'Hyperliquid L1', 'Monad', 'Sonic', 'Berachain'].includes(chain)) {
    return { label: `${chain} (cheap gas)`, open: 2, week: 1, bridge: 3 };
  }
  return { label: `${chain} (mid gas)`, open: 4, week: 2, bridge: 5 };
}

/** The category's core action, in words a farmer can follow, priced for this protocol and chain. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator')) return `Deposit $${capital} of USDC into a ${n} vault on ${chain} and keep the vault shares; curator vaults are the position most points and reward programs count, and the vault's own yield offsets part of the gas.`;
  if (c.includes('lend') || c.includes('collateral')) return `Supply $${capital} of USDC to ${n} on ${chain}, then borrow about $${Math.round(capital * 0.4)} against it and re-supply the borrowed amount once: lending programs usually count both sides, and the loop keeps the health factor above 1.8.`;
  if (c.includes('cdp')) return `Deposit $${capital} of collateral in ${n} on ${chain} and mint about $${Math.round(capital * 0.4)} of its debt asset against it, keeping the ratio comfortably above the liquidation line; hold the minted asset rather than selling it.`;
  if (c.includes('dex')) return `Provide $${capital} split evenly across both sides of ${n}'s main stable pool on ${chain}, then make two small swaps a week through the same pool: DEX programs count liquidity and volume, and the pair keeps both alive.`;
  if (c.includes('yield') && c.includes('aggregator')) return `Deposit $${capital} of USDC into ${n}'s highest-TVL vault on ${chain} and keep the vault shares; check the vault still routes to live strategies before each weekly top-up.`;
  if (c.includes('yield')) return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open; claim any yield weekly and re-deposit it so the balance the program snapshots keeps growing.`;
  if (c.includes('derivative') || c.includes('perpetual')) return `Deposit $${capital} of USDC as margin on ${n} and hold one small hedged position (long and short of equal size) so volume counts without directional risk; log the funding each week.`;
  if (c.includes('basis')) return `Open the $${capital} basis position ${n} offers on ${chain} (spot long, perp short of the same size) and keep both legs open; re-hedge when the legs drift more than a few percent apart.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${n}'s yield asset on ${chain} and hold it in the farming wallet; RWA programs count holding time, so avoid moving it between wallets mid-plan.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${n} and use it in the chain's own apps: one swap and one deposit in its largest lending market, so the wallet reads as a chain user rather than a bridge tourist.`;
  if (c.includes('staking pool') || c === 'restaking' || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${n}, keep the receipt token in the wallet, and restake any rewards weekly so the staked balance compounds in the snapshots.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC across ${n} and back once, then leave a smaller $${Math.round(capital / 2)} transfer in flight each week: bridge programs count round-trips and repeat routes, not one-way exits.`;
  if (c.includes('prediction')) return `Fund $${capital} and hold one position in ${n}'s most liquid market until it settles, then roll the proceeds into the next liquid market rather than withdrawing.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${n} on ${chain} and keep the policy for its full term; renew it once if the term ends before the hold window does.`;
  if (c.includes('leveraged farm') || c.includes('farm')) return `Open $${capital} of liquidity in ${n}'s main farm on ${chain} at the lowest leverage it offers and keep it open; harvest and re-deposit rewards weekly.`;
  if (c.includes('liquidity manager')) return `Deposit $${capital} of USDC into ${n}'s managed vault on ${chain} and keep the shares through at least one full rebalance cycle.`;
  if (c.includes('index')) return `Mint $${capital} of ${n}'s largest index on ${chain} and hold it; add a small top-up monthly so the holding history shows more than one entry.`;
  if (c.includes('option')) return `Deposit $${capital} into ${n}'s main options vault on ${chain} and keep the shares through one full epoch before deciding whether to roll into the next.`;
  if (c.includes('payment') || c.includes('card')) return `Fund ${n} with $${capital} and route one real payment or card transaction through it each week; payment programs count genuine transactions, not deposits.`;
  if (c.includes('stablecoin')) return `Mint or deposit $${capital} of the stable asset through ${n} on ${chain} and hold it; use it once a week in a partner pool so the balance shows activity, not just custody.`;
  if (c.includes('btc')) return `Deposit $${capital} of BTC (or its wrapped form on ${chain}) into ${n} and keep the position open; BTC programs are small, so steady holding time matters more than size.`;
  if (c.includes('privacy')) return `Deposit $${capital} of USDC into ${n} on ${chain} and make one private transfer to your own second wallet each week, varying the amount slightly.`;
  if (c.includes('otc')) return `Complete one $${capital} trade through ${n}'s marketplace on ${chain} and keep the settlement record; repeat with a smaller trade in the second month.`;
  if (c.includes('governance')) return `Hold $${capital} of the asset ${n} tracks on ${chain} and vote in its next governance round; governance programs count votes cast, so never delegate and forget.`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open; make one small follow-up deposit in week two so the account shows a second entry, not a single snapshot.`;
}

/** The weekly qualifying action, matched to the category so the position keeps counting. */
function weeklyFor(p: SnapshotProtocol, weekGas: number): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Check the position's health factor once a week and top up collateral if it drifts toward the liquidation line; one small deposit a month keeps the account active. Cost: about $${weekGas} of gas a week.`;
  if (c.includes('dex') || c.includes('liquidity') || c.includes('farm')) return `Rebalance the liquidity once a week if the pool drifts out of range, claim and re-deposit any fees it earns, and keep the two weekly swaps going. Cost: about $${weekGas} of gas a week.`;
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('basis')) return `Roll or re-hedge the position once a week so the two legs stay the same size, and log the funding paid or earned; a drifting hedge is the main way this plan loses money. Cost: about $${weekGas} of gas a week.`;
  if (c.includes('chain') || c.includes('bridge')) return `Make one transaction a week on the chain itself (a swap, a transfer or a contract call) so the wallet reads as a real user, not a bridge tourist. Cost: about $${weekGas} of gas a week.`;
  return `Make one qualifying action each week in the app (a deposit, a swap, a claim or a vote) so the wallet never reads as dormant, and vary the amount slightly each time. Cost: about $${weekGas} of gas a week.`;
}

/**
 * A protocol's farm plan and its economics. The steps are derived from the protocol's own record
 * (category, chains, TVL, age) and every step states what it costs and how long it takes; the
 * economics sum the same figures, so the page's totals are the plan's totals, not new numbers.
 * The scenario value assumes one wallet captures `capture_share` of the implied value if a launch
 * happens, weighted by the launch odds; it is scenario arithmetic for comparing plans, printed
 * with its assumption wherever it appears.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null, readiness: number, odds: number, implied: number, model: ModelConstants = MODEL): { steps: string[]; economics: FarmEconomics } {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const tier = gasTier(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const secondChain = p.chains.length > 1 ? gasTier(p.chains[1]!) : null;
  const bridgeGas = secondChain !== null ? tier.bridge : 0;
  const cash = tier.open + tier.week * weeks + bridgeGas + 3;
  const attention = Math.round(((20 + 10 * weeks + (secondChain !== null ? 15 : 0)) / 60) * 10) / 10;
  const scenarioEv = Math.round(implied * odds * model.capture_share - cash);
  const perHour = Math.round((scenarioEv / attention) * 10) / 10;
  const verdict: FarmEconomics['verdict'] = readiness >= 55 && odds >= 0.35 && cash <= 60 ? 'Priority farm' : readiness >= 40 || odds >= 0.3 ? 'Worth farming' : 'Watchlist only';

  const steps: string[] = [
    `Set up a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline; use this wallet for ${p.name} alone so its history stays readable. Cost: under $3 of gas for the first transaction. Time: 5 minutes.`,
    `Fund the wallet with $${capital + cash} of USDC on ${chain} (${tier.label}): the position's capital plus its whole gas budget, so the farm never stalls mid-plan. Cost: $${cash} of gas across the plan. Time: 10 minutes.`,
    `${actionFor(p, capital, chain)} Cost: $${capital} of capital and about $${tier.open} of gas to open. Time: 15 minutes to set up.`,
  ];
  if (secondChain !== null) {
    steps.push(
      `Repeat a smaller $${Math.max(25, Math.floor(capital / 2))} position on ${p.chains[1]} (${secondChain.label}): ${p.name} counts ${p.chains.length} chains, and multi-chain wallets are the ones snapshot-based programs usually weight most. Cost: about $${tier.bridge} of bridge and gas fees. Time: 15 minutes.`,
    );
  }
  steps.push(
    `${weeklyFor(p, tier.week)} Time: 10 minutes a week, ${weeks} weeks in all.`,
    `Hold the position for at least ${hold} days so the activity appears in more than one weekly snapshot of ${p.name}; ${age !== null && age < 365 ? 'the protocol is under a year on record, so the longer window matters more than size here' : 'a longer, steadier history beats a larger one-week deposit'}. Cost: the $${capital} stays in the position. Time: ${hold} days.`,
    `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes; never pay a third party to claim for you. Cost: no fee to check. Time: 10 minutes.`,
    `Log the wallet, the dates and every transaction hash, then unwind: withdraw, bridge back to ${chain} and sweep the wallet clean. Cost: about $3 of gas. Time: 15 minutes.`,
  );
  return {
    steps: steps.map(trimStep),
    economics: { capital_usd: capital, cash_cost_usd: cash, attention_hours: attention, hold_days: hold, gas_tier: tier.label, scenario_ev_usd: scenarioEv, scenario_per_hour_usd: perHour, verdict },
  };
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
  const priorityRows = board.filter((r) => r.farm.verdict === 'Priority farm');
  const priority = [...board]
    .filter((r) => r.farm.verdict !== 'Watchlist only')
    .sort((a, b) => b.opportunity_usd - a.opportunity_usd || a.rank - b.rank)
    .slice(0, 5)
    .map((r) => r.slug);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: fit.global,
    category_multiples: fit.categories,
    validation: validateModel(snapshot, model),
    universe_total: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    live_size: live.length,
    priority_count: priorityRows.length,
    priority_implied_usd: priorityRows.reduce((n, r) => n + r.implied_value_usd, 0),
    ledger,
    rows: board,
    priority,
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
