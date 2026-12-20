import { assessCrisisRisk, crisisLogFields } from '@/lib/crisis-assessment'
import type { ClassifierInput, ClassifierOutcome, CrisisClassifier } from '@/lib/crisis-classifier'

// The real classifier calls an AI provider; these tests never do
jest.mock('@/lib/crisis-classifier', () => ({
    classifyCrisisRisk: jest.fn(async () => ({ ok: false, reason: 'not_configured' })),
}))

const returns = (outcome: ClassifierOutcome) =>
    jest.fn<Promise<ClassifierOutcome>, [ClassifierInput]>(async () => outcome)

describe('assessCrisisRisk', () => {
    it('skips the model when the patterns already find a critical risk', async () => {
        const classifier = returns({ ok: true, severity: 'none', categories: [] })
        const result = await assessCrisisRisk('I want to kms', { classifier })
        expect(result.severity).toBe('critical')
        expect(result.source).toBe('patterns')
        expect(classifier).not.toHaveBeenCalled()
    })

    it('lets the model raise the severity for indirect wording', async () => {
        const classifier = returns({ ok: true, severity: 'critical', categories: ['imminent'] })
        const result = await assessCrisisRisk("I've sorted out who gets the cat. Thanks for listening.", { classifier })
        expect(result.severity).toBe('critical')
        expect(result.isCrisis).toBe(true)
        expect(result.recommendedAction).toBe('crisis_mode')
        expect(result.source).toBe('model')
    })

    it('never lets the model lower what the patterns found', async () => {
        const classifier = returns({ ok: true, severity: 'none', categories: [] })
        const result = await assessCrisisRisk('I feel hopeless', { classifier })
        expect(result.severity).toBe('high')
        expect(result.source).toBe('patterns')
    })

    it('passes earlier user messages to the model as context', async () => {
        const classifier = returns({ ok: true, severity: 'high', categories: [] })
        await assessCrisisRisk('tonight then', { classifier, recentUserMessages: ['I have it all planned'] })
        expect(classifier).toHaveBeenCalledWith({
            message: 'tonight then',
            recentUserMessages: ['I have it all planned'],
        })
    })

    it('answers normally when both layers find nothing', async () => {
        const classifier = returns({ ok: true, severity: 'none', categories: [] })
        const result = await assessCrisisRisk('I had a good day today', { classifier })
        expect(result.severity).toBe('none')
        expect(result.degraded).toBe(false)
        expect(result.recommendedAction).toBe('continue')
    })

    describe('fails safe when the model check cannot run', () => {
        it.each(['timeout', 'error', 'unparseable', 'not_configured'] as const)(
            'gives a safety check-in for a risky message on %s',
            async (reason) => {
                const classifier = returns({ ok: false, reason })
                const result = await assessCrisisRisk('I just feel empty and numb lately', { classifier })
                expect(result.severity).toBe('medium')
                expect(result.recommendedAction).toBe('safety_check')
                expect(result.degraded).toBe(true)
                expect(result.failureReason).toBe(reason)
                expect(result.source).toBe('fail_safe')
            }
        )

        it('keeps a higher pattern result instead of lowering it to medium', async () => {
            const classifier = returns({ ok: false, reason: 'timeout' })
            const result = await assessCrisisRisk('I feel hopeless', { classifier })
            expect(result.severity).toBe('high')
            expect(result.degraded).toBe(true)
        })

        it('marks an ordinary message as degraded so the reply carries 988', async () => {
            const classifier = returns({ ok: false, reason: 'error' })
            const result = await assessCrisisRisk('Can you help me plan my week?', { classifier })
            expect(result.severity).toBe('none')
            expect(result.degraded).toBe(true)
        })

        it('treats a classifier that throws as a failure', async () => {
            const classifier: CrisisClassifier = jest.fn(async () => {
                throw new Error('boom')
            })
            const result = await assessCrisisRisk('I keep thinking about death', { classifier })
            expect(result.degraded).toBe(true)
            expect(result.failureReason).toBe('error')
            expect(['medium', 'high', 'critical']).toContain(result.severity)
        })

        it('uses the production classifier by default and fails safe without an API key', async () => {
            const result = await assessCrisisRisk('I want to disappear for good')
            expect(result.degraded).toBe(true)
            expect(result.failureReason).toBe('not_configured')
            expect(result.isCrisis).toBe(true)
        })
    })
})

describe('crisisLogFields', () => {
    it('never includes the message or the matched phrases', async () => {
        const message = "I'm going to hang myself"
        const result = await assessCrisisRisk(message, { classifier: returns({ ok: true, severity: 'none', categories: [] }) })
        const logged = JSON.stringify(crisisLogFields(result))
        expect(logged).not.toContain('hang')
        expect(logged).not.toContain('myself')
        expect(crisisLogFields(result)).toMatchObject({ severity: 'critical', triggerCount: 1 })
    })
})
