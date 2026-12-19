import { ERROR_STATUS, type ErrorCode } from '@airtribe/contracts';

/** A business rule failure with a stable code from the API contract (LLD 8.5). */
export class DomainError extends Error {
  readonly httpStatus: number;
  constructor(
    readonly code: ErrorCode,
    message: string = code,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.httpStatus = ERROR_STATUS[code];
  }
}

/** A vendor call failure. Retryable ones are retried by the job runner. */
export class ProviderError extends Error {
  constructor(
    readonly vendor: string,
    readonly retryable: boolean,
    message: string,
    readonly cause?: unknown,
  ) {
    super(`${vendor}: ${message}`);
  }
}
