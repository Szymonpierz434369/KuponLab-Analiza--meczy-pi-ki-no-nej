'use client';

import { useEffect, useMemo, useState } from 'react';
import type { MatchAnalysis } from '@/lib/analysis';
import { mapOffers, parseBetclicText, type RawOffer } from '@/lib/betclic';
import { offerId, priceOffer } from '@/lib/model';
import { useCoupon } from './CouponProvider';
import { useT } from './LangProvider';

type Sort = 'balance' | 'p' | 'ev';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const odd = (x: number) => x.toFixed(2);

/**
 * Kursy z Betclic wklejone przez użytkownika → zdarzenia z kursem wyższym niż kurs fair modelu.
 * `a` to analiza już przeliczona ze średnimi sędziego (jeśli je wpisano).
 */
export default function BetclicCard({ a }: { a: MatchAnalysis }) {
  const t = useT();
  const { add, remove, has } = useCoupon();
  const key = `kursor-betclic-${a.fixture.id}`;
  const [local, setLocal] = useState<RawOffer[]>([]);
  const [server, setServer] = useState<{ raw: RawOffer[]; at: number } | null>(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [minP, setMinP] = useState('55');
  const [onlyValue, setOnlyValue] = useState(true);
  const [sort, setSort] = useState<Sort>('balance');

  useEffect(() => {
    try {
      setLocal(JSON.parse(localStorage.getItem(key) ?? '[]'));
    } catch {}
    // Kursy wysłane wtyczką z Betclic
    fetch(`/api/betclic?fixture=${a.fixture.id}`)
      .then((r) => r.json())
      .then((j: { row: { text: string; fetchedAt: number } | null }) => {
        if (j.row) setServer({ raw: parseBetclicText(j.row.text), at: j.row.fetchedAt });
      })
      .catch(() => {});
  }, [key, a.fixture.id]);

  // Wklejone ręcznie zastępują te z wtyczki dla tego samego rynku i wyboru
  const raw = useMemo(() => {
    const m = new Map((server?.raw ?? []).map((r) => [`${r.market}|${r.label}`, r]));
    for (const r of local) m.set(`${r.market}|${r.label}`, r);
    return [...m.values()];
  }, [server, local]);

  const save = (list: RawOffer[]) => {
    setLocal(list);
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch {}
  };

  const importText = (s: string) => {
    const fresh = parseBetclicText(s);
    const { offers } = mapOffers(fresh, a.home.team.name, a.away.team.name);
    if (offers.length === 0) {
      setNote(t('Nie znalazłem kursów, które model umie wycenić. Skopiuj całą stronę meczu na Betclic (Ctrl+A, Ctrl+C) – najlepiej z zakładki „Statystyki” albo „Gole”.'));
      return;
    }
    // Nowe kursy zastępują stare dla tego samego rynku i wyboru
    const merged = new Map(local.map((r) => [`${r.market}|${r.label}`, r]));
    for (const r of fresh) merged.set(`${r.market}|${r.label}`, r);
    save([...merged.values()]);
    setText('');
    const live = /(^|\n)\s*\d{1,3}'\s*•|•\s*[12]\. połowa|(^|\n)\s*Przerwa\s*(\n|$)/.test(s);
    setNote(
      live
        ? t('Uwaga: to wyglądają na kursy na żywo (mecz trwa). Model liczy szanse przed meczem, więc przy kursach live przewaga jest myląca.')
        : t('Wczytano {n} kursów, które model umie wycenić. Możesz dokleić kolejną zakładkę – kursy się sumują.', { n: offers.length }),
    );
  };

  const { rows, skipped, total } = useMemo(() => {
    const { offers, skipped } = mapOffers(raw, a.home.team.name, a.away.team.name);
    const rows = offers
      .map((o) => {
        const pr = priceOffer(a.home, a.away, a.model, o.spec);
        if (!pr) return null;
        const ev = pr.p * o.odds - 1;
        return { o, id: offerId(o.spec), ...pr, fair: 1 / pr.p, ev, kelly: ev / (o.odds - 1) };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
    return { rows, skipped, total: offers.length };
  }, [raw, a]);

  const minPn = Math.min(95, Math.max(0, parseFloat(minP.replace(',', '.')) || 0)) / 100;
  const shown = rows
    .filter((r) => r.p >= minPn && (!onlyValue || r.ev > 0))
    .sort((x, y) => (sort === 'p' ? y.p - x.p : sort === 'ev' ? y.ev - x.ev : y.kelly - x.kelly));

  return (
    <section className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>{t('Kursy z Betclic')}</h2>
        <span className={`tiny ${raw.length ? 'val-pos' : 'muted'}`}>
          {raw.length ? t('{n} kursów wycenionych przez model', { n: rows.length }) : t('nie wczytano')}
        </span>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {t('Najprościej: otwórz ten mecz na betclic.pl i kliknij przycisk wtyczki „Wyślij do Kursora” – kursy pojawią się tu same. Bez wtyczki: na stronie meczu Ctrl+A, Ctrl+C i wklej poniżej (Ctrl+V); kolejne zakładki możesz doklejać. Kursor tylko czyta kursy – nic nie obstawia.')}
      </p>
      <textarea
        rows={2}
        placeholder={t('Wklej tutaj skopiowaną stronę meczu z Betclic…')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const s = e.clipboardData.getData('text');
          if (s) {
            e.preventDefault();
            importText(s);
          }
        }}
      />
      <div className="row small" style={{ flexWrap: 'wrap', gap: 8 }}>
        {text.trim() && (
          <button type="button" className="btn small primary" onClick={() => importText(text)}>
            {t('Wczytaj kursy')}
          </button>
        )}
        {raw.length > 0 && (
          <button
            type="button"
            className="btn small"
            onClick={() => {
              save([]);
              setServer(null);
              setNote(null);
              fetch(`/api/betclic?fixture=${a.fixture.id}`, { method: 'DELETE' }).catch(() => {});
            }}
          >
            {t('Wyczyść kursy')}
          </button>
        )}
        {server && (
          <span className="tiny muted">
            {t('Kursy z wtyczki pobrane {time}', {
              time: new Intl.DateTimeFormat(t.locale, { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(server.at)),
            })}
          </span>
        )}
        {note && <span className="tiny muted">{note}</span>}
      </div>

      {raw.length > 0 && (
        <>
          {a.fixture.status !== 'NS' && (
            <div className="warn small">{t('Mecz już się zaczął albo zakończył. Szanse modelu są liczone sprzed meczu, więc nie porównuj ich z kursami na żywo.')}</div>
          )}
          <div className="row small" style={{ flexWrap: 'wrap', gap: 10 }}>
            <label htmlFor="bc-minp">{t('Min. szansa modelu')}</label>
            <input id="bc-minp" inputMode="decimal" className="odds" value={minP} onChange={(e) => setMinP(e.target.value)} />
            <span className="muted">%</span>
            <label className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={onlyValue} onChange={(e) => setOnlyValue(e.target.checked)} />
              {t('tylko kurs powyżej fair')}
            </label>
            <label htmlFor="bc-sort">{t('Kolejność')}</label>
            <select id="bc-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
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
                    const on = has(a.fixture.id, r.id);
                    return (
                      <tr key={r.id}>
                        <td className="l">
                          <div style={{ fontWeight: 600 }}>{r.o.label}</div>
                          <div className="tiny muted">{r.o.market}</div>
                        </td>
                        <td style={{ fontWeight: 700 }}>{odd(r.o.odds)}</td>
                        <td className="muted">{odd(r.fair)}</td>
                        <td>{pct(r.p)}</td>
                        <td className={r.ev > 0 ? 'val-pos' : 'val-neg'}>{r.ev > 0 ? '+' : ''}{Math.round(r.ev * 100)}%</td>
                        <td className="muted">{r.hit === null ? '–' : pct(r.hit)}</td>
                        <td>
                          <button
                            type="button"
                            className={`btn small ${on ? 'primary' : ''}`}
                            onClick={() =>
                              on
                                ? remove(a.fixture.id, r.id)
                                : add({
                                    fixtureId: a.fixture.id,
                                    match: `${a.fixture.home.name} – ${a.fixture.away.name}`,
                                    kickoff: a.fixture.date,
                                    marketId: r.id,
                                    label: `${r.o.market}: ${r.o.label}`,
                                    p: r.p,
                                    hit: r.hit,
                                    odds: r.o.odds,
                                  })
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
            {t('Kurs fair = 1 ÷ szansa modelu. Przewaga = szansa × kurs − 1: ile średnio zostaje z każdej postawionej złotówki, jeśli szansa modelu jest trafna. Historia = jak często zdarzenie weszło w ostatnich meczach obu drużyn. Kartki liczone jak u bukmacherów: żółte i czerwone razem. Pominięte rynki, których model nie liczy (strzelcy, handicapy, przedziały itp.): {s}. Rozpoznanych zakładów: {n}.', { s: skipped, n: total })}
          </p>
          {shown.some((r) => r.ev > 0.3) && (
            <p className="tiny muted" style={{ margin: 0 }}>
              {t('Przewaga powyżej 30% przed meczem zdarza się rzadko. Zwykle znaczy, że model czegoś nie wie (skład, kontuzje, motywacja, nietypowy sędzia) – sprawdź to, zanim uznasz kurs za okazję.')}
            </p>
          )}
          <p className="tiny muted" style={{ margin: 0 }}>
            {t('Przewaga to szacunek modelu, a nie pewny zysk – kursy Betclic zmieniają się, więc wklej je ponownie tuż przed meczem.')}
          </p>
        </>
      )}
    </section>
  );
}
