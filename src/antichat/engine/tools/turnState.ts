/**
 * The turn the app is in, as the tool layer knows it. The selection provider
 * opens a turn when it prepares a request; the talent adapter reads it when
 * upstream's agent runner dispatches a call, so guards (one repair, duplicate
 * calls, budgets) hold for the whole turn although the calls arrive one by
 * one through someone else's loop.
 */
import type {ToolDefinition} from '../prompt/types';
import {toolCatalog} from './catalog';
import {activatedTools} from './chips';
import type {TurnGuards} from './execute';
import {toToolDefinition, type AntichatTool, type ToolContext} from './types';

export interface ActiveTurn {
  turnId: string;
  chatId?: string;
  guards: TurnGuards;
  offered: AntichatTool[];
  context: ToolContext;
  resultChars?: number;
}

let active: ActiveTurn | null = null;

export function beginTurn(turn: ActiveTurn): void {
  active = turn;
}

export function currentTurn(): ActiveTurn | null {
  return active;
}

export function endTurn(turnId?: string): void {
  if (!turnId || active?.turnId === turnId) {
    active = null;
  }
}

/**
 * Tools switched on for this turn's chat since the request was built
 * (search_tools found them), as definitions the agent loop can add to its
 * next step, so a found app is used in the same answer.
 */
export function newlyActivatedTools(
  offered: string[],
  catalog: {get(name: string): AntichatTool | undefined} = toolCatalog,
): ToolDefinition[] {
  const turn = currentTurn();
  if (!turn) {
    return [];
  }
  return activatedTools(turn.chatId)
    .filter(name => !offered.includes(name))
    .map(name => catalog.get(name))
    .filter((tool): tool is AntichatTool => !!tool)
    .map(toToolDefinition);
}
