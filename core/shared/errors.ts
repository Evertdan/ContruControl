/** Codes of docs/05-contrato-api.md with their HTTP status. Each story adds the ones it starts to use. */
const statuses = {
  INVALID_JSON: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  PLAN_LIMIT_REACHED: 402,
  SUBSCRIPTION_READ_ONLY: 402,
  FORBIDDEN: 403,
  MEMBERSHIP_REVOKED: 403,
  NOT_FOUND: 404,
  NO_ACTIVE_ORGANIZATION: 409,
  VERSION_CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  INVALID_TRANSITION: 409,
  ATTENDANCE_ALREADY_PAID: 409,
  DAILY_LOG_CLOSED: 409,
  CLIENT_HAS_ACTIVE_PROJECTS: 409,
  CURSOR_EXPIRED: 410,
  VALIDATION_FAILED: 422,
  ATTENDANCE_EXCEEDS_DAY: 422,
  ATTENDANCE_INCOMPLETE: 422,
  PRICE_BELOW_COST: 422,
  APP_OUTDATED: 426,
  RATE_LIMITED: 429,
} as const;
export type ErrorCode = keyof typeof statuses;

/** A refusal the person can understand. Any other error is a failure of ours and answers 500. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string>;
  /** In a version conflict, the record as it is now. */
  readonly current?: object;
  constructor(code: ErrorCode, message: string, fields?: Record<string, string>, current?: object) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.fields = fields;
    this.current = current;
    this.status = statuses[code];
  }
}
