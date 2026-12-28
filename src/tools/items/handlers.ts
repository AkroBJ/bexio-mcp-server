/**
 * Item tool handlers.
 * Implements the logic for each item and tax tool.
 */

import { BexioClient } from "../../bexio-client.js";
import { McpError } from "../../shared/errors.js";
import {
  ListItemsParamsSchema,
  GetItemParamsSchema,
  CreateItemParamsSchema,
  EditItemParamsSchema,
  DeleteItemParamsSchema,
  SearchItemsParamsSchema,
  ListTaxesParamsSchema,
  DeleteTaxParamsSchema,
  GetTaxParamsSchema,
  GetStockOverviewParamsSchema,
  CompareStockCountParamsSchema,
} from "../../types/index.js";

/**
 * stock_nr is the opening stock. bexio accepts it on an edit only while the item's stock
 * is 0 and it has no stock movements; after that it answers a cryptic 422 ("Widget schema
 * does not include the following field(s): stock_nr"). Verified live 2026-12-28 and
 * confirmed by bexio support; the API has no stock correction endpoint.
 */
export const STOCK_NR_NOT_EDITABLE =
  "bexio sets stock_nr (the opening stock) only once: when the item is created, or later with edit_item " +
  "while the item's stock is still 0 and has no stock movements. After that the API cannot change the stock " +
  "quantity, and it has no stock correction or booking endpoint (confirmed by bexio support). " +
  "Correct the quantity in bexio itself. Through the API, stock only goes down when a delivery note for the " +
  "item is issued. After a physical count, compare_stock_count lists every difference. " +
  "stock_min_nr, stock_id and stock_place_id can still be changed with edit_item";

export type HandlerFn = (
  client: BexioClient,
  args: unknown
) => Promise<unknown>;

export const handlers: Record<string, HandlerFn> = {
  list_items: async (client, args) => {
    const params = ListItemsParamsSchema.parse(args);
    return client.listItems(params);
  },

  get_item: async (client, args) => {
    const { item_id } = GetItemParamsSchema.parse(args);
    const item = await client.getItem(item_id);
    if (!item) {
      throw McpError.notFound("Item", item_id);
    }
    return item;
  },

  create_item: async (client, args) => {
    const { item_data } = CreateItemParamsSchema.parse(args);
    return client.createItem(item_data);
  },

  list_taxes: async (client, args) => {
    const params = ListTaxesParamsSchema.parse(args);
    return client.listTaxes(params);
  },

  delete_tax: async (client, args) => {
    const { tax_id } = DeleteTaxParamsSchema.parse(args);
    return client.deleteTax(tax_id);
  },

  get_tax: async (client, args) => {
    const { tax_id } = GetTaxParamsSchema.parse(args);
    const tax = await client.getTax(tax_id);
    if (!tax) {
      throw McpError.notFound("Tax", tax_id);
    }
    return tax;
  },

  edit_item: async (client, args) => {
    const { item_id, item_data } = EditItemParamsSchema.parse(args);
    try {
      return await client.editItem(item_id, item_data);
    } catch (error) {
      if ("stock_nr" in item_data && error instanceof McpError && error.statusCode === 422 && /stock_nr/.test(error.message)) {
        throw McpError.validation(STOCK_NR_NOT_EDITABLE, { bexio: error.message });
      }
      throw error;
    }
  },

  get_stock_overview: async (client, args) => {
    const { only_below_min, intern_code_prefix } = GetStockOverviewParamsSchema.parse(args);
    const prefix = intern_code_prefix?.toLowerCase();
    const items = (await client.listStockItems()).filter(
      (i) => (!only_below_min || i.below_min) && (!prefix || i.intern_code.toLowerCase().startsWith(prefix))
    );
    return {
      items,
      summary: {
        items: items.length,
        below_min: items.filter((i) => i.below_min).length,
        total_stock_value: Math.round(items.reduce((sum, i) => sum + i.stock_value, 0) * 100) / 100,
      },
    };
  },

  compare_stock_count: async (client, args) => {
    const { counts } = CompareStockCountParamsSchema.parse(args);
    const stock = await client.listStockItems();
    const byId = new Map(stock.map((i) => [i.item_id, i]));
    const byCode = new Map(stock.map((i) => [i.intern_code.trim().toLowerCase(), i]));
    const rows = counts.map((c) => {
      const ref = c.item_id ?? c.intern_code;
      const item = c.item_id !== undefined ? byId.get(c.item_id) : byCode.get(String(c.intern_code).trim().toLowerCase());
      if (!item) {
        return {
          ref: ref ?? null,
          counted: c.counted,
          status: "not_found",
          note: ref === undefined ? "Give item_id or intern_code." : "No stock-managed item with this id or intern_code.",
        };
      }
      const difference = Math.round((c.counted - item.stock_nr) * 10000) / 10000;
      const value = Math.round(difference * item.purchase_price * 100) / 100;
      const base = {
        item_id: item.item_id,
        intern_code: item.intern_code,
        intern_name: item.intern_name,
        stock_in_bexio: item.stock_nr,
        counted: c.counted,
        difference,
        difference_value: value,
      };
      if (difference === 0) return { ...base, status: "ok" };
      const reservedWarning =
        c.counted < item.stock_reserved_nr
          ? ` Counted less than the ${item.stock_reserved_nr} reserved for open orders.`
          : "";
      return difference < 0
        ? {
            ...base,
            status: "decrease",
            note: `Book ${-difference} out in bexio (item, stock correction). Through the API, only an issued delivery note lowers stock.${reservedWarning}`,
          }
        : {
            ...base,
            status: "increase",
            note:
              item.stock_nr === 0
                ? `Stock is 0 in bexio. If the item has never had stock movements, edit_item with stock_nr ${c.counted} sets it once (opening stock); otherwise book ${difference} in, in bexio (item, stock correction).`
                : `Book ${difference} in, in bexio (item, stock correction). bexio's API cannot raise stock.`,
          };
    });
    const diffs = rows.filter((r) => r.status === "decrease" || r.status === "increase") as Array<{ difference_value: number }>;
    return {
      rows,
      summary: {
        counted_items: rows.length,
        ok: rows.filter((r) => r.status === "ok").length,
        decrease: rows.filter((r) => r.status === "decrease").length,
        increase: rows.filter((r) => r.status === "increase").length,
        not_found: rows.filter((r) => r.status === "not_found").length,
        difference_value: Math.round(diffs.reduce((sum, r) => sum + r.difference_value, 0) * 100) / 100,
        stock_items_not_counted: stock.filter(
          (i) =>
            !counts.some(
              (c) => c.item_id === i.item_id || String(c.intern_code ?? "").trim().toLowerCase() === i.intern_code.trim().toLowerCase()
            )
        ).length,
      },
      note: "Read only: nothing was changed in bexio. bexio's API cannot correct stock once an item has stock or stock movements; book the differences in bexio.",
    };
  },

  delete_item: async (client, args) => {
    const { item_id } = DeleteItemParamsSchema.parse(args);
    return client.deleteItem(item_id);
  },

  search_items: async (client, args) => {
    const { query, field, limit } = SearchItemsParamsSchema.parse(args);
    return client.searchItems(query, limit, field);
  },
};
