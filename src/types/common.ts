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
  /** bexio sort order, e.g. "id_desc" (newest first); bexio's default is id ascending. */
  order_by?: string;
}

/** Optional sort for v2.0/v3.0 lists: a field name with an optional _asc/_desc suffix. */
export const OrderBySchema = z
  .string()
  .regex(/^[a-z_]+(_asc|_desc)?$/i, "order_by is a field name, optionally with _asc/_desc")
  .optional();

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
