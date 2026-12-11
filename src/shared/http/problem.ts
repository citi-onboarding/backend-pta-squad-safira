import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";

import { loggableError } from "../logging/loggable-error.js";

export const VALIDATION_ERROR_TYPE =
  "https://distrilux.dev/problems/validation-error";

export class HttpProblem extends Error {
  constructor(
    public readonly status: number,
    public readonly title: string,
    detail: string,
    public readonly type = "about:blank",
    public readonly extensions: Record<string, unknown> = {},
  ) {
    super(detail);
    this.name = "HttpProblem";
  }
}

export const notFoundHandler: RequestHandler = (request, _response, next) => {
  next(
    new HttpProblem(
      404,
      "Not Found",
      `Route ${request.method} ${request.path} was not found.`,
    ),
  );
};

export const problemHandler: ErrorRequestHandler = (
  error: unknown,
  request,
  response,
  _next,
) => {
  if (error instanceof ZodError) {
    response
      .status(400)
      .type("application/problem+json")
      .json({
        type: VALIDATION_ERROR_TYPE,
        title: "Validation Error",
        status: 400,
        detail: "The request did not satisfy the expected contract.",
        instance: request.originalUrl,
        requestId: request.id,
        errors: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    return;
  }

  const problem =
    error instanceof HttpProblem
      ? error
      : new HttpProblem(
          500,
          "Internal Server Error",
          "An unexpected error occurred.",
        );

  if (!(error instanceof HttpProblem)) {
    request.log.error({ err: loggableError(error) }, "Unhandled request error");
  }

  response
    .status(problem.status)
    .type("application/problem+json")
    .json({
      type: problem.type,
      title: problem.title,
      status: problem.status,
      detail: problem.message,
      instance: request.originalUrl,
      requestId: request.id,
      ...problem.extensions,
    });
};
