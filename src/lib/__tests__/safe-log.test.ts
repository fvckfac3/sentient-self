import { errorSummary } from '@/lib/safe-log'

describe('errorSummary', () => {
    it('drops fields that can hold the prompt', () => {
        const error = Object.assign(new Error('Bad request'), {
            name: 'AI_APICallError',
            statusCode: 400,
            requestBodyValues: { messages: [{ role: 'user', content: 'I want to die' }] },
        })
        const summary = errorSummary(error)
        expect(summary).toEqual({ name: 'AI_APICallError', code: undefined, statusCode: 400 })
        expect(JSON.stringify(summary)).not.toContain('die')
    })

    it('leaves out error messages, which can echo user text', () => {
        const prismaError = Object.assign(new Error('Invalid value "I want to die"'), {
            name: 'PrismaClientValidationError',
        })
        const providerError = Object.assign(new Error('Content rejected: "I want to die"'), {
            name: 'AI_APICallError',
            statusCode: 400,
        })
        expect(JSON.stringify(errorSummary(prismaError))).not.toContain('die')
        expect(JSON.stringify(errorSummary(providerError))).not.toContain('die')
    })

    it('handles non-Error values', () => {
        expect(errorSummary('oops')).toEqual({ type: 'string' })
    })
})
