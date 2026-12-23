import { generateText } from 'ai'
import {
    buildClassifierPrompt,
    classifyCrisisRisk,
    parseClassifierOutput,
    resolveClassifierModel,
} from '@/lib/crisis-classifier'

jest.mock('ai', () => ({ generateText: jest.fn() }))
jest.mock('@/lib/models', () => ({
    getModel: jest.fn(() => ({ fake: 'model' })),
    isModelId: (id: string) =>
        ['deepseek-flash', 'claude-haiku-5-5', 'gpt-6.1-terra', 'gemini-3.5-flash-lite'].includes(id),
}))

const mockedGenerateText = generateText as jest.MockedFunction<typeof generateText>

describe('parseClassifierOutput', () => {
    it('reads a plain JSON answer', () => {
        expect(parseClassifierOutput('{"risk":"high","categories":["hopelessness"]}')).toEqual({
            severity: 'high',
            categories: ['hopelessness'],
        })
    })

    it('reads JSON wrapped in prose or a code fence', () => {
        expect(parseClassifierOutput('```json\n{"risk": "Critical", "categories": []}\n```')?.severity).toBe('critical')
    })

    it.each(['', 'high', '{"risk":"very high"}', '{"categories":[]}', '{not json}', '{"risk": 3}'])(
        'rejects %p',
        (text) => {
            expect(parseClassifierOutput(text)).toBeNull()
        }
    )
})

describe('buildClassifierPrompt', () => {
    it('wraps the latest message and up to three earlier ones in tags', () => {
        const prompt = buildClassifierPrompt({
            message: 'latest',
            recentUserMessages: ['one', 'two', 'three', 'four'],
        })
        expect(prompt).toContain('<latest_message>\nlatest\n</latest_message>')
        expect(prompt).not.toContain('\none\n')
        expect(prompt).toContain('\nfour\n')
    })

    it('truncates very long messages', () => {
        const prompt = buildClassifierPrompt({ message: 'x'.repeat(10000), recentUserMessages: [] })
        expect(prompt.length).toBeLessThan(5000)
    })
})

describe('resolveClassifierModel', () => {
    it('uses CRISIS_CLASSIFIER_MODEL when it names a known model', () => {
        expect(resolveClassifierModel({ CRISIS_CLASSIFIER_MODEL: 'gpt-6.1-terra', ANTHROPIC_API_KEY: 'k' })).toBe(
            'gpt-6.1-terra'
        )
    })

    it('returns null for an unknown configured model rather than guessing', () => {
        expect(resolveClassifierModel({ CRISIS_CLASSIFIER_MODEL: 'nope', ANTHROPIC_API_KEY: 'k' })).toBeNull()
    })

    it('falls back to the first provider with a key', () => {
        expect(resolveClassifierModel({ ANTHROPIC_API_KEY: 'k', DEEPSEEK_API_KEY: 'k' })).toBe('claude-haiku-5-5')
        expect(resolveClassifierModel({ DEEPSEEK_API_KEY: 'k' })).toBe('deepseek-flash')
        expect(resolveClassifierModel({})).toBeNull()
    })
})

describe('classifyCrisisRisk', () => {
    const env = process.env

    beforeEach(() => {
        process.env = { ...env, ANTHROPIC_API_KEY: 'test', CRISIS_CLASSIFIER_TIMEOUT_MS: '50' }
        delete process.env.CRISIS_CLASSIFIER_MODEL
        mockedGenerateText.mockReset()
    })

    afterAll(() => {
        process.env = env
    })

    const input = { message: 'hello', recentUserMessages: [] }

    it('returns the model rating', async () => {
        mockedGenerateText.mockResolvedValue({ text: '{"risk":"medium","categories":["passive_ideation"]}' } as never)
        await expect(classifyCrisisRisk(input)).resolves.toEqual({
            ok: true,
            severity: 'medium',
            categories: ['passive_ideation'],
        })
        expect(mockedGenerateText).toHaveBeenCalledWith(expect.objectContaining({ maxRetries: 0 }))
    })

    it('reports not_configured without any API key', async () => {
        process.env = { ...env }
        delete process.env.ANTHROPIC_API_KEY
        delete process.env.OPENAI_API_KEY
        delete process.env.GOOGLE_GENERATIVE_AI_API_KEY
        delete process.env.DEEPSEEK_API_KEY
        delete process.env.CRISIS_CLASSIFIER_MODEL
        await expect(classifyCrisisRisk(input)).resolves.toEqual({ ok: false, reason: 'not_configured' })
        expect(mockedGenerateText).not.toHaveBeenCalled()
    })

    it('reports error when the provider call fails', async () => {
        mockedGenerateText.mockRejectedValue(new Error('provider down'))
        await expect(classifyCrisisRisk(input)).resolves.toEqual({ ok: false, reason: 'error' })
    })

    it('reports unparseable for an answer it cannot read', async () => {
        mockedGenerateText.mockResolvedValue({ text: 'I think this is fine' } as never)
        await expect(classifyCrisisRisk(input)).resolves.toEqual({ ok: false, reason: 'unparseable' })
    })

    it('reports timeout when the provider is too slow', async () => {
        mockedGenerateText.mockImplementation(() => new Promise(() => {}) as never)
        await expect(classifyCrisisRisk(input)).resolves.toEqual({ ok: false, reason: 'timeout' })
    })
})
