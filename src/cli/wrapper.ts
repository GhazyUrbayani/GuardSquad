/**
 * ZerionCLIWrapper — Spawns zerion-ai CLI as a child process.
 * Command Pattern: each operation (swap, bridge) is an encapsulated command.
 */

import { spawn } from 'child_process';
import { z } from 'zod';
import {
  type SwapParams,
  type SwapResult,
  ExecutionError,
  StructuredLogger,
  type ILogger,
} from '../types/index.js';

const DEFAULT_CLI_PATH = '../zerion-ai';
const CLI_TIMEOUT_MS = 60_000;

/** Zod schema for the CLI swap output JSON */
const SwapOutputSchema = z.object({
  success: z.boolean(),
  txHash: z.string(),
  fromToken: z.string(),
  toToken: z.string(),
  amountIn: z.string(),
  amountOut: z.string(),
  chain: z.string(),
  gasUsed: z.string(),
});

export class ZerionCLIWrapper {
  private readonly cliPath: string;
  private readonly logger: ILogger;

  constructor(cliPath: string = DEFAULT_CLI_PATH, logger?: ILogger) {
    this.cliPath = cliPath;
    this.logger = logger ?? new StructuredLogger('ZerionCLIWrapper');
  }

  /**
   * Execute a token swap through the Zerion CLI.
   */
  async swap(params: SwapParams): Promise<SwapResult> {
    const args = [
      'swap',
      '--from', params.fromToken,
      '--to', params.toToken,
      '--amount', params.amount,
      '--chain', params.chain,
      '--wallet', params.wallet,
      '--output', 'json',
    ];

    if (params.slippage !== undefined) {
      args.push('--slippage', params.slippage.toString());
    }

    this.logger.info('Executing CLI swap', { args });
    const output = await this.runCommand(args, params.chain);

    try {
      const parsed: unknown = JSON.parse(output);
      const result = SwapOutputSchema.parse(parsed);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Parse error';
      throw new ExecutionError(`Failed to parse CLI output: ${message}`, params.chain);
    }
  }

  /**
   * Check wallet status via CLI.
   */
  async status(wallet: string): Promise<string> {
    const args = ['guardsquad', 'status', '--wallet', wallet, '--output', 'json'];
    return this.runCommand(args, 'unknown');
  }

  /**
   * Set a policy value via CLI.
   */
  async setPolicyValue(key: string, value: string): Promise<string> {
    const args = ['guardsquad', 'policy', 'set', key, value];
    return this.runCommand(args, 'unknown');
  }

  /**
   * List all active policies via CLI.
   */
  async listPolicies(): Promise<string> {
    const args = ['guardsquad', 'policy', 'list', '--output', 'json'];
    return this.runCommand(args, 'unknown');
  }

  private runCommand(args: string[], chain: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const stdout: string[] = [];
      const stderr: string[] = [];

      this.logger.info('Spawning CLI process', { cliPath: this.cliPath, args });

      const child = spawn(this.cliPath, args, {
        shell: false,
        env: { ...process.env },
      });

      const timeoutId = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new ExecutionError(`CLI command timed out after ${CLI_TIMEOUT_MS}ms`, chain));
      }, CLI_TIMEOUT_MS);

      child.stdout.on('data', (data: Buffer) => {
        stdout.push(data.toString());
      });

      child.stderr.on('data', (data: Buffer) => {
        stderr.push(data.toString());
        this.logger.warn('CLI stderr', { output: data.toString() });
      });

      child.on('error', (err: Error) => {
        clearTimeout(timeoutId);
        reject(new ExecutionError(`CLI spawn error: ${err.message}`, chain));
      });

      child.on('close', (code: number | null) => {
        clearTimeout(timeoutId);
        if (code !== 0) {
          const errOutput = stderr.join('').trim();
          reject(
            new ExecutionError(
              `CLI exited with code ${code ?? 'null'}: ${errOutput}`,
              chain
            )
          );
        } else {
          resolve(stdout.join('').trim());
        }
      });
    });
  }
}
