import type { IncomingMessage } from "node:http";

import { describe, expect, it } from "vitest";

import { serializeRequest } from "./request-serializer.js";

function requestTo(url: string) {
  return { id: "request-1", method: "GET", url } as IncomingMessage & {
    id: string;
  };
}

describe("serializeRequest", () => {
  it("records the path without the query string", () => {
    const serialized = serializeRequest(
      requestTo("/clientes?busca=11.222.333%2F0001-81&pagina=2"),
    );

    expect(serialized).toEqual({
      id: "request-1",
      method: "GET",
      url: "/clientes",
    });
    expect(JSON.stringify(serialized)).not.toContain("11.222.333");
  });

  it("keeps a path that has no query string", () => {
    expect(serializeRequest(requestTo("/clientes/42")).url).toBe(
      "/clientes/42",
    );
  });
});
