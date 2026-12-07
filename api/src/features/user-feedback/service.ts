import { first, newId, nowIso } from '../../core/db';
import type { Db } from '../../core/db';
import { ValidationError } from '../../core/errors';
import { fetchReporter } from '../user-profile/repository';
import type { FeedbackBody } from './schemas';

export async function createFeedback(
  db: Db,
  userId: string,
  body: FeedbackBody,
): Promise<{ id: string }> {
  const message = body.message.trim();
  if (message.length < 8) throw new ValidationError('message must be at least 8 characters');

  const reporter = await fetchReporter(db, userId);
  const username = reporter.username?.trim();
  const email = reporter.email?.trim();
  const row = await first<{ id: string }>(
    db,
    `INSERT INTO user_feedback (id, user_id, message, feedback_type, reporter_email, reporter_username, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [newId(), userId, message, body.type, email ? email : null, username ? username : null, nowIso()],
  );
  if (!row) throw new Error('feedback insert returned no row');
  return { id: String(row.id) };
}
