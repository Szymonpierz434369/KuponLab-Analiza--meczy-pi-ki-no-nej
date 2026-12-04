import { buildAnalysis } from '@/lib/analysis';
import { betclicIdsFor, mapOffers, parseBetclicText, type OkazjaRow } from '@/lib/betclic';
import { betclicUpcoming } from '@/lib/db';
import { buildModel, offerId, priceOffer } from '@/lib/model';
import { pool } from '@/lib/espn';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';


/**
 * Mecze z kursami z Betclic (wysłanymi wtyczką), które się jeszcze nie zaczęły: „Typy z najwyższą
 * zgodnością” modelu, które da się zagrać na Betclic, z kursem Betclic. Body: { referees: { [fixtureId]: { y?: string, f?: string } } }
 * – średnie sędziego wpisane na stronach meczów (trzymane w przeglądarce).
 */
export async function POST(req: Request) {
  let referees: Record<string, { y?: string; f?: string }> = {};
  try {
    referees = ((await req.json()) as { referees?: typeof referees }).referees ?? {};
  } catch {}
  const num = (s?: string) => {
    const n = parseFloat(String(s ?? '').replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const saved = betclicUpcoming();
  const matches: { fixtureId: number; match: string; kickoff: string; fetchedAt: number; url: string; error?: string; picks: number; missing: string[] }[] = [];
  const rows: OkazjaRow[] = [];
  /** wszystkie zakłady Betclic wycenione modelem (sekcja „Okazje”: kurs powyżej fair) */
  const value: OkazjaRow[] = [];

  await pool(saved, 2, async (s) => {
    try {
      let a = await buildAnalysis(s.fixtureId);
      const ref = referees[s.fixtureId] ?? {};
      const referee = { yellow: num(ref.y), fouls: num(ref.f) };
      if (referee.yellow || referee.fouls) a = { ...a, ...buildModel(a.home, a.away, { referee }) };
      const { offers } = mapOffers(parseBetclicText(s.text), a.home.team.name, a.away.team.name);
      const byId = new Map(offers.map((o) => [offerId(o.spec), o]));
      const labelOf = new Map(a.markets.map((m) => [m.id, m.label]));
      for (const o of offers) {
        const pr = priceOffer(a.home, a.away, a.model, o.spec);
        if (!pr) continue;
        const ev = pr.p * o.odds - 1;
        const id = offerId(o.spec);
        value.push({
          modelLabel: labelOf.get(id) ?? `${o.market}: ${o.label}`,
          fixtureId: s.fixtureId, match: s.match, kickoff: s.kickoff, league: a.fixture.league.name,
          marketId: id, market: o.market, label: o.label, odds: o.odds,
          p: pr.p, fair: 1 / pr.p, ev, kelly: ev / (o.odds - 1), hit: pr.hit,
        });
      }
      const missing: string[] = [];
      for (const pid of a.picks) {
        const m = a.markets.find((x) => x.id === pid);
        if (!m) continue;
        const o = betclicIdsFor(pid).map((id) => byId.get(id)).find(Boolean);
        if (!o) {
          missing.push(m.label);
          continue;
        }
        // szansa liczona dla zakładu dokładnie w wersji Betclic (np. kartki: żółte + czerwone)
        const pr = priceOffer(a.home, a.away, a.model, o.spec);
        if (!pr) continue;
        const ev = pr.p * o.odds - 1;
        rows.push({
          modelLabel: m.label,
          fixtureId: s.fixtureId,
          match: s.match,
          kickoff: s.kickoff,
          league: a.fixture.league.name,
          marketId: offerId(o.spec),
          market: o.market,
          label: o.label,
          odds: o.odds,
          p: pr.p,
          fair: 1 / pr.p,
          ev,
          kelly: ev / (o.odds - 1),
          hit: pr.hit,
        });
      }
      matches.push({ fixtureId: s.fixtureId, match: s.match, kickoff: s.kickoff, fetchedAt: s.fetchedAt, url: s.url, picks: a.picks.length, missing });
    } catch (e) {
      matches.push({ fixtureId: s.fixtureId, match: s.match, kickoff: s.kickoff, fetchedAt: s.fetchedAt, url: s.url, picks: 0, missing: [], error: (e as Error).message });
    }
  });

  matches.sort((x, y) => x.kickoff.localeCompare(y.kickoff));
  return Response.json({ matches, rows, value });
}
