'use client';

import { useEffect, useMemo, useState } from 'react';
import type { OkazjaRow } from '@/lib/betclic';
import { useCoupon } from '@/components/CouponProvider';
import { useT } from '@/components/LangProvider';

type Sort = 'balance' | 'p' | 'ev';
interface MatchInfo {
  fixtureId: number;
  match: string;
  kickoff: string;
  fetchedAt: number;
  url: string;
  rows: number;
  error?: string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Okazje z Betclic: zakłady ze wszystkich meczów wysłanych wtyczką, z kursem powyżej fair według modelu. */
export default function OkazjePage() {
  const t = useT();
  const { add, remove, has } = useCoupon();
  const [data, setData] = useState<{ matches: MatchInfo[]; rows: OkazjaRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [minP, setMinP] = useState('60');
  const [onlyValue, setOnlyValue] = useState(true);
  const [perMatch, setPerMatch] = useState('3');
  const [sort, setSort] = useState<Sort>('balance');

  useEffect(() => {
    // średnie sędziów wpisane na stronach meczów
    const referees: Record<string, { y?: string; f?: string }> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) ?? '';
        const m = k.match(/^kuponlab-sedzia-(\d+)$/);
        if (m) referees[m[1]] = JSON.parse(localStorage.getItem(k) ?? '{}');
      }
    } catch {}
    fetch('/api/betclic/okazje', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ referees }) })
      .then((r) => r.json())
      .then(setData)
      .catch((e) => setError(String(e)));
  }, []);

  const fmt = (iso: string | number) =>
    new Intl.DateTimeFormat(t.locale, { timeZone: 'Europe/Warsaw', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

  const shown = useMemo(() => {
    if (!data) return [];
    const minPn = Math.min(95, Math.max(0, parseFloat(minP.replace(',', '.')) || 0)) / 100;
    const cap = Math.max(1, parseInt(perMatch, 10) || 99);
    const key = (r: OkazjaRow) => (sort === 'p' ? r.p : sort === 'ev' ? r.ev : r.kelly);
    const sorted = data.rows.filter((r) => r.p >= minPn && (!onlyValue || r.ev > 0)).sort((x, y) => key(y) - key(x));
    const count = new Map<number, number>();
    return sorted.filter((r) => {
      const c = count.get(r.fixtureId) ?? 0;
      if (c >= cap) return false;
      count.set(r.fixtureId, c + 1);
      return true;
    });
  }, [data, minP, onlyValue, perMatch, sort]);

  return (
    <div className="stack">
      <section className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h1 style={{ margin: 0 }}>{t('Okazje z Betclic')}</h1>
          <span className="tiny muted">{data ? t('{n} meczów z kursami', { n: data.matches.length }) : t('Liczę…')}</span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {t('Zakłady ze wszystkich meczów, które wysłałeś wtyczką z Betclic, z kursem wyższym niż kurs fair według modelu. Średnie sędziów wpisane na stronach meczów są uwzględnione. Kursy się zmieniają – przed meczem wyślij je ponownie.')}
        </p>
      </section>

      {error && <div className="warn small">{error}</div>}

      {data && data.matches.length === 0 && (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>{t('Jak zacząć')}</h2>
          <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
            <li>{t('Zainstaluj wtyczkę z folderu „wtyczka” w katalogu Kursora (instrukcja w pliku wtyczka/INSTRUKCJA.txt).')}</li>
            <li>{t('Otwórz mecz na betclic.pl i kliknij zielony przycisk „Wyślij do Kursora” w prawym dolnym rogu.')}</li>
            <li>{t('Powtórz dla meczów, które Cię interesują – tutaj zobaczysz najlepsze zakłady ze wszystkich naraz.')}</li>
          </ol>
        </section>
      )}

      {data && data.matches.length > 0 && (
        <>
          <section className="card stack">
            <div className="row small" style={{ flexWrap: 'wrap', gap: 10 }}>
              <label htmlFor="ok-minp">{t('Min. szansa modelu')}</label>
              <input id="ok-minp" inputMode="decimal" className="odds" value={minP} onChange={(e) => setMinP(e.target.value)} />
              <span className="muted">%</span>
              <label htmlFor="ok-per">{t('Najwyżej z jednego meczu')}</label>
              <input id="ok-per" inputMode="numeric" className="odds" value={perMatch} onChange={(e) => setPerMatch(e.target.value)} />
              <label className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={onlyValue} onChange={(e) => setOnlyValue(e.target.checked)} />
                {t('tylko kurs powyżej fair')}
              </label>
              <label htmlFor="ok-sort">{t('Kolejność')}</label>
              <select id="ok-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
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

          <section className="card stack">
            <h2 style={{ margin: 0 }}>{t('Mecze z kursami')}</h2>
            <div className="tbl-wrap">
              <table className="tbl">
                <tbody>
                  {data.matches.map((m) => (
                    <tr key={m.fixtureId}>
                      <td className="l">
                        <a href={`/mecz/${m.fixtureId}`} style={{ fontWeight: 600 }}>{m.match}</a>
                        <div className="tiny muted">{fmt(m.kickoff)}</div>
                      </td>
                      <td className="l small muted">
                        {m.error ? t('Nie udało się policzyć: {e}', { e: t(m.error) }) : t('{n} zakładów wycenionych', { n: m.rows })}
                      </td>
                      <td className="small muted">{t('kursy z {time}', { time: fmt(m.fetchedAt) })}</td>
                      <td>
                        <a className="btn small" href={m.url} target="_blank" rel="noreferrer">{t('Betclic ↗')}</a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
