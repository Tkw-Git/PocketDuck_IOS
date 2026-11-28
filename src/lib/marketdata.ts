// Live prices and FX. Pure fetch code: used by the app directly and by the Cloudflare Worker.
// Symbols: Yahoo symbols ("1155.KL", "VOO", "AAPL"), "cg:<coingecko id>" for crypto, "metal:XAU" for gold (MYR per gram).
// Internal ids use a "prefix:" form that no exchange ticker uses, so they never collide with a real
// symbol (the NYSE has a stock whose ticker is GOLD).

export const GOLD_SYMBOL = 'metal:XAU';
/** Gold's id before fix round 1. Rewritten to GOLD_SYMBOL on startup and after a restore. */
export const LEGACY_GOLD_SYMBOL = 'GOLD';
export const isGoldSymbol = (s: string) => s === GOLD_SYMBOL;
/** Unique key for a search result: the same ticker can come back from two exchanges or sources. */
export const resultKey = (r: { symbol: string; exchange: string | null }) => `${r.symbol}|${r.exchange ?? ''}`;

export interface Quote {
  symbol: string;
  price: number; // in `currency`
  currency: string;
  price_myr: number;
  change_pct: number | null; // day change as a ratio (0.012 = +1.2%)
  as_of: string;
}

export interface SymbolResult {
  symbol: string;
  name: string;
  exchange: string | null;
  asset_class: 'stock' | 'crypto' | 'gold';
  currency: string | null;
}

const UA = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) PocketDuck/0.1', Accept: 'application/json' };
const TROY_OUNCE_GRAMS = 31.1034768;

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
  return res.json();
}

// Minor-unit quotes from some exchanges (London pence, Johannesburg cents, Tel Aviv agorot).
function normaliseCurrency(price: number, currency: string): { price: number; currency: string } {
  if (currency === 'GBp' || currency === 'GBX') return { price: price / 100, currency: 'GBP' };
  if (currency === 'ZAc') return { price: price / 100, currency: 'ZAR' };
  if (currency === 'ILA') return { price: price / 100, currency: 'ILS' };
  return { price, currency: currency.toUpperCase() };
}

export async function yahooQuote(symbol: string): Promise<{ price: number; currency: string; change_pct: number | null }> {
  const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`);
  const meta = j?.chart?.result?.[0]?.meta;
  const raw = meta?.regularMarketPrice;
  if (typeof raw !== 'number') throw new Error(`No price for ${symbol}`);
  const prev = meta.chartPreviousClose ?? meta.previousClose;
  const { price, currency } = normaliseCurrency(raw, meta.currency ?? 'USD');
  return { price, currency, change_pct: typeof prev === 'number' && prev > 0 ? raw / prev - 1 : null };
}

/** Daily closes for sparklines. */
export async function yahooHistory(symbol: string, range: '1mo' | '6mo' | '1y' = '1mo'): Promise<{ t: number; close: number }[]> {
  const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`);
  const r = j?.chart?.result?.[0];
  const ts: number[] = r?.timestamp ?? [];
  const closes: (number | null)[] = r?.indicators?.quote?.[0]?.close ?? [];
  return ts.map((t, i) => ({ t: t * 1000, close: closes[i] as number })).filter((p) => typeof p.close === 'number');
}

/** ~30 days of daily prices for any supported symbol (in its quote currency; gold in USD/oz shape is fine for a sparkline). */
export async function priceHistory(symbol: string): Promise<number[]> {
  if (symbol.startsWith('cg:')) {
    const j = await getJson(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(symbol.slice(3))}/market_chart?vs_currency=myr&days=30&interval=daily`);
    return ((j?.prices ?? []) as [number, number][]).map((p) => p[1]);
  }
  return (await yahooHistory(isGoldSymbol(symbol) ? 'GC=F' : symbol)).map((p) => p.close);
}

export async function yahooSearch(q: string): Promise<SymbolResult[]> {
  const j = await getJson(
    `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0&listsCount=0`,
  );
  const quotes: any[] = j?.quotes ?? [];
  return quotes
    .filter((x) => x.symbol && ['EQUITY', 'ETF', 'MUTUALFUND', 'INDEX'].includes(x.quoteType))
    .map((x) => ({
      symbol: x.symbol as string,
      name: (x.shortname || x.longname || x.symbol) as string,
      exchange: (x.exchDisp || x.exchange || null) as string | null,
      asset_class: 'stock' as const,
      currency: null,
    }))
    // Bursa first for a Malaysia-first app.
    .sort((a, b) => Number(b.symbol.endsWith('.KL')) - Number(a.symbol.endsWith('.KL')));
}

export async function coingeckoSearch(q: string): Promise<SymbolResult[]> {
  const j = await getJson(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`);
  return ((j?.coins ?? []) as any[]).slice(0, 8).map((c) => ({
    symbol: `cg:${c.id}`,
    name: `${c.name} (${String(c.symbol).toUpperCase()})`,
    exchange: 'Crypto',
    asset_class: 'crypto' as const,
    currency: 'MYR',
  }));
}

export async function coingeckoPrices(ids: string[]): Promise<Map<string, { myr: number; change_pct: number | null }>> {
  const out = new Map<string, { myr: number; change_pct: number | null }>();
  if (!ids.length) return out;
  const j = await getJson(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids.map(encodeURIComponent).join(',')}&vs_currencies=myr&include_24hr_change=true`,
  );
  for (const id of ids) {
    const r = j?.[id];
    if (r && typeof r.myr === 'number') out.set(id, { myr: r.myr, change_pct: typeof r.myr_24h_change === 'number' ? r.myr_24h_change / 100 : null });
  }
  return out;
}

/**
 * Free, keyless daily rates for 200+ currencies (the source Pip uses), with a mirror: 1 MYR in each currency.
 * Covers what the ECB list lacks (TWD, VND …) and works from the browser, where Yahoo is blocked.
 */
export const CURRENCY_API_URLS = [
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/myr.min.json',
  'https://latest.currency-api.pages.dev/v1/currencies/myr.min.json',
];

/** 1 unit of `code` in MYR. Frankfurter (ECB) first, then the free currency API, Yahoo last. */
export async function fxToMyr(code: string): Promise<number> {
  const c = code.toUpperCase();
  if (c === 'MYR') return 1;
  try {
    const j = await getJson(`https://api.frankfurter.dev/v1/latest?base=${c}&symbols=MYR`);
    const r = j?.rates?.MYR;
    if (typeof r === 'number' && r > 0) return r;
  } catch {
    // fall through
  }
  for (const url of CURRENCY_API_URLS) {
    try {
      const per = (await getJson(url))?.myr?.[c.toLowerCase()];
      if (typeof per === 'number' && per > 0) return 1 / per;
    } catch {
      // try the mirror
    }
  }
  const y = await yahooQuote(`${c}MYR=X`);
  return y.price;
}

export async function searchSymbols(q: string): Promise<SymbolResult[]> {
  const query = q.trim();
  if (!query) return [];
  const gold: SymbolResult[] = /^(gold|emas|xau)/i.test(query)
    ? [{ symbol: GOLD_SYMBOL, name: 'Gold (per gram, 999)', exchange: 'Spot', asset_class: 'gold', currency: 'MYR' }]
    : [];
  const [stocks, crypto] = await Promise.allSettled([yahooSearch(query), coingeckoSearch(query)]);
  return dedupeResults([
    ...gold,
    ...(stocks.status === 'fulfilled' ? stocks.value : []),
    ...(crypto.status === 'fulfilled' ? crypto.value.slice(0, 4) : []),
  ]);
}

export function dedupeResults(rs: SymbolResult[]): SymbolResult[] {
  const seen = new Set<string>();
  return rs.filter((r) => {
    const k = resultKey(r);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Fetch quotes for many symbols. Failures are skipped (the caller keeps the cached price). */
export async function getQuotes(symbols: string[]): Promise<{ quotes: Quote[]; fx: Record<string, number>; errors: string[] }> {
  const asOf = new Date().toISOString();
  const errors: string[] = [];
  const fx: Record<string, number> = { MYR: 1 };
  const rate = async (cur: string) => {
    if (fx[cur] === undefined) fx[cur] = await fxToMyr(cur);
    return fx[cur];
  };
  const quotes: Quote[] = [];
  const unique = [...new Set(symbols)];

  const cg = unique.filter((s) => s.startsWith('cg:')).map((s) => s.slice(3));
  if (cg.length) {
    try {
      const prices = await coingeckoPrices(cg);
      for (const [id, p] of prices) quotes.push({ symbol: `cg:${id}`, price: p.myr, currency: 'MYR', price_myr: p.myr, change_pct: p.change_pct, as_of: asOf });
    } catch (e) {
      errors.push(`crypto: ${(e as Error).message}`);
    }
  }

  const others = unique.filter((s) => !s.startsWith('cg:'));
  await Promise.all(
    others.map(async (s) => {
      try {
        if (isGoldSymbol(s)) {
          const g = await yahooQuote('GC=F'); // USD per troy ounce
          const perGram = (g.price * (await rate(g.currency))) / TROY_OUNCE_GRAMS;
          quotes.push({ symbol: GOLD_SYMBOL, price: perGram, currency: 'MYR', price_myr: perGram, change_pct: g.change_pct, as_of: asOf });
          return;
        }
        const y = await yahooQuote(s);
        quotes.push({ symbol: s, price: y.price, currency: y.currency, price_myr: y.price * (await rate(y.currency)), change_pct: y.change_pct, as_of: asOf });
      } catch (e) {
        errors.push(`${s}: ${(e as Error).message}`);
      }
    }),
  );
  return { quotes, fx, errors };
}

/** Symbol as shown to the user: internal prefixes removed ("cg:bitcoin" -> "bitcoin", "metal:XAU" -> "XAU"). */
export const displaySymbol = (s: string) => s.replace(/^(cg|metal):/, '');
