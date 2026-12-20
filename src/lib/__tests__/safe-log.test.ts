import { errorSummary } from '@/lib/safe-log'

describe('errorSummary', () => {
    it('drops fields that can hold the prompt', () => {
        const error = Object.assign(new Error('Bad request'), {
            name: 'AI_APICallError',
            statusCode: 400,
            requestBodyValues: { messages: [{ role: 'user', content: 'I want to die' }] },
        })
        const summary = errorSummary(error)
        expect(summary).toEqual({ name: 'AI_APICallError', code: undefined, statusCode: 400, message: 'Bad request' })
        expect(JSON.stringify(summary)).not.toContain('die')
    })

    it('leaves out Prisma messages, which can echo query values', () => {
        const error = Object.assign(new Error('Invalid value "I want to die"'), {
            name: 'PrismaClientValidationError',
        })
        expect(errorSummary(error).message).toBeUndefined()
    })

    it('handles non-Error values', () => {
        expect(errorSummary('oops')).toEqual({ type: 'string' })
    })
})
