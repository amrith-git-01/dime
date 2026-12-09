import { batch, first, nowIso } from '../../core/db';
import type { Db, SqlParam } from '../../core/db';
import { upsertTimezoneStatement } from '../user-settings/repository';
import { USER_COLUMNS, USER_SELECT } from './schemas';
import type { UserRow } from './schemas';

/** `users` access. Always scoped by the JWT user id. */
export async function fetchById(db: Db, userId: string): Promise<UserRow | null> {
  return first<UserRow>(db, `SELECT ${USER_SELECT} FROM users WHERE id = ?`, [userId]);
}

/**
 * Insert-or-update the profile and return the stored row (without the zone, which the caller knows), in one batch (one transaction) with the timezone when one is given. A
 * value that is absent (currency, avatar, country, locale, timezone) keeps the stored one.
 */
export async function upsertProfile(
  db: Db,
  input: {
    userId: string;
    username: string;
    currency: string | null;
    avatarUrl: string | null;
    country: string | null;
    locale: string | null;
    timezone: string | null;
  },
): Promise<Omit<UserRow, 'timezone'>> {
  const now = nowIso();
  const columns = ['id', 'username', 'created_at', 'updated_at'];
  const params: SqlParam[] = [input.userId, input.username, now, now];
  const updates = ['username = excluded.username', 'updated_at = excluded.updated_at'];
  for (const [column, value] of [
    ['avatar_url', input.avatarUrl],
    ['country', input.country],
    ['locale', input.locale],
  ] as const) {
    if (value !== null) {
      columns.push(column);
      params.push(value);
      updates.push(`${column} = excluded.${column}`);
    }
  }
  if (input.currency !== null) {
    // The currency is set once, at setup. The service checks it against the row it read, but two saves can race past that
    // check, so the write itself keeps a stored currency once the account has a username (RETURNING then shows the stored one).
    columns.push('currency');
    params.push(input.currency);
    updates.push(
      'currency = CASE WHEN users.username IS NULL OR users.currency = excluded.currency THEN excluded.currency ELSE users.currency END',
    );
  }
  const upsert = db
    .prepare(
      `INSERT INTO users (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
       ON CONFLICT (id) DO UPDATE SET ${updates.join(', ')}
       RETURNING ${USER_COLUMNS}`,
    )
    .bind(...params);
  const statements = input.timezone === null ? [upsert] : [upsert, upsertTimezoneStatement(db, input.userId, input.timezone)];
  const [rows] = await batch<Omit<UserRow, 'timezone'>>(db, statements);
  const row = rows?.[0];
  if (!row) throw new Error('profile upsert returned no row');
  return row;
}

/** Username and email for a feedback row's reporter columns. */
export async function fetchReporter(db: Db, userId: string): Promise<{ username: string | null; email: string | null }> {
  const row = await first<{ username: string | null; email: string | null }>(db, 'SELECT username, email FROM users WHERE id = ?', [userId]);
  return { username: row?.username ?? null, email: row?.email ?? null };
}
