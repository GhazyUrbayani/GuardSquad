/**
 * PolicyEngine — Evaluates all registered policies against a context.
 * Open/Closed: new policies can be added without modifying this class.
 * Strategy Pattern: policies are interchangeable strategies.
 */

import { BasePolicy } from './base-policy.js';
import {
  type PolicyContext,
  type PolicyEvaluation,
  PolicyResult,
  PolicyViolationError,
  StructuredLogger,
} from '../types/index.js';

export class PolicyEngine {
  private readonly policies: BasePolicy[] = [];
  private readonly logger = new StructuredLogger('PolicyEngine');

  /** Register a policy. Order matters — first failure short-circuits. */
  addPolicy(policy: BasePolicy): void {
    this.policies.push(policy);
    this.logger.info(`Policy registered: ${policy.name}`, {
      totalPolicies: this.policies.length,
    });
  }

  /** Remove a policy by name. */
  removePolicy(name: string): boolean {
    const index = this.policies.findIndex((p) => p.name === name);
    if (index === -1) {
      return false;
    }
    this.policies.splice(index, 1);
    this.logger.info(`Policy removed: ${name}`, {
      totalPolicies: this.policies.length,
    });
    return true;
  }

  /**
   * Evaluate all policies. Returns the first failure, or a PASS if all pass.
   * This method CANNOT be bypassed — ExecutorAgent must call it.
   */
  evaluate(context: PolicyContext): PolicyEvaluation {
    if (this.policies.length === 0) {
      this.logger.warn('No policies registered — defaulting to PASS');
      return {
        result: PolicyResult.PASS,
        policyName: 'PolicyEngine',
        message: 'No policies registered',
      };
    }

    const evaluations: PolicyEvaluation[] = [];

    for (const policy of this.policies) {
      try {
        const evaluation = policy.evaluate(context);
        evaluations.push(evaluation);

        this.logger.info(`Policy ${policy.name}: ${evaluation.result}`, {
          policyName: policy.name,
          result: evaluation.result,
          message: evaluation.message,
        });

        // Short-circuit on first failure
        if (evaluation.result === PolicyResult.FAIL) {
          return evaluation;
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        const failEval: PolicyEvaluation = {
          result: PolicyResult.FAIL,
          policyName: policy.name,
          message: `Policy evaluation error: ${message}`,
        };
        this.logger.error(`Policy ${policy.name} threw an error`, {
          error: message,
        });
        return failEval;
      }
    }

    return {
      result: PolicyResult.PASS,
      policyName: 'PolicyEngine',
      message: `All ${this.policies.length} policies passed`,
    };
  }

  /**
   * Evaluate and throw PolicyViolationError on failure.
   * Use when you want to ensure execution halts on violation.
   */
  evaluateOrThrow(context: PolicyContext): PolicyEvaluation {
    const evaluation = this.evaluate(context);
    if (evaluation.result === PolicyResult.FAIL) {
      throw new PolicyViolationError(evaluation);
    }
    return evaluation;
  }

  /** Get all registered policy names. */
  getPolicyNames(): string[] {
    return this.policies.map((p) => p.name);
  }

  /** Get a specific policy by name. */
  getPolicy<T extends BasePolicy>(name: string): T | undefined {
    return this.policies.find((p) => p.name === name) as T | undefined;
  }

  /** Get the count of registered policies. */
  getPolicyCount(): number {
    return this.policies.length;
  }

  /** Clear all policies. */
  clearPolicies(): void {
    this.policies.length = 0;
    this.logger.info('All policies cleared');
  }
}
