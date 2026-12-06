import type { Request, Response } from "express";
import { stdSerializers } from "pino";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { Prisma } from "../database/generated/client.js";

import { HttpProblem, notFoundHandler, problemHandler } from "./problem.js";

function responseDouble() {
  const response = {
    status: vi.fn(),
    type: vi.fn(),
    json: vi.fn(),
  };
  response.status.mockReturnValue(response);
  response.type.mockReturnValue(response);
  return response as unknown as Response;
}

const request = {
  method: "GET",
  path: "/missing",
  originalUrl: "/missing",
  id: "request-id",
  log: { error: vi.fn() },
} as unknown as Request;

describe("problem handlers", () => {
  it("creates a 404 for unknown routes", () => {
    const next = vi.fn();
    notFoundHandler(request, responseDouble(), next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 404 }));
  });

  it("serializes HttpProblem errors", () => {
    const response = responseDouble();
    problemHandler(
      new HttpProblem(409, "Conflict", "Already exists"),
      request,
      response,
      vi.fn(),
    );
    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ status: 409, requestId: "request-id" }),
    );
  });

  it("serializes Zod errors without exposing internals", () => {
    const response = responseDouble();
    let error: unknown;
    try {
      z.object({ name: z.string() }).parse({});
    } catch (caught) {
      error = caught;
    }
    problemHandler(error, request, response, vi.fn());
    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Validation Error" }),
    );
  });

  it("logs a database error without the values of its query", () => {
    const log = { error: vi.fn() };
    const response = responseDouble();
    problemHandler(
      new Prisma.PrismaClientValidationError(
        'Invalid invocation: contains: "11222333000181"',
        { clientVersion: "7.0.0" },
      ),
      { ...request, log } as unknown as Request,
      response,
      vi.fn(),
    );
    const [[{ err }]] = log.error.mock.calls as [[{ err: Error }]];
    expect(JSON.stringify(stdSerializers.err(err))).not.toContain(
      "11222333000181",
    );
    expect(log.error).toHaveBeenCalledWith(
      { err: expect.objectContaining({ type: "PrismaClientValidationError" }) },
      "Unhandled request error",
    );
    expect(response.status).toHaveBeenCalledWith(500);
  });

  it("logs and hides unexpected errors", () => {
    const response = responseDouble();
    problemHandler(new Error("database secret"), request, response, vi.fn());
    expect(request.log.error).toHaveBeenCalled();
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ detail: "An unexpected error occurred." }),
    );
  });
});
