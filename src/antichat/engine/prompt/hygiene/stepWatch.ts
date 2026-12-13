/**
 * Watches a step while it streams, so a small model that loops never leaves
 * the user looking at "Thinking" until the context runs out.
 *
 * - Thinking that repeats itself, or runs past a budget without reaching an
 *   answer: 'cut'. The runner stops the step and answers once more with
 *   thinking off.
 * - An answer that has started repeating itself: 'stop'. The runner stops;
 *   the repeated tail is already cut from the visible text.
 */
import {looksRunaway} from '../../tools/loopGuard';
import {balanceStepThink, cleanModelOutput} from './index';

/** Models seen closing a thinking block their template opened. */
export const silentThinkers = new Set<string>();

/** About 2,000 tokens of thinking with no answer yet. */
export const THINKING_BUDGET_CHARS = 8000;

export type StepVerdict = 'cut' | 'stop' | null;

export function watchStep(
  step: {content: string; reasoning: string},
  options: {silent?: boolean; budgetChars?: number} = {},
): StepVerdict {
  const cleaned = cleanModelOutput(
    balanceStepThink(step.content, {assumeOpen: options.silent}),
    {streaming: true, repairMarkdown: false},
  );
  const answer = cleaned.content.trim();
  if (answer) {
    return cleaned.loopDetected || looksRunaway(answer) ? 'stop' : null;
  }
  const thinking = `${step.reasoning}${cleaned.reasoning ?? ''}`;
  if (looksRunaway(thinking)) {
    return 'cut';
  }
  return thinking.length > (options.budgetChars ?? THINKING_BUDGET_CHARS)
    ? 'cut'
    : null;
}
