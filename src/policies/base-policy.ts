/**
 * BasePolicy — Abstract base class for all GuardSquad policies.
 * Implements the Strategy pattern: each policy is a strategy
 * that PolicyEngine can evaluate interchangeably.
 */

import {
  type PolicyContext,
  type PolicyEvaluation,
  type IPolicy,
  PolicyResult,
} from '../types/index.js';

export abstract class BasePolicy implements IPolicy {
  public abstract readonly name: string;

  /**
   * Evaluate the policy against the given context.
   * Must return PASS or FAIL with a descriptive message.
   */
  abstract evaluate(context: PolicyContext): PolicyEvaluation;

  /** Helper to create a passing evaluation. */
  protected pass(message: string = 'Policy check passed'): PolicyEvaluation {
    return {
      result: PolicyResult.PASS,
      policyName: this.name,
      message,
    };
  }

  /** Helper to create a failing evaluation. */
  protected fail(message: string): PolicyEvaluation {
    return {
      result: PolicyResult.FAIL,
      policyName: this.name,
      message,
    };
  }
}
