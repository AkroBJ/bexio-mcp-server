/**
 * Body for bexio's POST /kb_invoice/{id}/copy and /kb_offer/{id}/copy. bexio requires
 * contact_id (it answered 422 "missing data" to the old empty POST, verified live
 * 2026-12-01); the original's customer is the default.
 */
export function copyBody(
  original: { contact_id?: number; contact_sub_id?: number | null },
  overrides: { contact_id?: number; contact_sub_id?: number; is_valid_from?: string; title?: string }
): Record<string, unknown> {
  const body: Record<string, unknown> = { contact_id: overrides.contact_id ?? original.contact_id };
  const sub = overrides.contact_sub_id ?? (overrides.contact_id === undefined ? original.contact_sub_id : undefined);
  if (sub) body.contact_sub_id = sub;
  if (overrides.is_valid_from) body.is_valid_from = overrides.is_valid_from;
  if (overrides.title) body.title = overrides.title;
  return body;
}
