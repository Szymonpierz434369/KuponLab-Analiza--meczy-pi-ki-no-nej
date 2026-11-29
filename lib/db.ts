import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

// Lokalna baza SQLite w folderze ./data. Trzyma odpowiedzi API (cache),
// żeby nie zużywać dziennego limitu zapytań, oraz streszczenia analiz.
// Później można ją podmienić na Supabase/Postgres – reszta kodu korzysta
// tylko z funkcji poniżej.

const dir = path.join(process.cwd(), 'data');
fs.mkdirSync(dir, { recursive: true });

const g = globalThis as unknown as { __kuponlabDb?: Database.Database };

function open(): Database.Database {
  const db = new Database(path.join(dir, 'kuponlab.db'));
  db.pragma('journal_mode = WAL');
  db.exec(`
    create table if not exists api_cache (
      key text primary key,
      body text not null,
      fetched_at integer not null
    );
    create table if not exists meta (
      key text primary key,
      value text not null
    );
    create table if not exists backtest (
      fixture_id integer primary key,
      kickoff text not null,
      model_version integer not null,
      row text not null
    );
    create table if not exists journal (
      id integer primary key autoincrement,
      created_at text not null,
      stake real not null,
      tax integer not null,
      items text not null
    );
    create table if not exists betclic_odds (
      fixture_id integer primary key,
      kickoff text not null,
      match text not null,
      url text not null,
      body text not null,
      fetched_at integer not null
    );
    create table if not exists analyses (
      fixture_id integer primary key,
      kickoff text not null,
      summary text not null,
      updated_at integer not null
    );
  `);
  return db;
}

export const db: Database.Database = g.__kuponlabDb ?? (g.__kuponlabDb = open());

export function cacheGet<T>(key: string, maxAgeMs: number, allowStale = false): T | undefined {
  const row = db.prepare('select body, fetched_at from api_cache where key = ?').get(key) as
    | { body: string; fetched_at: number }
    | undefined;
  if (!row) return undefined;
  if (!allowStale && Date.now() - row.fetched_at > maxAgeMs) return undefined;
  return JSON.parse(row.body) as T;
}

export function cacheSet(key: string, value: unknown) {
  db.prepare(
    'insert into api_cache (key, body, fetched_at) values (?, ?, ?) on conflict(key) do update set body = excluded.body, fetched_at = excluded.fetched_at',
  ).run(key, JSON.stringify(value), Date.now());
}

export function metaGet(key: string): string | undefined {
  const row = db.prepare('select value from meta where key = ?').get(key) as { value: string } | undefined;
  return row?.value;
}

export function metaSet(key: string, value: string) {
  db.prepare('insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value').run(
    key,
    value,
  );
}

export function saveAnalysisSummary(fixtureId: number, kickoff: string, summary: unknown) {
  db.prepare(
    'insert into analyses (fixture_id, kickoff, summary, updated_at) values (?, ?, ?, ?) on conflict(fixture_id) do update set kickoff = excluded.kickoff, summary = excluded.summary, updated_at = excluded.updated_at',
  ).run(fixtureId, kickoff, JSON.stringify(summary), Date.now());
}

export function upcomingAnalysisSummaries(): unknown[] {
  const since = new Date(Date.now() - 3 * 3600_000).toISOString();
  const rows = db
    .prepare('select summary from analyses where kickoff >= ? order by kickoff asc limit 40')
    .all(since) as { summary: string }[];
  return rows.map((r) => JSON.parse(r.summary));
}

export function backtestGet(fixtureId: number, version: number): unknown | undefined {
  const r = db.prepare('select row from backtest where fixture_id = ? and model_version = ?').get(fixtureId, version) as
    | { row: string }
    | undefined;
  return r ? JSON.parse(r.row) : undefined;
}

export function backtestSave(fixtureId: number, kickoff: string, version: number, row: unknown) {
  db.prepare(
    'insert into backtest (fixture_id, kickoff, model_version, row) values (?, ?, ?, ?) on conflict(fixture_id) do update set kickoff = excluded.kickoff, model_version = excluded.model_version, row = excluded.row',
  ).run(fixtureId, kickoff, version, JSON.stringify(row));
}

/** Zapisane wyniki testu wstecznego (bez przeliczania), od daty `since`. */
export function backtestSince(version: number, since: string): unknown[] {
  const rows = db.prepare('select row from backtest where model_version = ? and kickoff >= ?').all(version, since) as { row: string }[];
  return rows.map((r) => JSON.parse(r.row));
}

export interface JournalRow {
  id: number;
  created_at: string;
  stake: number;
  tax: number;
  items: string;
}

export function journalAdd(stake: number, tax: boolean, items: unknown): number {
  const r = db
    .prepare('insert into journal (created_at, stake, tax, items) values (?, ?, ?, ?)')
    .run(new Date().toISOString(), stake, tax ? 1 : 0, JSON.stringify(items));
  return Number(r.lastInsertRowid);
}

export function journalList(): JournalRow[] {
  return db.prepare('select * from journal order by created_at desc').all() as JournalRow[];
}

export function journalSetItems(id: number, items: unknown) {
  db.prepare('update journal set items = ? where id = ?').run(JSON.stringify(items), id);
}

export function journalDelete(id: number) {
  db.prepare('delete from journal where id = ?').run(id);
}

/** Kursy z Betclic wysłane wtyczką (tekst strony meczu) – jeden wpis na mecz, nowszy zastępuje starszy. */
// tabela dodana później – tworzona też tutaj, bo w trybie dev połączenie z bazą przeżywa przeładowania kodu
db.exec(`create table if not exists betclic_odds (
  fixture_id integer primary key, kickoff text not null, match text not null,
  url text not null, body text not null, fetched_at integer not null
)`);

export interface BetclicRow {
  fixtureId: number;
  kickoff: string;
  match: string;
  url: string;
  text: string;
  fetchedAt: number;
}

export function betclicSave(r: Omit<BetclicRow, 'fetchedAt'>) {
  db.prepare(
    'insert into betclic_odds (fixture_id, kickoff, match, url, body, fetched_at) values (?, ?, ?, ?, ?, ?) on conflict(fixture_id) do update set kickoff = excluded.kickoff, match = excluded.match, url = excluded.url, body = excluded.body, fetched_at = excluded.fetched_at',
  ).run(r.fixtureId, r.kickoff, r.match, r.url, r.text, Date.now());
}

const toBetclic = (x: { fixture_id: number; kickoff: string; match: string; url: string; body: string; fetched_at: number }): BetclicRow => ({
  fixtureId: x.fixture_id,
  kickoff: x.kickoff,
  match: x.match,
  url: x.url,
  text: x.body,
  fetchedAt: x.fetched_at,
});

export function betclicGet(fixtureId: number): BetclicRow | undefined {
  const x = db.prepare('select * from betclic_odds where fixture_id = ?').get(fixtureId) as Parameters<typeof toBetclic>[0] | undefined;
  return x ? toBetclic(x) : undefined;
}

/** Mecze, które jeszcze się nie zaczęły (z zapasem 15 min), od najbliższego. */
export function betclicUpcoming(): BetclicRow[] {
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const rows = db.prepare('select * from betclic_odds where kickoff >= ? order by kickoff asc limit 60').all(since) as Parameters<typeof toBetclic>[0][];
  return rows.map(toBetclic);
}

export function betclicDelete(fixtureId: number) {
  db.prepare('delete from betclic_odds where fixture_id = ?').run(fixtureId);
}
