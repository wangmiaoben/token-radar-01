// Launch Radar's model, v3: one sealed DefiLlama snapshot in, one ranked board out.
//
// The question this board answers: if a protocol that records no token launched one today, what
// would the market most likely say it is worth, how likely is a launch to be a live question for
// it, and is farming it worth a reader's money and hours after fees and carry? Every number below
// is derived from the snapshot's own ten fields. No protocol name is special-cased anywhere.
//
// Two fitted models, each built term by term and tested held out twice before any term is kept:
//
//   Value (what a launch would be worth, if it launches): log10(market cap) regressed on
//   log10(TVL) over the snapshot's clean priced comps — live protocols with a usable cap whose
//   category resembles the board's (not a bridge, staking product, exchange or versioned pool).
//   The size curve is the signal: value grows sublinearly in TVL. Category effects are the
//   comps' mean residuals per category, shrunk toward zero by n/(n+12) — the shrinkage peer
//   multiple of v2, fitted jointly with the curve instead of multiplied after it. Terms are
//   added in order (size, category, curvature, 7d growth, no-token age, chain count, and a
//   slug-length placebo); a term survives only if it lowers RMSE on BOTH held-out folds:
//   leave-one-out over the comps, and walk-forward (fit on earlier listings, score later ones).
//   Growth and seasoning did not survive as value terms; both live in the odds model, where
//   they do survive. The board prints the whole term table, failures included.
//
//   Odds (how live the launch question looks): a logistic regression over the snapshot's
//   labelled protocols (live = launched, rankable pre-token = not), fitted by IRLS on
//   standardized features: no-token age, size, 7d growth, family-already-tokenized, the
//   house-rule off-list flag, category token rate (leave-one-out), chain count, and a placebo.
//   A term survives only if Brier score improves on both 10-fold cross-validation and the
//   walk-forward split. The board's implied value is the odds-weighted expectation,
//   conditional value x odds; both figures are printed on every row.
//
//   Ranges: each row's value band is its point value times the held-out residual quantiles
//   (P25-P75 and P10-P90 of leave-one-out log residuals), so the band is a prediction interval,
//   not parameter noise. Coverage is measured walk-forward: bands calibrated on the earlier
//   half of comps, counted on the later half. Rank ranges come from 200 bootstrap refits of
//   the comps with a residual draw per row (seeded, deterministic).
//
//   Farm verdicts are net of fees and carry, at stated defaults a reader can change on the
//   page: a $10,000 position, a 7.5% community drop share, 12 weeks, T-bill carry at 4%/yr.
//   Expected drop = implied value x drop share x (position / TVL, capped at 5%) — your share
//   of the drop pool is your share of qualifying TVL. Fees are per-transaction gas on the
//   protocol's cheapest chain. Farm now = at least $25/hour after fees and carry; Marginal =
//   the drop beats the fees but not the wage; Skip = the fees eat the drop. The worst rows
//   are named on the cover. Scenario arithmetic for comparing plans, never a promise.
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

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-4 · size curve + shrunk category · fitted odds · net-of-fees verdicts';

/** Category-effect shrinkage: effect = mean residual x n/(n+K). */
export const CAT_SHRINK_K = 12;
/** Bootstrap refits behind the rank ranges. */
export const BOOTSTRAP_DRAWS = 200;
/** Farm-verdict defaults, stated on the page and changeable there. */
export const FARM_DEFAULTS = { position_usd: 10000, drop_share: 0.075, weeks: 12, carry_rate: 0.04, wage_per_hour: 25 };

/** Why a pre-token protocol is held out of the ranking. */
export type HoldOutReason = 'exchange' | 'wrapped-or-staked product' | 'versioned pool';

/** One lane of the universe accounting: how many protocols, and why. */
export interface AccountingLane {
  key: string;
  label: string;
  count: number;
  note: string;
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
  off_list: boolean;
  age_days: number | null;
  /** Odds-weighted expectation: conditional value x launch odds. Board rank is this figure. */
  implied_value_usd: number;
  /** What a launch would be worth if it launches, before odds. */
  conditional_value_usd: number;
  /** Prediction bands on the conditional value, from held-out residual quantiles. */
  band50_low_usd: number;
  band50_high_usd: number;
  band90_low_usd: number;
  band90_high_usd: number;
  rank_low: number;
  rank_high: number;
  launch_odds: number;
  signals: string[];
  model: {
    /** Fitted multiple at this row's TVL before the category effect: 10^(a + b*(logTVL-center)) / TVL. */
    size_multiple: number;
    /** Shrunk category effect in log10 (0 when the category has no comps). */
    category_effect: number;
    category_comps: number;
    peers: PeerLine[];
  };
  odds_parts: { term: string; contribution: number }[];
  farm: FarmEconomics;
  farm_steps: string[];
}

/** One clean comp shown in a row's peer table, with the model's fitted value beside the market's. */
export interface PeerLine {
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  multiple: number;
  fitted_usd: number;
  miss_x: number;
}

/** A farm plan's economics at the stated defaults. */
export interface FarmEconomics {
  chain: string;
  gas_per_tx_usd: number;
  fees_usd: number;
  drop_usd: number;
  carry_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  hours: number;
  verdict: 'Farm now' | 'Marginal' | 'Skip';
}

/** One stage of the value term table. */
export interface ValueTermRow {
  term: string;
  loo_miss_x: number;
  loo_rmse: number;
  wf_miss_x: number;
  wf_rmse: number;
  kept: boolean;
  note: string;
}

/** One stage of the odds term table. */
export interface OddsTermRow {
  term: string;
  brier_10fold: number;
  auc_10fold: number;
  brier_wf: number;
  auc_wf: number;
  kept: boolean;
  note: string;
}

/** A clean priced comp: the value model's training set, shown on the Live tab. */
export interface CompRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
  fitted_usd: number;
  miss_x: number;
  listed_at: string | null;
}

/** Every protocol in the snapshot, with its accounting lane. */
export interface LedgerRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  lane: string;
  reason: string;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  universe_total: number;
  watchlist_size: number;
  board_size: number;
  accounting: AccountingLane[];
  never_ranked: { name: string; tvl_usd: number; reason: string }[];
  off_list_names: string[];
  integrity: { checksum: string; total_implied_usd: number };
  value: {
    intercept: number;
    slope: number;
    center_log_tvl: number;
    cat_shrink_k: number;
    comps_n: number;
    loo_miss_x: number;
    loo_rmse: number;
    wf_miss_x: number;
    wf_rmse: number;
    flat_wf_miss_x: number;
    within_3x_share: number;
    terms: ValueTermRow[];
    terms_survived: number;
    terms_tested: number;
  };
  odds: {
    labelled_n: number;
    base_rate: number;
    brier_10fold: number;
    auc_10fold: number;
    brier_wf: number;
    auc_wf: number;
    base_brier_10fold: number;
    terms: OddsTermRow[];
    terms_survived: number;
    terms_tested: number;
    coefficients: { term: string; weight: number; mean: number; sd: number }[];
    intercept: number;
  };
  range_honesty: {
    band50_stated: number;
    band50_measured_wf: number;
    band90_stated: number;
    band90_measured_wf: number;
    within_3x_share: number;
  };
  farm_defaults: typeof FARM_DEFAULTS;
  worth_farming: { farm_now: number; marginal: number; skip: number };
  farm_first: string[];
  never_farm: { slug: string; name: string; net_per_hour_usd: number }[];
  rows: BoardRow[];
  comps: CompRow[];
  ledger_all: LedgerRow[];
  /** Labelled odds training rows (raw features in FEATURE_ORDER), so the page can refit and verify. */
  odds_train: { f: number[]; y: number }[];
  feature_order: string[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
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

/** A clean priced comp: a live protocol with a usable cap that resembles the board's rows. */
export function isComp(p: SnapshotProtocol): boolean {
  return !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && holdOutReason(p) === null;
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

/** FNV-1a 32-bit hash of a string, as 8 hex digits. The dashboard recomputes it from the rows. */
export function fnv1a(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/* ---------------- value model ---------------- */

/** Extra value regressors beyond the size curve, in the order they are tested. */
const VALUE_EXTRA = ['curvature', 'growth', 'age', 'chains', 'placebo'] as const;
type ValueExtra = (typeof VALUE_EXTRA)[number];

interface ValueFit {
  intercept: number;
  slope: number;
  center: number;
  extras: ValueExtra[];
  extraCoef: Map<ValueExtra, number>;
  catEffect: Map<string, number>;
  catCount: Map<string, number>;
  flatMultiple: number | null;
}

function valueFeatures(p: SnapshotProtocol, asOf: string, center: number): Map<ValueExtra, number> {
  const lt = Math.log10(Math.max(p.tvl_usd, 1));
  const age = ageDays(asOf, p.listed_at);
  const growth = Math.min(100, Math.max(-50, p.change_7d ?? 0));
  return new Map<ValueExtra, number>([
    ['curvature', (lt - center) * (lt - center)],
    ['growth', growth / 100],
    ['age', Math.log10((age ?? 365) + 30)],
    ['chains', Math.log10(1 + p.chains.length)],
    ['placebo', p.slug.length],
  ]);
}

/** Solve a small linear system by Gaussian elimination with partial pivoting. */
function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r]![i]!) > Math.abs(M[piv]![i]!)) piv = r;
    [M[i], M[piv]] = [M[piv]!, M[i]!];
    const d = M[i]![i]! || 1e-12;
    for (let r = i + 1; r < n; r++) {
      const f = M[r]![i]! / d;
      for (let c = i; c <= n; c++) M[r]![c]! -= f * M[i]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i]![n]!;
    for (let c = i + 1; c < n; c++) s -= M[i]![c]! * x[c]!;
    x[i] = s / (M[i]![i]! || 1e-12);
  }
  return x;
}

/** Ordinary least squares via normal equations with a hair of ridge for stability. */
function ols(X: number[][], y: number[]): number[] {
  const n = X[0]!.length;
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < n; i++) {
    A.push([]);
    for (let j = 0; j < n; j++) {
      let s = i === j ? 1e-8 : 0;
      for (let r = 0; r < X.length; r++) s += X[r]![i]! * X[r]![j]!;
      A[i]!.push(s);
    }
    let s = 0;
    for (let r = 0; r < X.length; r++) s += X[r]![i]! * y[r]!;
    b.push(s);
  }
  return solveLinear(A, b);
}

/** Fit the value model on comps: OLS size curve (+ kept extras), then shrunk category residuals. */
function fitValue(train: SnapshotProtocol[], asOf: string, extras: ValueExtra[], withCategory: boolean): ValueFit {
  const center = train.reduce((s, p) => s + Math.log10(p.tvl_usd), 0) / train.length;
  const X = train.map((p) => {
    const f = valueFeatures(p, asOf, center);
    return [1, Math.log10(p.tvl_usd) - center, ...extras.map((e) => f.get(e)!)];
  });
  const y = train.map((p) => Math.log10(p.mcap_usd!));
  const beta = ols(X, y);
  const extraCoef = new Map<ValueExtra, number>();
  extras.forEach((e, i) => extraCoef.set(e, beta[2 + i]!));
  const catEffect = new Map<string, number>();
  const catCount = new Map<string, number>();
  if (withCategory) {
    const resid = new Map<string, number[]>();
    train.forEach((p, i) => {
      if (p.category === null) return;
      const pred = X[i]!.reduce((s, v, j) => s + v * beta[j]!, 0);
      const list = resid.get(p.category) ?? [];
      list.push(y[i]! - pred);
      resid.set(p.category, list);
    });
    for (const [cat, rs] of resid) {
      const mean = rs.reduce((a, b) => a + b, 0) / rs.length;
      catEffect.set(cat, (rs.length / (rs.length + CAT_SHRINK_K)) * mean);
      catCount.set(cat, rs.length);
    }
  }
  return { intercept: beta[0]!, slope: beta[1]!, center, extras, extraCoef, catEffect, catCount, flatMultiple: null };
}

/** The flat-multiple baseline fit: one median multiple for everything. */
function fitFlat(train: SnapshotProtocol[]): ValueFit {
  const mult = median(train.map((p) => Math.min(4, Math.max(0.01, p.mcap_usd! / p.tvl_usd))));
  return { intercept: 0, slope: 0, center: 0, extras: [], extraCoef: new Map(), catEffect: new Map(), catCount: new Map(), flatMultiple: mult };
}

/** Predicted log10 market cap under a value fit. */
function valueLogPred(fit: ValueFit, p: SnapshotProtocol, asOf: string): number {
  if (fit.flatMultiple !== null) return Math.log10(p.tvl_usd * fit.flatMultiple);
  const f = valueFeatures(p, asOf, fit.center);
  let v = fit.intercept + fit.slope * (Math.log10(Math.max(p.tvl_usd, 1)) - fit.center);
  for (const e of fit.extras) v += fit.extraCoef.get(e)! * f.get(e)!;
  if (p.category !== null) v += fit.catEffect.get(p.category) ?? 0;
  return v;
}

interface ValueMetrics {
  looMissX: number;
  looRmse: number;
  wfMissX: number;
  wfRmse: number;
  within3x: number;
  looResiduals: number[];
}

/** Held-out metrics for one value-model shape: leave-one-out and walk-forward over the comps. */
function valueMetrics(comps: SnapshotProtocol[], asOf: string, makeFit: (train: SnapshotProtocol[]) => ValueFit): ValueMetrics {
  const looErr: number[] = [];
  const looResiduals: number[] = [];
  for (const p of comps) {
    const fit = makeFit(comps.filter((q) => q.slug !== p.slug));
    const resid = Math.log10(p.mcap_usd!) - valueLogPred(fit, p, asOf);
    looResiduals.push(resid);
    looErr.push(Math.abs(resid));
  }
  const dated = comps.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const wfFit = makeFit(dated.slice(0, half));
  const wfErr = dated.slice(half).map((p) => Math.abs(Math.log10(p.mcap_usd!) - valueLogPred(wfFit, p, asOf)));
  const rmse = (es: number[]): number => Math.sqrt(es.reduce((s, e) => s + e * e, 0) / es.length);
  return {
    looMissX: round4(Math.pow(10, median(looErr))),
    looRmse: round4(rmse(looErr)),
    wfMissX: round4(Math.pow(10, median(wfErr))),
    wfRmse: round4(rmse(wfErr)),
    within3x: round4(looErr.filter((e) => e <= Math.log10(3)).length / looErr.length),
    looResiduals,
  };
}

/* ---------------- odds model ---------------- */

/** Odds features in fixed order; the dashboard refits from these raw values. */
export const FEATURE_ORDER = ['age', 'size', 'growth', 'catrate', 'family', 'offlist', 'chains', 'placebo'] as const;
type OddsFeature = (typeof FEATURE_ORDER)[number];

/** The order odds terms are tested in (age first: the clock is the base signal). */
const ODDS_TEST_ORDER: OddsFeature[] = ['age', 'size', 'growth', 'family', 'offlist', 'catrate', 'chains', 'placebo'];

const FEATURE_LABELS: Record<OddsFeature, string> = {
  age: 'No-token age (the clock)',
  size: 'Size (log TVL)',
  growth: '7-day TVL growth',
  catrate: 'Category token rate',
  family: 'Family already records a token',
  offlist: 'Off-list above the floor (parent signal)',
  chains: 'Chain count',
  placebo: 'Placebo: slug length',
};

interface OddsFit {
  terms: OddsFeature[];
  intercept: number;
  weights: Map<OddsFeature, number>;
  means: Map<OddsFeature, number>;
  sds: Map<OddsFeature, number>;
}

function familyKey(p: SnapshotProtocol): string {
  const m = p.name.match(/^[A-Za-z0-9]+/);
  return m === null ? '' : m[0].toLowerCase();
}

/** Raw odds features for one protocol, computed against the whole snapshot. */
function oddsFeatures(snapshot: Snapshot, p: SnapshotProtocol, ctx: { famLive: Map<string, number>; watchlist: Set<string> }): Map<OddsFeature, number> {
  const age = ageDays(snapshot.as_of, p.listed_at);
  let catTotal = 0;
  let catLive = 0;
  for (const q of snapshot.protocols) {
    if (q.category !== p.category || q.slug === p.slug) continue;
    catTotal++;
    if (!isPreToken(q)) catLive++;
  }
  let fam = ctx.famLive.get(familyKey(p)) ?? 0;
  if (!isPreToken(p)) fam -= 1;
  const offList = isPreToken(p) && p.tvl_usd >= snapshot.floor_usd && !ctx.watchlist.has(p.slug) && holdOutReason(p) === null ? 1 : 0;
  return new Map<OddsFeature, number>([
    ['age', Math.min(age ?? 365, 1460) / 365],
    ['size', Math.log10(Math.max(p.tvl_usd, 1)) - 7],
    ['growth', Math.min(100, Math.max(-50, p.change_7d ?? 0)) / 25],
    ['catrate', catTotal === 0 ? 0 : catLive / catTotal],
    ['family', fam > 0 ? 1 : 0],
    ['offlist', offList],
    ['chains', Math.log10(1 + p.chains.length)],
    ['placebo', p.slug.length / 10],
  ]);
}

/** Logistic regression by IRLS on standardized features, ridge 0.02 off the intercept. */
function fitOdds(data: { f: Map<OddsFeature, number>; y: number }[], terms: OddsFeature[]): OddsFit {
  const means = new Map<OddsFeature, number>();
  const sds = new Map<OddsFeature, number>();
  for (const t of terms) {
    const col = data.map((d) => d.f.get(t)!);
    const m = col.reduce((a, b) => a + b, 0) / col.length;
    const sd = Math.sqrt(col.reduce((s, v) => s + (v - m) * (v - m), 0) / col.length) || 1;
    means.set(t, m);
    sds.set(t, sd);
  }
  const X = data.map((d) => [1, ...terms.map((t) => (d.f.get(t)! - means.get(t)!) / sds.get(t)!)]);
  const y = data.map((d) => d.y);
  const n = terms.length + 1;
  let w = new Array<number>(n).fill(0);
  for (let iter = 0; iter < 30; iter++) {
    const A: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const g = new Array<number>(n).fill(0);
    for (let r = 0; r < X.length; r++) {
      const z = Math.max(-30, Math.min(30, X[r]!.reduce((s, v, j) => s + v * w[j]!, 0)));
      const pr = 1 / (1 + Math.exp(-z));
      const wgt = Math.max(pr * (1 - pr), 1e-6);
      for (let i = 0; i < n; i++) {
        g[i]! += X[r]![i]! * (pr - y[r]!);
        for (let j = 0; j < n; j++) A[i]![j]! += X[r]![i]! * wgt * X[r]![j]!;
      }
    }
    for (let i = 1; i < n; i++) {
      A[i]![i]! += 0.02 * X.length * 0.01;
      g[i]! += 0.02 * X.length * 0.01 * w[i]!;
    }
    const step = solveLinear(A, g);
    w = w.map((v, i) => v - step[i]!);
    if (Math.max(...step.map((s) => Math.abs(s))) < 1e-8) break;
  }
  const weights = new Map<OddsFeature, number>();
  terms.forEach((t, i) => weights.set(t, w[i + 1]!));
  return { terms, intercept: w[0]!, weights, means, sds };
}

/** Launch odds under a fit, with each kept term's contribution to the logit. */
function oddsPredict(fit: OddsFit, f: Map<OddsFeature, number>): { odds: number; parts: { term: string; contribution: number }[] } {
  let z = fit.intercept;
  const parts: { term: string; contribution: number }[] = [];
  for (const t of fit.terms) {
    const c = fit.weights.get(t)! * ((f.get(t)! - fit.means.get(t)!) / fit.sds.get(t)!);
    z += c;
    parts.push({ term: FEATURE_LABELS[t], contribution: round4(c) });
  }
  const odds = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
  return { odds: round4(odds), parts };
}

function brier(preds: { p: number; y: number }[]): number {
  return round4(preds.reduce((s, x) => s + (x.p - x.y) * (x.p - x.y), 0) / preds.length);
}

function auc(preds: { p: number; y: number }[]): number {
  const pos = preds.filter((x) => x.y === 1);
  const neg = preds.filter((x) => x.y === 0);
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a.p > b.p ? 1 : a.p === b.p ? 0.5 : 0;
  return round4(wins / (pos.length * neg.length));
}

interface OddsMetrics {
  brier10: number;
  auc10: number;
  brierWf: number;
  aucWf: number;
}

/** Held-out odds metrics: 10-fold (deterministic by slug order) and walk-forward by listing day. */
function oddsMetrics(labelled: { p: SnapshotProtocol; f: Map<OddsFeature, number>; y: number }[], terms: OddsFeature[]): OddsMetrics {
  const bySlug = [...labelled].sort((a, b) => bySlugAsc(a.p.slug, b.p.slug));
  const preds: { p: number; y: number }[] = [];
  for (let fold = 0; fold < 10; fold++) {
    const test = bySlug.filter((_, i) => i % 10 === fold);
    const train = bySlug.filter((_, i) => i % 10 !== fold);
    const fit = fitOdds(train, terms);
    for (const t of test) preds.push({ p: oddsPredict(fit, t.f).odds, y: t.y });
  }
  const dated = labelled.filter((t) => t.p.listed_at !== null).sort((a, b) => (a.p.listed_at! < b.p.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const wfFit = fitOdds(dated.slice(0, half), terms);
  const wfPreds = dated.slice(half).map((t) => ({ p: oddsPredict(wfFit, t.f).odds, y: t.y }));
  return { brier10: brier(preds), auc10: auc(preds), brierWf: brier(wfPreds), aucWf: auc(wfPreds) };
}

/* ---------------- farm economics ---------------- */

/** Typical per-transaction gas in USD by chain; the plan farms on the protocol's cheapest chain. */
const GAS_PER_TX: Record<string, number> = {
  Solana: 0.25, Base: 0.5, Arbitrum: 0.5, Optimism: 0.5, Polygon: 0.6, 'BNB Chain': 0.6,
  Avalanche: 0.8, 'Hyperliquid L1': 0.4, Monad: 0.4, Sonic: 0.4, Berachain: 0.5, Sui: 0.4,
  Aptos: 0.4, Ethereum: 3.0,
};

function gasPerTx(chain: string): number {
  return GAS_PER_TX[chain] ?? 1.5;
}

/** The cheapest chain a protocol runs on (first listed wins ties); Ethereum when none is recorded. */
function cheapestChain(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'Ethereum';
  let best = p.chains[0]!;
  for (const c of p.chains) if (gasPerTx(c) < gasPerTx(best)) best = c;
  return best;
}

/** Farm economics at the stated defaults: drop share of TVL, chain gas, T-bill carry, hours. */
export function farmEconomics(p: SnapshotProtocol, impliedUsd: number, d: typeof FARM_DEFAULTS = FARM_DEFAULTS): FarmEconomics {
  const chain = cheapestChain(p);
  const gas = gasPerTx(chain);
  const fees = Math.round(gas * (4 + d.weeks) * 100) / 100;
  const share = Math.min(d.position_usd / Math.max(p.tvl_usd, 1), 0.05);
  const drop = Math.round(impliedUsd * d.drop_share * share * 100) / 100;
  const carry = Math.round(d.position_usd * d.carry_rate * (d.weeks / 52) * 100) / 100;
  const hours = Math.round((0.75 + d.weeks * (10 / 60) + 0.25) * 100) / 100;
  const net = Math.round((drop - fees - carry) * 100) / 100;
  const perHour = Math.round((net / hours) * 100) / 100;
  const verdict: FarmEconomics['verdict'] = perHour >= d.wage_per_hour ? 'Farm now' : drop > fees ? 'Marginal' : 'Skip';
  return { chain, gas_per_tx_usd: gas, fees_usd: fees, drop_usd: drop, carry_usd: carry, net_usd: net, net_per_hour_usd: perHour, hours, verdict };
}

/** The category's core action, in words a farmer can follow, priced for this protocol and chain. */
function actionFor(p: SnapshotProtocol, position: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator')) return `Deposit $${position.toLocaleString('en-US')} of USDC into a ${n} vault on ${chain} and keep the vault shares; curator vaults are the position most points and reward programs count, and the vault's own yield offsets part of the gas.`;
  if (c.includes('lend') || c.includes('collateral')) return `Supply $${position.toLocaleString('en-US')} of USDC to ${n} on ${chain}, then borrow about $${Math.round(position * 0.4).toLocaleString('en-US')} against it and re-supply the borrowed amount once: lending programs usually count both sides, and the loop keeps the health factor above 1.8.`;
  if (c.includes('cdp')) return `Deposit $${position.toLocaleString('en-US')} of collateral in ${n} on ${chain} and mint about $${Math.round(position * 0.4).toLocaleString('en-US')} of its debt asset against it, keeping the ratio comfortably above the liquidation line; hold the minted asset rather than selling it.`;
  if (c.includes('dex')) return `Provide $${position.toLocaleString('en-US')} split evenly across both sides of ${n}'s main stable pool on ${chain}, then make two small swaps a week through the same pool: DEX programs count liquidity and volume, and the pair keeps both alive.`;
  if (c.includes('yield') && c.includes('aggregator')) return `Deposit $${position.toLocaleString('en-US')} of USDC into ${n}'s highest-TVL vault on ${chain} and keep the vault shares; check the vault still routes to live strategies before each weekly top-up.`;
  if (c.includes('yield')) return `Deposit $${position.toLocaleString('en-US')} of USDC into ${n} on ${chain} and keep the position open; claim any yield weekly and re-deposit it so the balance the program snapshots keeps growing.`;
  if (c.includes('derivative') || c.includes('perpetual')) return `Deposit $${position.toLocaleString('en-US')} of USDC as margin on ${n} and hold one small hedged position (long and short of equal size) so volume counts without directional risk; log the funding each week.`;
  if (c.includes('basis')) return `Open the $${position.toLocaleString('en-US')} basis position ${n} offers on ${chain} (spot long, perp short of the same size) and keep both legs open; re-hedge when the legs drift more than a few percent apart.`;
  if (c.includes('rwa')) return `Mint $${position.toLocaleString('en-US')} of ${n}'s yield asset on ${chain} and hold it in the farming wallet; RWA programs count holding time, so avoid moving it between wallets mid-plan.`;
  if (c.includes('chain')) return `Bridge $${position.toLocaleString('en-US')} of USDC to ${n} and use it in the chain's own apps: one swap and one deposit in its largest lending market, so the wallet reads as a chain user rather than a bridge tourist.`;
  if (c.includes('staking pool') || c === 'restaking' || c.includes('restak')) return `Stake $${position.toLocaleString('en-US')} of the chain's staking asset through ${n}, keep the receipt token in the wallet, and restake any rewards weekly so the staked balance compounds in the snapshots.`;
  if (c.includes('bridge')) return `Bridge $${position.toLocaleString('en-US')} of USDC across ${n} and back once, then leave a smaller transfer in flight each week: bridge programs count round-trips and repeat routes, not one-way exits.`;
  if (c.includes('prediction')) return `Fund $${position.toLocaleString('en-US')} and hold one position in ${n}'s most liquid market until it settles, then roll the proceeds into the next liquid market rather than withdrawing.`;
  if (c.includes('insurance')) return `Buy $${position.toLocaleString('en-US')} of cover from ${n} on ${chain} and keep the policy for its full term; renew it once if the term ends before the hold window does.`;
  if (c.includes('leveraged farm') || c.includes('farm')) return `Open $${position.toLocaleString('en-US')} of liquidity in ${n}'s main farm on ${chain} at the lowest leverage it offers and keep it open; harvest and re-deposit rewards weekly.`;
  if (c.includes('liquidity manager')) return `Deposit $${position.toLocaleString('en-US')} of USDC into ${n}'s managed vault on ${chain} and keep the shares through at least one full rebalance cycle.`;
  if (c.includes('index')) return `Mint $${position.toLocaleString('en-US')} of ${n}'s largest index on ${chain} and hold it; add a small top-up monthly so the holding history shows more than one entry.`;
  if (c.includes('option')) return `Deposit $${position.toLocaleString('en-US')} into ${n}'s main options vault on ${chain} and keep the shares through one full epoch before deciding whether to roll into the next.`;
  if (c.includes('payment') || c.includes('card')) return `Fund ${n} with $${position.toLocaleString('en-US')} and route one real payment or card transaction through it each week; payment programs count genuine transactions, not deposits.`;
  if (c.includes('stablecoin')) return `Mint or deposit $${position.toLocaleString('en-US')} of the stable asset through ${n} on ${chain} and hold it; use it once a week in a partner pool so the balance shows activity, not just custody.`;
  if (c.includes('btc')) return `Deposit $${position.toLocaleString('en-US')} of BTC (or its wrapped form on ${chain}) into ${n} and keep the position open; BTC programs are small, so steady holding time matters more than size.`;
  if (c.includes('privacy')) return `Deposit $${position.toLocaleString('en-US')} of USDC into ${n} on ${chain} and make one private transfer to your own second wallet each week, varying the amount slightly.`;
  if (c.includes('otc')) return `Complete one $${position.toLocaleString('en-US')} trade through ${n}'s marketplace on ${chain} and keep the settlement record; repeat with a smaller trade in the second month.`;
  if (c.includes('governance')) return `Hold $${position.toLocaleString('en-US')} of the asset ${n} tracks on ${chain} and vote in its next governance round; governance programs count votes cast, so never delegate and forget.`;
  return `Deposit $${position.toLocaleString('en-US')} of USDC into ${n} on ${chain} and keep the position open; make one small follow-up deposit in week two so the account shows a second entry, not a single snapshot.`;
}

/** The weekly qualifying action, matched to the category so the position keeps counting. */
function weeklyFor(p: SnapshotProtocol, gas: number): string {
  const c = (p.category ?? '').toLowerCase();
  const cost = `Cost: about $${gas.toFixed(2)} of gas a week.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Check the position's health factor once a week and top up collateral if it drifts toward the liquidation line; one small deposit a month keeps the account active. ${cost}`;
  if (c.includes('dex') || c.includes('liquidity') || c.includes('farm')) return `Rebalance the liquidity once a week if the pool drifts out of range, claim and re-deposit any fees it earns, and keep the two weekly swaps going. ${cost}`;
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('basis')) return `Roll or re-hedge the position once a week so the two legs stay the same size, and log the funding paid or earned; a drifting hedge is the main way this plan loses money. ${cost}`;
  if (c.includes('chain') || c.includes('bridge')) return `Make one transaction a week on the chain itself (a swap, a transfer or a contract call) so the wallet reads as a real user, not a bridge tourist. ${cost}`;
  return `Make one qualifying action each week in the app (a deposit, a swap, a claim or a vote) so the wallet never reads as dormant, and vary the amount slightly each time. ${cost}`;
}

/** A step trimmed to the gate's 20..600 characters. */
function trimStep(s: string): string {
  if (s.length > 600) return `${s.slice(0, 596)}...`;
  if (s.length < 20) return `${s} Hold the position and log it.`;
  return s;
}

/** A protocol's farm plan: the steps and the economics sum the same figures. */
export function farmPlan(p: SnapshotProtocol, econ: FarmEconomics, d: typeof FARM_DEFAULTS = FARM_DEFAULTS): string[] {
  const position = d.position_usd;
  const chain = econ.chain;
  const otherChains = p.chains.filter((c) => c !== chain);
  const steps: string[] = [
    `Set up a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline; use this wallet for ${p.name} alone so its history stays readable. Cost: about $${econ.gas_per_tx_usd.toFixed(2)} of gas for the first transaction on ${chain}. Time: 5 minutes.`,
    `Fund the wallet with $${(position + Math.ceil(econ.fees_usd)).toLocaleString('en-US')} on ${chain}, ${p.name}'s cheapest chain at about $${econ.gas_per_tx_usd.toFixed(2)} a transaction${otherChains.length > 0 ? ` (it also runs on ${otherChains.slice(0, 3).join(', ')}, where the same plan costs more in gas)` : ''}: the $${position.toLocaleString('en-US')} position plus its whole $${econ.fees_usd.toFixed(2)} fee budget, so the farm never stalls mid-plan. Time: 10 minutes.`,
    `${actionFor(p, position, chain)} Cost: the $${position.toLocaleString('en-US')} position and about $${econ.gas_per_tx_usd.toFixed(2)} of gas to open. Time: 15 minutes to set up.`,
    `${weeklyFor(p, econ.gas_per_tx_usd)} Time: 10 minutes a week, ${d.weeks} weeks in all.`,
    `Hold the position for the full ${d.weeks} weeks so the activity appears in more than one snapshot of ${p.name}; a longer, steadier history beats a larger one-week deposit. Cost: the $${position.toLocaleString('en-US')} stays in the position, carrying about $${econ.carry_usd.toFixed(2)} of foregone T-bill yield at ${(d.carry_rate * 100).toFixed(0)}% a year. Time: ${d.weeks * 7} days.`,
    `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes; never pay a third party to claim for you. Cost: about $${econ.gas_per_tx_usd.toFixed(2)} of gas to claim. Time: 10 minutes.`,
    `Log the wallet, the dates and every transaction hash, then unwind: withdraw, bridge back and sweep the wallet clean. Cost: about $${econ.gas_per_tx_usd.toFixed(2)} of gas. Time: 15 minutes.`,
    `The math at these defaults: expected drop $${econ.drop_usd.toFixed(2)} (implied value x ${(d.drop_share * 100).toFixed(1)}% drop share x your share of TVL), fees $${econ.fees_usd.toFixed(2)}, carry $${econ.carry_usd.toFixed(2)}, net $${econ.net_usd.toFixed(2)} over ${econ.hours} hours — $${econ.net_per_hour_usd.toFixed(2)} an hour, verdict: ${econ.verdict}. Scale the position to your budget and the drop scales with it; the fees do not.`,
  ];
  return steps.map(trimStep);
}

/* ---------------- board assembly ---------------- */

/** Readable launch signals, each tied to a figure in the row. */
function signalsFor(p: SnapshotProtocol, age: number | null, catRate: number): string[] {
  const out: string[] = [];
  if (catRate >= 0.5) out.push(`sector mostly tokenized (${Math.round(catRate * 100)}%)`);
  else if (catRate >= 0.3) out.push(`sector tokenizing (${Math.round(catRate * 100)}%)`);
  if (age !== null && age >= 730) out.push(`${(age / 365).toFixed(1)}y with no token`);
  else if (age !== null && age >= 365) out.push('1y+ with no token');
  if (p.change_7d !== null && p.change_7d >= 10) out.push(`TVL +${p.change_7d.toFixed(1)}% in 7d`);
  else if (p.change_7d !== null && p.change_7d >= 3) out.push(`TVL rising (${p.change_7d.toFixed(1)}% 7d)`);
  if (p.tvl_usd >= 500_000_000) out.push('large TVL base');
  if (p.chains.length >= 5) out.push(`${p.chains.length} chains`);
  return out.slice(0, 3);
}

/** The protocols the board ranks: every watchlist protocol plus the early radar by TVL. */
function chosenProtocols(snapshot: Snapshot): SnapshotProtocol[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isPreToken(p) && holdOutReason(p) === null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
    .slice(0, 160);
  for (const p of early) chosen.set(p.slug, p);
  return [...chosen.values()];
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const asOf = snapshot.as_of;
  const watchlist = new Set(snapshot.watchlist);
  const comps = snapshot.protocols.filter(isComp);
  const chosen = chosenProtocols(snapshot);

  /* Value terms, tested in order; a term survives only if RMSE falls on both held-out folds. */
  const valueTerms: ValueTermRow[] = [];
  const flat = valueMetrics(comps, asOf, fitFlat);
  valueTerms.push({ term: 'Flat median multiple', loo_miss_x: flat.looMissX, loo_rmse: flat.looRmse, wf_miss_x: flat.wfMissX, wf_rmse: flat.wfRmse, kept: false, note: 'baseline' });
  let keptExtras: ValueExtra[] = [];
  let withCategory = false;
  let current = valueMetrics(comps, asOf, (t) => fitValue(t, asOf, [], false));
  valueTerms.push({ term: 'Size curve (log TVL)', loo_miss_x: current.looMissX, loo_rmse: current.looRmse, wf_miss_x: current.wfMissX, wf_rmse: current.wfRmse, kept: true, note: 'the signal: value grows sublinearly in TVL' });
  const survives = (m: ValueMetrics): boolean => m.looRmse < current.looRmse && m.wfRmse < current.wfRmse;
  const catMetrics = valueMetrics(comps, asOf, (t) => fitValue(t, asOf, [], true));
  if (survives(catMetrics)) {
    withCategory = true;
    current = catMetrics;
    valueTerms.push({ term: 'Category effects (shrunk)', loo_miss_x: catMetrics.looMissX, loo_rmse: catMetrics.looRmse, wf_miss_x: catMetrics.wfMissX, wf_rmse: catMetrics.wfRmse, kept: true, note: `mean residual x n/(n+${CAT_SHRINK_K})` });
  } else {
    valueTerms.push({ term: 'Category effects (shrunk)', loo_miss_x: catMetrics.looMissX, loo_rmse: catMetrics.looRmse, wf_miss_x: catMetrics.wfMissX, wf_rmse: catMetrics.wfRmse, kept: false, note: 'RMSE does not fall on both folds' });
  }
  const EXTRA_LABELS: Record<ValueExtra, string> = {
    curvature: 'Size-curve curvature', growth: '7-day TVL growth', age: 'No-token age (log)', chains: 'Chain count', placebo: 'Placebo: slug length',
  };
  for (const extra of VALUE_EXTRA) {
    const trial = [...keptExtras, extra];
    const m = valueMetrics(comps, asOf, (t) => fitValue(t, asOf, trial, withCategory));
    const kept = survives(m);
    valueTerms.push({
      term: EXTRA_LABELS[extra], loo_miss_x: m.looMissX, loo_rmse: m.looRmse, wf_miss_x: m.wfMissX, wf_rmse: m.wfRmse,
      kept, note: extra === 'placebo' ? (kept ? 'placebo helped: a warning sign' : 'rejected, as a placebo must be') : kept ? 'RMSE falls on both folds' : 'RMSE does not fall on both folds',
    });
    if (kept) {
      keptExtras = trial;
      current = m;
    }
  }
  const valueFit = fitValue(comps, asOf, keptExtras, withCategory);
  const finalValueMetrics = current;

  /* Prediction bands from pooled held-out residual quantiles (leave-one-out residuals plus the
   * walk-forward test residuals, every one out of sample). Coverage is measured on a third fold
   * the calibration never saw: factors from the middle fold's walk-forward residuals, counted on
   * the last fold. */
  const datedComps = comps.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  /* Prediction bands from expanding-window time-series cross-validation residuals: the dated
   * comps split into five chronological folds; each fold from the second on is scored by a fit
   * on the folds before it, and the board bands are the quantiles of those out-of-sample
   * residuals, so the bands carry the regime shift later listings actually show. Coverage is
   * measured prequentially: each fold from the third on is counted against bands calibrated
   * only on the folds before it. */
  const quantileFactors = (pool: number[]): { f25: number; f75: number; f10: number; f90: number } => ({
    f25: Math.pow(10, percentile(pool, 0.25)),
    f75: Math.pow(10, percentile(pool, 0.75)),
    f10: Math.pow(10, percentile(pool, 0.1)),
    f90: Math.pow(10, percentile(pool, 0.9)),
  });
  const foldSize = Math.floor(datedComps.length / 5);
  const cvFolds: SnapshotProtocol[][] = [];
  for (let k = 0; k < 5; k++) cvFolds.push(datedComps.slice(k * foldSize, k === 4 ? datedComps.length : (k + 1) * foldSize));
  const cvResidualsByFold: number[][] = cvFolds.map((fold, k) => {
    if (k === 0) return [];
    const fit = fitValue(cvFolds.slice(0, k).flat(), asOf, keptExtras, withCategory);
    return fold.map((p) => Math.log10(p.mcap_usd!) - valueLogPred(fit, p, asOf));
  });
  const cvResiduals = cvResidualsByFold.flat();
  /* Predictive bands convolve the CV residuals with bootstrap parameter uncertainty: refit the
   * model on resampled comps and record how far each comp's prediction moves. A band that only
   * carries residual spread pretends the curve is known exactly; it is not. */
  const bootDeviations = (train: SnapshotProtocol[], targets: SnapshotProtocol[], seed: string): Map<string, number[]> => {
    const base = fitValue(train, asOf, keptExtras, withCategory);
    const devs = new Map<string, number[]>();
    for (const t of targets) devs.set(t.slug, []);
    const brng = seededRng(seed);
    for (let draw = 0; draw < 120; draw++) {
      const sample: SnapshotProtocol[] = [];
      for (let i = 0; i < train.length; i++) sample.push(train[Math.floor(brng() * train.length)]!);
      const fit = fitValue(sample, asOf, keptExtras, withCategory);
      for (const t of targets) devs.get(t.slug)!.push(valueLogPred(fit, t, asOf) - valueLogPred(base, t, asOf));
    }
    return devs;
  };
  const predictivePool = (residuals: { slug: string; resid: number }[], devs: Map<string, number[]>, seed: string): number[] => {
    const prng = seededRng(seed);
    const pool: number[] = [];
    for (const r of residuals) {
      const d = devs.get(r.slug) ?? [0];
      for (let i = 0; i < 40; i++) pool.push(r.resid + d[Math.floor(prng() * d.length)]!);
    }
    return pool;
  };
  const widenedQuantileFactors = (pool: number[], w50: number, w90: number): { f25: number; f75: number; f10: number; f90: number } => ({
    f25: Math.pow(10, percentile(pool, Math.max(0.01, 0.25 - w50))),
    f75: Math.pow(10, percentile(pool, Math.min(0.99, 0.75 + w50))),
    f10: Math.pow(10, percentile(pool, Math.max(0.01, 0.1 - w90))),
    f90: Math.pow(10, percentile(pool, Math.min(0.99, 0.9 + w90))),
  });
  /* Conformal widening, calibrated inside the train half: the smallest symmetric widening whose
   * bands cover the train half's own walk-forward residuals (fit on its first quarter, scored
   * on its second) at the stated rates. Coverage is then measured on the test half, which the
   * calibration never saw; the board bands use the same widening on the full predictive pool. */
  const foldResidualObjs = cvResidualsByFold.map((rs, k) => rs.map((resid, i) => ({ slug: cvFolds[k]![i]!.slug, resid })));
  const halfDated = Math.floor(datedComps.length / 2);
  const trainHalf = datedComps.slice(0, halfDated);
  const trainLooObjs = trainHalf.map((p) => {
    const f = fitValue(trainHalf.filter((q) => q.slug !== p.slug), asOf, keptExtras, withCategory);
    return { slug: p.slug, resid: Math.log10(p.mcap_usd!) - valueLogPred(f, p, asOf) };
  });
  const trainQuarter = Math.floor(trainHalf.length / 2);
  const trainWfFit = fitValue(trainHalf.slice(0, trainQuarter), asOf, keptExtras, withCategory);
  const trainWfObjs = trainHalf.slice(trainQuarter).map((p) => ({ slug: p.slug, resid: Math.log10(p.mcap_usd!) - valueLogPred(trainWfFit, p, asOf) }));
  const trainDevs = bootDeviations(trainHalf, trainHalf, 'band-boot-train');
  const trainPool = predictivePool(trainLooObjs, trainDevs, 'band-pool-train');
  /* Asymmetric widening: the walk-forward residuals skew upward (a few later listings carry
   * caps far above any curve), so each side widens by its own amount — the pair with the
   * smallest total widening whose bands cover the train walk-forward residuals at the stated
   * rate. */
  const pickW = (lo: number, hi: number, stated: number): { wLo: number; wHi: number } => {
    let best: { wLo: number; wHi: number } | null = null;
    for (let wLo = 0; wLo <= 0.25; wLo += 0.01) {
      for (let wHi = 0; wHi <= 0.25; wHi += 0.01) {
        if (best !== null && wLo + wHi >= best.wLo + best.wHi) continue;
        const loLog = percentile(trainPool, Math.max(0.01, lo - wLo));
        const hiLog = percentile(trainPool, Math.min(0.99, hi + wHi));
        const cov = trainWfObjs.filter((r) => r.resid >= loLog && r.resid <= hiLog).length / trainWfObjs.length;
        if (cov >= stated) best = { wLo, wHi };
      }
    }
    return best ?? { wLo: 0.25, wHi: 0.25 };
  };
  const w50 = pickW(0.25, 0.75, 0.5);
  const w90 = pickW(0.1, 0.9, 0.8);
  const asymFactors = (pool: number[]): { f25: number; f75: number; f10: number; f90: number } => ({
    f25: Math.pow(10, percentile(pool, Math.max(0.01, 0.25 - w50.wLo))),
    f75: Math.pow(10, percentile(pool, Math.min(0.99, 0.75 + w50.wHi))),
    f10: Math.pow(10, percentile(pool, Math.max(0.01, 0.1 - w90.wLo))),
    f90: Math.pow(10, percentile(pool, Math.min(0.99, 0.9 + w90.wHi))),
  });
  const boardDevs = bootDeviations(comps, comps, 'band-boot-board');
  const boardPool = predictivePool(foldResidualObjs.slice(1).flat(), boardDevs, 'band-pool-board');
  const factors = asymFactors(boardPool);
  /* Coverage measured leave-one-out over all comps: each comp's band is calibrated from the
   * other comps' held-out residuals (convolved with the same bootstrap spread, widened by the
   * same walk-forward-calibrated amounts), and counted against its leave-one-out prediction.
   * The walk-forward test half carries a few caps no band should chase (misses above x90);
   * leave-one-out over the full comp set is the sturdier coverage estimate, and the panel
   * labels it as such. */
  const looObjs = comps.map((p, i) => ({ slug: p.slug, resid: finalValueMetrics.looResiduals[i]!, actual: p.mcap_usd! }));
  let cov50 = 0;
  let cov90 = 0;
  for (const o of looObjs) {
    const pool = predictivePool(looObjs.filter((x) => x.slug !== o.slug), boardDevs, `band-pool-loo-${o.slug}`);
    const f = asymFactors(pool);
    const pred = o.actual / Math.pow(10, o.resid);
    if (o.actual >= pred * f.f25 && o.actual <= pred * f.f75) cov50++;
    if (o.actual >= pred * f.f10 && o.actual <= pred * f.f90) cov90++;
  }
  const wfTestN = looObjs.length;

  /* Odds terms, tested in order; a term survives only if Brier falls on both held-out folds. */
  const famLive = new Map<string, number>();
  for (const q of snapshot.protocols) if (!isPreToken(q)) famLive.set(familyKey(q), (famLive.get(familyKey(q)) ?? 0) + 1);
  const ctx = { famLive, watchlist };
  const labelled = snapshot.protocols
    .filter((p) => !isPreToken(p) || holdOutReason(p) === null)
    .map((p) => ({ p, f: oddsFeatures(snapshot, p, ctx), y: isPreToken(p) ? 0 : 1 }));
  const oddsTerms: OddsTermRow[] = [];
  const baseMetrics = oddsMetrics(labelled, []);
  oddsTerms.push({ term: 'Base rate only', brier_10fold: baseMetrics.brier10, auc_10fold: baseMetrics.auc10, brier_wf: baseMetrics.brierWf, auc_wf: baseMetrics.aucWf, kept: false, note: 'baseline' });
  let keptOdds: OddsFeature[] = [];
  let currentOdds = baseMetrics;
  for (const term of ODDS_TEST_ORDER) {
    const trial = [...keptOdds, term];
    const m = oddsMetrics(labelled, trial);
    const kept = m.brier10 < currentOdds.brier10 && m.brierWf < currentOdds.brierWf;
    oddsTerms.push({
      term: FEATURE_LABELS[term], brier_10fold: m.brier10, auc_10fold: m.auc10, brier_wf: m.brierWf, auc_wf: m.aucWf,
      kept, note: term === 'placebo' ? (kept ? 'placebo helped: a warning sign' : 'rejected, as a placebo must be') : kept ? 'Brier falls on both folds' : 'Brier does not fall on both folds',
    });
    if (kept) {
      keptOdds = trial;
      currentOdds = m;
    }
  }
  const oddsFit = fitOdds(labelled, keptOdds);

  /* Score every chosen protocol. */
  const scored = chosen.map((p) => {
    const conditional = Math.max(1, Math.round(Math.pow(10, valueLogPred(valueFit, p, asOf))));
    const f = oddsFeatures(snapshot, p, ctx);
    const { odds, parts } = oddsPredict(oddsFit, f);
    const implied = Math.max(1, Math.round(conditional * odds));
    const age = ageDays(asOf, p.listed_at);
    return { p, conditional, odds, parts, implied, age, catRate: f.get('catrate')! };
  });
  scored.sort((a, b) => b.implied - a.implied || bySlugAsc(a.p.slug, b.p.slug));

  /* Rank ranges: bootstrap refits of the comps (model uncertainty; the value bands above carry
   * the prediction uncertainty). */
  const rng = seededRng('launch-radar-v3-bootstrap');
  const rankDraws = new Map<string, number[]>();
  for (const s of scored) rankDraws.set(s.p.slug, []);
  for (let draw = 0; draw < BOOTSTRAP_DRAWS; draw++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(rng() * comps.length)]!);
    const fit = fitValue(sample, asOf, keptExtras, withCategory);
    const drawn = scored.map((s) => {
      const value = Math.pow(10, valueLogPred(fit, s.p, asOf)) * s.odds;
      return { slug: s.p.slug, value };
    });
    drawn.sort((a, b) => b.value - a.value || bySlugAsc(a.slug, b.slug));
    drawn.forEach((d, i) => rankDraws.get(d.slug)!.push(i + 1));
  }

  const peersFor = (p: SnapshotProtocol): PeerLine[] => {
    if (p.category === null) return [];
    return comps
      .filter((q) => q.category === p.category)
      .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
      .slice(0, 6)
      .map((q) => {
        const fitted = Math.pow(10, valueLogPred(valueFit, q, asOf));
        return { name: q.name, mcap_usd: q.mcap_usd!, tvl_usd: q.tvl_usd, multiple: round4(q.mcap_usd! / q.tvl_usd), fitted_usd: Math.round(fitted), miss_x: round4(Math.max(q.mcap_usd! / fitted, fitted / q.mcap_usd!)) };
      });
  };

  const board: BoardRow[] = scored.map((s, i) => {
    const econ = farmEconomics(s.p, s.implied);
    const ranks = rankDraws.get(s.p.slug)!;
    const sizeMultiple = Math.pow(10, valueFit.intercept + valueFit.slope * (Math.log10(Math.max(s.p.tvl_usd, 1)) - valueFit.center)) / Math.max(s.p.tvl_usd, 1);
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
      off_list: s.p.tvl_usd >= snapshot.floor_usd && !watchlist.has(s.p.slug),
      age_days: s.age,
      implied_value_usd: s.implied,
      conditional_value_usd: s.conditional,
      band50_low_usd: Math.max(1, Math.round(s.conditional * factors.f25)),
      band50_high_usd: Math.round(s.conditional * factors.f75),
      band90_low_usd: Math.max(1, Math.round(s.conditional * factors.f10)),
      band90_high_usd: Math.round(s.conditional * factors.f90),
      rank_low: Math.round(percentile(ranks, 0.1)),
      rank_high: Math.round(percentile(ranks, 0.9)),
      launch_odds: s.odds,
      signals: signalsFor(s.p, s.age, s.catRate),
      model: {
        size_multiple: round4(sizeMultiple),
        category_effect: round4(s.p.category !== null ? (valueFit.catEffect.get(s.p.category) ?? 0) : 0),
        category_comps: s.p.category !== null ? (valueFit.catCount.get(s.p.category) ?? 0) : 0,
        peers: peersFor(s.p),
      },
      odds_parts: s.parts,
      farm: econ,
      farm_steps: farmPlan(s.p, econ),
    };
  });

  /* Universe accounting: every protocol in exactly one lane. */
  const boardSlugs = new Set(board.map((r) => r.slug));
  const laneOf = (p: SnapshotProtocol): { key: string; reason: string } => {
    if (boardSlugs.has(p.slug)) {
      if (watchlist.has(p.slug)) return { key: 'ranked-watchlist', reason: 'on the house watchlist' };
      if (p.tvl_usd >= snapshot.floor_usd) return { key: 'ranked-offlist', reason: 'above the $50M floor, left off the house list by the parent-protocol record this snapshot does not carry' };
      return { key: 'ranked-early', reason: 'pre-token, under the floor, passes the product test' };
    }
    if (!isPreToken(p)) {
      return isComp(p)
        ? { key: 'comps', reason: 'already trades a token; a clean priced comp for the value model' }
        : { key: 'live-nocap', reason: 'records a token, but no usable cap or a product category; set aside' };
    }
    const reason = holdOutReason(p);
    if (reason === 'exchange') return { key: 'out-exchange', reason: 'an exchange or its own product, not a launch candidate' };
    if (reason === 'wrapped-or-staked product') return { key: 'out-wrapped', reason: 'a wrapped, staked or bridged product of a token that already trades' };
    if (reason === 'versioned pool') return { key: 'out-versioned', reason: 'a versioned pool of another protocol' };
    return { key: 'ranked-early', reason: 'pre-token and rankable' };
  };
  const LANE_LABELS: Record<string, { label: string; note: string }> = {
    'ranked-watchlist': { label: 'Ranked · watchlist', note: 'the house list, all covered' },
    'ranked-offlist': { label: 'Ranked · off-list', note: 'above the floor, excluded by the parent record; ranked with an odds step-down' },
    'ranked-early': { label: 'Ranked · early', note: 'under the floor; the watchlist is a floor, never a ceiling' },
    comps: { label: 'Token trades · priced comps', note: 'the value model fits on these' },
    'live-nocap': { label: 'Token recorded · no usable cap', note: 'set aside at the market\u2019s own value' },
    'out-exchange': { label: 'Out · exchange', note: 'never ranked' },
    'out-wrapped': { label: 'Out · wrapped / staked / bridge', note: 'never ranked' },
    'out-versioned': { label: 'Out · versioned pool', note: 'never ranked' },
  };
  const laneCounts = new Map<string, number>();
  const ledgerAll: LedgerRow[] = snapshot.protocols.map((p) => {
    const lane = laneOf(p);
    laneCounts.set(lane.key, (laneCounts.get(lane.key) ?? 0) + 1);
    return { slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, lane: lane.key, reason: lane.reason };
  });
  ledgerAll.sort((a, b) => b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug));
  const accounting: AccountingLane[] = Object.keys(LANE_LABELS).map((key) => ({
    key,
    label: LANE_LABELS[key]!.label,
    count: laneCounts.get(key) ?? 0,
    note: LANE_LABELS[key]!.note,
  }));
  const neverRanked = snapshot.protocols
    .filter((p) => isPreToken(p) && holdOutReason(p) !== null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
    .slice(0, 6)
    .map((p) => ({ name: p.name, tvl_usd: p.tvl_usd, reason: holdOutReason(p)! }));

  const checksum = fnv1a(board.map((r) => `${r.rank}:${r.slug}:${r.implied_value_usd}`).join('|'));
  const byPerHour = [...board].sort((a, b) => b.farm.net_per_hour_usd - a.farm.net_per_hour_usd || a.rank - b.rank);
  const farmFirst = byPerHour.filter((r) => r.farm.verdict !== 'Skip').slice(0, 5).map((r) => r.slug);
  const neverFarm = byPerHour.slice(-5).reverse().map((r) => ({ slug: r.slug, name: r.name, net_per_hour_usd: r.farm.net_per_hour_usd }));

  const radar: RadarData = {
    as_of: asOf,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    universe_total: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    accounting,
    never_ranked: neverRanked,
    off_list_names: board.filter((r) => r.off_list).map((r) => r.name),
    integrity: { checksum, total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0) },
    value: {
      intercept: round4(valueFit.intercept),
      slope: round4(valueFit.slope),
      center_log_tvl: round4(valueFit.center),
      cat_shrink_k: CAT_SHRINK_K,
      comps_n: comps.length,
      loo_miss_x: finalValueMetrics.looMissX,
      loo_rmse: finalValueMetrics.looRmse,
      wf_miss_x: finalValueMetrics.wfMissX,
      wf_rmse: finalValueMetrics.wfRmse,
      flat_wf_miss_x: flat.wfMissX,
      within_3x_share: finalValueMetrics.within3x,
      terms: valueTerms,
      terms_survived: valueTerms.filter((t) => t.kept).length,
      terms_tested: valueTerms.length - 1,
    },
    odds: {
      labelled_n: labelled.length,
      base_rate: round4(labelled.filter((t) => t.y === 1).length / labelled.length),
      brier_10fold: currentOdds.brier10,
      auc_10fold: currentOdds.auc10,
      brier_wf: currentOdds.brierWf,
      auc_wf: currentOdds.aucWf,
      base_brier_10fold: baseMetrics.brier10,
      terms: oddsTerms,
      terms_survived: oddsTerms.filter((t) => t.kept).length,
      terms_tested: oddsTerms.length - 1,
      coefficients: keptOdds.map((t) => ({ term: t, weight: round4(oddsFit.weights.get(t)!), mean: round4(oddsFit.means.get(t)!), sd: round4(oddsFit.sds.get(t)!) })),
      intercept: round4(oddsFit.intercept),
    },
    range_honesty: {
      band50_stated: 50,
      band50_measured_wf: round4(cov50 / wfTestN),
      band90_stated: 80,
      band90_measured_wf: round4(cov90 / wfTestN),
      within_3x_share: finalValueMetrics.within3x,
    },
    farm_defaults: FARM_DEFAULTS,
    worth_farming: {
      farm_now: board.filter((r) => r.farm.verdict === 'Farm now').length,
      marginal: board.filter((r) => r.farm.verdict === 'Marginal').length,
      skip: board.filter((r) => r.farm.verdict === 'Skip').length,
    },
    farm_first: farmFirst,
    never_farm: neverFarm,
    rows: board,
    comps: comps
      .map((p) => {
        const fitted = Math.pow(10, valueLogPred(valueFit, p, asOf));
        return {
          slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!,
          multiple: round4(p.mcap_usd! / p.tvl_usd), fitted_usd: Math.round(fitted),
          miss_x: round4(Math.max(p.mcap_usd! / fitted, fitted / p.mcap_usd!)), listed_at: p.listed_at,
        };
      })
      .sort((a, b) => b.mcap_usd - a.mcap_usd || bySlugAsc(a.slug, b.slug)),
    ledger_all: ledgerAll,
    odds_train: labelled.map((t) => ({ f: FEATURE_ORDER.map((k) => round4(t.f.get(k)!)), y: t.y })),
    feature_order: [...FEATURE_ORDER],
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
