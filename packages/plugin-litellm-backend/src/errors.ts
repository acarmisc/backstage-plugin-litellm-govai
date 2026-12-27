/**
 * Central error handling and sanitization for the LiteLLM backend.
 *
 * Ensures that:
 * - Upstream auth failures (401/403) don't log out Backstage sessions
 * - Upstream 5xx errors are generic and don't leak implementation details
 * - Upstream 4xx errors are sanitized and capped
 * - Non-JSON error bodies are not embedded in responses
 * - All error logging happens server-side only
 */

import { ErrorRequestHandler, Response } from 'express';
import { LoggerService } from '@backstage/backend-plugin-api';
import { LiteLLMUpstreamError } from './client';

/** Regex to find HTML-like tags and entities. */
const HTML_TAG_PATTERN = /<[^>]*>|&[a-z]+;/gi;

/**
 * Base for errors whose `status` and `body` were written for the client.
 * Only these are passed through verbatim: a foreign error that merely happens
 * to carry `status`/`body` (e.g. from an HTTP library) must not reach the caller.
 */
export abstract class ClientFacingError extends Error {
  abstract readonly status: number;
  abstract readonly body: Record<string, unknown>;
}

/**
 * Safely extract a message string from any error type.
 * Returns empty string if no message can be extracted.
 */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as any).message; // any: message type varies, guarded below
    if (typeof msg === 'string') return msg;
  }
  return '';
}

/**
 * Sanitizes a message by:
 * - Redacting Bearer tokens and sk- keys
 * - Stripping HTML tags
 * - Collapsing consecutive whitespace
 * - Truncating to 500 characters
 *
 * @param msg The raw message (may contain HTML, newlines, secrets, etc.)
 * @returns A safe, printable message
 */
export function sanitizeUpstreamMessage(msg: string): string {
  if (!msg || typeof msg !== 'string') return '';

  return msg
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/g, 'Bearer [redacted]') // Redact Bearer tokens
    .replace(/sk-[A-Za-z0-9_\-]{8,}/g, 'sk-[redacted]') // Redact sk-* keys
    .replace(HTML_TAG_PATTERN, '') // Strip HTML tags and entities
    .replace(/\s+/g, ' ') // Collapse whitespace
    .trim()
    .slice(0, 500);
}

/**
 * Maps any error type to an HTTP response shape {status, body}.
 *
 * Behaviour:
 * - LiteLLMUpstreamError 401/403 → 502 generic (prevent session logout)
 * - LiteLLMUpstreamError 5xx or network → 502 generic
 * - LiteLLMUpstreamError 4xx (other) → 400 with sanitized message + param if present
 * - ClientFacingError (KeyServiceError / ProvisioningError) → pass through
 * - Backstage-style errors (name: InputError/NotAllowedError/NotFoundError/ConflictError) → map to 400/403/404/409
 * - Anything else → 500 (message logged server-side, not returned)
 *
 * @returns {status, body, logLevel} for HTTP response; undefined _logMessage is only present for 500s
 */
export function toHttpError(error: unknown): {
  status: number;
  body: Record<string, unknown>;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  _logMessage?: string;
} {
  if (error instanceof ClientFacingError) {
    return {
      status: error.status,
      body: error.body,
      logLevel: 'warn',
    };
  }

  // LiteLLMUpstreamError
  if (error instanceof LiteLLMUpstreamError) {
    // 401/403 from upstream → don't expose; map to 502 so Backstage session isn't logged out
    if (error.status === 401 || error.status === 403) {
      return {
        status: 502,
        body: { error: 'LiteLLM rejected the request' },
        logLevel: 'warn',
      };
    }

    // 5xx or other network errors → generic 502
    if (error.status >= 500 || error.status < 100) {
      return {
        status: 502,
        body: { error: 'LiteLLM is unavailable' },
        logLevel: 'error',
      };
    }

    // 4xx (other than 401/403) → sanitized message and param. Not-found and
    // conflict keep their meaning; everything else collapses to 400.
    return {
      status: error.status === 404 || error.status === 409 ? error.status : 400,
      body: {
        error: sanitizeUpstreamMessage(error.message),
        ...(error.param ? { param: error.param } : {}),
      },
      logLevel: 'warn',
    };
  }

  // Backstage-style errors (name field)
  if (
    error &&
    typeof error === 'object' &&
    'name' in error &&
    'message' in error
  ) {
    const name = (error as any).name; // any: error name type varies, guarded by 'in' checks
    const message = sanitizeUpstreamMessage(String((error as any).message)); // any: error message type varies, guarded by 'in' checks

    if (name === 'InputError') {
      return {
        status: 400,
        body: { error: message },
        logLevel: 'warn',
      };
    }
    if (name === 'NotAllowedError') {
      return {
        status: 403,
        body: { error: message },
        logLevel: 'warn',
      };
    }
    if (name === 'NotFoundError') {
      return {
        status: 404,
        body: { error: message },
        logLevel: 'warn',
      };
    }
    if (name === 'ConflictError') {
      return {
        status: 409,
        body: { error: message },
        logLevel: 'warn',
      };
    }
  }

  // Network-level failures reaching LiteLLM (DNS, refused, reset, timeout/abort):
  // an upstream problem, not an internal one.
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    const cause = (error as { cause?: { code?: unknown } }).cause;
    const networkCodes = ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'];
    if (
      error.name === 'AbortError' ||
      error.name === 'TimeoutError' ||
      (error.name === 'TypeError' && error.message === 'fetch failed') ||
      (typeof code === 'string' && networkCodes.includes(code)) ||
      (typeof cause?.code === 'string' && networkCodes.includes(cause.code))
    ) {
      return {
        status: 502,
        body: { error: 'LiteLLM is unavailable' },
        logLevel: 'error',
        _logMessage: error.message,
      };
    }
  }

  // Fallback: 500 with no message in response
  const message = error instanceof Error ? error.message : String(error);
  return {
    status: 500,
    body: { error: 'Internal error' },
    logLevel: 'error',
    _logMessage: message,
  };
}

/**
 * Route catch helper. Logs the real error server-side, then forwards it to
 * the Express error chain, where errorResponseHandler builds the response.
 *
 * @param res Express Response object
 * @param error The caught error (any type)
 * @param logger Logger instance with error/warn/info/debug methods
 * @param context Contextual label for the log entry (e.g. 'fetch user info')
 */
export function sendError(
  res: Response,
  error: unknown,
  logger: LoggerService,
  context: string,
): void {
  const { logLevel, _logMessage } = toHttpError(error);

  const realMessage = _logMessage || (error instanceof Error ? error.message : String(error));
  if (logLevel === 'error') {
    logger.error(`Failed to ${context}`, error instanceof Error ? error : new Error(String(error)));
  } else if (logLevel === 'warn') {
    logger.warn(`${context}: ${realMessage}`);
  } else {
    logger.info(`${context}: ${realMessage}`);
  }

  // Express treats falsy errors and 'route'/'router' as control flow, not errors.
  const forwarded = error && error !== 'route' && error !== 'router' ? error : new Error('Internal error');
  const next = res.req.next;
  if (!next) {
    res.status(500).json({ error: 'Internal error' });
    return;
  }
  res.locals.litellmErrorHandled = true;
  next(forwarded);
}

/**
 * Final error middleware for this plugin's router. Only errors forwarded by
 * sendError are answered here; anything else goes on to the next handler, so
 * e.g. body-parser errors keep Backstage's own handling.
 */
export const errorResponseHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (!res.locals.litellmErrorHandled) {
    next(error);
    return;
  }
  const { status, body } = toHttpError(error);
  res.status(status).json(body);
};
