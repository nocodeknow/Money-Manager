export class ApiError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 415 | 429,
    message: string,
  ) {
    super(message);
  }
}
