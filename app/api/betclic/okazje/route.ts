import { buildAnalysis } from '@/lib/analysis';
import { mapOffers, parseBetclicText, type OkazjaRow } from '@/lib/betclic';
import { betclicUpcoming } from '@/lib/db';
import { buildModel, offerId, priceOffer } from '@/lib/model';
import { pool } from '@/lib/espn';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';


/**
 * Wszystkie mecze z kursami z Betclic (wysłanymi wtyczką), które się jeszcze nie zaczęły:
 * każdy zakład wyceniony modelem. Body: { referees: { [fixtureId]: { y?: string, f?: string } } }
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
  const matches: { fixtureId: number; match: string; kickoff: string; fetchedAt: number; url: string; error?: string; rows: number }[] = [];
  const rows: OkazjaRow[] = [];

  await pool(saved, 2, async (s) => {
    try {
      let a = await buildAnalysis(s.fixtureId);
      const ref = referees[s.fixtureId] ?? {};
      const referee = { yellow: num(ref.y), fouls: num(ref.f) };
      if (referee.yellow || referee.fouls) a = { ...a, ...buildModel(a.home, a.away, { referee }) };
      const { offers } = mapOffers(parseBetclicText(s.text), a.home.team.name, a.away.team.name);
      let n = 0;
      for (const o of offers) {
        const pr = priceOffer(a.home, a.away, a.model, o.spec);
        if (!pr) continue;
        n++;
        const ev = pr.p * o.odds - 1;
        rows.push({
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
      matches.push({ fixtureId: s.fixtureId, match: s.match, kickoff: s.kickoff, fetchedAt: s.fetchedAt, url: s.url, rows: n });
    } catch (e) {
      matches.push({ fixtureId: s.fixtureId, match: s.match, kickoff: s.kickoff, fetchedAt: s.fetchedAt, url: s.url, rows: 0, error: (e as Error).message });
    }
  });

  matches.sort((x, y) => x.kickoff.localeCompare(y.kickoff));
  return Response.json({ matches, rows });
}
