import { describe, expect, it } from 'vitest';

import type { Bindings } from '../src/core/env';
import { isPurgeSlot, purgeAbandonedAccounts, purgeOldJobs } from '../src/features/jobs/purge';
import { mediaStore } from '../src/features/media/storage';
import worker from '../src/index';
import { makeEnv } from './helpers';
import { oneRow, rowsOf, seedBudget, seedCategory, seedCategoryBudget, seedJob, seedNotification, seedPushToken, seedReminder, seedSettings, seedTransaction, seedUser, testDb, uid, USER_ID } from './db';
import { FakeQueue } from './ingest-fixtures';

const NOW = Date.parse('2026-10-04T12:00:00.000Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

/** Insert many job rows in one batch. */
async function seedMany(n: number, over: { status: string; kind?: string; updated_at: string }) {
  const db = testDb();
  const stmt = db.prepare(
    "INSERT INTO jobs (id, user_id, kind, payload, status, attempts, created_at, updated_at) VALUES (?, ?, ?, '{}', ?, 0, ?, ?)",
  );
  const batch = Array.from({ length: n }, () => stmt.bind(uid(), USER_ID, over.kind ?? 'receipt', over.status, over.updated_at, over.updated_at));
  for (let i = 0; i < batch.length; i += 100) await db.batch(batch.slice(i, i + 100));
}

describe('isPurgeSlot', () => {
  it('is true only for the first 5-minute run of each hour', () => {
    const at = (minute: number) => Date.parse(`2026-10-04T12:${String(minute).padStart(2, '0')}:00Z`);
    expect([0, 5, 10, 30, 55].map((m) => isPurgeSlot(at(m)))).toEqual([true, false, false, false, false]);
  });
});

describe('purgeOldJobs', () => {
  it('deletes finished jobs older than 30 days and manual_create rows older than 30 days', async () => {
    const oldDone = await seedJob({ status: 'done', updated_at: ago(31) });
    const oldFailed = await seedJob({ status: 'failed', updated_at: ago(40) });
    const recentDone = await seedJob({ status: 'done', updated_at: ago(29) });
    const oldPending = await seedJob({ status: 'pending', updated_at: ago(60) });
    const oldManual = await seedJob({ kind: 'manual_create', status: 'done', updated_at: ago(31) });
    const recentManual = await seedJob({ kind: 'manual_create', status: 'processing', updated_at: ago(29) });

    expect(await purgeOldJobs(testDb(), NOW)).toBe(3);

    const left = (await rowsOf<{ id: string }>('jobs')).map((r) => r.id).sort();
    expect(left).toEqual([recentDone, oldPending, recentManual].sort());
    expect([oldDone, oldFailed, oldManual].every((id) => !left.includes(id))).toBe(true);
  });

  it('deletes nothing when nothing is old enough', async () => {
    await seedJob({ status: 'done', updated_at: ago(1) });
    expect(await purgeOldJobs(testDb(), NOW)).toBe(0);
    expect(await rowsOf('jobs')).toHaveLength(1);
  });

  it('works in batches of 100 and keeps going while batches come back full', async () => {
    await seedMany(240, { status: 'done', updated_at: ago(45) });
    expect(await purgeOldJobs(testDb(), NOW)).toBe(240);
    expect(await rowsOf('jobs')).toHaveLength(0);
  });

  it('caps the work per run when the backlog is large', async () => {
    await seedMany(1100, { status: 'failed', updated_at: ago(45) });
    expect(await purgeOldJobs(testDb(), NOW)).toBe(1000);
    expect(await rowsOf('jobs')).toHaveLength(100);
  });

  it('also purges dead sessions, old usage counters and old soft-deleted notifications', async () => {
    const db = testDb();
    const session = (id: string, expires: string, revoked: string | null) =>
      db
        .prepare('INSERT INTO auth_sessions (id, user_id, refresh_hash, family_id, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id, USER_ID, `hash-${id}`, 'fam', ago(100), expires, revoked)
        .run();
    await session('expired-old', ago(8), null);
    await session('revoked-old', ago(1), ago(8));
    await session('expired-recent', ago(6), null);
    await session('revoked-recent', ago(1), ago(6));
    await session('live', new Date(NOW + DAY).toISOString(), null);

    const day = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString().slice(0, 10);
    await db.batch([
      db.prepare('INSERT INTO ai_usage (day, neurons) VALUES (?, 1)').bind(day(91)),
      db.prepare('INSERT INTO ai_usage (day, neurons) VALUES (?, 1)').bind(day(89)),
      db.prepare('INSERT INTO ai_user_usage (user_id, day, captures) VALUES (?, ?, 1)').bind(USER_ID, day(91)),
      db.prepare('INSERT INTO ai_user_usage (user_id, day, captures) VALUES (?, ?, 1)').bind(USER_ID, day(1)),
      db.prepare('INSERT INTO agent_usage (user_id, day, turns) VALUES (?, ?, 1)').bind(USER_ID, day(120)),
      db.prepare('INSERT INTO agent_usage (user_id, day, turns) VALUES (?, ?, 1)').bind(USER_ID, day(0)),
    ]);
    const note = (id: string, deletedAt: string | null) =>
      db
        .prepare("INSERT INTO notifications (id, user_id, kind, title, body, dedupe_key, deleted_at, created_at) VALUES (?, ?, 'capture_failed', 't', 'b', ?, ?, ?)")
        .bind(id, USER_ID, `k-${id}`, deletedAt, ago(100));
    await db.batch([note('gone', ago(31)), note('recent-delete', ago(29)), note('kept', null)]);

    expect(await purgeOldJobs(db, NOW)).toBe(2 + 1 + 1 + 1 + 1);
    expect((await rowsOf<{ id: string }>('auth_sessions')).map((r) => r.id).sort()).toEqual(['expired-recent', 'live', 'revoked-recent']);
    expect(await rowsOf('ai_usage')).toHaveLength(1);
    expect(await rowsOf('ai_user_usage')).toHaveLength(1);
    expect(await rowsOf('agent_usage')).toHaveLength(1);
    expect((await rowsOf<{ id: string }>('notifications')).map((r) => r.id).sort()).toEqual(['kept', 'recent-delete']);
  });

  it('purges one-time-use records of Google tokens once the token has expired (R-22)', async () => {
    const insert = testDb().prepare('INSERT INTO used_google_tokens (token_hash, expires_at) VALUES (?, ?)');
    await testDb().batch([insert.bind('expired', ago(1 / 24)), insert.bind('live', new Date(NOW + 30 * 60 * 1000).toISOString())]);
    await purgeOldJobs(testDb(), NOW);
    expect((await rowsOf<{ token_hash: string }>('used_google_tokens')).map((r) => r.token_hash)).toEqual(['live']);
  });

  it('never throws: a database error ends the purge and is retried next hour', async () => {
    const broken = {
      prepare: () => {
        throw new Error('down');
      },
    } as unknown as D1Database;
    expect(await purgeOldJobs(broken, NOW)).toBe(0);
  });
});

describe('scheduled sweep purge', () => {
  const controller = (scheduledTime: number) =>
    ({ cron: '*/5 * * * *', scheduledTime, type: 'scheduled', noRetry: () => undefined }) as ScheduledController;
  const env = () => ({ ...makeEnv(), INGEST_QUEUE: new FakeQueue().asQueue() }) as unknown as Bindings;

  it('purges on the first run of the hour', async () => {
    const id = await seedJob({ status: 'done', updated_at: ago(45) });
    await worker.scheduled?.(controller(Date.parse('2026-10-04T12:00:00Z')), env(), {} as ExecutionContext);
    expect(await oneRow('jobs', 'id = ?', id)).toBeNull();
  });

  it('only recovers on the other runs of the hour', async () => {
    const id = await seedJob({ status: 'done', updated_at: ago(45) });
    await worker.scheduled?.(controller(Date.parse('2026-10-04T12:05:00Z')), env(), {} as ExecutionContext);
    expect(await oneRow('jobs', 'id = ?', id)).not.toBeNull();
  });
});

describe('purgeAbandonedAccounts (R-26)', () => {
  const store = () => mediaStore(makeEnv());
  const exists = async (id: string) => (await oneRow('users', 'id = ?', id)) !== null;
  const avatarKey = (id: string) => `avatars/${id}/avatar.png`;
  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  /** A never-onboarded Google sign-in from `days` ago: identity, session, settings, push token and an avatar object. */
  async function abandoned(id: string, days = 45, over: { username?: string | null } = {}) {
    await seedUser(id, { created_at: ago(days), email: `${id}@example.com`, ...(over.username !== undefined ? { username: over.username } : {}) });
    await testDb().batch([
      testDb()
        .prepare("INSERT INTO auth_identities (provider, subject, user_id, email, created_at) VALUES ('google', ?, ?, ?, ?)")
        .bind(`sub-${id}`, id, `${id}@example.com`, ago(days)),
      testDb()
        .prepare('INSERT INTO auth_sessions (id, user_id, refresh_hash, family_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(uid(), id, `hash-${id}`, `fam-${id}`, ago(days), ago(days - 60)),
    ]);
    await seedSettings({}, id);
    await seedPushToken(`ExponentPushToken[${id}]`, id);
    await store().bucket.put(avatarKey(id), PNG_BYTES);
  }

  it('deletes a never-onboarded account older than 30 days with its sign-in rows, settings, push tokens and avatar objects', async () => {
    const id = '22222222-2222-2222-2222-222222222222';
    await abandoned(id);
    await store().bucket.put(`avatars/${id}/older.webp`, PNG_BYTES);

    expect(await purgeAbandonedAccounts(testDb(), store(), NOW)).toBe(1);

    expect(await exists(id)).toBe(false);
    for (const table of ['auth_identities', 'auth_sessions', 'user_settings', 'user_push_tokens']) {
      expect(await rowsOf(table, 'user_id = ?', id), table).toHaveLength(0);
    }
    expect((await store().bucket.list({ prefix: `avatars/${id}/` })).objects).toHaveLength(0);
    expect(await exists(USER_ID)).toBe(true); // the default test user was created "now"
  });

  it('never touches an onboarded user, however old and however empty', async () => {
    const id = '33333333-3333-3333-3333-333333333333';
    await abandoned(id, 400, { username: 'amrith' });
    expect(await purgeAbandonedAccounts(testDb(), store(), NOW)).toBe(0);
    expect(await exists(id)).toBe(true);
    expect(await rowsOf('auth_identities', 'user_id = ?', id)).toHaveLength(1);
    expect(await rowsOf('user_push_tokens', 'user_id = ?', id)).toHaveLength(1);
    expect((await store().bucket.list({ prefix: `avatars/${id}/` })).objects).toHaveLength(1);
  });

  it('keeps an account that is not yet 30 days old', async () => {
    await abandoned('44444444-4444-4444-4444-444444444444', 29);
    expect(await purgeAbandonedAccounts(testDb(), store(), NOW)).toBe(0);
    expect(await exists('44444444-4444-4444-4444-444444444444')).toBe(true);
  });

  it('keeps an account that signed in or refreshed within the last 30 days', async () => {
    const id = '55555555-5555-5555-5555-555555555555';
    await abandoned(id);
    await testDb()
      .prepare('INSERT INTO auth_sessions (id, user_id, refresh_hash, family_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(uid(), id, 'recent-hash', 'fam-recent', ago(5), ago(-55))
      .run();
    expect(await purgeAbandonedAccounts(testDb(), store(), NOW)).toBe(0);
    expect(await exists(id)).toBe(true);
  });

  const withData: [string, (id: string) => Promise<unknown>][] = [
    ['a transaction', (id) => seedTransaction({ user_id: id })],
    ['a budget', (id) => seedBudget({ user_id: id, monthly: '100' })],
    ['a category budget', async (id) => seedCategoryBudget(await seedCategory({ user_id: id, name: 'Mine' }), '10', id)],
    ['a custom category', (id) => seedCategory({ user_id: id, name: 'Snacks' })],
    ['a job', (id) => seedJob({ user_id: id })],
    ['a notification', (id) => seedNotification({ user_id: id })],
    ['a reminder', (id) => seedReminder({ user_id: id })],
    [
      'a feedback note',
      (id) => testDb().prepare("INSERT INTO user_feedback (id, user_id, message, feedback_type) VALUES (?, ?, 'hello there', 'bug')").bind(uid(), id).run(),
    ],
    ['agent usage', (id) => testDb().prepare("INSERT INTO agent_usage (user_id, day, turns) VALUES (?, '2026-08-01', 1)").bind(id).run()],
    ['an AI usage counter', (id) => testDb().prepare("INSERT INTO ai_user_usage (user_id, day, captures) VALUES (?, '2026-08-01', 1)").bind(id).run()],
    [
      'a first agent question',
      (id) => testDb().prepare("UPDATE users SET first_agent_question_at = '2026-08-01T00:00:00.000Z' WHERE id = ?").bind(id).run(),
    ],
    [
      'a recurring item',
      (id) =>
        testDb()
          .prepare(
            "INSERT INTO recurring_items (id, user_id, kind, name, amount, cadence, day_of_month, timezone, next_due_date) VALUES (?, ?, 'subscription', 'Rent', 100, 'monthly', 5, 'Asia/Kolkata', '2026-11-05')",
          )
          .bind(uid(), id)
          .run(),
    ],
  ];

  it.each(withData)('never deletes a user who has %s', async (_name, seed) => {
    const id = '66666666-6666-6666-6666-666666666666';
    await abandoned(id);
    await seed(id);
    expect(await purgeAbandonedAccounts(testDb(), store(), NOW)).toBe(0);
    expect(await exists(id)).toBe(true);
    expect(await rowsOf('auth_identities', 'user_id = ?', id)).toHaveLength(1);
  });

  it('only removes the abandoned ones when they sit among real users', async () => {
    const gone = ['77777777-0000-0000-0000-000000000001', '77777777-0000-0000-0000-000000000002'];
    const kept = '77777777-0000-0000-0000-000000000003';
    for (const id of gone) await abandoned(id, 31);
    await abandoned(kept, 31);
    await seedTransaction({ user_id: kept });
    expect(await purgeAbandonedAccounts(testDb(), store(), NOW)).toBe(2);
    expect(await Promise.all([...gone, kept].map(exists))).toEqual([false, false, true]);
  });

  it('removes the account even when its avatar objects cannot be deleted (R2 runs after the row is gone)', async () => {
    const id = '88888888-8888-8888-8888-888888888888';
    await abandoned(id);
    const broken = {
      ...store(),
      bucket: {
        list: () => Promise.resolve({ objects: [{ key: avatarKey(id) }], truncated: false }),
        delete: () => Promise.reject(new Error('r2 down')),
      } as unknown as R2Bucket,
    };
    expect(await purgeAbandonedAccounts(testDb(), broken, NOW)).toBe(1);
    expect(await exists(id)).toBe(false);
  });

  it('never throws: a database error ends the purge', async () => {
    const broken = {
      prepare: () => {
        throw new Error('down');
      },
    } as unknown as D1Database;
    expect(await purgeAbandonedAccounts(broken, store(), NOW)).toBe(0);
  });

  it('runs from the hourly cron slot only', async () => {
    const id = '99999999-9999-9999-9999-999999999999';
    await abandoned(id);
    const controller = (at: string) =>
      ({ cron: '*/5 * * * *', scheduledTime: Date.parse(at), type: 'scheduled', noRetry: () => undefined }) as ScheduledController;
    const env = { ...makeEnv(), INGEST_QUEUE: new FakeQueue().asQueue() } as unknown as Bindings;
    await worker.scheduled?.(controller('2026-10-04T12:05:00Z'), env, {} as ExecutionContext);
    expect(await exists(id)).toBe(true);
    await worker.scheduled?.(controller('2026-10-04T12:00:00Z'), env, {} as ExecutionContext);
    expect(await exists(id)).toBe(false);
  });
});
