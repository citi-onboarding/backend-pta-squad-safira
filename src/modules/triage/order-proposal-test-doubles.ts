import { randomUUID } from "node:crypto";

import express from "express";
import request from "supertest";
import { vi } from "vitest";

import type { Database } from "../../shared/database/create-database.js";
import type { Prisma } from "../../shared/database/generated/client.js";
import { problemHandler } from "../../shared/http/problem.js";
import type { SessionUser } from "../../shared/http/require-role.js";
import type { CustomerRecord } from "./customer-identification.js";
import type { TriageModelClient } from "./triage-agent.js";
import { generatedPdf, modelOutput } from "./triage-test-doubles.js";
import type { FakeModelReply } from "./triage-test-doubles.js";
import { PrismaTriageRepository } from "./triage.repository.js";
import { createTriageRouter } from "./triage.router.js";
import type {
  Classificacao,
  PropostaPedido,
  TriageExecution,
} from "./triage.schemas.js";
import { createTriageService } from "./triage.service.js";
import type { NewTriage } from "./triage.service.js";

const salesperson: SessionUser = {
  id: "90000000-0000-4000-8000-000000000001",
  nome: "Synthetic Salesperson",
  papel: "VENDEDOR",
  ativo: true,
  codigoVendedor: "V9001",
  codigosVendedor: ["V9001"],
};

export function syntheticCustomer(
  codigoErp = "C9901",
  overrides: Partial<CustomerRecord & { limiteCreditoCentavos: number }> = {},
) {
  return {
    id: randomUUID(),
    codigoErp,
    razaoSocial: `Cliente de Teste ${codigoErp}`,
    cnpj: `${codigoErp.slice(1)}0000000000`,
    cidade: "Recife",
    uf: "PE",
    codigoVendedor: "V9001",
    status: "ATIVO",
    limiteCreditoCentavos: 100_000,
    ...overrides,
  } satisfies CustomerRecord & { limiteCreditoCentavos: number };
}

export function syntheticProduct(
  codigoErp = "P99001",
  overrides: Partial<Omit<ReturnType<typeof defaultProduct>, "id">> = {},
) {
  return { ...defaultProduct(codigoErp), ...overrides };
}

function defaultProduct(codigoErp: string) {
  return {
    id: randomUUID(),
    codigoErp,
    descricao: `Produto de Teste ${codigoErp}`,
    unidade: "UN",
    ativo: true,
    precoTabelaCentavos: 1_000,
  };
}

type Product = ReturnType<typeof defaultProduct>;
type ProposedItem = PropostaPedido["itens"][number];

export function proposedLine(
  product: Product | null,
  overrides: Partial<ProposedItem> = {},
): ProposedItem {
  return {
    produto: product?.codigoErp ?? null,
    descricao_no_documento: product?.descricao ?? "Material sem código",
    quantidade: 2,
    unidade_no_documento: "UN",
    trecho_no_documento: `2 UN ${product?.descricao ?? "Material sem código"}`,
    preco_unitario_no_documento_centavos: null,
    ...overrides,
  };
}

export function classification(tipo: Classificacao["tipo"]): FakeModelReply {
  return modelOutput({
    legivel: true,
    tipo,
    motivo: "O documento tem os campos do tipo informado.",
    observacoes: [],
  });
}

export function orderProposal(
  itens: ProposedItem[],
  overrides: Partial<PropostaPedido> = {},
): PropostaPedido {
  return {
    numero_documento: "TESTE-001",
    cliente: null,
    nome_cliente_no_documento: null,
    cnpj_no_documento: null,
    itens,
    alertas: [],
    ...overrides,
  };
}

export function toolUse(
  ...calls: { id: string; name: string; input: unknown }[]
): FakeModelReply {
  return {
    stop_reason: "tool_use",
    content: calls.map((call) => ({ type: "tool_use", ...call })),
  };
}

type DocumentRow = Omit<NewTriage, "execucao"> & {
  execucoes: (TriageExecution & { id: string })[];
};
interface Receivable {
  numero: string;
  parcela: number;
  valorCentavos: number;
  vencimento: Date;
  status: "EM_ABERTO" | "VENCIDO" | "PAGO";
  origem: "ERP" | "PLANILHA";
}

function matchesText(
  text: string,
  filter?: string | Prisma.StringFilter<"Produto">,
): boolean {
  if (typeof filter === "string") return filter === text;
  if (!filter) return true;
  const contains = filter.contains;
  return (
    (filter.equals === undefined || filter.equals === text) &&
    (filter.in === undefined ||
      (Array.isArray(filter.in) && filter.in.includes(text))) &&
    (typeof contains !== "string" ||
      text.toLowerCase().includes(contains.toLowerCase()))
  );
}

function matchesProduct(
  product: Product,
  where: Prisma.ProdutoWhereInput = {},
): boolean {
  return (
    matchesText(product.codigoErp, where.codigoErp) &&
    matchesText(product.descricao, where.descricao) &&
    (where.OR === undefined ||
      where.OR.some((clause) => matchesProduct(product, clause)))
  );
}

export function setupOrderProposal(role: "VENDEDOR" | "GERENTE" = "VENDEDOR") {
  const viewer: SessionUser =
    role === "GERENTE"
      ? {
          ...salesperson,
          id: "90000000-0000-4000-8000-000000000002",
          nome: "Synthetic Manager",
          papel: "GERENTE",
          codigoVendedor: null,
        }
      : salesperson;
  const customers = new Map<string, ReturnType<typeof syntheticCustomer>>();
  const products = new Map<string, Product>();
  const documents = new Map<string, DocumentRow>();
  const receivables = new Map<string, Receivable[]>();
  const contracts = new Map<string, { fim: Date }[]>();
  const reservations = new Map<
    string,
    { id: string; status: "APROVADO"; numeroErp: null; totalCentavos: number }[]
  >();

  function readDocument(id: string) {
    const row = documents.get(id);
    return row
      ? {
          ...structuredClone(row),
          cliente: row.clienteId
            ? (customers.get(row.clienteId) ?? null)
            : null,
        }
      : null;
  }

  const database = {
    cliente: {
      findUnique: vi.fn(({ where, select }: Prisma.ClienteFindUniqueArgs) => {
        const customer = [...customers.values()].find(
          (customer) =>
            (where.id === undefined || customer.id === where.id) &&
            (where.cnpj === undefined || customer.cnpj === where.cnpj) &&
            (where.codigoErp === undefined ||
              customer.codigoErp === where.codigoErp),
        );
        if (!customer) return null;
        if (!select) return customer;
        return Object.fromEntries(
          Object.entries(customer).filter(
            ([field]) => select[field as keyof typeof select] === true,
          ),
        );
      }),
      findMany: vi.fn(() => [...customers.values()]),
    },
    produto: {
      findUnique: vi.fn(
        ({ where }: Prisma.ProdutoFindUniqueArgs) =>
          [...products.values()].find(
            (product) =>
              (where.id === undefined || product.id === where.id) &&
              (where.codigoErp === undefined ||
                product.codigoErp === where.codigoErp),
          ) ?? null,
      ),
      findMany: vi.fn(({ where, take }: Prisma.ProdutoFindManyArgs) =>
        [...products.values()]
          .filter((product) => matchesProduct(product, where))
          .slice(0, take),
      ),
    },
    titulo: {
      findMany: vi.fn(
        ({ where }: { where: { clienteId: string | { in: string[] } } }) => {
          const ids =
            typeof where.clienteId === "string"
              ? [where.clienteId]
              : where.clienteId.in;
          return ids.flatMap((clienteId) =>
            (receivables.get(clienteId) ?? []).map((title) => ({
              ...title,
              clienteId,
            })),
          );
        },
      ),
    },
    pedido: {
      findMany: vi.fn(({ where }: { where: { clienteId: { in: string[] } } }) =>
        where.clienteId.in.flatMap((clienteId) =>
          (reservations.get(clienteId) ?? []).map((order) => ({
            ...order,
            clienteId,
          })),
        ),
      ),
    },
    contrato: {
      findMany: vi.fn(
        ({ where }: { where: { clienteId: string } }) =>
          contracts.get(where.clienteId) ?? [],
      ),
      // IA-04: no synthetic contract number is registered.
      findUnique: vi.fn().mockResolvedValue(null),
    },
    documento: {
      create: vi.fn(
        ({
          data: { execucoes, ...row },
        }: {
          data: Omit<DocumentRow, "execucoes"> & {
            execucoes: { create: TriageExecution };
          };
        }) => {
          documents.set(row.id, {
            ...row,
            execucoes: [
              { id: randomUUID(), ...structuredClone(execucoes.create) },
            ],
          });
          return readDocument(row.id);
        },
      ),
      findUnique: vi.fn(({ where }: { where: { id: string } }) =>
        readDocument(where.id),
      ),
      updateMany: vi.fn(
        ({
          where,
          data,
        }: {
          where: { id: string; situacao: { in: DocumentRow["situacao"][] } };
          data: { clienteId: string };
        }) => {
          const row = documents.get(where.id);
          if (!row || !where.situacao.in.includes(row.situacao))
            return { count: 0 };
          row.clienteId = data.clienteId;
          return { count: 1 };
        },
      ),
    },
    execucaoAgente: {
      update: vi.fn(
        ({
          where,
          data,
        }: {
          where: { id: string };
          data: Pick<TriageExecution, "passos">;
        }) => {
          const execution = [...documents.values()]
            .flatMap(({ execucoes }) => execucoes)
            .find(({ id }) => id === where.id);
          if (!execution)
            throw new Error("Synthetic execution to update was not found.");
          execution.passos = structuredClone(data.passos);
        },
      ),
    },
  };
  const repository = new PrismaTriageRepository({
    ...database,
    $transaction: (run: (transaction: typeof database) => unknown) =>
      run(database),
  } as unknown as Database);

  const create = vi.fn<TriageModelClient["messages"]["create"]>();
  const triageService = createTriageService({
    repository,
    orderData: repository,
    storage: {
      store: vi.fn().mockResolvedValue("READABLE"),
      read: vi.fn(),
      remove: vi.fn(),
    },
    client: { messages: { create } },
    model: "synthetic-model",
    fallbackModel: "synthetic-fallback-model",
    logger: { warn: vi.fn() },
    now: () => new Date("2026-12-09T12:00:00Z"),
  });

  const app = express();
  app.use(express.json());
  app.use(
    "/triagem",
    createTriageRouter({
      triageService,
      authenticate(req, _res, next) {
        req.user = viewer;
        next();
      },
    }),
  );
  app.use(problemHandler);

  const upload = {
    filename: "synthetic-order.pdf",
    bytes: generatedPdf(1),
  };

  return {
    customers,
    products,
    documents,
    receivables,
    contracts,
    reservations,
    create,
    submit: (clienteId?: string) =>
      triageService.submit({ ...upload, clienteId }, viewer),
    get: (id: string) => triageService.get(id, viewer),
    selectCustomer: (id: string, clienteId: string) =>
      triageService.selectCustomer(id, clienteId, viewer),
    select: (id: string, clienteId: string) =>
      request(app).put(`/triagem/${id}/cliente`).send({ clienteId }),
    submitOrder(proposal: PropostaPedido, clienteId?: string) {
      create
        .mockResolvedValueOnce(classification("pedido"))
        .mockResolvedValueOnce(modelOutput(proposal));
      return triageService.submit({ ...upload, clienteId }, viewer);
    },
  };
}
