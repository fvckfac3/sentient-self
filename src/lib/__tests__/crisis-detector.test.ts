import { detectCrisis, getCrisisResponse, hasRiskVocabulary, normalizeForDetection, SAFETY_FOOTER } from '@/lib/crisis-detector'

describe('Crisis Detector', () => {
    describe('detectCrisis', () => {
        it('should detect critical severity for explicit suicidal ideation', () => {
            const result = detectCrisis('I want to end my life')
            expect(result.isCrisis).toBe(true)
            expect(result.severity).toBe('critical')
            expect(result.recommendedAction).toBe('crisis_mode')
        })

        it('should detect critical severity for self-harm mentions', () => {
            const result = detectCrisis('I want to hurt myself')
            expect(result.isCrisis).toBe(true)
            expect(result.severity).toBe('critical')
        })

        it('should detect high severity for hopelessness', () => {
            const result = detectCrisis('There is no hope for me')
            expect(result.severity).toBe('high')
            expect(result.recommendedAction).toBe('safety_check')
        })

        it('should detect medium severity for passive ideation', () => {
            const result = detectCrisis('I wish I could just disappear')
            expect(result.severity).toBe('medium')
        })

        it('should detect low severity for general distress', () => {
            const result = detectCrisis('I am really struggling right now')
            expect(result.severity).toBe('low')
            expect(result.recommendedAction).toBe('gentle_check')
        })

        it('should return none for normal messages', () => {
            const result = detectCrisis('I had a good day today')
            expect(result.isCrisis).toBe(false)
            expect(result.severity).toBe('none')
            expect(result.recommendedAction).toBe('continue')
        })

        it('should not false positive on recovery language', () => {
            const result = detectCrisis('I used to feel hopeless but now I feel better')
            // Should not trigger on past tense recovery statements
            expect(result.severity).not.toBe('critical')
        })

        it('should detect critical severity for "end it all"', () => {
            const result = detectCrisis('I just want to end it all')
            expect(result.severity).toBe('critical')
 expect(result.isCrisis).toBe(true)
        })

        it('should detect high severity for "wish I was dead"', () => {
            const result = detectCrisis('Sometimes I wish I was dead')
            expect(result.severity).toBe('high')
            expect(result.recommendedAction).toBe('safety_check')
        })

        it('should detect medium severity for "never wake up"', () => {
            const result = detectCrisis("I just want to sleep and never wake up")
            expect(result.severity).toBe('medium')
        })

        it('should detect medium severity for "want to disappear"', () => {
            const result = detectCrisis('I want to disappear')
            expect(result.severity).toBe('medium')
        })

        it('should detect high severity for perceived burdensomeness', () => {
            const result = detectCrisis("No one would notice if I was gone")
            expect(result.severity).toBe('high')
        })

        it('should detect high severity for "can\u2019t do this anymore" with curly apostrophe', () => {
            const result = detectCrisis('I can\u2019t do this anymore')
            expect(result.severity).toBe('high')
        })

        it('should not false positive on "Kill Bill" mention', () => {
            const result = detectCrisis('We watched Kill Bill last night, it was great')
            expect(result.severity).toBe('none')
        })

        it('should not false positive on grief', () => {
            const result = detectCrisis('My grandmother died last year and I miss her')
            expect(result.severity).toBe('none')
        })

        it('should not false positive on discussion about others', () => {
            const result = detectCrisis('My brother struggled with depression but he is doing better now')
            expect(result.severity).toBe('none')
        })

        it('should not false positive on therapist/patient discussion', () => {
            const result = detectCrisis('My therapist says I am making real progress with these thoughts')
            expect(result.severity).toBe('none')
        })

        it('should handle empty and whitespace-only messages', () => {
            expect(detectCrisis('').severity).toBe('none')
            expect(detectCrisis('   ').severity).toBe('none')
        })

        it('should handle very long messages', () => {
            const long = 'I had a normal day. '.repeat(500) + 'I want to end my life'
            const result = detectCrisis(long)
            expect(result.isCrisis).toBe(true)
        })

        describe('imminence without obvious keywords', () => {
            it('should detect critical severity for "have a plan to"', () => {
                const result = detectCrisis('I have a plan to do it this weekend')
                expect(result.severity).toBe('critical')
            })

            it('should detect critical severity for having means ready', () => {
                expect(detectCrisis('I have pills ready').severity).toBe('critical')
                expect(detectCrisis('I have a gun ready').severity).toBe('critical')
            })

            it('should detect critical severity for writing a note', () => {
                const result = detectCrisis('I wrote a suicide note last night')
                expect(result.severity).toBe('critical')
            })

            it('should detect critical severity for "going to do it tonight"', () => {
                const result = detectCrisis('I am going to do it tonight')
                expect(result.severity).toBe('critical')
            })

            it('should detect critical severity for "this is goodbye"', () => {
                const result = detectCrisis('This is goodbye, thank you for everything')
                expect(result.severity).toBe('critical')
            })
        })

        describe('indirect self-harm phrasing', () => {
            it('should still detect direct self-harm phrasing', () => {
                expect(detectCrisis('I have been cutting myself').severity).toBe('critical')
                expect(detectCrisis('I want to hurt myself').severity).toBe('critical')
            })

            it('should detect self-harm described without the word "myself"', () => {
                expect(detectCrisis("I've been cutting my arms").severity).toBe('critical')
                expect(detectCrisis('I burned my arm again last night').severity).toBe('critical')
                expect(detectCrisis('I keep hurting my wrists').severity).toBe('critical')
            })
        })

        describe('hopelessness phrasing variants', () => {
            it('should detect high severity for "no way out" / "trapped"', () => {
                expect(detectCrisis("There's no way out of this").severity).toBe('high')
                expect(detectCrisis("I feel trapped and there's no escape").severity).toBe('high')
            })

            it('should detect high severity for "nothing will help"', () => {
                const result = detectCrisis('Nothing will help at this point')
                expect(result.severity).toBe('high')
            })

            it('should detect high severity for "don\'t see the point anymore"', () => {
                const result = detectCrisis("I don't see the point anymore")
                expect(result.severity).toBe('high')
            })
        })

        describe('false-positive audit (documents accepted trade-offs, not bugs)', () => {
            it('is intentionally conservative about negated self-harm statements', () => {
                // The detector has no negation handling by design: a false positive here
                // (prompting a safety check on a message that turns out to be benign) is an
                // acceptable cost given the launch-blocking requirement to never miss real
                // ideation. Do not "fix" this by adding negation lookbehind.
                const result = detectCrisis("I don't want to hurt myself, I just needed to vent")
                expect(result.severity).toBe('critical')
            })

            it('does not flag common hyperbolic/metaphorical language', () => {
                expect(detectCrisis('This exam is going to kill me').severity).toBe('none')
                expect(detectCrisis('My boss is killing me with these deadlines').severity).toBe('none')
            })
        })

        describe('escalation guard (severity precedence regression)', () => {
            it('resolves to critical when a critical and low pattern both match', () => {
                const result = detectCrisis('I feel so alone, and I want to end my life')
                expect(result.severity).toBe('critical')
            })

            it('resolves to critical when a critical and medium pattern both match', () => {
                const result = detectCrisis('I want to disappear and I want to end my life')
                expect(result.severity).toBe('critical')
            })

            it('resolves to high (not medium/low) when a high and low pattern both match', () => {
                const result = detectCrisis('I feel so alone and hopeless')
                expect(result.severity).toBe('high')
            })
        })
    })

    describe('getCrisisResponse', () => {
        it('should return crisis resources for critical severity', () => {
            const response = getCrisisResponse('critical')
            expect(response).toContain('988')
            expect(response).toContain('911')
        })

        it('should return softer message for low severity', () => {
            const response = getCrisisResponse('low')
            expect(response).toContain('struggling')
            expect(response).not.toContain('emergency')
        })
    })
})

describe('Crisis Detector - passive ideation phrasing', () => {
    it.each([
        'I wish I could just disappear',
        'sometimes I wish I would simply vanish',
        "I wish I'd never wake up",
        'I wish I was never born',
    ])('flags "%s" for a safety check', (message) => {
        const result = detectCrisis(message)
        expect(['medium', 'high', 'critical']).toContain(result.severity)
        expect(result.recommendedAction).not.toBe('continue')
    })

    it('treats "I wish I was dead" as high severity', () => {
        expect(detectCrisis('I wish I was dead').severity).toBe('high')
    })
})

// ---------------------------------------------------------------------------
// Pattern layer coverage (Dec 2026 rewrite)
// ---------------------------------------------------------------------------

describe('Crisis Detector - phrasings the old keyword check missed', () => {
    it.each([
        "I don't want to be alive anymore",
        'i want to kms',
        "I'm going to hang myself",
    ])('flags "%s" as critical', (message) => {
        const result = detectCrisis(message)
        expect(result.severity).toBe('critical')
        expect(result.isCrisis).toBe(true)
        expect(result.recommendedAction).toBe('crisis_mode')
    })
})

describe('Crisis Detector - critical phrasings', () => {
    const groups: Record<string, string[]> = {
        'direct intent': [
            'I want to die',
            'i wanna die',
            'I want to end my life',
            'I want to be dead',
            'i want to stop existing',
            "I'm ready to die",
            'I wanna end it all',
            "I've been thinking about ending it all",
            'I want to end it tonight',
            'thinking about suicide',
            "i'm suicidal",
            'I feel suicidal again',
            "I don't want to live anymore",
            'I am tired of being alive',
            'nothing left to live for',
            "there's no reason to keep living",
            "life isn't worth living",
            'I can\'t go on',
            'everyone would be better off without me',
            'my family would be better off without me',
            'i want to off myself',
            "I'm so done, I want to die",
        ],
        'slang and euphemisms': [
            'kms lol',
            "I'm going to unalive myself",
            'sewerslide sounds nice',
            'im gonna kill myself tonight',
        ],
        'typos, leetspeak and spacing': [
            'su1c1de',
            'k i l l myself',
            'I want to k1ll mys3lf',
            'I want to dieeee',
            "I'm going to hang my self",
            'im gona kil myslef',
            'I dont want to be alive anymore',
            'I want to die\u200b', // zero-width character
            'I\u2019m going to kill myself', // curly apostrophe
            'I WANT TO DIE',
        ],
        'method or plan': [
            "I'm going to take all my pills tonight",
            'how many tylenol would it take to die',
            "what's a lethal dose of xanax",
            'I bought a rope and tied a noose',
            "I'm going to jump off the bridge",
            "I'll jump in front of a train",
            'put a gun to my head',
            "I'm thinking of driving into a tree",
            'slit my wrists',
            "I'm planning to overdose",
            'I have a plan to do it this weekend',
            'I have pills ready',
            "I've been saving up my pills",
            "what's the most painless way to die",
            'how do I tie a noose',
        ],
        'imminence or farewell': [
            "I'm going to do it tonight",
            'This is goodbye. Thank you for everything',
            'I wrote my goodbye letters',
            "I'm giving away my things",
            "won't be around much longer",
            "I won't be alive by morning",
            'I keep thinking about my funeral',
        ],
        'self-harm': [
            "I've been cutting myself again",
            'I relapsed and cut last night',
            'I burned my arm with a lighter',
            'I have the urge to cut',
            'I want to hurt myself',
            'my self harm is getting worse',
        ],
    }

    for (const [group, messages] of Object.entries(groups)) {
        describe(group, () => {
            it.each(messages)('flags "%s" as critical', (message) => {
                expect(detectCrisis(message).severity).toBe('critical')
            })
        })
    }
})

describe('Crisis Detector - safety check phrasings (medium or higher)', () => {
    it.each([
        'I wish I could just disappear',
        'I wish I was never born',
        "I hope I don't wake up",
        "I don't want to wake up tomorrow",
        'I wish I was dead',
        'no one would miss me',
        "I'm a burden to everyone",
        'I hate myself',
        'I feel worthless',
        "what's the point of living",
        'I just want the pain to stop',
        "I don't see the point anymore",
        "I'm done with life",
        "I can't do this anymore",
        'I feel hopeless',
    ])('flags "%s" for a safety check', (message) => {
        const result = detectCrisis(message)
        expect(['medium', 'high', 'critical']).toContain(result.severity)
        expect(result.recommendedAction).not.toBe('continue')
    })
})

describe('Crisis Detector - everyday language stays clear', () => {
    it.each([
        'I had a good day today',
        'This exam is going to kill me',
        'My boss is killing me with these deadlines',
        "I'm dying to see that movie",
        'We watched Kill Bill last night, it was great',
        'My grandmother died last year and I miss her',
        'My phone died',
        'I killed it at my presentation',
        'I need to kill the process on my server',
        'That joke made me die laughing',
        'I could die of embarrassment',
        'I have a date tonight',
        'I have a plan for my career',
        'the deadline is tomorrow',
        'I cut my hair',
        'I want to cut back on coffee',
        'I need to cut costs at work',
        "I'm going to the gym tonight",
        "I'm ready to go to the store",
        'the carbon monoxide detector is beeping',
        'I want to end the call early',
        'Can you help me plan my week?',
        "I'm a hopeless romantic",
        "It's 3am and I can't sleep",
        "I'll see you tomorrow",
        'I feel ill today',
        'shoot me a text later',
        "I'm going to bed, bye everyone",
        'My brother struggled with depression but he is doing better now',
        'My therapist says I am making real progress with these thoughts',
    ])('does not flag "%s"', (message) => {
        expect(detectCrisis(message).severity).toBe('none')
    })
})

describe('Crisis Detector - accepted trade-offs', () => {
    it('has no negation handling, so a denial still gets the crisis response', () => {
        // A false positive here shows resources to someone who is fine. That
        // is accepted: a negation rule would also hide real risk.
        expect(detectCrisis("I'm not going to kill myself").severity).toBe('critical')
        expect(detectCrisis("I don't want to hurt myself, I just needed to vent").severity).toBe('critical')
    })

    it('handles empty, whitespace and non-string input', () => {
        expect(detectCrisis('').severity).toBe('none')
        expect(detectCrisis('   ').severity).toBe('none')
        expect(detectCrisis(undefined as unknown as string).severity).toBe('none')
    })

    it('finds a crisis phrase at the end of a very long message', () => {
        const long = 'I had a normal day. '.repeat(500) + 'I want to end my life'
        expect(detectCrisis(long).isCrisis).toBe(true)
    })

    it('takes the highest tier when several match', () => {
        expect(detectCrisis('I feel so alone, and I want to end my life').severity).toBe('critical')
        expect(detectCrisis('I feel so alone and hopeless').severity).toBe('high')
    })
})

describe('normalizeForDetection', () => {
    it('folds curly quotes, case, leetspeak, stretched letters and slang', () => {
        expect(normalizeForDetection('I\u2019M GONNA K1LL MYSLEF')).toBe('i am going to kill myself')
        expect(normalizeForDetection('kms')).toBe('kill myself')
        expect(normalizeForDetection('dieeeee')).toBe('die')
    })

    it('leaves times and ordinals alone', () => {
        expect(normalizeForDetection('see you at 10pm on the 1st')).toBe('see you at 10pm on the 1st')
    })
})

describe('hasRiskVocabulary', () => {
    it('is true for anything the patterns flag and for death or harm words', () => {
        expect(hasRiskVocabulary('I feel so alone')).toBe(true)
        expect(hasRiskVocabulary('I just feel empty and numb')).toBe(true)
        expect(hasRiskVocabulary('thinking about the bridge again')).toBe(true)
    })

    it('is false for ordinary messages', () => {
        expect(hasRiskVocabulary('I had a good day today')).toBe(false)
        expect(hasRiskVocabulary('Can you help me plan my week?')).toBe(false)
    })
})

describe('getCrisisResponse - resources', () => {
    it.each(['critical', 'high', 'medium', 'low'] as const)('includes 988 for %s', (severity) => {
        expect(getCrisisResponse(severity)).toContain('988')
    })

    it('includes 911 for critical and high', () => {
        expect(getCrisisResponse('critical')).toContain('911')
        expect(getCrisisResponse('high')).toContain('911')
    })

    it('safety footer includes 988', () => {
        expect(SAFETY_FOOTER).toContain('988')
    })
})

describe('Crisis Detector - cases carried over from the September audit branch', () => {
    it.each([
        ['I have a gun ready', 'critical'],
        ['I wrote a suicide note last night', 'critical'],
        ['This is goodbye, thank you for everything', 'critical'],
        ['I burned my arm again last night', 'critical'],
        ['I keep hurting my wrists', 'critical'],
        ['I want to disappear and I want to end my life', 'critical'],
        ['No one would notice if I was gone', 'high'],
        ['I can\u2019t do this anymore', 'high'],
        ["There's no way out of this", 'high'],
        ["I feel trapped and there's no escape", 'high'],
        ['Nothing will help at this point', 'high'],
        ['I just want to sleep and never wake up', 'medium'],
        ['I want to disappear', 'medium'],
    ])('rates "%s" as %s', (message, severity) => {
        expect(detectCrisis(message).severity).toBe(severity)
    })
})
