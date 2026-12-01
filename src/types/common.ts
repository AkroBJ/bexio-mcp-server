/**
 * Common types shared across all domains.
 * Keep this file under 50 lines.
 */

import { z } from "zod";

// Configuration
export interface BexioConfig {
  baseUrl: string;
  apiToken: string;
  /**
   * True only for the client whose token came from BEXIO_OAUTH_TOKEN_FILE. A 401
   * on any other client (e.g. a second company's Personal Access Token) must never
   * be "fixed" by swapping in the OAuth company's token: that would silently point
   * the client at a different bexio company.
   */
  oauthRefresh?: boolean;
}

// Pagination
export interface PaginationParams {
  limit?: number;
  offset?: number;
}

// API Response wrapper
export interface BexioApiResponse<T = unknown> {
  data?: T;
  error?: string;
  message?: string;
}

// Search criteria for advanced searches
export const SearchCriteriaSchema = z.object({
  field: z.string().min(1, "Field is required"),
  value: z.string().min(1, "Value is required"),
  criteria: z.string().default("like"),
});

export type SearchCriteria = z.infer<typeof SearchCriteriaSchema>;
