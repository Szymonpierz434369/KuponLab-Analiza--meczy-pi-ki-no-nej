import { toTeamMatch } from './stats';
import type { ApiFixture } from './types';

type Side = 'h' | 'a' | 't';
type Key = 'corners' | 'yellow' | 'red' | 'sot' | 'shots' | 'fouls';

/**
 * Rozlicza zdarzenie (id z lib/model.ts) na faktycznym wyniku zakończonego meczu.
 * true = weszło, false = nie weszło, null = brak danych (np. mecz bez statystyk).
 */
export function settleMarket(id: string, T: ApiFixture): boolean | null {
  const gh = T.goals.home ?? 0;
  const ga = T.goals.away ?? 0;
  const tot = gh + ga;
  const hh = T.score.halftime.home;
  const ha = T.score.halftime.away;
  const m = toTeamMatch(T, T.teams.home.id);
  const stat = (k: Key, side: Side): number | null => {
    if (!m.hasStats) return null;
    const h = m.for[k];
    const a = m.against[k];
    if (h === null || a === null) return null;
    return side === 'h' ? h : side === 'a' ? a : h + a;
  };
  const line = Number((id.match(/(\d+\.5)$/) || [])[1]);
  const cmp = (v: number | null, op: 'o' | 'u') => (v === null ? null : op === 'o' ? v > line : v < line);

  switch (id) {
    case '1': return gh > ga;
    case 'X': return gh === ga;
    case '2': return gh < ga;
    case '1X': return gh >= ga;
    case 'X2': return gh <= ga;
    case '12': return gh !== ga;
    case 'btts': return gh > 0 && ga > 0;
    case 'btts-no': return !(gh > 0 && ga > 0);
    case 'red':
    case 'red-no': {
      const r = stat('red', 't');
      return r === null ? null : (r > 0) === (id === 'red');
    }
  }
  // Ogólny zapis linii (także z ofert Betclic): [h|a]<stat>-<o|u><linia>, np. „hk-u2.5”, „sh-o24.5”
  const g = id.match(/^(h|a)?(c|k|y|s|sh|f)-(o|u)\d+\.5$/);
  if (g) {
    const side: Side = (g[1] as Side) ?? 't';
    const op = g[3] as 'o' | 'u';
    if (g[2] === 'k') {
      const y = stat('yellow', side);
      const r = stat('red', side);
      return cmp(y === null || r === null ? null : y + r, op);
    }
    const key = ({ c: 'corners', y: 'yellow', s: 'sot', sh: 'shots', f: 'fouls' } as const)[g[2] as 'c' | 'y' | 's' | 'sh' | 'f'];
    return cmp(stat(key, side), op);
  }
  const gl = id.match(/^(?:(h|a)-)?(o|u)\d+\.5$/);
  if (gl) return cmp(gl[1] === 'h' ? gh : gl[1] === 'a' ? ga : tot, gl[2] as 'o' | 'u');
  if (/^ht-(o|u)\d+\.5$/.test(id)) return hh === null || ha === null ? null : cmp(hh + ha, id[3] as 'o' | 'u');
  const prefix = id.replace(/\d+\.5$/, '');
  const rules: Record<string, () => boolean | null> = {
    o: () => cmp(tot, 'o'),
    u: () => cmp(tot, 'u'),
    'h-o': () => cmp(gh, 'o'),
    'a-o': () => cmp(ga, 'o'),
    'ht-o': () => (hh === null || ha === null ? null : cmp(hh + ha, 'o')),
    'c-o': () => cmp(stat('corners', 't'), 'o'),
    'c-u': () => cmp(stat('corners', 't'), 'u'),
    'hc-o': () => cmp(stat('corners', 'h'), 'o'),
    'ac-o': () => cmp(stat('corners', 'a'), 'o'),
    'y-o': () => cmp(stat('yellow', 't'), 'o'),
    'y-u': () => cmp(stat('yellow', 't'), 'u'),
    'hy-o': () => cmp(stat('yellow', 'h'), 'o'),
    'ay-o': () => cmp(stat('yellow', 'a'), 'o'),
    's-o': () => cmp(stat('sot', 't'), 'o'),
    'hs-o': () => cmp(stat('sot', 'h'), 'o'),
    'as-o': () => cmp(stat('sot', 'a'), 'o'),
    'sh-o': () => cmp(stat('shots', 't'), 'o'),
    'f-o': () => cmp(stat('fouls', 't'), 'o'),
    'f-u': () => cmp(stat('fouls', 't'), 'u'),
    'hf-o': () => cmp(stat('fouls', 'h'), 'o'),
    'af-o': () => cmp(stat('fouls', 'a'), 'o'),
  };
  return rules[prefix] ? rules[prefix]() : null;
}
