/**
 * bexio's POST /kb_invoice, /kb_order and /kb_offer require user_id (the document
 * owner) and answer 422 without it. Default it to the user the token belongs to,
 * as the bexio UI does, so the model does not have to look it up first.
 */
import type { BexioClient } from "../bexio-client.js";

export async function withDefaultUserId<T extends Record<string, unknown>>(client: BexioClient, data: T): Promise<T> {
  if (data.user_id !== undefined && data.user_id !== null) return data;
  const me = (await client.getCurrentUser()) as { id?: unknown } | null;
  return typeof me?.id === "number" ? { ...data, user_id: me.id } : data;
}
