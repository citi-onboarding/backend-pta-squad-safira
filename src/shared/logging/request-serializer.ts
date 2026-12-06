import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * What the request log records about each request. Query strings carry
 * search terms and CNPJs, so they must never reach the log.
 */
export function serializeRequest(request: IncomingMessage & { id?: unknown }) {
  return {
    id: request.id,
    method: request.method,
    url: request.url?.split("?")[0],
  };
}

export function serializeResponse(response: ServerResponse) {
  return {
    statusCode: response.statusCode,
  };
}
