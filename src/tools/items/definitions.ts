/**
 * Item tool definitions.
 * Contains MCP tool metadata for items/articles and taxes domain.
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const toolDefinitions: Tool[] = [
  {
    name: "list_items",
    description: "List items from Bexio with optional pagination",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        order_by: {
          type: "string",
          description: "Sort order: 'id_desc' for newest first, or a field with _asc/_desc (bexio default: oldest first, by id)",
        },
        limit: {
          type: "integer",
          description: "Maximum number of items to return (default: 50)",
          default: 50,
        },
        offset: {
          type: "integer",
          description: "Number of items to skip (default: 0)",
          default: 0,
        },
      },
    },
  },
  {
    name: "get_item",
    description: "Get a specific item by ID",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        item_id: {
          type: "integer",
          description: "The ID of the item to retrieve",
        },
      },
      required: ["item_id"],
    },
  },
  {
    name: "create_item",
    description: "Create a new item in Bexio",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        item_data: {
          type: "object",
          description: "Item data to create",
          properties: {
            intern_name: { type: "string", description: "Internal item name (primary name field)" },
            name_2: { type: "string", description: "Item name (secondary name field)" },
            description: { type: "string", description: "Item description" },
            internal_pos: { type: "string", description: "Internal position number" },
            unit_id: { type: "integer", description: "Unit ID" },
            purchase_price: { type: "number", description: "Purchase price" },
            sale_price: { type: "number", description: "Sale price" },
            article_type_id: { type: "integer", description: "Article type ID" },
            tax_income_id: { type: "integer", description: "Sales tax (list_taxes, type sales_tax)" },
            tax_expense_id: { type: "integer", description: "Input tax (list_taxes, type pre_tax_*)" },
            account_id: { type: "integer", description: "Revenue account (list_accounts)" },
            expense_account_id: { type: "integer", description: "Expense account (list_accounts)" },
            is_stock: { type: "boolean", description: "Manage stock for this item (needs the stock_edit scope)" },
            stock_nr: {
              type: "number",
              description: "Opening stock. bexio sets it once: here, or later with edit_item while the item's stock is still 0 and has no stock movements. After that the API cannot change it",
            },
            stock_min_nr: { type: "number", description: "Minimum stock (reorder level)" },
            stock_id: { type: "integer", description: "Stock location (list_stock_locations)" },
            stock_place_id: { type: "integer", description: "Stock area (list_stock_areas)" },
          },
          required: ["intern_name"],
        },
      },
      required: ["item_data"],
    },
  },
  {
    name: "get_stock_overview",
    description:
      "Inventory list: every stock-managed item with stock, reserved, available, ordered and minimum quantity, whether it is below its minimum, and its value at purchase price. Use it for a stock count sheet or a reorder check.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        only_below_min: { type: "boolean", description: "Only items whose stock is below their minimum (default false)" },
        intern_code_prefix: { type: "string", description: "Only items whose intern_code starts with this (case-insensitive)" },
      },
    },
  },
  {
    name: "compare_stock_count",
    description:
      "Compare a physical stock count (inventory) with bexio's stock: returns per item the difference, its value at purchase price and what to book, plus totals. Read only. bexio's API cannot correct stock once an item has stock or stock movements, so the differences are booked in bexio itself.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        counts: {
          type: "array",
          description: "Counted quantities, one entry per item",
          items: {
            type: "object",
            properties: {
              item_id: { type: "integer", description: "Item ID (or give intern_code)" },
              intern_code: { type: "string", description: "Item number / intern_code (or give item_id)" },
              counted: { type: "number", description: "Counted quantity" },
            },
            required: ["counted"],
          },
        },
      },
      required: ["counts"],
    },
  },
  {
    name: "list_taxes",
    description: "List taxes from Bexio with optional pagination",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          description: "Maximum number of taxes to return (default: 50)",
          default: 50,
        },
        offset: {
          type: "integer",
          description: "Number of taxes to skip (default: 0)",
          default: 0,
        },
        scope: { type: "string", enum: ["active", "inactive"], description: "Only active or only inactive taxes" },
        date: { type: "string", description: "Only taxes valid on this date (YYYY-MM-DD)" },
        types: { type: "string", enum: ["sales_tax", "pre_tax"], description: "Sales tax (Umsatzsteuer) or input tax (Vorsteuer)" },
      },
    },
  },
  {
    name: "delete_tax",
    description:
      "Permanently delete a tax (v3.0). bexio refuses (409) taxes that are used or referenced anywhere, and taxes with digit 000. Cannot be undone.",
    annotations: { destructiveHint: true },
    inputSchema: {
      type: "object",
      properties: { tax_id: { type: "integer", description: "The ID of the tax" } },
      required: ["tax_id"],
    },
  },
  {
    name: "get_tax",
    description: "Get a specific tax by ID",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        tax_id: {
          type: "integer",
          description: "The ID of the tax to retrieve",
        },
      },
      required: ["tax_id"],
    },
  },
  {
    name: "edit_item",
    description: "Edit/update an existing item",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        item_id: {
          type: "integer",
          description: "The ID of the item to edit",
        },
        item_data: {
          type: "object",
          description:
            "Fields to update on the item -- same fields as create_item. stock_nr (opening stock) is accepted only while the item's stock is 0 and has no stock movements; after that bexio cannot change stock through the API (use compare_stock_count after a physical count). stock_min_nr, stock_id and stock_place_id can always be changed.",
        },
      },
      required: ["item_id", "item_data"],
    },
  },
  {
    name: "delete_item",
    description: "Delete an item",
    annotations: { destructiveHint: true },
    inputSchema: {
      type: "object",
      properties: {
        item_id: {
          type: "integer",
          description: "The ID of the item to delete",
        },
      },
      required: ["item_id"],
    },
  },
  {
    name: "search_items",
    description: "Search items (articles) by name or article code (partial match)",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Text to match (partial match)",
        },
        field: {
          type: "string",
          enum: ["intern_name", "intern_code"],
          description: "intern_name = article name (default), intern_code = article number",
          default: "intern_name",
        },
        limit: {
          type: "integer",
          description: "Maximum results to return (default: 100)",
          default: 100,
        },
      },
      required: ["query"],
    },
  },
];
