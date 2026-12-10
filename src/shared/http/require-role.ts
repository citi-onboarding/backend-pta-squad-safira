import type { RequestHandler, Response } from "express";

import type { Papel } from "../database/generated/enums.js";
import {
  createSessionToken,
  readSessionToken,
  SESSION_DURATION_MS,
} from "../security/session-token.js";
import { HttpProblem } from "./problem.js";

export const SESSION_COOKIE_NAME = "distrilux_session";

/** A portfolio the signed-in user covers today (vacation substitute). */
export interface ActiveSubstitution {
  id: string;
  vendedorNome: string;
  codigoVendedor: string;
  fim: string;
}

export interface SessionUser {
  id: string;
  nome: string;
  papel: Papel;
  ativo: boolean;
  codigoVendedor: string | null;
  /** The portfolios of the user: the own code first, then the covered ones. */
  codigosVendedor: string[];
  substituicoesEmVigor?: ActiveSubstitution[];
}

export interface AuthenticateOptions {
  secret: string;
  secureCookie: boolean;
  findUserById: (id: string) => Promise<SessionUser | null>;
  now?: () => Date;
}

export interface PortfolioUser {
  papel: Papel;
  codigosVendedor: string[];
}

// Client filter for lists and searches: {} for every portfolio, the salesperson
// codes the user may see, or null when the user sees no client at all.
export type ClientPortfolioFilter = { codigosVendedor?: string[] } | null;

export function portfolioCodes(
  own: string | null,
  covered: readonly string[],
): string[] {
  return [...new Set(own === null ? covered : [own, ...covered])];
}

/** The database condition on clients of a portfolio filter. */
export function portfolioWhere({
  codigosVendedor,
}: NonNullable<ClientPortfolioFilter>): { codigoVendedor?: { in: string[] } } {
  return codigosVendedor === undefined
    ? {}
    : { codigoVendedor: { in: codigosVendedor } };
}

const rolesWithEveryPortfolio: readonly Papel[] = ["GERENTE", "FINANCEIRO"];

export function setSessionCookie(
  response: Response,
  token: string,
  secure: boolean,
): void {
  response.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: SESSION_DURATION_MS,
  });
}

export function clearSessionCookie(response: Response, secure: boolean): void {
  response.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
  });
}

function unauthorized(): HttpProblem {
  return new HttpProblem(401, "Unauthorized", "A valid session is required.");
}

export function createAuthenticate({
  secret,
  secureCookie,
  findUserById,
  now = () => new Date(),
}: AuthenticateOptions): RequestHandler {
  return async (request, response, next) => {
    const cookies = request.cookies as Record<string, unknown>;
    const token = cookies[SESSION_COOKIE_NAME];
    if (typeof token !== "string") {
      next(unauthorized());
      return;
    }

    const requestTime = now();
    const userId = await readSessionToken({ token, secret, now: requestTime });
    if (userId === null) {
      next(unauthorized());
      return;
    }

    const user = await findUserById(userId);
    if (!user?.ativo) {
      next(unauthorized());
      return;
    }

    const renewedToken = await createSessionToken({
      userId: user.id,
      secret,
      now: requestTime,
    });
    setSessionCookie(response, renewedToken, secureCookie);
    request.user = user;
    next();
  };
}

export function requireRole(...allowedRoles: Papel[]): RequestHandler {
  return (request, _response, next) => {
    if (request.user === undefined) {
      next(unauthorized());
      return;
    }

    if (!allowedRoles.includes(request.user.papel)) {
      next(
        new HttpProblem(
          403,
          "Forbidden",
          "Your role does not allow this action.",
        ),
      );
      return;
    }

    next();
  };
}

export function canAccessClient(
  user: PortfolioUser,
  clientSalespersonCode: string | null,
): boolean {
  if (rolesWithEveryPortfolio.includes(user.papel)) {
    return true;
  }

  if (user.papel !== "VENDEDOR" || clientSalespersonCode === null) {
    return false;
  }

  return user.codigosVendedor.includes(clientSalespersonCode);
}

export function clientPortfolioFilter(
  user: PortfolioUser,
): ClientPortfolioFilter {
  if (rolesWithEveryPortfolio.includes(user.papel)) {
    return {};
  }

  if (user.papel !== "VENDEDOR" || user.codigosVendedor.length === 0) {
    return null;
  }

  return { codigosVendedor: user.codigosVendedor };
}
