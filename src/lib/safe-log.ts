/**
 * Helpers for logging errors without user content.
 *
 * Users write about mental health, so logs must never contain what they
 * typed. Error objects can: AI SDK errors carry the request body (the whole
 * prompt) and Prisma errors can echo the values in a query. Log the summary
 * from `errorSummary` instead of the error itself.
 */

const MAX_MESSAGE_CHARS = 200

export function errorSummary(error: unknown): Record<string, string | number | undefined> {
  if (!(error instanceof Error)) return { type: typeof error }

  const e = error as Error & { code?: unknown; statusCode?: unknown; status?: unknown }
  const isDatabaseError = e.name.startsWith('Prisma')

  return {
    name: e.name,
    code: typeof e.code === 'string' || typeof e.code === 'number' ? e.code : undefined,
    statusCode:
      typeof e.statusCode === 'number' ? e.statusCode : typeof e.status === 'number' ? e.status : undefined,
    // Prisma messages can include query values, so leave them out
    message: isDatabaseError ? undefined : e.message.slice(0, MAX_MESSAGE_CHARS),
  }
}
