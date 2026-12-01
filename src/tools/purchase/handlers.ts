/**
 * Purchase tool handlers.
 * Implements the logic for bills, expenses, purchase orders, and outgoing payments.
 */

import { BexioClient } from "../../bexio-client.js";
import { McpError } from "../../shared/errors.js";
import { mergeBillData } from "../../shared/merge.js";
import {
  ListBillsParamsSchema,
  GetBillParamsSchema,
  CreateBillParamsSchema,
  UpdateBillParamsSchema,
  DeleteBillParamsSchema,
  SearchBillsParamsSchema,
  IssueBillParamsSchema,
  RevertBillParamsSchema,
  MarkBillAsPaidParamsSchema,
  DuplicateBillParamsSchema,
  CheckDocumentNumberParamsSchema,
  ExpenseIdParamsSchema,
  ListExpensesParamsSchema,
  GetExpenseParamsSchema,
  CreateExpenseParamsSchema,
  UpdateExpenseParamsSchema,
  DeleteExpenseParamsSchema,
  ListPurchaseOrdersParamsSchema,
  GetPurchaseOrderParamsSchema,
  CreatePurchaseOrderParamsSchema,
  UpdatePurchaseOrderParamsSchema,
  DeletePurchaseOrderParamsSchema,
  ListOutgoingPaymentsParamsSchema,
  GetOutgoingPaymentParamsSchema,
  CreateOutgoingPaymentParamsSchema,
  UpdateOutgoingPaymentParamsSchema,
  DeleteOutgoingPaymentParamsSchema,
} from "../../types/index.js";

export type HandlerFn = (
  client: BexioClient,
  args: unknown
) => Promise<unknown>;

/** Expense/bill address block (lastname_company, type, ...) built from a contact. */
async function supplierAddress(client: BexioClient, contactId: number): Promise<Record<string, unknown>> {
  const c = (await client.getContact(contactId)) as Record<string, unknown> | null;
  if (!c) throw McpError.notFound("Supplier contact", contactId);
  const company = c.contact_type_id === 1;
  const street = [c.street_name, c.house_number].filter(Boolean).join(" ") || (c.address as string | undefined);
  const out: Record<string, unknown> = {
    lastname_company: String(company ? c.name_1 : [c.name_1].filter(Boolean).join(" ")).slice(0, 80),
    type: company ? "COMPANY" : "PRIVATE",
    main_contact_id: contactId,
  };
  if (!company && c.name_2) out.firstname_suffix = String(c.name_2).slice(0, 80);
  if (street) out.address_line = String(street).slice(0, 255);
  if (c.postcode) out.postcode = String(c.postcode);
  if (c.city) out.city = String(c.city);
  return out;
}

export const handlers: Record<string, HandlerFn> = {
  // ===== BILLS (v4.0, UUID IDs) =====
  list_bills: async (client, args) => {
    const { limit, offset, page } = ListBillsParamsSchema.parse(args);
    return client.listBills({ limit, offset, page });
  },

  get_bill: async (client, args) => {
    const { bill_id } = GetBillParamsSchema.parse(args);
    const bill = await client.getBill(bill_id);
    if (!bill) {
      throw McpError.notFound("Bill", bill_id);
    }
    return bill;
  },

  create_bill: async (client, args) => {
    const { bill_data } = CreateBillParamsSchema.parse(args);
    return client.createBill(bill_data);
  },

  update_bill: async (client, args) => {
    const { bill_id, bill_data } = UpdateBillParamsSchema.parse(args);
    // #7: the v4 PUT replaces the whole bill and rejects the raw GET body, so a
    // naive update nulls every omitted field (notably document_no, which then
    // breaks booking). Read-modify-write: fetch current, deep-merge the patch,
    // PUT back only the writable fields (mergeBillData carries document_no).
    const current = await client.getBill(bill_id);
    if (!current || typeof current !== "object") {
      throw McpError.notFound("Bill", bill_id);
    }
    const merged = mergeBillData(
      current as Record<string, unknown>,
      (bill_data ?? {}) as Record<string, unknown>
    );
    // #30: bexio accepts PUT only on DRAFT bills. For a BOOKED bill: revert to DRAFT,
    // update, and ALWAYS try to re-book, so a failed update never silently leaves the
    // bill un-booked. Other statuses (PAID, ...) are passed through and bexio's error
    // explains why.
    if ((current as { status?: unknown }).status === "BOOKED") {
      await client.revertBill(bill_id);
      let updateError: unknown;
      try {
        await client.updateBill(bill_id, merged);
      } catch (err) {
        updateError = err;
      }
      try {
        await client.issueBill(bill_id);
      } catch (rebookError) {
        const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
        throw McpError.bexioApi(
          `Bill ${bill_id} was reverted to DRAFT for the update but could not be booked again: ${why(rebookError)}` +
            (updateError ? ` (the update itself also failed: ${why(updateError)})` : "") +
            ". Fix the cause and run issue_bill.",
          (rebookError as { statusCode?: number })?.statusCode
        );
      }
      if (updateError) throw updateError;
      const updated = await client.getBill(bill_id);
      return updated && typeof updated === "object" ? { ...(updated as object), rebooked: true } : updated;
    }
    return client.updateBill(bill_id, merged);
  },

  delete_bill: async (client, args) => {
    const { bill_id } = DeleteBillParamsSchema.parse(args);
    return client.deleteBill(bill_id);
  },

  search_bills: async (client, args) => {
    const { criteria, limit, offset, page } = SearchBillsParamsSchema.parse(args);
    return client.searchBills(criteria, { limit, offset, page });
  },

  issue_bill: async (client, args) => {
    const { bill_id } = IssueBillParamsSchema.parse(args);
    return client.issueBill(bill_id);
  },

  revert_bill_to_draft: async (client, args) => {
    const { bill_id } = RevertBillParamsSchema.parse(args);
    return client.revertBill(bill_id);
  },

  duplicate_bill: async (client, args) => {
    const { bill_id } = DuplicateBillParamsSchema.parse(args);
    return client.executeBillAction(bill_id, "DUPLICATE");
  },

  check_bill_document_number: async (client, args) => {
    const { document_no } = CheckDocumentNumberParamsSchema.parse(args);
    return client.checkBillDocumentNumber(document_no);
  },

  mark_bill_as_paid: async (client, args) => {
    const { bill_id } = MarkBillAsPaidParamsSchema.parse(args);
    return client.markBillAsPaid(bill_id);
  },

  // ===== EXPENSES (v4.0 API at /4.0/expenses, UUID IDs — verified working) =====
  list_expenses: async (client, args) => {
    const { limit, offset, page } = ListExpensesParamsSchema.parse(args);
    return client.listExpenses({ limit, offset, page });
  },

  get_expense: async (client, args) => {
    const { expense_id } = GetExpenseParamsSchema.parse(args);
    const expense = await client.getExpense(expense_id);
    if (!expense) {
      throw McpError.notFound("Expense", expense_id);
    }
    return expense;
  },

  create_expense: async (client, args) => {
    const { expense_data } = CreateExpenseParamsSchema.parse(args);
    // bexio rejects a missing attachment_ids ("attachmentIds must not be null",
    // verified live); an empty list is accepted.
    const data: Record<string, unknown> = { attachment_ids: [], ...expense_data };
    // With a supplier_id, booking fails without an address ("address cannot be null
    // when supplier_id is not null", verified live). Fill it from the supplier.
    if (data.supplier_id && !data.address) {
      data.address = await supplierAddress(client, Number(data.supplier_id));
    }
    return client.createExpense(data);
  },

  update_expense: async (client, args) => {
    const { expense_id, expense_data } = UpdateExpenseParamsSchema.parse(args);
    // bexio's PUT replaces the expense: a partial body was rejected with "paidOn,
    // currencyCode, attachmentIds must not be null" (verified live). Merge onto the
    // current expense, sending only writable fields.
    const current = (await client.getExpense(expense_id)) as Record<string, unknown> | null;
    if (!current) throw McpError.notFound("Expense", expense_id);
    const WRITABLE = ["paid_on", "currency_code", "supplier_id", "title", "bank_account_id", "booking_account_id", "amount", "tax_id", "exchange_rate", "base_currency_amount", "attachment_ids", "address"];
    const base = Object.fromEntries(WRITABLE.filter((k) => current[k] !== undefined && current[k] !== null).map((k) => [k, current[k]]));
    if (!Array.isArray(base.attachment_ids)) base.attachment_ids = [];
    return client.updateExpense(expense_id, { ...base, ...expense_data });
  },

  delete_expense: async (client, args) => {
    const { expense_id } = DeleteExpenseParamsSchema.parse(args);
    return client.deleteExpense(expense_id);
  },

  book_expense: async (client, args) => {
    const { expense_id } = ExpenseIdParamsSchema.parse(args);
    return client.setExpenseStatus(expense_id, "DONE");
  },

  revert_expense_to_draft: async (client, args) => {
    const { expense_id } = ExpenseIdParamsSchema.parse(args);
    return client.setExpenseStatus(expense_id, "DRAFT");
  },

  duplicate_expense: async (client, args) => {
    const { expense_id } = ExpenseIdParamsSchema.parse(args);
    return client.executeExpenseAction(expense_id, "DUPLICATE");
  },

  check_expense_document_number: async (client, args) => {
    const { document_no } = CheckDocumentNumberParamsSchema.parse(args);
    return client.checkExpenseDocumentNumber(document_no);
  },

  // ===== PURCHASE ORDERS (v3.0, integer IDs) =====
  list_purchase_orders: async (client, args) => {
    const { limit, offset } = ListPurchaseOrdersParamsSchema.parse(args);
    return client.listPurchaseOrders({ limit, offset });
  },

  get_purchase_order: async (client, args) => {
    const { purchase_order_id } = GetPurchaseOrderParamsSchema.parse(args);
    const purchaseOrder = await client.getPurchaseOrder(purchase_order_id);
    if (!purchaseOrder) {
      throw McpError.notFound("Purchase Order", purchase_order_id);
    }
    return purchaseOrder;
  },

  create_purchase_order: async (client, args) => {
    const { purchase_order_data } = CreatePurchaseOrderParamsSchema.parse(args);
    return client.createPurchaseOrder(purchase_order_data);
  },

  update_purchase_order: async (client, args) => {
    const { purchase_order_id, purchase_order_data } = UpdatePurchaseOrderParamsSchema.parse(args);
    return client.updatePurchaseOrder(purchase_order_id, purchase_order_data);
  },

  delete_purchase_order: async (client, args) => {
    const { purchase_order_id } = DeletePurchaseOrderParamsSchema.parse(args);
    return client.deletePurchaseOrder(purchase_order_id);
  },

  // ===== OUTGOING PAYMENTS (v4.0, requires bill_id) =====
  list_outgoing_payments: async (client, args) => {
    const { bill_id, limit, offset } = ListOutgoingPaymentsParamsSchema.parse(args);
    return client.listOutgoingPayments({ bill_id, limit, offset });
  },

  get_outgoing_payment: async (client, args) => {
    const { payment_id } = GetOutgoingPaymentParamsSchema.parse(args);
    const payment = await client.getOutgoingPayment(payment_id);
    if (!payment) {
      throw McpError.notFound("Outgoing Payment", payment_id);
    }
    return payment;
  },

  create_outgoing_payment: async (client, args) => {
    const { payment_data } = CreateOutgoingPaymentParamsSchema.parse(args);
    const data: Record<string, unknown> = { ...payment_data };
    // IBAN/QR payments need the sender block (400 "sender_iban / sender_name is mandatory",
    // verified live). Fill every missing sender_* field from sender_bank_account_id.
    const type = String(data.payment_type ?? "").toUpperCase();
    if ((type === "IBAN" || type === "QR") && data.sender_bank_account_id !== undefined) {
      const accounts = (await client.listBankAccounts()) as Array<Record<string, unknown>>;
      const acc = accounts.find((a) => a.id === Number(data.sender_bank_account_id));
      if (acc) {
        const SENDER: Array<[string, string]> = [
          ["sender_iban", "iban_nr"], ["sender_name", "owner"], ["sender_street", "owner_address"],
          ["sender_house_no", "owner_house_number"], ["sender_postcode", "owner_zip"], ["sender_city", "owner_city"],
          ["sender_country_code", "owner_country_code"], ["sender_bank_name", "bank_name"], ["sender_bank_no", "bank_nr"],
          ["sender_bc_no", "bc_nr"],
        ];
        for (const [field, source] of SENDER) {
          const v = acc[source];
          if ((data[field] === undefined || data[field] === null || data[field] === "") && v !== undefined && v !== null && v !== "") {
            data[field] = field === "sender_iban" ? String(v).replace(/\s+/g, "") : v;
          }
        }
      }
    }
    return client.createOutgoingPayment(data);
  },

  update_outgoing_payment: async (client, args) => {
    const { payment_id, payment_data } = UpdateOutgoingPaymentParamsSchema.parse(args);
    // bexio's PUT replaces the payment (400 "fee_type is mandatory" for a partial body,
    // verified live). Start from the current payment; the client keeps only the fields
    // the update accepts.
    const current = (await client.getOutgoingPayment(payment_id)) as Record<string, unknown> | null;
    if (!current) throw McpError.notFound("Outgoing payment", payment_id);
    const base = Object.fromEntries(Object.entries(current).filter(([, v]) => v !== null && v !== undefined));
    return client.updateOutgoingPayment(payment_id, { ...base, ...payment_data });
  },

  delete_outgoing_payment: async (client, args) => {
    const { payment_id } = DeleteOutgoingPaymentParamsSchema.parse(args);
    return client.deleteOutgoingPayment(payment_id);
  },
};
