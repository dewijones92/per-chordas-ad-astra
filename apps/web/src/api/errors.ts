export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class ChangedApiError extends ApiError {
  constructor(
    message: string,
    readonly current: Record<string, unknown>,
  ) {
    super(409, message);
    this.name = 'ChangedApiError';
  }
}

export class AuthExpiredError extends Error {
  constructor(message = 'Sign-in expired') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}
