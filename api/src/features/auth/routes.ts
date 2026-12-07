import { Hono } from 'hono';
import type { Context } from 'hono';

import { optionalAuth } from '../../core/auth';
import { getDb } from '../../core/db';
import { getConfig } from '../../core/env';
import type { AppBindings } from '../../core/env';
import { rateLimit } from '../../core/rate-limit';
import { validate } from '../../core/validation';
import { googleBodySchema, refreshBodySchema, signOutBodySchema } from './schemas';
import * as service from './service';

/**
 * Mounted at `/auth`. Sign-in and refresh are public and use their own limiter (`AUTH_LIMITER`, separate from the rest
 * of the API); sign-out is authorised by the refresh token in its body, a valid access token is optional.
 */
export const authRoutes = new Hono<AppBindings>();

/** The caller's IP. Carrier NAT shares one, hence the dedicated limiter. */
const clientIp = (c: Context<AppBindings>): string => c.req.header('CF-Connecting-IP') ?? 'anonymous';

/** Refresh is limited per token, not per IP: one phone's retries must not lock out everyone behind the same NAT. Runs after `validate`. */
const refreshKey = async (c: Context<AppBindings>): Promise<string> => {
  const body = await c.req.json<{ refresh_token: string }>();
  return `refresh:${(await service.sha256Hex(body.refresh_token)).slice(0, 32)}`;
};

authRoutes.post('/google', rateLimit('AUTH_LIMITER', clientIp), validate('json', googleBodySchema), async (c) => {
  const body = c.req.valid('json');
  const session = await service.signInWithGoogle(getDb(c), getConfig(c.env).auth, body.id_token, {
    termsVersion: body.terms_version,
    privacyVersion: body.privacy_version,
  });
  return c.json(session);
});

authRoutes.post('/refresh', validate('json', refreshBodySchema), rateLimit('AUTH_LIMITER', refreshKey), async (c) => {
  const session = await service.refresh(getDb(c), getConfig(c.env).auth.jwtSecret, c.req.valid('json').refresh_token);
  return c.json(session);
});

authRoutes.post('/sign-out', optionalAuth, rateLimit('WRITE_LIMITER'), validate('json', signOutBodySchema), async (c) => {
  await service.signOut(getDb(c), { userId: c.get('user')?.id, sessionId: c.get('sessionId') }, c.req.valid('json'));
  return c.body(null, 204);
});
