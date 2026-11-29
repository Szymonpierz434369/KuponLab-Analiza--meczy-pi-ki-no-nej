import { buildAnalysis } from '@/lib/analysis';
import { mapOffers, pairScore, parseBetclicText, teamsFromPage } from '@/lib/betclic';
import { getFixturesByDate, warsawDate } from '@/lib/data';
import { betclicDelete, betclicGet, betclicSave } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * Wtyczka Kursora wysyła tu tekst strony meczu z Betclic (to, co użytkownik ma otwarte w przeglądarce).
 * Szukamy tego meczu w terminarzu ESPN na najbliższe 7 dni i zapisujemy kursy.
 */
export async function POST(req: Request) {
  // Własny nagłówek: zwykła strona internetowa nie może go wysłać bez zgody serwera, wtyczka – tak
  if (req.headers.get('x-kursor') !== '1') return Response.json({ ok: false, message: 'Brak nagłówka wtyczki.' }, { status: 403 });
  let body: { url?: string; title?: string; text?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, message: 'Nieprawidłowe dane.' }, { status: 400 });
  }
  const url = String(body.url ?? '');
  const text = String(body.text ?? '');
  if (!/^https:\/\/(www\.)?betclic\.pl\//.test(url) || text.length < 50 || text.length > 600_000) {
    return Response.json({ ok: false, message: 'To nie wygląda na stronę meczu z Betclic.' }, { status: 400 });
  }
  const teams = teamsFromPage(String(body.title ?? ''), url);
  if (!teams) return Response.json({ ok: false, message: 'Nie rozpoznałem drużyn na tej stronie Betclic.' }, { status: 400 });

  const today = warsawDate();
  let best: { score: number; id: number; date: string; home: string; away: string } | null = null;
  for (let d = 0; d < 7 && !(best && best.score >= 100); d++) {
    let list;
    try {
      list = await getFixturesByDate(shift(today, d), true);
    } catch {
      continue;
    }
    for (const f of list) {
      const score = pairScore(teams.home, teams.away, f.teams.home.name, f.teams.away.name);
      if (score > 0 && (!best || score > best.score)) {
        best = { score, id: f.fixture.id, date: f.fixture.date, home: f.teams.home.name, away: f.teams.away.name };
      }
    }
  }
  if (!best) {
    return Response.json({
      ok: false,
      message: `Nie znalazłem meczu ${teams.home} – ${teams.away} w ligach Kursora na najbliższe 7 dni.`,
    });
  }

  const { offers } = mapOffers(parseBetclicText(text), best.home, best.away);
  if (offers.length === 0) {
    return Response.json({ ok: false, message: 'Na tej stronie nie ma kursów, które model umie wycenić.' });
  }
  betclicSave({ fixtureId: best.id, kickoff: best.date, match: `${best.home} – ${best.away}`, url, text });
  // Liczymy analizę od razu w tle, żeby strona „Okazje” i strona meczu otwierały się szybko
  buildAnalysis(best.id).catch(() => {});
  return Response.json({ ok: true, fixtureId: best.id, match: `${best.home} – ${best.away}`, offers: offers.length });
}

export async function GET(req: Request) {
  const id = Number(new URL(req.url).searchParams.get('fixture'));
  if (!Number.isInteger(id) || id <= 0) return Response.json({ row: null });
  return Response.json({ row: betclicGet(id) ?? null });
}

export async function DELETE(req: Request) {
  const id = Number(new URL(req.url).searchParams.get('fixture'));
  if (Number.isInteger(id) && id > 0) betclicDelete(id);
  return Response.json({ ok: true });
}
