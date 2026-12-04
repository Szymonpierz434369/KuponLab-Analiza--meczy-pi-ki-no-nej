'use client';

import { useEffect, useMemo, useState } from 'react';
import type { OkazjaRow } from '@/lib/betclic';
import { useCoupon } from '@/components/CouponProvider';
import { useT } from '@/components/LangProvider';
import ValueBets from '@/components/ValueBets';

interface MatchInfo {
  fixtureId: number;
  match: string;
  kickoff: string;
  fetchedAt: number;
  url: string;
  picks: number;
  missing: string[];
  error?: string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** „Typy z najwyższą zgodnością” ze wszystkich meczów wysłanych wtyczką, które są na Betclic, z kursem Betclic od progu (domyślnie 1,20). */
export default function OkazjePage() {
  const t = useT();
  const { add, remove, has } = useCoupon();
  const [data, setData] = useState<{ matches: MatchInfo[]; rows: OkazjaRow[]; value: OkazjaRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [minOdds, setMinOdds] = useState('1,20');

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

  const minO = parseFloat(minOdds.replace(',', '.')) || 1;
  const shown = useMemo(
    () => (data?.rows ?? []).filter((r) => r.odds >= minO - 1e-9).sort((x, y) => y.p - x.p),
    [data, minO],
  );
  const tooLow = (data?.rows.length ?? 0) - shown.length;
  const missing = (data?.matches ?? []).reduce((n, m) => n + m.missing.length, 0);

  return (
    <div className="stack">
      <section className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h1 style={{ margin: 0 }}>{t('Typy z najwyższą zgodnością na Betclic')}</h1>
          <span className="tiny muted">{data ? t('{n} meczów z kursami', { n: data.matches.length }) : t('Liczę…')}</span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {t('Typy z najwyższą zgodnością ze wszystkich meczów, które wysłałeś wtyczką z Betclic – tylko te, które można zagrać na Betclic, z kursem Betclic od wybranego progu. Średnie sędziów wpisane na stronach meczów są uwzględnione. Kursy się zmieniają – przed meczem wyślij je ponownie.')}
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
              <label htmlFor="ok-odds">{t('Kurs Betclic od')}</label>
              <input id="ok-odds" inputMode="decimal" className="odds" value={minOdds} onChange={(e) => setMinOdds(e.target.value)} />
              <span className="tiny muted">
                {t('{n} typów z kursem od progu', { n: shown.length })}
                {tooLow > 0 ? ` · ${t('{n} z niższym kursem ukrytych', { n: tooLow })}` : ''}
                {missing > 0 ? ` · ${t('{n} typów nie ma na Betclic', { n: missing })}` : ''}
              </span>
            </div>
            {shown.length === 0 ? (
              <p className="small muted" style={{ margin: 0 }}>
                {t('Żaden typ z najwyższą zgodnością nie ma na Betclic kursu od tego progu. Obniż próg albo wyślij kursy kolejnych meczów.')}
              </p>
            ) : (
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th className="l">{t('Mecz')}</th>
                      <th className="l">{t('Typ')}</th>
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
                            <div style={{ fontWeight: 600 }}>{t(r.modelLabel)}</div>
                            <div className="tiny muted">Betclic: {r.market} · {r.label}</div>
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
            <p className="tiny muted" style={{ margin: 0 }}>
              {t('Przewaga = szansa modelu × kurs Betclic − 1. Na minusie znaczy, że według modelu kurs jest niższy od uczciwego – typ jest pewny, ale słabo płatny.')}
            </p>
          </section>

          <ValueBets rows={data.value} />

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
                        {m.error
                          ? t('Nie udało się policzyć: {e}', { e: t(m.error) })
                          : m.missing.length
                            ? t('{n} typów modelu, brak na Betclic: {list}', { n: m.picks, list: m.missing.map((x) => t(x)).join(', ') })
                            : t('{n} typów modelu, wszystkie są na Betclic', { n: m.picks })}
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
