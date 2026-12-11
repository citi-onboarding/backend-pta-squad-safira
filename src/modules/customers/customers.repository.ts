import { readContractTerms } from "../../shared/contracts/expired-contract.js";
import {
  findInvoicedOrderNumbers,
  findUnbilledOrderCandidates,
  findUnpaidReceivables,
} from "../../shared/credit/unpaid-receivables.js";
import { containsIgnoringCase } from "../../shared/database/contains-ignoring-case.js";
import type { Database } from "../../shared/database/create-database.js";
import type { TipoRegistro } from "../../shared/database/generated/enums.js";
import { portfolioWhere } from "../../shared/http/require-role.js";
import type {
  CustomerRecord,
  CustomerRiskRecord,
  CustomerSearchCriteria,
  CustomersRepository,
  LastCompleteSyncs,
  PortfolioFilter,
  ReceivableRecord,
  UnbilledOrderRecord,
} from "./customers.service.js";

const customerFields = {
  id: true,
  codigoErp: true,
  razaoSocial: true,
  cnpj: true,
  cidade: true,
  uf: true,
  segmento: true,
  status: true,
  codigoVendedor: true,
  limiteCreditoCentavos: true,
} as const;

function searchWhere({ filter, texto, digitosCnpj }: CustomerSearchCriteria) {
  if (texto === undefined) {
    return portfolioWhere(filter);
  }
  return {
    ...portfolioWhere(filter),
    OR: [
      { razaoSocial: containsIgnoringCase(texto) },
      { codigoErp: containsIgnoringCase(texto) },
      ...(digitosCnpj === undefined
        ? []
        : [{ cnpj: { contains: digitosCnpj } }]),
    ],
  };
}

export class PrismaCustomersRepository implements CustomersRepository {
  constructor(private readonly database: Database) {}

  findContractTerms(customerId: string) {
    return readContractTerms(this.database, customerId);
  }

  async search(
    criteria: CustomerSearchCriteria,
  ): Promise<{ customers: CustomerRecord[]; total: number }> {
    const where = searchWhere(criteria);
    const [customers, total] = await this.database.$transaction([
      this.database.cliente.findMany({
        where,
        select: customerFields,
        orderBy: [{ razaoSocial: "asc" }, { codigoErp: "asc" }],
        skip: criteria.skip,
        take: criteria.take,
      }),
      this.database.cliente.count({ where }),
    ]);
    return { customers, total };
  }

  findById(
    id: string,
    filter: PortfolioFilter,
  ): Promise<CustomerRecord | null> {
    // The portfolio filter is part of the lookup, so a client of another
    // portfolio is never loaded and answers like a missing one.
    return this.database.cliente.findFirst({
      where: { id, ...portfolioWhere(filter) },
      select: customerFields,
    });
  }

  findUnpaidReceivables(customerIds: string[]): Promise<ReceivableRecord[]> {
    return findUnpaidReceivables(this.database, customerIds);
  }

  findUnbilledOrderCandidates(
    customerIds: string[],
  ): Promise<UnbilledOrderRecord[]> {
    return findUnbilledOrderCandidates(this.database, customerIds);
  }

  findInvoicedOrderNumbers(numerosErp: string[]): Promise<string[]> {
    return findInvoicedOrderNumbers(this.database, numerosErp);
  }

  async findSalespersonNames(codes: string[]): Promise<Map<string, string>> {
    const users = await this.database.usuario.findMany({
      where: { codigoVendedor: { in: codes }, ativo: true },
      select: { codigoVendedor: true, nome: true },
    });
    return new Map(
      users.flatMap(({ codigoVendedor, nome }) =>
        codigoVendedor === null ? [] : [[codigoVendedor, nome] as const],
      ),
    );
  }

  async findLastReceivableIssueDate(customerId: string): Promise<Date | null> {
    const { _max } = await this.database.titulo.aggregate({
      where: { clienteId: customerId },
      _max: { emissao: true },
    });
    return _max.emissao;
  }

  async findLatestRisk(customerId: string): Promise<CustomerRiskRecord | null> {
    return this.database.riscoChurn.findFirst({
      where: { clienteId: customerId },
      orderBy: { calculadoEm: "desc" },
      select: { faixa: true, motivoPrincipal: true, calculadoEm: true },
    });
  }

  async findLastCompleteSyncs(): Promise<LastCompleteSyncs> {
    const [clientesEm, titulosEm] = await Promise.all([
      this.lastCompleteSync("SINCRONIZACAO_CLIENTES"),
      this.lastCompleteSync("SINCRONIZACAO_TITULOS"),
    ]);
    return { clientesEm, titulosEm };
  }

  private async lastCompleteSync(tipo: TipoRegistro): Promise<Date | null> {
    const run = await this.database.registroSincronizacao.findFirst({
      where: {
        tipo,
        resultado: { in: ["SUCESSO", "PARCIAL"] },
        terminouEm: { not: null },
      },
      orderBy: { terminouEm: "desc" },
      select: { terminouEm: true },
    });
    return run?.terminouEm ?? null;
  }
}
