const ALLOWED = new Set(["ASST", "MSTR"]);
const CACHE_MS = 5 * 60_000;

type Quote = { symbol: string; price: number; quotedAt: string };
const cache = new Map<string, { expires: number; quote: Quote }>();

async function fetchQuote(symbol: string): Promise<Quote> {
  const cached = cache.get(symbol);
  if (cached && cached.expires > Date.now()) return cached.quote;
  const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=1d`, {
    headers: { "User-Agent": "Mozilla/5.0" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Quote request failed for ${symbol}.`);
  const payload = await response.json() as { chart?: { result?: { meta?: { regularMarketPrice?: number; regularMarketTime?: number } }[] } };
  const meta = payload.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  if (typeof price !== "number" || !Number.isFinite(price)) throw new Error(`No price returned for ${symbol}.`);
  const quotedAt = meta?.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : new Date().toISOString();
  const quote = { symbol, price, quotedAt };
  cache.set(symbol, { expires: Date.now() + CACHE_MS, quote });
  return quote;
}

export async function GET(request: Request) {
  const symbols = (new URL(request.url).searchParams.get("symbols") ?? "ASST,MSTR")
    .split(",")
    .map((symbol) => symbol.trim().toUpperCase())
    .filter(Boolean);
  if (!symbols.length || symbols.some((symbol) => !ALLOWED.has(symbol))) {
    return Response.json({ error: "Only ASST and MSTR quotes are available." }, { status: 400 });
  }
  try {
    const quotes = await Promise.all(symbols.map((symbol) => fetchQuote(symbol)));
    return Response.json({ quotes });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Quotes could not be loaded." }, { status: 502 });
  }
}
