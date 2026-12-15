// Application errors and their RFC 9457 problem details form.
import type { FieldErrors } from "../domain/pricing-rule";

export class ValidationError extends Error {
  constructor(readonly fields: FieldErrors) {
    super("Some fields need attention");
    this.name = "ValidationError";
  }
}

export class ConflictError extends Error {
  constructor(
    message = "Someone else changed this since you opened it. Reload to see the latest version.",
  ) {
    super(message);
    this.name = "ConflictError";
  }
}

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}

export class PlanLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanLimitError";
  }
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  errors?: FieldErrors;
}

export function toProblem(err: unknown): ProblemDetails {
  const base =
    "https://github.com/noorgx/b2b-pricing-bundles/blob/main/docs/errors.md#";
  if (err instanceof ValidationError) {
    return {
      type: `${base}validation`,
      title: "Validation failed",
      status: 422,
      detail: err.message,
      errors: err.fields,
    };
  }
  if (err instanceof ConflictError)
    return {
      type: `${base}conflict`,
      title: "Edit conflict",
      status: 409,
      detail: err.message,
    };
  if (err instanceof NotFoundError)
    return {
      type: `${base}not-found`,
      title: "Not found",
      status: 404,
      detail: err.message,
    };
  if (err instanceof PlanLimitError)
    return {
      type: `${base}plan-limit`,
      title: "Plan limit reached",
      status: 402,
      detail: err.message,
    };
  return { type: "about:blank", title: "Internal error", status: 500 };
}

export function problemResponse(err: unknown): Response {
  const problem = toProblem(err);
  if (problem.status === 500) throw err;
  return Response.json(problem, {
    status: problem.status,
    headers: { "content-type": "application/problem+json" },
  });
}
