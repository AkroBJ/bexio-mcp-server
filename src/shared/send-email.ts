/**
 * bexio sends invoices, quotes and reminders only with a body
 * { recipient_email, subject, message } (POST /kb_invoice/{id}/send, /kb_offer/{id}/send,
 * /kb_invoice/{id}/kb_reminder/{id}/send). The tools used to POST without a body, so
 * they could never succeed. `message` must contain the placeholder "[Network Link]"
 * (bexio replaces it with the document link); it is appended when missing.
 */
import { z } from "zod";

export const PLACEHOLDER = "[Network Link]";

export const SendEmailShape = {
  recipient_email: z.string().email("recipient_email must be an email address"),
  subject: z.string().min(1).optional(),
  message: z.string().min(1).optional(),
  mark_as_open: z.boolean().optional(),
  attach_pdf: z.boolean().optional(),
};

export const SEND_EMAIL_JSON_PROPERTIES = {
  recipient_email: {
    type: "string",
    description:
      "Recipient email address. During a bexio trial only the email address of the token's own user is allowed.",
  },
  subject: { type: "string", description: "Email subject (default: the document title)" },
  message: {
    type: "string",
    description: `Email text. Must contain "${PLACEHOLDER}" (bexio puts the document link there); it is appended if missing.`,
  },
  mark_as_open: { type: "boolean", description: "Set the document to open/sent (bexio's mark_as_open)" },
  attach_pdf: { type: "boolean", description: "Attach the PDF to the email" },
} as const;

export function sendEmailBody(
  params: { recipient_email: string; subject?: string; message?: string; mark_as_open?: boolean; attach_pdf?: boolean },
  defaultSubject: string
): Record<string, unknown> {
  const text = params.message ?? "";
  const message = text.includes(PLACEHOLDER) ? text : `${text}${text ? "\n\n" : ""}${PLACEHOLDER}`;
  const body: Record<string, unknown> = {
    recipient_email: params.recipient_email,
    subject: params.subject ?? defaultSubject,
    message,
  };
  if (params.mark_as_open !== undefined) body.mark_as_open = params.mark_as_open;
  if (params.attach_pdf !== undefined) body.attach_pdf = params.attach_pdf;
  return body;
}
