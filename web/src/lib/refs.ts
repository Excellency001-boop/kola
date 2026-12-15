/** Kola's own invoice number. On-chain ids start at 1. */
export const invoiceRef = (id: number) => `KL-${id.toString().padStart(4, "0")}`;
