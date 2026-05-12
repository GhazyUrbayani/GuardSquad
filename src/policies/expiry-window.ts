/**
 * ExpiryWindowPolicy — Restricts execution to specific time windows
 * and optionally enforces an absolute expiry date.
 */

import { BasePolicy } from './base-policy.js';
import {
  type PolicyContext,
  type PolicyEvaluation,
  type ExpiryWindowConfig,
  ExpiryWindowConfigSchema,
} from '../types/index.js';

export class ExpiryWindowPolicy extends BasePolicy {
  public readonly name = 'ExpiryWindowPolicy';
  private readonly startHourUTC: number;
  private readonly endHourUTC: number;
  private readonly expiryDate: Date | null;

  constructor(config: ExpiryWindowConfig) {
    super();
    const validated = ExpiryWindowConfigSchema.parse(config);
    this.startHourUTC = validated.startHourUTC;
    this.endHourUTC = validated.endHourUTC;
    this.expiryDate = validated.expiryDate
      ? new Date(validated.expiryDate)
      : null;
  }

  evaluate(context: PolicyContext): PolicyEvaluation {
    const now = new Date(context.timestamp);

    // Check absolute expiry date first
    if (this.expiryDate && now >= this.expiryDate) {
      return this.fail(
        `Agent expired on ${this.expiryDate.toISOString()}. ` +
          `Current time: ${now.toISOString()}`
      );
    }

    // Check time-of-day window
    const currentHourUTC = now.getUTCHours();

    if (this.startHourUTC <= this.endHourUTC) {
      // Normal window: e.g., 8 to 22
      if (
        currentHourUTC < this.startHourUTC ||
        currentHourUTC >= this.endHourUTC
      ) {
        return this.fail(
          `Current hour (${currentHourUTC} UTC) is outside active window ` +
            `[${this.startHourUTC}:00 - ${this.endHourUTC}:00 UTC]`
        );
      }
    } else {
      // Overnight window: e.g., 22 to 8 (wraps around midnight)
      if (
        currentHourUTC < this.startHourUTC &&
        currentHourUTC >= this.endHourUTC
      ) {
        return this.fail(
          `Current hour (${currentHourUTC} UTC) is outside active window ` +
            `[${this.startHourUTC}:00 - ${this.endHourUTC}:00 UTC]`
        );
      }
    }

    return this.pass(
      `Time ${currentHourUTC}:00 UTC is within active window ` +
        `[${this.startHourUTC}:00 - ${this.endHourUTC}:00 UTC]`
    );
  }

  /** Get the configured window for inspection. */
  getWindow(): {
    startHourUTC: number;
    endHourUTC: number;
    expiryDate: Date | null;
  } {
    return {
      startHourUTC: this.startHourUTC,
      endHourUTC: this.endHourUTC,
      expiryDate: this.expiryDate,
    };
  }
}
