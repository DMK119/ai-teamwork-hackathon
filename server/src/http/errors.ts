import type { Response } from 'express';

export interface ApiErrorOptions {
  status: number;
  code: string;
  message: string;
  retryable?: boolean;
}

export function sendApiError(
  response: Response,
  { status, code, message, retryable = false }: ApiErrorOptions
): Response {
  return response.status(status).json({
    error: {
      code,
      message,
      retryable,
    },
  });
}
