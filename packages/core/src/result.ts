import type { ApiErrorCode } from "@loker/contracts";

export type Failure = {
  readonly ok: false;
  readonly code: ApiErrorCode;
  readonly message: string;
};

export type Result<T> = { readonly ok: true; readonly value: T } | Failure;

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function fail(code: ApiErrorCode, message: string): Failure {
  return { ok: false, code, message };
}

export function iso(date: Date): string {
  return date.toISOString();
}
