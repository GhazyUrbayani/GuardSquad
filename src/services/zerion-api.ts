/**
 * ZerionApiService — Fetches portfolio data via Zerion's REST API.
 * All requests route through IX402Client for self-funded intelligence.
 * Dependency Inversion: depends on IX402Client interface, not concrete class.
 */

import { z } from 'zod';
import {
  type IZerionIntelClient,
  type IX402Client,
  type PortfolioSnapshot,
  type PortfolioPosition,
  type ZerionPositionsResponse,
  StructuredLogger,
  type ILogger,
} from '../types/index.js';

const ZERION_API_BASE = 'https://api.zerion.io/v1';
const ZERION_POSITIONS_LIMIT = 100;

/** Zod schema for Zerion position attributes */
const ZerionPositionSchema = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        name: z.string(),
        position_type: z.string(),
        quantity: z.object({
          float: z.number(),
        }),
        value: z.number().nullable(),
        price: z.number().nullable(),
        changes: z
          .object({
            percent_1d: z.number().nullable(),
          })
          .nullable(),
        fungible_info: z.object({
          name: z.string(),
          symbol: z.string(),
        }),
        chain: z.string(),
      }),
    })
  ),
});

/** Zod schema for Zerion portfolio summary */
const ZerionPortfolioSchema = z.object({
  data: z.object({
    attributes: z.object({
      total: z.object({
        positions: z.number(),
      }),
    }),
  }),
});

export class ZerionApiService implements IZerionIntelClient {
  private readonly apiKey: string;
  private readonly x402Client: IX402Client;
  private readonly logger: ILogger;

  constructor(apiKey: string, x402Client: IX402Client, logger?: ILogger) {
    this.apiKey = apiKey;
    this.x402Client = x402Client;
    this.logger = logger ?? new StructuredLogger('ZerionApiService');
  }

  /**
   * Fetch a full portfolio snapshot for the given wallet.
   */
  async getPortfolio(wallet: string): Promise<PortfolioSnapshot> {
    this.logger.info('Fetching portfolio snapshot', { wallet });

    const positions = await this.getPositions(wallet);
    const totalValueUsd = positions.reduce((sum, p) => sum + p.balanceUsd, 0);

    return {
      wallet,
      totalValueUsd,
      positions,
      timestamp: Date.now(),
    };
  }

  /**
   * Fetch individual positions for the given wallet.
   */
  async getPositions(wallet: string): Promise<PortfolioPosition[]> {
    const url = `${ZERION_API_BASE}/wallets/${wallet}/positions/?filter[position_types]=wallet&currency=usd&limit=${ZERION_POSITIONS_LIMIT}&sort=value`;

    const response = await this.x402Client.makeRequest(url, {
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.apiKey}:`).toString('base64')}`,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(
        `Zerion API error ${response.status}: ${response.statusText} for wallet ${wallet}`
      );
    }

    const raw: unknown = await response.json();
    const parsed = ZerionPositionSchema.parse(raw);

    const totalValue = parsed.data.reduce((sum, p) => sum + (p.attributes.value ?? 0), 0);

    const positions: PortfolioPosition[] = parsed.data
      .filter((p) => p.attributes.position_type === 'wallet')
      .map((p): PortfolioPosition => {
        const value = p.attributes.value ?? 0;
        return {
          symbol: p.attributes.fungible_info.symbol,
          name: p.attributes.fungible_info.name,
          chain: p.attributes.chain,
          balanceUsd: value,
          balance: p.attributes.quantity.float,
          priceUsd: p.attributes.price ?? 0,
          priceDelta24h: p.attributes.changes?.percent_1d ?? 0,
          allocationPct: totalValue > 0 ? (value / totalValue) * 100 : 0,
        };
      });

    this.logger.info('Positions fetched', {
      wallet,
      count: positions.length,
      totalValueUsd: totalValue,
    });

    return positions;
  }
}
