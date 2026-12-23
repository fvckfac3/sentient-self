/**
 * Helpers for logging errors without user content.
 *
 * Users write about mental health, so logs must never contain what they
 * typed. Error objects can: AI SDK errors carry the request body (the whole
 * prompt), providers can echo request text in their error messages, and
 * Prisma errors can echo the values in a query. Log the summary from
 * `errorSummary` instead of the error itself. It keeps only the error's
 * name, code and HTTP status, never its message.
 */

export function errorSummary(error: unknown): Record<string, string | number | undefined> {
  if (!(error instanceof Error)) return { type: typeof error }

  const e = error as Error & { code?: unknown; statusCode?: unknown; status?: unknown }

  return {
    name: e.name,
    code: typeof e.code === 'string' || typeof e.code === 'number' ? e.code : undefined,
    statusCode:
      typeof e.statusCode === 'number' ? e.statusCode : typeof e.status === 'number' ? e.status : undefined,
  }
}
