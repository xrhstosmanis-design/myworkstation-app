// gpt-5 / gpt-5-mini answer 404 model_not_found since 17/12/2026 on the platform account.
// Defaults point to the model that works; explicit env values still win.
export const DEFAULT_OPENAI_MODEL='gpt-5.6-sol';
// Full printed-table reading of purchase invoices (POS and invoice workspace).
// Chosen from the 24/12/2026 comparison on 20 real invoices; to go back, set
// OPENAI_INVOICE_ASSISTANT_MODEL=gpt-5.6-sol on the server.
export const DEFAULT_INVOICE_ASSISTANT_MODEL='gpt-6.1-terra';
export const invoiceAssistantModel=(env=process.env)=>env.OPENAI_INVOICE_ASSISTANT_MODEL||DEFAULT_INVOICE_ASSISTANT_MODEL;
// Owner assistant and Super Admin assistant; to go back, set OPENAI_ASSISTANT_MODEL=gpt-5.6-sol on the server.
export const assistantModel=(env=process.env)=>env.OPENAI_ASSISTANT_MODEL||'gpt-6.1-terra';
const MINIMAL_REASONING_MODELS=new Set(['gpt-5','gpt-5-2025-08-07']);
// "minimal" is accepted only by the original GPT-5 snapshots; newer models get "low".
export function minimalReasoning(model){return {effort:MINIMAL_REASONING_MODELS.has(String(model||''))?'minimal':'low'};}
