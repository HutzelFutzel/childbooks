/** Thrown for anything the admin or customer should see as a plain message. */
export class InvoiceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
