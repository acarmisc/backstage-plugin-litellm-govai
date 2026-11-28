import { Request, Response, NextFunction } from 'express';
import {
  toLiteLLMUserId,
  resolveUserId,
} from '../../provisioning';
import { UserInfo } from '../../types';
import type { RouterContext } from '../context';

/**
 * Express middleware that resolves a Backstage user principal and stores its
 * entity ref in res.locals for downstream handlers.
 *
 * Returns 401 when the request lacks a valid Backstage user credential.
 */
export function createRequireUser(ctx: RouterContext) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tokenEntityRef = await resolveUserId(req, ctx.auth);
      if (!tokenEntityRef) {
        res.status(401).json({ error: 'A Backstage user credential is required' });
        return;
      }
      res.locals.tokenEntityRef = tokenEntityRef;
      next();
    } catch (error) {
      res.status(401).json({ error: 'A Backstage user credential is required' });
    }
  };
}

/**
 * Returns the effective LiteLLM user record. Email adoption can make its ID
 * differ from the ID computed from the Backstage entity ref.
 */
export async function getProvisionedUser(
  ctx: RouterContext,
  res: Response,
): Promise<UserInfo> {
  const tokenEntityRef = res.locals.tokenEntityRef as string;
  const userId = toLiteLLMUserId(tokenEntityRef, ctx.userIdDomain);
  return ctx.userProvisioning.getOrProvisionUser(tokenEntityRef, userId);
}
