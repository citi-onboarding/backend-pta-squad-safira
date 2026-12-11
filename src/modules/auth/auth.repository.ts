import {
  businessDate,
  toDateOnly,
  toUtcDate,
} from "../../shared/credit/business-date.js";
import type { Database } from "../../shared/database/create-database.js";
import { portfolioCodes } from "../../shared/http/require-role.js";
import type { SessionUser } from "../../shared/http/require-role.js";
import { noCoverageReason } from "../../shared/substitutions/coverage.js";
import type { AuthRepository, AuthUserRecord } from "./auth.service.js";

export class PrismaAuthRepository implements AuthRepository {
  constructor(
    private readonly database: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  findByEmail(email: string): Promise<AuthUserRecord | null> {
    return this.database.usuario.findUnique({
      where: { email },
      select: {
        id: true,
        nome: true,
        papel: true,
        ativo: true,
        senhaHash: true,
      },
    });
  }

  // Read on every protected request, with the substitutions in force today, so
  // a coverage starts and ends on the next request.
  async findSessionUser(id: string): Promise<SessionUser | null> {
    const today = toUtcDate(businessDate(this.now()));
    const user = await this.database.usuario.findUnique({
      where: { id },
      select: {
        id: true,
        nome: true,
        papel: true,
        ativo: true,
        codigoVendedor: true,
        substituicoesComoSubstituto: {
          where: {
            encerradaEm: null,
            inicio: { lte: today },
            fim: { gte: today },
          },
          select: {
            id: true,
            fim: true,
            vendedor: {
              select: {
                nome: true,
                papel: true,
                ativo: true,
                codigoVendedor: true,
              },
            },
          },
          orderBy: [{ vendedor: { nome: "asc" } }, { id: "asc" }],
        },
      },
    });
    if (user === null) return null;

    const { substituicoesComoSubstituto, ...account } = user;
    const substituicoesEmVigor = substituicoesComoSubstituto.flatMap(
      ({ id, fim, vendedor }) =>
        // The null check only narrows the type: the rule already refuses it.
        noCoverageReason(vendedor, account) !== null ||
        vendedor.codigoVendedor === null
          ? []
          : [
              {
                id,
                vendedorNome: vendedor.nome,
                codigoVendedor: vendedor.codigoVendedor,
                fim: toDateOnly(fim),
              },
            ],
    );
    return {
      ...account,
      codigosVendedor: portfolioCodes(
        account.codigoVendedor,
        substituicoesEmVigor.map(({ codigoVendedor }) => codigoVendedor),
      ),
      substituicoesEmVigor,
    };
  }
}
