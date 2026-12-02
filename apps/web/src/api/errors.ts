export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class AuthExpiredError extends Error {
  constructor(message = 'Sign-in expired') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}
