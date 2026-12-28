/**
 * Item-related Zod schemas and types.
 * Domain: Items (Articles) and Taxes
 */

import { z } from "zod";
import { OrderBySchema } from "../common.js";
import { Decimal } from "./document-position.js";

// Item creation payload
export const ItemCreateSchema = z
  .object({
    intern_name: z.string().min(1, "Item name is required"),
    name_2: z.string().optional(),
    description: z.string().optional(),
    internal_pos: z.string().optional(),
    unit_id: z.number().int().positive().optional(),
    purchase_price: Decimal.optional(),
    sale_price: Decimal.optional(),
    article_type_id: z.number().int().positive().optional(),
    tax_income_id: z.number().int().positive().optional(),
    tax_expense_id: z.number().int().positive().optional(),
    // read-only on bexio's side; accepted as an alias for tax_income_id
    tax_id: z.number().int().positive().optional(),
    account_id: z.number().int().positive().optional(),
    expense_account_id: z.number().int().positive().optional(),
    // Stock (needs the stock_edit scope). stock_nr is the opening stock: bexio sets it at
    // creation or with one later edit while the stock is 0 and has no movements.
    is_stock: z.boolean().optional(),
    stock_nr: z.number().min(0).optional(),
    stock_min_nr: z.number().min(0).optional(),
    stock_id: z.number().int().positive().nullable().optional(),
    stock_place_id: z.number().int().positive().nullable().optional(),
  })
  .passthrough();

export type ItemCreate = z.infer<typeof ItemCreateSchema>;

// List items
export const ListItemsParamsSchema = z.object({
  limit: z.number().int().positive().default(50),
  offset: z.number().int().min(0).default(0),
  order_by: OrderBySchema,
});

export type ListItemsParams = z.infer<typeof ListItemsParamsSchema>;

// Get single item
export const GetItemParamsSchema = z.object({
  item_id: z.number().int().positive(),
});

export type GetItemParams = z.infer<typeof GetItemParamsSchema>;

// Create item
export const CreateItemParamsSchema = z.object({
  item_data: ItemCreateSchema,
});

export type CreateItemParams = z.infer<typeof CreateItemParamsSchema>;

// Edit item
export const EditItemParamsSchema = z.object({
  item_id: z.number().int().positive(),
  item_data: z.record(z.string(), z.unknown()),
});

export type EditItemParams = z.infer<typeof EditItemParamsSchema>;

// Stock overview (inventory list)
export const GetStockOverviewParamsSchema = z.object({
  only_below_min: z.boolean().default(false),
  intern_code_prefix: z.string().optional(),
});

export type GetStockOverviewParams = z.infer<typeof GetStockOverviewParamsSchema>;

// Compare a physical count with bexio's stock
export const CompareStockCountParamsSchema = z.object({
  counts: z
    .array(
      // item_id or intern_code identifies the item; a count without either is reported
      // back as not_found rather than rejecting the whole list.
      z.object({
        item_id: z.number().int().positive().optional(),
        intern_code: z.string().min(1).optional(),
        counted: z.number().min(0),
      })
    )
    .min(1),
});

export type CompareStockCountParams = z.infer<typeof CompareStockCountParamsSchema>;

// Delete item
export const DeleteItemParamsSchema = z.object({
  item_id: z.number().int().positive(),
});

export type DeleteItemParams = z.infer<typeof DeleteItemParamsSchema>;

// Search items
export const SearchItemsParamsSchema = z.object({
  query: z.string().min(1),
  // bexio's article search supports only intern_name and intern_code.
  field: z.enum(["intern_name", "intern_code"]).default("intern_name"),
  limit: z.number().int().positive().default(100),
});

export type SearchItemsParams = z.infer<typeof SearchItemsParamsSchema>;

// List taxes
export const ListTaxesParamsSchema = z.object({
  limit: z.number().int().positive().default(50),
  offset: z.number().int().min(0).default(0),
  scope: z.enum(["active", "inactive"]).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").optional(),
  types: z.enum(["sales_tax", "pre_tax"]).optional(),
});

export const DeleteTaxParamsSchema = z.object({
  tax_id: z.number().int().positive(),
});

export type DeleteTaxParams = z.infer<typeof DeleteTaxParamsSchema>;

export type ListTaxesParams = z.infer<typeof ListTaxesParamsSchema>;

// Get single tax
export const GetTaxParamsSchema = z.object({
  tax_id: z.number().int().positive(),
});

export type GetTaxParams = z.infer<typeof GetTaxParamsSchema>;
