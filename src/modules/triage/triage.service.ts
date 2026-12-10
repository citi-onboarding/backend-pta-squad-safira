import { randomUUID } from "node:crypto";

import {
  calcularLimiteDisponivel,
  listOverdueReceivables,
  listSentErpOrderNumbers,
  somarPedidosNaoFaturados,
} from "../../shared/credit/available-credit.js";
import type {
  CreditPosition,
  CreditReceivable,
  UnbilledOrderCandidate,
} from "../../shared/credit/available-credit.js";
import { HttpProblem } from "../../shared/http/problem.js";
import { businessDate } from "../../shared/credit/business-date.js";
import { canAccessClient } from "../../shared/http/require-role.js";
import type {
  PortfolioUser,
  SessionUser,
} from "../../shared/http/require-role.js";
import {
  completeCnpj,
  customerForViewer,
  customerAlerts,
  findCustomersByName,
  identifyCustomer,
} from "./customer-identification.js";
import type {
  CustomerDirectory,
  CustomerRecord,
} from "./customer-identification.js";
import type { createDocumentStorage } from "./document-storage.js";
import { calculateOrderReview } from "./order-review.js";
import type { ReviewCredit, ReviewProduct } from "./order-review.js";
import type { CustomerReference } from "./triage-request.js";
import {
  runDocumentTriageAgent,
  summarizeModelCalls,
  systemClock,
} from "./triage-agent.js";
import type {
  AgentClock,
  AgentResult,
  FileFailure,
  TriageModelClient,
} from "./triage-agent.js";
import { orderToolArguments, triageExecutionSchema } from "./triage.schemas.js";
import type {
  PropostaPedido,
  TriageExecution,
  TriageResult,
} from "./triage.schemas.js";

interface OrderLookups {
  repository: OrderReviewReader;
  today: string;
  uploader: PortfolioUser;
}

interface ToolLookup {
  content: unknown;
  totalResults: number;
  isError?: true;
}

function toolError(message: string): ToolLookup {
  return { content: { error: message }, totalResults: 0, isError: true };
}

async function loadReviewCredit(
  repository: OrderReviewReader,
  customer: ReviewCustomer,
  today: string,
): Promise<ReviewCredit> {
  const [titulos, pedidos] = await Promise.all([
    repository.findUnpaidReceivables(customer.id),
    repository.findUnbilledOrderCandidates(customer.id),
  ]);
  const pedidosFaturados = await repository.findInvoicedOrderNumbers(
    listSentErpOrderNumbers(pedidos),
  );
  const { limiteDisponivelCentavos } = calcularLimiteDisponivel({
    limiteCreditoCentavos: customer.limiteCreditoCentavos,
    titulos,
    pedidosNaoFaturadosCentavos: somarPedidosNaoFaturados({
      pedidos,
      pedidosFaturados,
    }),
    hoje: today,
  });
  return {
    limiteDisponivelCentavos,
    overdue: listOverdueReceivables(titulos, today),
  };
}

type OrderToolName = keyof typeof orderToolArguments;

async function lookupOrderTool(
  { repository, today, uploader }: OrderLookups,
  name: OrderToolName,
  rawInput: unknown,
): Promise<ToolLookup> {
  if (name === "buscar_produto") {
    const input = orderToolArguments[name].safeParse(rawInput);
    if (!input.success)
      return toolError("Provide a nonempty product code or description.");
    const products = await repository.searchReviewProducts(input.data.termo);
    const content = products.map(
      ({ codigoErp, descricao, unidade, ativo, precoTabelaCentavos }) => ({
        codigo: codigoErp,
        descricao,
        unidade,
        ativo,
        precoTabelaCentavos,
      }),
    );
    return { content, totalResults: content.length };
  }

  const input = orderToolArguments[name].safeParse(rawInput);
  if (!input.success)
    return toolError(
      "Provide a customer code in the form C followed by four digits.",
    );

  const where = { codigoErp: input.data.cliente };
  if (name === "situacao_do_cliente") {
    const customer = await repository.findReviewCustomer(where);
    if (!customer) return toolError("The customer code was not found.");
    return { content: { status: customer.status }, totalResults: 1 };
  }

  const customer = await repository.findReviewCustomer(where, uploader);
  if (!customer || !canAccessClient(uploader, customer.codigoVendedor)) {
    return toolError("The customer code was not found in your portfolio.");
  }

  if (name === "consultar_credito") {
    const { limiteDisponivelCentavos } = await loadReviewCredit(
      repository,
      customer,
      today,
    );
    return { content: { limiteDisponivelCentavos }, totalResults: 1 };
  }

  const titles = await repository.findUnpaidReceivables(customer.id);
  const overdue = listOverdueReceivables(titles, today);
  return { content: overdue, totalResults: overdue.length };
}

const orderLookupNames = {
  buscar_produto: "A busca de produtos",
  situacao_do_cliente: "A consulta da situação do cliente",
  consultar_credito: "A consulta de crédito",
  consultar_titulos_vencidos: "A consulta de títulos vencidos",
} as const;

function orderLookupDetail(
  name: OrderToolName,
  { isError, totalResults }: ToolLookup,
): string {
  const lookupName = orderLookupNames[name];
  if (isError) return `${lookupName} não pôde ser concluída.`;

  const [singular, plural] =
    name === "buscar_produto"
      ? ["produto", "produtos"]
      : name === "consultar_titulos_vencidos"
        ? ["título vencido", "títulos vencidos"]
        : ["resultado", "resultados"];
  return `${lookupName} encontrou ${String(totalResults)} ${totalResults === 1 ? singular : plural}.`;
}

type ReviewState = TriageResult["situacao"];
type Viewer = Pick<SessionUser, "id" | "papel" | "codigoVendedor">;

export interface NewTriage {
  id: string;
  arquivo: string;
  enviadoPorId: string;
  enviadoEm: Date;
  tipo: NonNullable<TriageResult["tipo"]>;
  situacao: ReviewState;
  clienteId: string | null;
  execucao: TriageExecution;
}

export interface StoredTriage extends Omit<NewTriage, "clienteId"> {
  cliente: CustomerRecord | null;
}

export interface ReviewUpdate {
  clienteId?: string;
  situacao?: "DESCARTADO";
  passo?: TriageResult["passos"][number];
}

type ReviewCustomer = Pick<CustomerRecord, "id" | "status" | "codigoVendedor"> &
  Pick<CreditPosition, "limiteCreditoCentavos">;

interface OrderReviewReader {
  findReviewProducts(codes: string[]): Promise<ReviewProduct[]>;
  searchReviewProducts(term: string): Promise<ReviewProduct[]>;
  findReviewCustomer(
    where: { id: string } | { codigoErp: string },
    viewer?: PortfolioUser,
  ): Promise<ReviewCustomer | null>;
  findUnpaidReceivables(customerId: string): Promise<CreditReceivable[]>;
  findUnbilledOrderCandidates(
    customerId: string,
  ): Promise<UnbilledOrderCandidate[]>;
  findInvoicedOrderNumbers(orderNumbers: string[]): Promise<string[]>;
}

export interface TriageRepository extends CustomerDirectory, OrderReviewReader {
  findCustomerById(id: string): Promise<CustomerRecord | null>;
  record(triage: NewTriage): Promise<StoredTriage>;
  documentExists(id: string): Promise<boolean>;
  findById(id: string): Promise<StoredTriage | null>;
  updateReview(
    id: string,
    allowedStates: readonly ReviewState[],
    update: ReviewUpdate,
  ): Promise<StoredTriage | null>;
}

export class TriageWriteRejected extends Error {
  constructor() {
    super("The database rejected the triage write.");
    this.name = "TriageWriteRejected";
  }
}

interface TriageServiceOptions {
  repository: TriageRepository;
  storage: ReturnType<typeof createDocumentStorage>;
  client: TriageModelClient | null;
  model: string;
  fallbackModel: string;
  logger: { warn(fields: { documentoId: string }, message: string): void };
  now?: () => Date;
  agentClock?: AgentClock;
}

type Upload =
  | { filename: string; bytes: Buffer; clienteId?: string | undefined }
  | { filename: string; bytes: null; clienteId?: string | undefined };

function triageProblem(
  status: number,
  title: string,
  detail: string,
  codigo: string,
) {
  return new HttpProblem(status, title, detail, "about:blank", { codigo });
}

function internalTriageError(): HttpProblem {
  return new HttpProblem(
    500,
    "Internal Server Error",
    "An unexpected error occurred.",
  );
}

async function loadOrderReview(
  repository: OrderReviewReader,
  lines: PropostaPedido["itens"],
  selectedCustomerId: string | null,
  viewer: Viewer,
  today: string,
) {
  const productCodes = [
    ...new Set(
      lines.flatMap(({ produto }) => (produto === null ? [] : [produto])),
    ),
  ];
  const [products, customer] = await Promise.all([
    repository.findReviewProducts(productCodes),
    selectedCustomerId === null
      ? null
      : repository.findReviewCustomer({ id: selectedCustomerId }, viewer),
  ]);
  const credit =
    customer && canAccessClient(viewer, customer.codigoVendedor)
      ? await loadReviewCredit(repository, customer, today)
      : null;
  return calculateOrderReview(lines, products, credit);
}

async function asReviewResult(
  record: StoredTriage,
  viewer: Viewer,
  repository: TriageRepository,
  today: string,
): Promise<TriageResult> {
  const { cliente, execucao, situacao } = record;
  const { itensPropostos, ...snapshot } = execucao.resultado;
  const common = {
    ...snapshot,
    id: record.id,
    arquivo: record.arquivo,
    enviadoEm: record.enviadoEm.toISOString(),
    cliente: cliente ? customerForViewer(cliente, viewer) : null,
    alertas: [
      ...(cliente ? await customerAlerts(cliente, repository, today) : []),
      ...snapshot.alertas.filter(
        ({ categoria }) =>
          categoria !== "CLIENTE_BLOQUEADO" &&
          categoria !== "CLIENTE_INATIVO" &&
          categoria !== "CONTRATO_VENCIDO",
      ),
    ],
    passos: execucao.passos,
    pedido:
      snapshot.tipo === "PEDIDO" && situacao !== "ERRO" && itensPropostos
        ? await loadOrderReview(
            repository,
            itensPropostos,
            cliente?.id ?? null,
            viewer,
            today,
          )
        : null,
    contrato: null,
  };
  if (situacao === "ERRO") {
    return { ...common, situacao, tipo: null, motivo: null };
  }
  const { tipo, motivo } = snapshot;
  if (situacao === "DESCARTADO") return { ...common, situacao, tipo, motivo };
  // A pending or confirmed triage is always recorded with its classification.
  if (tipo === null || motivo === null) throw internalTriageError();
  return { ...common, situacao, tipo, motivo };
}

function unreadUpload(error: FileFailure): AgentResult {
  return {
    situacao: "ERRO",
    tipo: null,
    motivo: null,
    cnpjNoDocumento: null,
    nomeNoDocumento: null,
    observacoes: [],
    itensPropostos: null,
    passos: [{ acao: "DOCUMENT_READ_FAILED", detalhe: error }],
    ferramentasChamadas: [],
    modelCalls: [],
    erro: error,
  };
}

export function createTriageService({
  repository,
  storage,
  client,
  model,
  fallbackModel,
  logger,
  now = () => new Date(),
  agentClock = systemClock,
}: TriageServiceOptions) {
  function requireModel(): TriageModelClient {
    if (client) return client;
    throw triageProblem(
      503,
      "Service Unavailable",
      "Document triage is unavailable.",
      "IA_INDISPONIVEL",
    );
  }

  async function requiredCustomer(id: string): Promise<CustomerRecord> {
    const customer = await repository.findCustomerById(id);
    if (customer) return customer;
    throw triageProblem(
      422,
      "Unprocessable Content",
      "The referenced customer does not exist.",
      "CLIENTE_NAO_ENCONTRADO",
    );
  }

  async function visibleDocument(
    id: string,
    viewer: Viewer,
  ): Promise<StoredTriage> {
    const document = await repository.findById(id);
    if (
      document &&
      (viewer.papel === "GERENTE" || document.enviadoPorId === viewer.id)
    ) {
      return document;
    }
    throw triageProblem(
      404,
      "Not Found",
      "The document does not exist or is not visible.",
      "TRIAGEM_NAO_ENCONTRADA",
    );
  }

  function guardReview(state: ReviewState, allowed: readonly ReviewState[]) {
    if (allowed.includes(state)) return;
    if (state === "AGUARDANDO_CONFIRMACAO") throw internalTriageError();
    const codes = {
      ERRO: "DOCUMENTO_EM_ERRO",
      CONFIRMADO: "DOCUMENTO_JA_CONFIRMADO",
      DESCARTADO: "DOCUMENTO_JA_DESCARTADO",
    } as const;
    throw triageProblem(
      409,
      "Conflict",
      "The document state does not allow this operation.",
      codes[state],
    );
  }

  async function review(
    id: string,
    viewer: Viewer,
    allowed: readonly ReviewState[],
    update: ReviewUpdate,
  ): Promise<TriageResult> {
    const record = await repository.updateReview(id, allowed, update);
    if (record)
      return asReviewResult(record, viewer, repository, businessDate(now()));

    const current = await visibleDocument(id, viewer);
    guardReview(current.situacao, allowed);
    throw internalTriageError();
  }

  async function cleanupRejectedWrite(documentoId: string, error: unknown) {
    try {
      if (
        error instanceof TriageWriteRejected &&
        !(await repository.documentExists(documentoId))
      ) {
        await storage.remove(documentoId);
        return;
      }
    } catch {
      // Keep the file available when verification or removal fails.
    }
    logger.warn(
      { documentoId },
      "Triage PDF retained after a database write failure.",
    );
  }

  async function inspectUpload(
    id: string,
    bytes: Buffer | null,
  ): Promise<{ status: "READABLE"; bytes: Buffer } | { status: FileFailure }> {
    if (bytes === null) return { status: "FILE_TOO_LARGE" };
    try {
      const status = await storage.store(id, bytes);
      return status === "READABLE" ? { status, bytes } : { status };
    } catch {
      return { status: "STORAGE_UNAVAILABLE" };
    }
  }

  const selectedStates = ["AGUARDANDO_CONFIRMACAO"] as const;
  const discardStates = ["AGUARDANDO_CONFIRMACAO", "ERRO"] as const;

  return {
    requireModel,

    async submit(upload: Upload, viewer: Viewer): Promise<TriageResult> {
      const availableClient = requireModel();
      const started = performance.now();
      const indicado = upload.clienteId
        ? await requiredCustomer(upload.clienteId)
        : null;
      const id = randomUUID();
      const enviadoEm = new Date();
      const file = await inspectUpload(id, upload.bytes);
      const keptFile =
        file.status === "READABLE" || file.status === "TOO_MANY_PAGES";
      const agent =
        file.status === "READABLE"
          ? await runDocumentTriageAgent(
              {
                client: availableClient,
                orderLookups: {
                  repository,
                  today: businessDate(now()),
                  uploader: viewer,
                },
                customers: {
                  async findByCnpj(cnpj) {
                    const digits = completeCnpj(cnpj);
                    const customer = digits
                      ? await repository.findByCnpj(digits)
                      : null;
                    return customer ? [referenceFor(customer)] : [];
                  },
                  async findByName(name) {
                    return (await findCustomersByName(name, repository)).map(
                      referenceFor,
                    );
                  },
                },
                clock: agentClock,
              },
              { pdf: file.bytes, model, fallbackModel },
            )
          : unreadUpload(file.status);

      if (
        agent.erro === "PROVIDER_UNAVAILABLE" ||
        agent.erro === "PROVIDER_REJECTED_DOCUMENT" ||
        agent.erro === "MODEL_TIMEOUT" ||
        agent.erro === "TIME_BUDGET_EXCEEDED"
      ) {
        // A revoked key or a malformed request shows only as ERRO otherwise.
        logger.warn(
          { documentoId: id },
          `Triage model request failed: ${agent.erro}.`,
        );
      }

      const identity =
        agent.situacao === "AGUARDANDO_CONFIRMACAO"
          ? await identifyCustomer(
              { ...agent, clienteIndicado: indicado },
              repository,
              businessDate(now()),
            )
          : {
              identificacao: "NAO_IDENTIFICADO" as const,
              cliente: null,
              candidatos: [],
              alertas: [],
              cnpjNoDocumento: agent.cnpjNoDocumento,
            };
      const usage = summarizeModelCalls(agent.modelCalls, businessDate(now()));
      if (usage.unpriced) {
        logger.warn(
          { documentoId: id },
          "No checked price for the triage model; cost recorded as null.",
        );
      }
      const execucao: TriageExecution = {
        passos: agent.passos,
        ferramentasChamadas: agent.ferramentasChamadas,
        resultado: {
          tipo: agent.tipo,
          motivo: agent.motivo,
          identificacao: identity.identificacao,
          cnpjNoDocumento: identity.cnpjNoDocumento,
          nomeNoDocumento: agent.nomeNoDocumento,
          candidatos: identity.candidatos,
          observacoes: agent.observacoes,
          alertas: identity.alertas,
          ...(agent.itensPropostos === null
            ? {}
            : { itensPropostos: agent.itensPropostos }),
        },
        erro: agent.erro,
        duracaoMs: Math.round(performance.now() - started),
        ...usage.record,
      };
      // Fail before writing, so a bad record is never mistaken for a failed write.
      if (!triageExecutionSchema.safeParse(execucao).success) {
        if (keptFile) await storage.remove(id).catch(() => undefined);
        throw internalTriageError();
      }

      let record: StoredTriage;
      try {
        record = await repository.record({
          id,
          arquivo: upload.filename,
          enviadoPorId: viewer.id,
          enviadoEm,
          tipo: agent.tipo ?? "OUTRO",
          situacao: agent.situacao,
          clienteId: identity.cliente?.id ?? null,
          execucao,
        });
      } catch (error) {
        if (keptFile) await cleanupRejectedWrite(id, error);
        throw internalTriageError();
      }
      return asReviewResult(record, viewer, repository, businessDate(now()));
    },

    async get(id: string, viewer: Viewer): Promise<TriageResult> {
      return asReviewResult(
        await visibleDocument(id, viewer),
        viewer,
        repository,
        businessDate(now()),
      );
    },

    async getFile(id: string, viewer: Viewer): Promise<Buffer> {
      await visibleDocument(id, viewer);
      const file = await storage.read(id);
      if (file) return file;
      throw triageProblem(
        404,
        "Not Found",
        "No PDF was stored for this triage.",
        "ARQUIVO_NAO_GUARDADO",
      );
    },

    async selectCustomer(
      id: string,
      clienteId: string,
      viewer: Viewer,
    ): Promise<TriageResult> {
      const current = await visibleDocument(id, viewer);
      guardReview(current.situacao, selectedStates);
      const customer = await requiredCustomer(clienteId);
      return review(id, viewer, selectedStates, {
        clienteId: customer.id,
        passo: {
          acao: "SELECT_CUSTOMER",
          detalhe: "Uma pessoa escolheu o cliente.",
        },
      });
    },

    async discard(id: string, viewer: Viewer): Promise<TriageResult> {
      const current = await visibleDocument(id, viewer);
      guardReview(current.situacao, discardStates);
      return review(id, viewer, discardStates, { situacao: "DESCARTADO" });
    },
  };
}

function referenceFor({
  codigoErp,
  razaoSocial,
  cnpj,
  cidade,
  uf,
}: CustomerRecord): CustomerReference {
  return { codigo: codigoErp, razao_social: razaoSocial, cnpj, cidade, uf };
}
