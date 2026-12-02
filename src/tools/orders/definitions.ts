import { DOCUMENT_POSITION_JSON_SCHEMA } from "../../types/schemas/document-position.js";
/**
 * Order tool definitions.
 * Contains MCP tool metadata for orders domain.
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const toolDefinitions: Tool[] = [
  {
    name: "list_orders",
    description: "List orders from Bexio with optional pagination",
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
          description: "Maximum number of orders to return (default: 50)",
          default: 50,
        },
        offset: {
          type: "integer",
          description: "Number of orders to skip (default: 0)",
          default: 0,
        },
      },
    },
  },
  {
    name: "get_order",
    description: "Get a specific order by ID",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        order_id: {
          type: "integer",
          description: "The ID of the order to retrieve",
        },
      },
      required: ["order_id"],
    },
  },
  {
    name: "create_order",
    description: "Create a new order in Bexio",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        order_data: {
          type: "object",
          description: "Order (bexio kb_order). Unlisted kb_order fields are passed through.",
          properties: {
            title: { type: "string", description: "Document title" },
            contact_id: { type: "integer", description: "Customer contact ID (list_contacts / search_contacts)" },
            user_id: { type: "integer", description: "Owner (bexio user). Defaults to the current user." },
            contact_sub_id: { type: "integer", description: "Contact person at the customer" },
            pr_project_id: { type: "integer", description: "Project to link" },
            language_id: { type: "integer" },
            currency_id: { type: "integer", description: "From list_currencies; default is the base currency" },
            bank_account_id: { type: "integer" },
            payment_type_id: { type: "integer" },
            mwst_type: { type: "integer", enum: [0, 1, 2], description: "0 = prices incl. VAT, 1 = excl. VAT, 2 = VAT-exempt" },
            mwst_is_net: { type: "boolean", description: "Whether position prices are net" },
            header: { type: "string" },
            footer: { type: "string" },
            is_valid_from: { type: "string", description: "Date YYYY-MM-DD (default today)" },
            positions: { type: "array", items: DOCUMENT_POSITION_JSON_SCHEMA, description: "Order lines" },
          },
          required: ["title", "contact_id"],
        },
      },
      required: ["order_data"],
    },
  },
  {
    name: "search_orders",
    description: "Search orders via the Bexio search endpoint. Use query for simple text search, or filters for advanced criteria.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Free-text value matched with LIKE" },
        field: { type: "string", description: "Field to search (default: title)", default: "title" },
        operator: { type: "string", description: "Comparison operator (LIKE, =, >)", default: "LIKE" },
        filters: {
          type: "array", description: "Explicit Bexio search filters",
          items: {
            type: "object",
            properties: { field: { type: "string" }, operator: { type: "string" }, value: {} },
            required: ["field", "operator", "value"],
          },
        },
        limit: { type: "integer", description: "Maximum results" },
      },
    },
  },
  {
    name: "search_orders_by_customer",
    description:
      "Search orders by customer name (2-step process: find contact by name, then find orders by contact_id)",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        customer_name: {
          type: "string",
          description: 'Customer name to search for (e.g., "Anton", "Mustermann")',
        },
        limit: {
          type: "integer",
          description: "Maximum number of orders to return (default: 50)",
          default: 50,
        },
      },
      required: ["customer_name"],
    },
  },
  {
    name: "create_delivery_from_order",
    description: "Create a delivery from an order",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        order_id: {
          type: "integer",
          description: "The ID of the order to create a delivery from",
        },
      },
      required: ["order_id"],
    },
  },
  {
    name: "create_invoice_from_order",
    description: "Create an invoice from an order",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        order_id: {
          type: "integer",
          description: "The ID of the order to create an invoice from",
        },
      },
      required: ["order_id"],
    },
  },
  {
    name: "edit_order",
    description: "Edit/update an existing order",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        order_id: {
          type: "integer",
          description: "The ID of the order to edit",
        },
        order_data: {
          type: "object",
          description: "Fields to update on the order",
        },
      },
      required: ["order_id", "order_data"],
    },
  },
  {
    name: "delete_order",
    description: "Delete an order",
    annotations: { destructiveHint: true },
    inputSchema: {
      type: "object",
      properties: {
        order_id: {
          type: "integer",
          description: "The ID of the order to delete",
        },
      },
      required: ["order_id"],
    },
  },
  {
    name: "get_order_pdf",
    description: "Get an order as PDF (returns base64-encoded content)",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        order_id: {
          type: "integer",
          description: "The ID of the order to get as PDF",
        },
      },
      required: ["order_id"],
    },
  },
  {
    name: "get_order_repetition",
    description: "Get repetition settings for an order",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        order_id: {
          type: "integer",
          description: "The ID of the order to get repetition settings for",
        },
      },
      required: ["order_id"],
    },
  },
  {
    name: "edit_order_repetition",
    description: "Edit repetition settings for an order",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        order_id: {
          type: "integer",
          description: "The ID of the order",
        },
        repetition_id: {
          type: "integer",
          description: "Deprecated and ignored: an order has at most one repetition, addressed by order_id",
        },
        repetition_data: {
          type: "object",
          description: "Repetition fields to update",
        },
      },
      required: ["order_id", "repetition_data"],
    },
  },
  {
    name: "delete_order_repetition",
    description: "Delete repetition settings for an order",
    annotations: { destructiveHint: true },
    inputSchema: {
      type: "object",
      properties: {
        order_id: {
          type: "integer",
          description: "The ID of the order",
        },
        repetition_id: {
          type: "integer",
          description: "Deprecated and ignored: an order has at most one repetition, addressed by order_id",
        },
      },
      required: ["order_id"],
    },
  },
];
