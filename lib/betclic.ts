import type { OfferSpec, OfferStat } from './model';

// Odczyt kursów z tekstu strony meczu Betclic skopiowanego w przeglądarce (Ctrl+A, Ctrl+C).
// Aplikacja nic nie pobiera z Betclic sama – działa wyłącznie na tekście wklejonym przez użytkownika.

export interface RawOffer {
  market: string;
  label: string;
  odds: number;
}

export interface Offer extends RawOffer {
  spec: OfferSpec;
}

const ODDS = /^\d{1,4}(,\d{1,2})?$/;

/** Rozbija tekst strony na pary (rynek, wybór, kurs). */
export function parseBetclicText(text: string): RawOffer[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const out: RawOffer[] = [];
  const seen = new Set<string>();
  let market = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (ODDS.test(l) || l === '-') continue; // kurs bez etykiety (np. liczba zakładów) – pomijamy
    const next = lines[i + 1];
    if (next === '-') {
      i++; // zawieszony kurs („-”) – pomijamy wybór, rynek zostaje
      continue;
    }
    if (next && ODDS.test(next)) {
      const odds = parseFloat(next.replace(',', '.'));
      const key = `${market}|${l}`;
      if (market && odds > 1 && !seen.has(key)) {
        seen.add(key);
        out.push({ market, label: l, odds });
      }
      i++;
    } else {
      market = l;
    }
  }
  return out;
}

export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/\((opta|z dogrywka|bez dogrywki|reg\. czas|z wylaczeniem dogrywki)\)/g, '')
    .replace(/[^a-z0-9.,/+\- ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Podobieństwo nazw drużyn z ESPN i Betclic (np. „Marseille” / „Marsylia”, „Lech Poznan” / „Lech Poznań”). */
export function similarity(a: string, b: string): number {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 100;
  if (x.includes(y) || y.includes(x)) return 50 + Math.min(x.length, y.length);
  let best = 0;
  for (const tx of x.split(' ')) {
    for (const ty of y.split(' ')) {
      let k = 0;
      while (k < tx.length && k < ty.length && tx[k] === ty[k]) k++;
      if (k >= 3) best = Math.max(best, k);
    }
  }
  return best;
}

/** Która drużyna: gospodarze (h), goście (a) albo nie wiadomo. */
function sideOf(name: string, home: string, away: string): 'h' | 'a' | null {
  const sh = similarity(name, home);
  const sa = similarity(name, away);
  if (sh === sa) return null;
  return sh > sa ? 'h' : 'a';
}

const lineOf = (label: string): { op: 'o' | 'u'; line: number } | null => {
  const m = norm(label).match(/^(powyzej|ponizej) (\d+(?:[.,]\d+)?)$/);
  if (!m) return null;
  return { op: m[1] === 'powyzej' ? 'o' : 'u', line: parseFloat(m[2].replace(',', '.')) };
};

// Rynki „powyżej/poniżej”: nagłówek bez nazwy drużyny → [statystyka, nagłówek z drużyną po „ - ”]
const OU_MARKETS: { re: RegExp; stat: OfferStat; team: boolean; skip?: boolean }[] = [
  { re: /^gole powyzej\/ponizej$/, stat: 'g', team: false },
  { re: /^liczba goli - 1\. polowa$/, stat: 'ht', team: false },
  { re: /^(gole|liczba goli) - [12]\. polowa$/, stat: 'g', team: false, skip: true },
  { re: /^liczba goli - (.+)$/, stat: 'g', team: true },
  // tylko łączne gole w 1. połowie; „1. połowa Gole - Drużyna” (gole jednej drużyny) model nie liczy
  { re: /^(1\.|pierwsza) polowa( -)? (gole|liczba goli|bramki)( powyzej\/ponizej)?$/, stat: 'ht', team: false },
  { re: /^rzuty rozne$/, stat: 'c', team: false },
  { re: /^rzuty rozne - (.+)$/, stat: 'c', team: true },
  { re: /^liczba kartek$/, stat: 'k', team: false },
  { re: /^kartki - (.+)$/, stat: 'k', team: true },
  { re: /^liczba celnych strzalow w meczu$/, stat: 's', team: false },
  { re: /^liczba celnych strzalow w meczu - (.+)$/, stat: 's', team: true },
  { re: /^liczba strzalow w meczu$/, stat: 'sh', team: false },
  { re: /^liczba strzalow w meczu - (.+)$/, stat: 'sh', team: true },
  { re: /^liczba fauli w meczu$/, stat: 'f', team: false },
  { re: /^liczba fauli - (.+)$/, stat: 'f', team: true },
];

/**
 * Przypisuje oferty Betclic do zdarzeń modelu. `home`/`away` = nazwy drużyn z ESPN.
 * Zwraca rozpoznane oferty i liczbę pominiętych (rynki, których model nie liczy, np. strzelcy).
 */
export function mapOffers(raw: RawOffer[], home: string, away: string): { offers: Offer[]; skipped: number } {
  // Nazwy drużyn wg Betclic – z rynku 1X2 (kolejność: gospodarze, remis, goście)
  let bh = home;
  let ba = away;
  const res = raw.filter((r) => /^wynik meczu$/.test(norm(r.market)));
  if (res.length === 3 && norm(res[1].label) === 'remis') {
    bh = res[0].label;
    ba = res[2].label;
  }
  const side = (name: string) => {
    const n = norm(name);
    if (n === norm(bh)) return 'h';
    if (n === norm(ba)) return 'a';
    return sideOf(name, home, away) ?? sideOf(name, bh, ba);
  };

  const offers: Offer[] = [];
  const keys = new Set<string>();
  let skipped = 0;
  const push = (r: RawOffer, spec: OfferSpec) => {
    const k = JSON.stringify(spec);
    if (keys.has(k)) return;
    keys.add(k);
    offers.push({ ...r, spec });
  };

  for (const r of raw) {
    const mk = norm(r.market);
    const lb = norm(r.label);

    if (mk === 'wynik meczu') {
      if (lb === 'remis') push(r, { kind: 'res', pick: 'X' });
      else {
        const s = side(r.label);
        if (s) push(r, { kind: 'res', pick: s === 'h' ? '1' : '2' });
        else skipped++;
      }
      continue;
    }
    if (mk === 'podwojna szansa') {
      const parts = r.label.split(/\s+lub\s+/i);
      if (parts.length === 2) {
        const ps = parts.map((x) => (norm(x) === 'remis' ? 'X' : side(x) === 'h' ? '1' : side(x) === 'a' ? '2' : null));
        const pick = ps.includes(null) ? null : ([...ps].sort((a, b) => '1X2'.indexOf(a!) - '1X2'.indexOf(b!)).join('') as '1X' | 'X2' | '12');
        if (pick && ['1X', 'X2', '12'].includes(pick)) {
          push(r, { kind: 'res', pick });
          continue;
        }
      }
      skipped++;
      continue;
    }
    if (mk === 'oba zespoly strzela gola' && (lb === 'tak' || lb === 'nie')) {
      push(r, { kind: 'btts', yes: lb === 'tak' });
      continue;
    }
    if (mk === 'czerwona kartka' && (lb === 'tak' || lb === 'nie')) {
      push(r, { kind: 'red', yes: lb === 'tak' });
      continue;
    }

    const ln = lineOf(r.label);
    const def = ln ? OU_MARKETS.find((d) => d.re.test(mk)) : undefined;
    if (!ln || !def || def.skip) {
      skipped++;
      continue;
    }
    let s: 't' | 'h' | 'a' = 't';
    if (def.team) {
      const team = mk.match(def.re)![1];
      const t = side(team);
      if (!t) {
        skipped++;
        continue;
      }
      s = t;
    }
    push(r, { kind: 'ou', stat: def.stat, side: s, op: ln.op, line: ln.line });
  }
  return { offers, skipped };
}

/** Nazwy drużyn z tytułu strony Betclic („0-0 Obstawianie Sassuolo - Napoli | …”) albo z adresu (…/sassuolo-napoli-m123). */
export function teamsFromPage(title: string, url: string): { home: string; away: string } | null {
  const t = title.match(/Obstawianie\s+(.+?)\s+-\s+(.+?)\s*\|/);
  if (t) return { home: t[1].trim(), away: t[2].trim() };
  const m = url.match(/\/([a-z0-9-]+)-m\d+/);
  if (!m) return null;
  const parts = m[1].split('-');
  if (parts.length < 2) return null;
  // bez tytułu nie wiadomo, gdzie kończy się nazwa gospodarzy – dzielimy w połowie (dopasowanie i tak sprawdza podobieństwo)
  const k = Math.ceil(parts.length / 2);
  return { home: parts.slice(0, k).join(' '), away: parts.slice(k).join(' ') };
}

/** Jak bardzo para drużyn z Betclic pasuje do pary z ESPN (0 = wcale). Obie nazwy muszą się zgadzać. */
export function pairScore(bh: string, ba: string, home: string, away: string): number {
  const a = similarity(bh, home);
  const b = similarity(ba, away);
  return a >= 3 && b >= 3 ? a + b : 0;
}

/** Jeden zakład z Betclic wyceniony modelem (strona „Okazje”). */
export interface OkazjaRow {
  /** nazwa typu w modelu (np. „Rożne powyżej 8.5”) */
  modelLabel: string;
  fixtureId: number;
  match: string;
  kickoff: string;
  league: string;
  marketId: string;
  market: string;
  label: string;
  odds: number;
  p: number;
  fair: number;
  ev: number;
  kelly: number;
  hit: number | null;
}

/**
 * Id zakładów Betclic, którym odpowiada typ modelu. Kartki u bukmachera to żółte + czerwone, więc
 * „żółte powyżej X” z modelu pokrywa się z „kartki powyżej X” (wchodzi zawsze, gdy wejdzie typ modelu).
 */
export function betclicIdsFor(pickId: string): string[] {
  const y = pickId.match(/^(h|a)?y-o(\d+\.5)$/);
  if (y) return [`${y[1] ?? ''}k-o${y[2]}`];
  return [pickId];
}
