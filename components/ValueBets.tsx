'use client';

import { useMemo, useState } from 'react';
import type { OkazjaRow } from '@/lib/betclic';
import { useCoupon } from './CouponProvider';
import { useT } from './LangProvider';

type Sort = 'balance' | 'p' | 'ev';
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Okazje: zakłady Betclic z kursem wyższym niż kurs fair według modelu (ze wszystkich wysłanych meczów). */
export default function ValueBets({ rows }: { rows: OkazjaRow[] }) {
  const t = useT();
  const { add, remove, has } = useCoupon();
  const [minP, setMinP] = useState('60');
  const [onlyValue, setOnlyValue] = useState(true);
  const [perMatch, setPerMatch] = useState('3');
  const [sort, setSort] = useState<Sort>('balance');
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(t.locale, { timeZone: 'Europe/Warsaw', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

  const shown = useMemo(() => {
    const minPn = Math.min(95, Math.max(0, parseFloat(minP.replace(',', '.')) || 0)) / 100;
    const cap = Math.max(1, parseInt(perMatch, 10) || 99);
    const key = (r: OkazjaRow) => (sort === 'p' ? r.p : sort === 'ev' ? r.ev : r.kelly);
    const sorted = rows.filter((r) => r.p >= minPn && (!onlyValue || r.ev > 0)).sort((x, y) => key(y) - key(x));
    const count = new Map<number, number>();
    return sorted.filter((r) => {
      const c = count.get(r.fixtureId) ?? 0;
      if (c >= cap) return false;
      count.set(r.fixtureId, c + 1);
      return true;
    });
  }, [rows, minP, onlyValue, perMatch, sort]);

  return (
    <section className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: 0 }}>{t('Okazje: kurs Betclic powyżej fair')}</h2>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {t('Wszystkie zakłady z wysłanych meczów, nie tylko typy z najwyższą zgodnością: tu liczy się to, że Betclic płaci więcej, niż zakład jest wart według modelu.')}
      </p>
      <div className="row small" style={{ flexWrap: 'wrap', gap: 10 }}>
        <label htmlFor="vb-minp">{t('Min. szansa modelu')}</label>
        <input id="vb-minp" inputMode="decimal" className="odds" value={minP} onChange={(e) => setMinP(e.target.value)} />
        <span className="muted">%</span>
        <label htmlFor="vb-per">{t('Najwyżej z jednego meczu')}</label>
        <input id="vb-per" inputMode="numeric" className="odds" value={perMatch} onChange={(e) => setPerMatch(e.target.value)} />
        <label className="row" style={{ gap: 6 }}>
          <input type="checkbox" checked={onlyValue} onChange={(e) => setOnlyValue(e.target.checked)} />
          {t('tylko kurs powyżej fair')}
        </label>
        <label htmlFor="vb-sort">{t('Kolejność')}</label>
        <select id="vb-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="balance">{t('szansa i przewaga razem')}</option>
          <option value="p">{t('najwyższa szansa')}</option>
          <option value="ev">{t('największa przewaga')}</option>
        </select>
      </div>
      {shown.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          {t('Żaden wczytany kurs nie spełnia warunków. Obniż minimalną szansę albo wyłącz filtr „tylko kurs powyżej fair”.')}
        </p>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th className="l">{t('Mecz')}</th>
                <th className="l">{t('Zakład na Betclic')}</th>
                <th>{t('Kurs')}</th>
                <th>{t('Kurs fair')}</th>
                <th>{t('Szansa')}</th>
                <th>{t('Przewaga')}</th>
                <th>{t('Historia')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const on = has(r.fixtureId, r.marketId);
                return (
                  <tr key={`${r.fixtureId}-${r.marketId}`}>
                    <td className="l">
                      <a href={`/mecz/${r.fixtureId}`} style={{ fontWeight: 600 }}>{r.match}</a>
                      <div className="tiny muted">{fmt(r.kickoff)} · {t(r.league)}</div>
                    </td>
                    <td className="l">
                      <div style={{ fontWeight: 600 }}>{r.label}</div>
                      <div className="tiny muted">{r.market}</div>
                    </td>
                    <td style={{ fontWeight: 700 }}>{r.odds.toFixed(2)}</td>
                    <td className="muted">{r.fair.toFixed(2)}</td>
                    <td>{pct(r.p)}</td>
                    <td className={r.ev > 0 ? 'val-pos' : 'val-neg'}>{r.ev > 0 ? '+' : ''}{Math.round(r.ev * 100)}%</td>
                    <td className="muted">{r.hit === null ? '–' : pct(r.hit)}</td>
                    <td>
                      <button
                        type="button"
                        className={`btn small ${on ? 'primary' : ''}`}
                        onClick={() =>
                          on
                            ? remove(r.fixtureId, r.marketId)
                            : add({ fixtureId: r.fixtureId, match: r.match, kickoff: r.kickoff, marketId: r.marketId, label: `${r.market}: ${r.label}`, p: r.p, hit: r.hit, odds: r.odds })
                        }
                      >
                        {on ? t('✓ Na kuponie') : t('+ Kupon')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {shown.some((r) => r.ev > 0.3) && (
        <p className="tiny muted" style={{ margin: 0 }}>
          {t('Przewaga powyżej 30% przed meczem zdarza się rzadko. Zwykle znaczy, że model czegoś nie wie (skład, kontuzje, motywacja, nietypowy sędzia) – sprawdź to, zanim uznasz kurs za okazję.')}
        </p>
      )}
    </section>
  );
}
