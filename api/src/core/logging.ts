import { AsyncLocalStorage } from 'node:async_hooks';

type Level = 'info' | 'warn' | 'error';
type Fields = Record<string, unknown>;

interface LogContext {
  requestId: string;
}

/** Request-scoped context so `log.*` anywhere (services, repositories) tags the request id. */
export const logContext = new AsyncLocalStorage<LogContext>();

function serializeError(err: unknown): Fields {
  if (err instanceof Error) {
    const out: Fields = { name: err.name, message: err.message, stack: err.stack };
    if (err.cause !== undefined) out.cause = serializeError(err.cause);
    return out;
  }
  return { message: String(err) };
}

/** Field names that hold a user id: logged as a short prefix (enough to correlate one user's lines, not enough to look the user up). */
const ID_KEYS = new Set(['userId', 'user_id']);
/** Field names that hold an email address: never logged. */
const EMAIL_KEYS = new Set(['email', 'toEmail', 'to_email', 'reporter_email']);
/** Email-shaped text inside any string (upstream error bodies, SQL error messages): masked, whatever field it is in. */
const EMAIL_IN_TEXT = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** R-28: no email addresses and no full user ids in log lines (they end up in Workers Logs, and in Sentry once it is wired). */
function redact(key: string, value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') {
    if (EMAIL_KEYS.has(key)) return '[redacted]';
    if (ID_KEYS.has(key)) return `${value.slice(0, 8)}...`;
    return value.replace(EMAIL_IN_TEXT, '[email]');
  }
  return value;
}

function emit(level: Level, msg: string, fields?: Fields): void {
  const entry: Fields = { level, msg, requestId: logContext.getStore()?.requestId, ...fields };
  // Single-line JSON: Workers Logs indexes the fields.
  const line = JSON.stringify(entry, redact);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const log = {
  info: (msg: string, fields?: Fields) => emit('info', msg, fields),
  warn: (msg: string, fields?: Fields) => emit('warn', msg, fields),
  /** Pass the caught value as `err`; it is serialized (name, message, stack, cause). */
  error: (msg: string, fields?: Fields & { err?: unknown }) => {
    if (fields && 'err' in fields) {
      const { err, ...rest } = fields;
      emit('error', msg, { ...rest, error: serializeError(err) });
    } else {
      emit('error', msg, fields);
    }
  },
};
