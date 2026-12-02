import { SEND_EMAIL_JSON_PROPERTIES } from "../../shared/send-email.js";
import { DOCUMENT_POSITION_JSON_SCHEMA } from "../../types/schemas/document-position.js";
/**
 * Invoice tool definitions.
 * Contains MCP tool metadata for invoices domain.
 */
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const toolDefinitions: Tool[] = [
  {
    name: "list_invoices",
    description: "List invoices from Bexio with optional pagination",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        order_by: {
          type: "string",
          description: "Sort order: 'id_desc' for newest first, or a field with _asc/_desc (bexio default: oldest first, by id)",
        },
        limit: { type: "integer", description: "Maximum number to return (default: 50)", default: 50 },
        offset: { type: "integer", description: "Number to skip (default: 0)", default: 0 },
      },
    },
  },
  {
    name: "list_all_invoices",
    description: "List every invoice in Bexio by paging automatically",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        chunk_size: { type: "integer", description: "Invoices per request, at most 2000 (bexio's cap; default: 2000). There is no upper limit on the total.", default: 2000 },
      },
    },
  },
  {
    name: "get_invoice",
    description: "Get a specific invoice by ID",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: { invoice_id: { type: "integer", description: "The invoice ID" } },
      required: ["invoice_id"],
    },
  },
  {
    name: "search_invoices",
    description: "Search invoices via the Bexio search endpoint",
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
    name: "search_invoices_by_customer",
    description: "Search invoices by customer name (finds contact, then invoices)",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        customer_name: { type: "string", description: "Customer name to search for" },
        limit: { type: "integer", description: "Maximum invoices to return (default: 50)", default: 50 },
      },
      required: ["customer_name"],
    },
  },
  {
    name: "create_invoice",
    description: "Create a new invoice in Bexio",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        invoice_data: {
          type: "object",
          description: "Invoice (bexio kb_invoice). Unlisted kb_invoice fields are passed through.",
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
            is_valid_to: { type: "string", description: "Due date YYYY-MM-DD" },
            reference: { type: "string" },
            positions: { type: "array", items: DOCUMENT_POSITION_JSON_SCHEMA, description: "Invoice lines (at least one)" },
          },
          required: ["title", "contact_id", "positions"],
        },
      },
      required: ["invoice_data"],
    },
  },
  {
    name: "issue_invoice",
    description: "Issue an invoice",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: { invoice_id: { type: "integer", description: "The invoice ID to issue" } },
      required: ["invoice_id"],
    },
  },
  {
    name: "cancel_invoice",
    description: "Cancel an invoice",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: { invoice_id: { type: "integer", description: "The invoice ID to cancel" } },
      required: ["invoice_id"],
    },
  },
  {
    name: "mark_invoice_as_sent",
    description: "Mark an invoice as sent",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: { invoice_id: { type: "integer", description: "The invoice ID to mark as sent" } },
      required: ["invoice_id"],
    },
  },
  {
    name: "send_invoice",
    description: "Send an invoice by email via bexio (the email contains a link to the invoice, optionally the PDF). Requires recipient_email.",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: { invoice_id: { type: "integer", description: "The invoice ID to send" }, ...SEND_EMAIL_JSON_PROPERTIES },
      required: ["invoice_id", "recipient_email"],
    },
  },
  {
    name: "copy_invoice",
    description: "Copy an invoice",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        invoice_id: { type: "integer", description: "The invoice ID to copy" },
        contact_id: { type: "integer", description: "Customer of the copy (default: the original's customer)" },
        contact_sub_id: { type: "integer", description: "Contact person of the copy" },
        is_valid_from: { type: "string", description: "Date of the copy, YYYY-MM-DD (default: today)" },
        title: { type: "string", description: "Title of the copy (default: the original's title)" },
      },
      required: ["invoice_id"],
    },
  },
  {
    name: "list_invoice_statuses",
    description: "List all available invoice statuses with their meanings",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_all_statuses",
    description: "List all document statuses for invoices, quotes, and orders",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        document_type: {
          type: "string", enum: ["all", "invoices", "quotes", "orders"],
          description: "Filter by document type (default: all)", default: "all",
        },
      },
    },
  },
  {
    name: "get_open_invoices",
    description: "Get all open invoices (draft and sent/pending)",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_overdue_invoices",
    description: "Get all overdue invoices",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "edit_invoice",
    description: "Edit/update an existing invoice",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        invoice_id: { type: "integer", description: "The ID of the invoice to edit" },
        invoice_data: { type: "object", description: "Fields to update on the invoice" },
      },
      required: ["invoice_id", "invoice_data"],
    },
  },
  {
    name: "delete_invoice",
    description: "Delete an invoice",
    annotations: { destructiveHint: true },
    inputSchema: {
      type: "object",
      properties: {
        invoice_id: { type: "integer", description: "The ID of the invoice to delete" },
      },
      required: ["invoice_id"],
    },
  },
  {
    name: "get_invoice_pdf",
    description: "Get an invoice as PDF (returns base64-encoded content)",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        invoice_id: { type: "integer", description: "The ID of the invoice to get as PDF" },
      },
      required: ["invoice_id"],
    },
  },
  {
    name: "revert_invoice_to_draft",
    description: "Revert an issued invoice back to draft status",
    annotations: { destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: {
        invoice_id: { type: "integer", description: "The ID of the invoice to revert to draft" },
      },
      required: ["invoice_id"],
    },
  },
];
