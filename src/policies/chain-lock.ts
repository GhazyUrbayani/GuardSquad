/**
 * ChainLockPolicy — Restricts actions to allowlisted chains only.
 * Single Responsibility: validates chain membership, nothing else.
 */

import { BasePolicy } from './base-policy.js';
import {
  type PolicyContext,
  type PolicyEvaluation,
  type ChainLockConfig,
  ChainLockConfigSchema,
} from '../types/index.js';

export class ChainLockPolicy extends BasePolicy {
  public readonly name = 'ChainLockPolicy';
  private readonly allowedChains: ReadonlySet<string>;

  constructor(config: ChainLockConfig) {
    super();
    const validated = ChainLockConfigSchema.parse(config);
    this.allowedChains = new Set(validated.allowedChains);
  }

  evaluate(context: PolicyContext): PolicyEvaluation {
    const chain = context.chain.toLowerCase();

    if (this.allowedChains.has(chain)) {
      return this.pass(`Chain "${chain}" is allowlisted`);
    }

    const allowed = Array.from(this.allowedChains).join(', ');
    return this.fail(
      `Chain "${chain}" is not allowlisted. Allowed chains: [${allowed}]`
    );
  }

  /** Returns the current set of allowed chains for inspection. */
  getAllowedChains(): ReadonlySet<string> {
    return this.allowedChains;
  }
}
