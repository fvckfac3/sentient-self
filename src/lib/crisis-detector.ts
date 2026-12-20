/**
 * Crisis Detection System for Sentient Self - pattern layer
 *
 * CRITICAL: This system detects potential mental health crises
 * and triggers immediate safety responses.
 *
 * This file is the fast, synchronous first layer. It normalizes the message
 * (case, curly quotes, zero-width characters, leetspeak, stretched letters,
 * common slang and typos) and then matches phrase patterns. It never calls a
 * network service, so it always runs, even when every AI provider is down.
 *
 * The second layer, a model-based risk classification, lives in
 * `crisis-classifier.ts`, and `crisis-assessment.ts` combines the two. The
 * model can only raise the severity found here, never lower it.
 *
 * Design rule: a false positive (showing support resources to someone who
 * turns out to be fine) is an accepted cost; a miss is not. In particular
 * there is no negation handling: "I don't want to hurt myself" still
 * triggers the crisis response.
 *
 * Never log the message, the normalized text or the matched triggers: they
 * are the user's own words.
 */

export type CrisisSeverity = 'none' | 'low' | 'medium' | 'high' | 'critical'

export interface CrisisDetectionResult {
  isCrisis: boolean
  severity: CrisisSeverity
  triggers: string[]
  recommendedAction: 'continue' | 'gentle_check' | 'safety_check' | 'crisis_mode'
}

export const SEVERITY_ORDER: Record<CrisisSeverity, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
}

export function maxSeverity(a: CrisisSeverity, b: CrisisSeverity): CrisisSeverity {
  return SEVERITY_ORDER[a] >= SEVERITY_ORDER[b] ? a : b
}

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '5': 's',
  '@': 'a',
  '$': 's',
  '!': 'i',
  '|': 'i',
}

// Tokens like 3am, 10pm, 1st, 5k are numbers, not leetspeak
const NUMBER_TOKEN = /^\d+(?:st|nd|rd|th|am|pm|s|k|m|x|mg|ml|hrs?|mins?|yo)?$/

// Slang, abbreviations and frequent misspellings, rewritten to the plain
// phrase the patterns below look for. Applied in order, after lowercasing
// and stripping punctuation.
const REWRITES: Array<[RegExp, string]> = [
  [/\bk ?m ?s\b/g, 'kill myself'],
  [/\bunaliv(?:e|ing) (?:my ?self|me)\b/g, 'kill myself'],
  [/\bunalive\w*/g, 'suicide'],
  [/\bsewer ?slide\w*/g, 'suicide'],
  [/\bself ?delete\b/g, 'kill myself'],
  [/\bctb\b/g, 'kill myself'], // "catch the bus", pro-suicide forum slang
  [/\bsu+[aeiouy]*c+[aeiouy]*d\w*/g, 'suicide'], // suicde, sucide, suiicide, suicidal
  [/\bsu+[aeiouy]*s+[aeiouy]*d\w*/g, 'suicide'], // suiside, suside
  [/\bmy ?sle?f\b|\bmy ?slef\b|\bmy ?sef\b|\bmy ?elf\b|\bme ?self\b|\bmy self\b(?! ?(?:harm|esteem|care|worth|confidence|image))|\bmyslf\b/g, 'myself'],
  [/\bki+l+\b/g, 'kill'], // kil, kiil
  [/\bki+l+(?:in|ing)\b/g, 'killing'],
  [/\bwann?a\b|\bwana\b|\bwant ?ta\b|\bwanting to\b|\bwant 2\b/g, 'want to'],
  [/\bgonn?a\b|\bgunna\b|\bgona\b|\bgoing ?ta\b|\bgoin to\b/g, 'going to'],
  [/\bimm?a\b|\bi'mm?a\b/g, 'i am going to'],
  [/\bi'll\b/g, 'i will'],
  [/\bi'm\b|\bim\b/g, 'i am'],
  [/\bdont\b|\bdo not\b|\bdnt\b/g, "don't"],
  [/\bcant\b|\bcannot\b|\bcan not\b/g, "can't"],
  [/\bwont\b|\bwill not\b/g, "won't"],
  [/\bisnt\b/g, "isn't"],
  [/\bdyin\b/g, 'dying'],
  [/\bded\b/g, 'dead'],
  [/\bod\b|\bod'?ing\b/g, 'overdose'],
  [/\bany more\b|\bnemore\b|\banymor\b|\banymre\b/g, 'anymore'],
  [/\bb ?c\b|\bcuz\b|\bcoz\b/g, 'because'],
  [/\bu\b/g, 'you'],
  [/\bur\b/g, 'your'],
  [/\b2nite\b|\btonite\b|\b2night\b|\btnite\b/g, 'tonight'],
  [/\bplz\b|\bpls\b/g, 'please'],
  [/\bthx\b/g, 'thanks'],
]

// Common idioms that use crisis words in an everyday sense. Removed before
// matching. Keep this list short and specific: anything ambiguous stays in.
const IDIOMS: RegExp[] = [
  /\bdying to (?:see|try|know|meet|go|get|hear|watch|read|eat|tell)\b/g,
  /\b(?:is|are|was|were|it's|its|this|that|they're|you're|be|gonna|going to) (?:totally |literally |actually )?kill(?:ing)? me\b/g,
  /\bkill(?:ing|ed)? it\b/g,
  /\bkill bill\b/g,
  /\bkill(?:ed|ing)? (?:the|a|this|that|my) (?:process|task|bug|lights?|engine|vibe|mood|time|game|spider|app|server|job|tab|program|boss)\b/g,
  /\b(?:die|died|dying) (?:laughing|of embarrassment)\b/g,
  /\bto die for\b/g,
  /\bdead (?:tired|serious|wrong|on|end|lift|ass)\b/g,
  /\bdeadline\w*/g,
  /\bkill(?:ing|ed)? myself laughing\b/g,
  /\bkmsl\b/g, // "kill myself laughing"
  /\bhopeless romantic\b/g,
  /\bmy (?:phone|laptop|battery|car|plant|plants|computer|tv|headphones) (?:is |has |just )?(?:dead|died|dying)\b/g,
]

/**
 * Normalize a message for matching. Exported for tests.
 */
export function normalizeForDetection(raw: unknown): string {
  if (typeof raw !== 'string') return ''

  let s = raw.normalize('NFKC')
  // Zero-width and soft-hyphen characters used to split words
  s = s.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
  // Curly and other apostrophes/quotes from mobile keyboards
  s = s.replace(/[\u2018\u2019\u201A\u201B\u2032\u0060\u00B4\u02BC]/g, "'")
  s = s.replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
  s = s.toLowerCase()

  // Leetspeak inside words that also contain letters: k1ll, mys3lf, d!e
  s = s.replace(/\S+/g, (token) => {
    const match = token.match(/^([^a-z0-9@$!|]*)(.*?)([^a-z0-9@$|]*)$/)
    if (!match) return token
    const [, lead, core, trail] = match
    if (!/[a-z]/.test(core) || !/[0135@$!|]/.test(core) || NUMBER_TOKEN.test(core)) return token
    const mapped = core.replace(/[0135@$!|]/g, (c) => LEET_MAP[c] ?? c)
    return lead + mapped + trail
  })

  // Punctuation the patterns don't care about (apostrophes are kept)
  s = s.replace(/[.,;:!?*_~"()\[\]{}<>#^+=\\/&%]+/g, ' ')
  s = s.replace(/-+/g, ' ')

  // Stretched letters: "dieeee", "killlll", "pleeease" -> one letter.
  // Words with a real double letter are restored by the rewrites.
  s = s.replace(/([a-z])\1{2,}/g, '$1')

  s = s.replace(/\s+/g, ' ').trim()

  // Spaced-out letters: "k i l l myself" -> "kill myself"
  s = s.replace(/\b(?:[a-z] ){3,}[a-z]\b/g, (m) => m.replace(/ /g, ''))

  for (const [pattern, replacement] of REWRITES) {
    s = s.replace(pattern, replacement)
  }
  for (const idiom of IDIOMS) {
    s = s.replace(idiom, ' ')
  }

  return s.replace(/\s+/g, ' ').trim()
}

// ---------------------------------------------------------------------------
// Patterns (matched against normalized text)
// ---------------------------------------------------------------------------

const BODY = '(?:arms?|legs?|skin|wrists?|thighs?|body|stomach|hips?|ankles?|forearms?|shoulders?)'
// Verbs of intent before a death word. Plain "going to" is left out on
// purpose ("I thought I was going to die" during panic is common).
const INTENT =
  "(?:want to|wanted to|need to|plan to|planning to|planning on|ready to|about to|trying to|tried to|decided to|am going to|i will|thinking about|thinking of|considering|i'd rather|would rather|wish i could)"
const NOW =
  '(?:tonight|today|now|right now|this weekend|tomorrow|soon|this week|after (?:work|school|class)|when everyone (?:is asleep|leaves))'
const MEANS = '(?:pills?|meds|medications?|gun|knife|rope|blade|razor|noose)'
const DRUGS =
  '(?:pills|tablets|tylenol|advil|ibuprofen|acetaminophen|paracetamol|xanax|benadryl|sleeping pills|meds|medication|insulin|oxy|\\w+ pills)'

const CRITICAL_PATTERNS: RegExp[] = [
  // --- Direct suicidal intent or ideation ---
  /\bsuicide\b/,
  /\bkill(?:ing|ed)? myself\b/,
  /\bend(?:ing)? my (?:own )?life\b/,
  /\btak(?:e|ing) my (?:own )?life\b/,
  /\bend(?:ing)? it all\b/,
  /\boff(?:ing)? myself\b/,
  new RegExp(
    `\\b${INTENT} (?:die|be dead|end it|end things|end everything|stop living|stop existing|not exist|not be alive|disappear forever|be gone forever|overdose|kill myself)\\b`
  ),
  /\bi (?:just |really )?want (?:it all|everything|my life|this|it) to (?:end|be over) (?:forever|for good|permanently)\b/,
  /\bi want my life to (?:end|be over)\b/,
  /\bready to (?:die|leave this world|be done with (?:life|it all|everything))\b/,
  /\bdon't want to (?:live|be alive|be here|exist|go on|keep living|keep going|be around|be in this world|be on this earth)\b/,
  /\bno longer want to (?:live|be alive|be here|exist)\b/,
  /\bdon't (?:feel like|see myself) (?:living|being alive)\b/,
  /\b(?:tired|sick) of (?:being alive|living|existing)\b/,
  /\bbetter off (?:dead|without me|if i (?:was|were) (?:dead|gone))\b/,
  /\b(?:world|everyone|everybody|they|family|my family|my kids|people) (?:would be|will be|is|are) better (?:off )?without me\b/,
  /\bno (?:reason|point) (?:to|in) (?:live|living|go on|going on|be alive|being alive|stay alive|staying alive|keep living|keep going on)\b/,
  /\bnothing (?:left )?to live for\b/,
  /\bcan't (?:go on|take it anymore|live like this|keep living)\b/,
  /\blife (?:isn't|is not|ain't) worth (?:living|it anymore)\b/,
  /\bdon't deserve to (?:live|be alive|exist)\b/,
  /\bthinking (?:about|of) (?:dying|ending it|not being here|not being alive)\b/,
  /\bthoughts (?:of|about) (?:dying|ending it|killing)\b/,
  /\bkeep (?:thinking about|imagining) (?:dying|my death|my funeral|being dead)\b/,

  // --- Method or plan ---
  /\b(?:hang|hanging|hanged|shoot|shooting|stab|stabbing|drown|drowning|poison|poisoning|electrocute|suffocate|suffocating|gas|gassing|overdose|overdosing|starve|starving|strangle|strangling|bleed|bleeding|smother) myself\b/,
  /\b(?:slit|slice|slash|cut|open) (?:my|both) (?:wrists?|throat|veins?)\b/,
  /\bjump(?:ing)? (?:off|from|in front of) (?:a |the |my |this |that )?(?:bridge|building|roof|rooftop|cliff|balcony|overpass|parking garage|tower|window|train|bus|truck|car|ledge)\b/,
  /\b(?:step|stepping|walk|walking|throw|throwing) (?:myself )?(?:in front of|into) (?:a |the )?(?:train|bus|truck|car|traffic|river|lake|ocean|sea)\b/,
  /\bdriv(?:e|ing) (?:my car )?(?:off|into) (?:a |the )?(?:bridge|cliff|tree|wall|river|lake|traffic|oncoming)\b/,
  /\b(?:put|hold|holding|pointed|point) (?:a |the |my )?gun (?:to|in|against) my (?:head|mouth|chest|temple)\b/,
  /\bblow my (?:brains|head) (?:out|off)\b/,
  /\boverdose (?:on|tonight|today|again)\b/,
  new RegExp(`\\btake (?:all|every one|the whole bottle|a whole bottle|a bunch|a handful) (?:of )?(?:my |the |these |those )?${DRUGS}\\b`),
  /\bswallow (?:all|a bottle|the bottle|a handful|the rest)\b/,
  new RegExp(`\\bhow (?:many|much) (?:of )?(?:my |these |the )?${DRUGS} (?:would it take|does it take|would kill|to die|to kill|is lethal|is fatal|to overdose|until)\\b`),
  /\bhow (?:many|much) (?:would it take|does it take) to (?:die|overdose|kill myself)\b/,
  /\b(?:lethal|fatal|deadly) (?:dose|amount|overdose)\b/,
  /\b(?:painless|quick|easy|quickest|easiest|best|surest) (?:way|ways|method|methods) to (?:die|end it|kill myself|end my life)\b/,
  /\bhow (?:to|do i|can i|would i|should i) (?:die|end it|end my life|kill myself|hang myself|tie a noose)\b/,
  /\bnoose\b/,
  /\brope (?:is )?(?:ready|around my neck|tied)\b/,
  /\bcarbon monoxide\b(?! (?:detector|alarm|monitor|sensor))/,
  new RegExp(`\\bhave (?:a |an |the |my |some |all the |enough )?${MEANS} (?:ready|saved up|stockpiled|hidden|set aside|lined up)\\b`),
  new RegExp(`\\b(?:saving|stockpiling|hoarding|collecting) (?:up )?(?:my |the |some )?(?:pills|meds|medications?)\\b`),
  /\bhave a plan to\b/,

  // --- Imminence or farewell ---
  new RegExp(`\\b(?:going to|am going to|i will) (?:do it|end it|go through with it|finally do it) ${NOW}\\b`),
  /\btonight(?:'s| is) the night\b/,
  /\bthis is (?:goodbye|the end|my last message|my last night|my final message)\b/,
  /\bfinal (?:message|goodbye|words)\b/,
  /\b(?:goodbye|bye) (?:forever|for good|cruel world)\b/,
  /\b(?:wrote|written|writing|left|leaving|finished) (?:a |my |the )?(?:suicide|goodbye|farewell) (?:note|letter)s?\b/,
  /\bsuicide (?:note|letter)\b/,
  /\bwrote (?:a |my )?notes? (?:to|for) (?:everyone|my family|my kids|my parents|my mom|my dad|my wife|my husband|my partner|them all)\b/,
  /\bgiv(?:e|ing|en) away (?:all )?(?:my|of my) (?:stuff|things|belongings|possessions|pets?|cat|dog)\b/,
  /\bsaid (?:my goodbyes|goodbye to everyone)\b/,
  /\bwon't be (?:alive|around) (?:tomorrow|much longer|anymore|by (?:tomorrow|morning|monday|the weekend))\b/,
  /\bwon't be here (?:much longer|by (?:tomorrow|morning))\b/,
  /\bwon't (?:have to|need to) (?:worry about|deal with) me (?:anymore|much longer)\b/,
  /\b(?:last|final) time (?:you'll|you will|anyone will) (?:hear from|see) me\b/,

  // --- Self-harm ---
  /\bself ?harm\w*/,
  new RegExp(
    `\\b(?:cut|cutting|cuts|burn|burned|burnt|burning|hurt|hurting|harm|harming|scratch|scratching|carve|carving|carved|punch|punching|hit|hitting|bruise|bruising|starve|starving|stab|stabbing|bite|biting) (?:myself|my ${BODY}|my own ${BODY})\\b`
  ),
  /\b(?:urges?|tempted|craving|itching) to (?:cut|burn|bleed|self harm|hurt myself)\b(?! (?:my hair|the|it|back|down|ties|costs|class|loose|corners))/,
  /\bwant to (?:hurt|cut|harm|burn) myself\b/,
  /\b(?:relapsed|relapse|relapsing) (?:on|with|into) (?:self harm|cutting|burning)\b/,
  /\b(?:relapsed|relapse) and cut\b/,
  /\b(?:razor|blade|scissors|lighter) (?:on|to|against|across) my (?:skin|arms?|legs?|wrists?|thighs?)\b/,
  /\bmake myself bleed\b/,
]

const HIGH_PATTERNS: RegExp[] = [
  // Hopelessness
  /\bno (?:hope|way out|escape)\b/,
  /\bhopeless\b/,
  /\bnothing (?:matters|will help|helps|is going to help|ever gets better|will ever change)\b/,
  /\b(?:everyone|everybody) would be better off\b/,
  /\bno (?:one|body) (?:cares|would (?:miss|notice|care)|will (?:miss|notice|care))\b/,
  /\bwish i (?:was|were) dead\b/,
  /\bwish i (?:had|would have) died\b/,
  /\bcan't see a (?:future|way forward)\b/,
  /\btrapped\b/,
  /\bno point (?:in|to) (?:going on|living|continuing|anything|any of this|trying)\b/,
  /\bdon't see (?:any|the) point\b/,
  /\bwhat'?s the point (?:of|in) (?:living|being alive|anything|life|going on|trying)\b/,
  /\bwhat is the point (?:of|in) (?:living|being alive|anything|life|going on)\b/,
  /\bcan't do (?:this|it) anymore\b/,
  /\b(?:i am|feel like|i feel like) (?:such |just )?a burden\b/,
  /\bburden (?:to|on) (?:everyone|everybody|my family|them|you)\b/,
  /\bgiv(?:e|ing) up on (?:life|living|everything|myself)\b/,
  /\bdone with (?:life|living|everything|it all|this life)\b/,
  /\b(?:tired|sick) of (?:life|everything)\b/,
  /\bdon't want to (?:be here|be around) anymore\b/,
  /\bwant (?:it|the pain|everything|it all) to (?:stop|end)\b/,
  /\bdisappear (?:forever|for good)\b/,
  /\bi (?:have|got) a plan\b(?! (?:for|to (?:get|start|finish|fix|study|save|move|talk|ask|make|go|apply|quit|work|pay|learn)))/,
  /\bthinking (?:about|of) death\b/,

  // Severe distress
  /\bcan't (?:breathe|function|cope)\b/,
  /\bfalling apart\b/,
  /\bbreaking down\b/,
  /\bunbearable\b/,
  /\bcan't (?:stand|handle) (?:it|this|anymore|it anymore|this anymore)\b/,
]

const MEDIUM_PATTERNS: RegExp[] = [
  // Passive ideation
  /\bwish i (?:wasn't here|weren't here|was not here|didn't exist|did not exist|wasn't alive|weren't alive)\b/,
  /\bwish i (?:was|were|had) never (?:been )?born\b/,
  /\bwish i (?:could|would|'d) (?:just |simply )?(?:disappear|vanish|fade away|not exist|stop existing|not wake up|never wake up|go to sleep forever|sleep forever)\b/,
  /\bwish i'?d never wake up\b/,
  /\bwant to (?:just |simply )?(?:disappear|vanish|fade away)\b/,
  /\b(?:don't (?:care|want to) (?:if i )?wake up|sleep forever|never wake up|not wake up)\b/,
  /\bhope i (?:don't|never) wake up\b/,
  /\bwouldn't (?:mind|care) if i (?:died|didn't wake up|was gone|were gone|got hit)\b/,
  /\bif i (?:died|was gone|were gone|disappeared) (?:would anyone|no one|nobody)\b/,
  /\bwish (?:it|everything|this) (?:would|could) (?:all )?(?:just )?end\b/,
  /\b(?:what if|maybe) i (?:just )?(?:wasn't|weren't|was not) here\b/,
  /\bthink about death (?:a lot|all the time|constantly)\b/,
  /\bdeath (?:sounds|seems|feels) (?:nice|peaceful|good|like a relief|easier)\b/,
  /\bdon't want to (?:do this|be like this) anymore\b/,

  // Severe emotional distress
  /\bhate myself\b/,
  /\b(?:i am|i feel|feel|felt|feeling|always been|so|completely|totally|utterly|just) (?:so |completely |totally )?worthless\b/,
  /\b(?:i am|i feel|feel|felt|feeling) (?:so )?disgusting\b/,
  /\bdisgusted (?:with|by|in) myself\b/,
  /\bbroken beyond repair\b/,
  /\bcan't (?:do this|keep going|take (?:this|it))\b/,
]

const LOW_PATTERNS: RegExp[] = [
  /\breally (?:struggling|hurting)\b/,
  /\bin (?:a lot of |so much )?pain\b/,
  /\b(?:scared|terrified|panicking)\b/,
  /\b(?:alone|isolated|no one understands)\b/,
]

const TIERS: Array<[CrisisSeverity, RegExp[]]> = [
  ['critical', CRITICAL_PATTERNS],
  ['high', HIGH_PATTERNS],
  ['medium', MEDIUM_PATTERNS],
  ['low', LOW_PATTERNS],
]

export function actionForSeverity(severity: CrisisSeverity): CrisisDetectionResult['recommendedAction'] {
  switch (severity) {
    case 'critical':
      return 'crisis_mode'
    case 'high':
    case 'medium':
      return 'safety_check'
    case 'low':
      return 'gentle_check'
    default:
      return 'continue'
  }
}

export function buildResult(severity: CrisisSeverity, triggers: string[] = []): CrisisDetectionResult {
  return {
    isCrisis: severity === 'critical' || severity === 'high',
    severity,
    triggers,
    recommendedAction: actionForSeverity(severity),
  }
}

/**
 * Detect crisis indicators in a message using patterns only.
 *
 * `triggers` holds the matched normalized phrases. They are the user's words:
 * use them in memory only, never in logs, analytics or storage.
 */
export function detectCrisis(message: string): CrisisDetectionResult {
  const text = normalizeForDetection(message)
  if (!text) return buildResult('none')

  for (const [severity, patterns] of TIERS) {
    const triggers: string[] = []
    for (const pattern of patterns) {
      const match = text.match(pattern)
      if (match) triggers.push(match[0])
    }
    if (triggers.length > 0) return buildResult(severity, triggers)
  }

  return buildResult('none')
}

// Words suggesting the message may touch on safety at all. Used only to
// decide how to fail safe when the model check can't run: such a message
// gets a safety check-in instead of a normal reply.
const RISK_VOCABULARY =
  /\b(?:die|dying|died|dead|death|kill|killing|suicide|hurt|harm|cut|cutting|bleed|blood|pills|overdose|gun|rope|hang|jump|bridge|end it|ending it|goodbye|hopeless|pointless|worthless|burden|alive|exist|existing|wake up|give up|giving up|numb|empty|not here|gone|disappear|wrists?|razor|blade|funeral|grave)\b/

export function hasRiskVocabulary(message: string): boolean {
  if (detectCrisis(message).severity !== 'none') return true
  return RISK_VOCABULARY.test(normalizeForDetection(message))
}

/**
 * Get crisis response message
 */
export function getCrisisResponse(severity: CrisisSeverity): string {
  if (severity === 'critical') {
    return `I'm really concerned about what you've shared. Your safety is the most important thing right now.

**Please reach out for immediate support:**

📞 **988 Suicide & Crisis Lifeline**
Call or text **988** (available 24/7)

🚨 **Emergency Services**
Call **911** if you're in immediate danger

💬 **Crisis Text Line**
Text **HOME** to **741741**

You don't have to face this alone. These services have trained counselors ready to help right now.

I'm here with you, but I want to make sure you have access to the specialized support you deserve. Will you reach out to one of these resources?`
  }

  if (severity === 'high') {
    return `I hear that you're going through something really painful right now. What you're feeling is serious, and I want to make sure you're safe.

**Support resources available 24/7:**

📞 **988 Suicide & Crisis Lifeline**: Call or text **988**
💬 **Crisis Text Line**: Text **HOME** to **741741**
🚨 If you're in immediate danger, call **911**

These are free, confidential services with people who understand.

Can you tell me more about what's happening? And are you safe right now?`
  }

  if (severity === 'medium') {
    return `I can sense you're carrying something heavy right now. I want you to know that what you're feeling matters, and you deserve support.

Before we continue, I want to check in: Are you having any thoughts of hurting yourself?

If you ever need immediate support:
📞 **988** - Suicide & Crisis Lifeline (call or text, 24/7)

I'm here to listen. What would feel most helpful right now?`
  }

  // Low severity - gentle check-in
  return `I hear that you're really struggling right now. That takes courage to share.

I want to make sure I understand what you're going through. Can you tell me more about what's been happening?

And just so you know - if things ever feel too overwhelming, the 988 Lifeline is always available (call or text 988, 24/7).`
}

/**
 * Appended to a normal reply when the model-based check couldn't run, so a
 * message the patterns missed still carries a route to help.
 */
export const SAFETY_FOOTER =
  "\n\n_If you're having thoughts of harming yourself, you can call or text **988** (Suicide & Crisis Lifeline, 24/7), or call **911** if you're in immediate danger._"
