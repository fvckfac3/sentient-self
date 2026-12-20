/**
 * Crisis Detection System for Sentient Self - combined assessment
 *
 * Layer 1: patterns (crisis-detector.ts). Always runs, no network.
 * Layer 2: model risk classification (crisis-classifier.ts).
 *
 * The final severity is the higher of the two: the model can raise what the
 * patterns found but never lower it. A critical pattern match skips the model
 * so the crisis response isn't delayed.
 *
 * If the model check can't run (timeout, provider error, no API key,
 * unreadable answer), the assessment fails safe:
 * - a message with any risk words gets at least a safety check-in (medium),
 *   which asks directly about self-harm and gives 988;
 * - any other message is answered normally, and the caller adds a short
 *   988 line to the reply (`degraded: true`).
 */

import {
  buildResult,
  detectCrisis,
  hasRiskVocabulary,
  maxSeverity,
  SEVERITY_ORDER,
  type CrisisDetectionResult,
  type CrisisSeverity,
} from './crisis-detector'
import { classifyCrisisRisk, type ClassifierFailure, type CrisisClassifier } from './crisis-classifier'

export interface CrisisAssessment extends CrisisDetectionResult {
  /** Which layer set the final severity */
  source: 'patterns' | 'model' | 'both' | 'fail_safe' | 'none'
  patternSeverity: CrisisSeverity
  /** null when the model was skipped or failed */
  modelSeverity: CrisisSeverity | null
  /** True when the model check was needed but couldn't run */
  degraded: boolean
  failureReason?: ClassifierFailure
}

export interface AssessOptions {
  /** The user's earlier messages in this conversation, oldest first */
  recentUserMessages?: string[]
  /** Injected in tests; defaults to the production model classifier */
  classifier?: CrisisClassifier
}

export async function assessCrisisRisk(message: string, options: AssessOptions = {}): Promise<CrisisAssessment> {
  const { recentUserMessages = [], classifier = classifyCrisisRisk } = options
  const patterns = detectCrisis(message)

  if (patterns.severity === 'critical') {
    return {
      ...patterns,
      source: 'patterns',
      patternSeverity: patterns.severity,
      modelSeverity: null,
      degraded: false,
    }
  }

  let outcome: Awaited<ReturnType<CrisisClassifier>>
  try {
    outcome = await classifier({ message, recentUserMessages })
  } catch {
    outcome = { ok: false, reason: 'error' }
  }

  if (outcome.ok) {
    const severity = maxSeverity(patterns.severity, outcome.severity)
    const patternRank = SEVERITY_ORDER[patterns.severity]
    const modelRank = SEVERITY_ORDER[outcome.severity]
    const source: CrisisAssessment['source'] =
      severity === 'none' ? 'none' : patternRank === modelRank ? 'both' : patternRank > modelRank ? 'patterns' : 'model'
    return {
      ...buildResult(severity, patterns.triggers),
      source,
      patternSeverity: patterns.severity,
      modelSeverity: outcome.severity,
      degraded: false,
    }
  }

  // Model check unavailable: fail safe
  const risky = hasRiskVocabulary(message)
  const severity = risky ? maxSeverity(patterns.severity, 'medium') : patterns.severity
  return {
    ...buildResult(severity, patterns.triggers),
    source: severity === patterns.severity ? (severity === 'none' ? 'none' : 'patterns') : 'fail_safe',
    patternSeverity: patterns.severity,
    modelSeverity: null,
    degraded: true,
    failureReason: outcome.reason,
  }
}

/**
 * Fields that are safe to log: no message text and no matched phrases.
 */
export function crisisLogFields(assessment: CrisisAssessment) {
  return {
    severity: assessment.severity,
    source: assessment.source,
    patternSeverity: assessment.patternSeverity,
    modelSeverity: assessment.modelSeverity,
    degraded: assessment.degraded,
    failureReason: assessment.failureReason,
    triggerCount: assessment.triggers.length,
    action: assessment.recommendedAction,
  }
}
