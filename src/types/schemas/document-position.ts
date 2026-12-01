/**
 * Line items sent inline with create_invoice / create_order (`positions`).
 *
 * The earlier per-document schemas required text, amount and unit_price on EVERY
 * position and (for invoices) a strictly positive amount and unit price. That
 * rejected valid bexio documents: text-only and subtotal lines (no amount), free
 * items (unit_price 0), credit lines and returns (negative values), article lines
 * (price comes from the article) and the decimal strings bexio itself uses
 * ("2.000000"). Only the custom line keeps its required fields.
 */
import { z } from "zod";

/** A decimal as JSON number or as the string form bexio uses ("12.50"). */
export const Decimal = z.union([
  z.number().finite(),
  z.string().regex(/^-?\d+(\.\d+)?$/, "Expected a decimal number, e.g. 12.5 or \"12.50\""),
]);

export const DocumentPositionSchema = z
  .object({
    type: z.string().min(1, "Position type is required (e.g. KbPositionCustom)"),
    text: z.string().optional(),
    amount: Decimal.optional(),
    unit_price: Decimal.optional(),
    discount_in_percent: Decimal.optional(),
    unit_id: z.number().int().positive().optional(),
    account_id: z.number().int().positive().optional(),
    tax_id: z.number().int().positive().optional(),
    article_id: z.number().int().positive().optional(),
    parent_id: z.number().int().positive().optional(),
  })
  .passthrough()
  .superRefine((pos, ctx) => {
    if (pos.type === "KbPositionCustom") {
      for (const key of ["text", "amount", "unit_price"] as const) {
        if (pos[key] === undefined) {
          ctx.addIssue({ code: "custom", path: [key], message: `${key} is required for KbPositionCustom` });
        }
      }
    }
    if (pos.type === "KbPositionArticle" && pos.article_id === undefined) {
      ctx.addIssue({ code: "custom", path: ["article_id"], message: "article_id is required for KbPositionArticle" });
    }
  });

export type DocumentPosition = z.infer<typeof DocumentPositionSchema>;

/** JSON-Schema for the same, advertised in the tool definitions. */
export const DOCUMENT_POSITION_JSON_SCHEMA = {
  type: "object" as const,
  description:
    "One line. type: KbPositionCustom (text, amount, unit_price, tax_id, account_id), KbPositionArticle (article_id, amount), KbPositionText (text), KbPositionSubtotal, KbPositionPagebreak, KbPositionDiscount (text, value, is_percentual). Numbers may be sent as numbers or decimal strings.",
  properties: {
    type: {
      type: "string",
      enum: ["KbPositionCustom", "KbPositionArticle", "KbPositionText", "KbPositionSubtotal", "KbPositionPagebreak", "KbPositionDiscount"],
    },
    text: { type: "string", description: "Line text (HTML allowed by bexio)" },
    amount: { type: "number", description: "Quantity" },
    unit_price: { type: "number", description: "Price per unit (0 and negative values are allowed)" },
    discount_in_percent: { type: "number" },
    tax_id: { type: "integer", description: "From list_taxes" },
    account_id: { type: "integer", description: "Revenue account, from list_accounts / search_accounts; never guess" },
    unit_id: { type: "integer", description: "From list_units" },
    article_id: { type: "integer", description: "For KbPositionArticle, from list_items" },
  },
  required: ["type"],
};
