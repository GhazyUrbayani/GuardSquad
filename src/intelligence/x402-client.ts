/**
 * X402Client — Handles the x402 micropayment protocol.
 * When a Zerion API call returns HTTP 402, this client:
 * 1. Parses the payment requirements from the response header
 * 2. Signs and submits payment on Base network
 * 3. Retries the original request with payment proof
 * Tracks daily spending for observability.
 */

import { ethers } from 'ethers';
import {
  type IX402Client,
  type X402PaymentReceipt,
  X402PaymentError,
  StructuredLogger,
  type ILogger,
} from '../types/index.js';

const USDC_BASE_ADDRESS = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const BASE_RPC_URL = 'https://mainnet.base.org';
const MAX_RETRY_ATTEMPTS = 3;
const PAYMENT_AMOUNT_USDC = '0.01'; // 1 cent per API call

/** ERC-20 minimal ABI for USDC transfers */
const ERC20_ABI = [
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
];

interface X402PaymentRequirements {
  payTo: string;
  amount: string;
  asset: string;
  network: string;
  memo: string;
}

export class X402Client implements IX402Client {
  private readonly wallet: ethers.Wallet;
  private readonly provider: ethers.JsonRpcProvider;
  private readonly logger: ILogger;
  private dailySpendUsd: number = 0;
  private lastSpendDate: string = '';

  constructor(privateKey: string, logger?: ILogger) {
    this.provider = new ethers.JsonRpcProvider(BASE_RPC_URL);
    this.wallet = new ethers.Wallet(privateKey, this.provider);
    this.logger = logger ?? new StructuredLogger('X402Client');
  }

  /**
   * Make an HTTP request with automatic x402 payment handling.
   * If the endpoint returns 402, pays and retries automatically.
   */
  async makeRequest(url: string, options: RequestInit = {}): Promise<Response> {
    for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
      let response: Response;

      try {
        response = await fetch(url, options);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Network error';
        throw new X402PaymentError(url, 0, `Network error: ${message}`);
      }

      if (response.status !== 402) {
        return response;
      }

      this.logger.info('Received 402 response — initiating x402 payment', {
        url,
        attempt,
      });

      const requirements = this.parsePaymentRequirements(response);
      const receipt = await this.pay(requirements, url);

      this.logger.info('x402 payment submitted', {
        paymentHash: receipt.paymentHash,
        amountPaidUsd: receipt.amountPaidUsd,
        endpoint: url,
      });

      // Retry with payment proof header
      const retryOptions: RequestInit = {
        ...options,
        headers: {
          ...(options.headers as Record<string, string> | undefined),
          'X-Payment-Receipt': receipt.paymentHash,
        },
      };

      const retryResponse = await fetch(url, retryOptions);
      if (retryResponse.status !== 402) {
        this.recordSpend(receipt.amountPaidUsd);
        return retryResponse;
      }
    }

    throw new X402PaymentError(url, 402, `Failed after ${MAX_RETRY_ATTEMPTS} payment attempts`);
  }

  /** Returns today's cumulative spending in USD. */
  getDailySpend(): number {
    this.resetIfNewDay();
    return this.dailySpendUsd;
  }

  /** Manually reset daily spend tracking. */
  resetDailySpend(): void {
    this.dailySpendUsd = 0;
    this.lastSpendDate = new Date().toISOString().slice(0, 10);
    this.logger.info('Daily spend counter reset');
  }

  /** Parse x402 payment requirements from response headers. */
  private parsePaymentRequirements(response: Response): X402PaymentRequirements {
    const payTo = response.headers.get('X-Pay-To') ?? '';
    const amount = response.headers.get('X-Pay-Amount') ?? PAYMENT_AMOUNT_USDC;
    const asset = response.headers.get('X-Pay-Asset') ?? USDC_BASE_ADDRESS;
    const network = response.headers.get('X-Pay-Network') ?? 'base';
    const memo = response.headers.get('X-Pay-Memo') ?? '';

    if (!payTo) {
      throw new X402PaymentError(
        response.url,
        402,
        'Missing X-Pay-To header in 402 response'
      );
    }

    return { payTo, amount, asset, network, memo };
  }

  /** Execute an on-chain USDC transfer to fulfil the payment requirement. */
  private async pay(
    requirements: X402PaymentRequirements,
    endpoint: string
  ): Promise<X402PaymentReceipt> {
    try {
      const usdc = new ethers.Contract(USDC_BASE_ADDRESS, ERC20_ABI, this.wallet);
      const decimals: number = await (usdc['decimals'] as () => Promise<number>)();
      const amountRaw = ethers.parseUnits(
        parseFloat(requirements.amount).toFixed(decimals),
        decimals
      );

      const tx: ethers.TransactionResponse = await (
        usdc['transfer'] as (to: string, amount: bigint) => Promise<ethers.TransactionResponse>
      )(requirements.payTo, amountRaw);

      await tx.wait();

      return {
        paymentHash: tx.hash,
        amountPaidUsd: parseFloat(requirements.amount),
        timestamp: Date.now(),
        endpoint,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new X402PaymentError(endpoint, 402, `Payment transaction failed: ${message}`);
    }
  }

  /** Record a spend and auto-reset at day boundary. */
  private recordSpend(amountUsd: number): void {
    this.resetIfNewDay();
    this.dailySpendUsd += amountUsd;
    this.logger.info('x402 spend recorded', {
      amountUsd,
      dailyTotalUsd: this.dailySpendUsd,
    });
  }

  private resetIfNewDay(): void {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.lastSpendDate) {
      this.dailySpendUsd = 0;
      this.lastSpendDate = today;
    }
  }

  /** Expose wallet address for identity verification. */
  getWalletAddress(): string {
    return this.wallet.address;
  }
}
