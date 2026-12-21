import { weeklyCalendar } from "./calendar";
import { isIsoDate } from "../providers/types";

const eastern = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });
const feeds = [
  ["MarketWatch", "https://feeds.content.dowjones.io/public/rss/mw_topstories", "www.marketwatch.com"],
  ["Investing.com", "https://www.investing.com/rss/news_25.rss", "www.investing.com"],
  ["Investing.com", "https://www.investing.com/rss/news_14.rss", "www.investing.com"],
] as const;

async function read(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000), next: { revalidate: 300 } });
  if (!response.ok) throw new Error("Feed unavailable");
  return response;
}

async function sentiment(today: string) {
  const response = await read("https://feargreedflow.com/api/fear-greed");
  const { dates, values } = await response.json();
  if (!Array.isArray(dates) || !Array.isArray(values) || dates.length !== values.length) return null;
  for (let index = dates.length - 1; index >= 0; index--) {
    const date = dates[index];
    const score = values[index];
    if (typeof date === "string" && isIsoDate(date) && date <= today && Number.isFinite(score) && score >= 0 && score <= 100) {
      return { date, score: Math.round(score) };
    }
  }
  return null;
}

const topics = [
  ["Trade", /export.control|tariffs?|trade deal|chip access/i],
  ["Strategy", /Morgan Stanley|Goldman Sachs|stock positioning/i],
  ["Rates", /\b(fed|fomc|treasur(?:y|ies)|interest rates?|yields?)\b/i],
  ["Economy", /\b(inflation|payrolls|jobs report|gdp|cpi|tariffs?|pce)\b/i],
  ["US equities", /S&P 500|\b(SPX|Nasdaq|Wall Street|Dow Jones|stock futures|stock.market|US stocks|stocks)\b/i],
  ["Chips", /\b(nvidia|semiconductors?|chips?|TSMC)\b/i],
  ["Energy", /\b(crude|OPEC|oil prices?)\b/i],
  ["Technology", /\b(Microsoft|Apple|Alphabet|Amazon|Meta|Tesla)\b/i],
] as const;

function decode(value: string) {
  return value.trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, code: string) => {
      const point = code.startsWith("x") ? parseInt(code.slice(1), 16) : Number(code);
      return point <= 0x10ffff ? String.fromCodePoint(point) : "";
    }).replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">");
}

async function headlines([source, url, host]: typeof feeds[number], today: string) {
  const xml = await (await read(url)).text();
  return Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/g)).flatMap(([, item]) => {
    const title = decode(item.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
    const link = decode(item.match(/<link>(.*?)<\/link>/)?.[1] ?? "");
    const raw = item.match(/<pubDate>(.*?)<\/pubDate>/)?.[1] ?? "";
    const stamp = Date.parse(/^\d{4}-\d\d-\d\d /.test(raw) ? raw.replace(" ", "T") + "Z" : raw);
    if (!Number.isFinite(stamp) || stamp > Date.now() || eastern.format(stamp) !== today) return [];
    if (!link.startsWith("https://" + host + "/") || !URL.canParse(link)) return [];
    if (/stocks (higher|lower) at close of trade/i.test(title)) return [];
    const match = topics.find(([, pattern]) => pattern.test(title));
    if (!match) return [];
    const priority = /S&P 500|\b(SPX|Fed|Wall Street|Nasdaq|US Senate|US stocks|inflation|payrolls|futures)\b/i.test(title) ? 1 : 0;
    return [{ title, link, source, stamp, topic: match[0], priority }];
  });
}

export async function getPulse() {
  const today = eastern.format(Date.now());
  const [calendar, index, ...groups] = await Promise.all([
    weeklyCalendar(today).catch(() => null), sentiment(today).catch(() => null), ...feeds.map(feed => headlines(feed, today).catch(() => [])),
  ] as const);
  const ranked = groups.flat().sort((a, b) => b.priority - a.priority || b.stamp - a.stamp);
  const unique = ranked.filter((story, i) => ranked.findIndex(other => other.title === story.title || other.link === story.link) === i);
  const distinct = unique.filter((story, i) => unique.findIndex(other => other.topic === story.topic) === i);
  return { calendar, index, today, stories: [...distinct, ...unique.filter(item => !distinct.includes(item))].slice(0, 3) };
}
