import { businessDate } from "../../shared/credit/business-date.js";
import {
  expiredContractDate,
  type ContractTermReader,
} from "../../shared/contracts/expired-contract.js";
import type { z } from "zod";

import { canAccessClient } from "../../shared/http/require-role.js";
import type { PortfolioUser } from "../../shared/http/require-role.js";

import type { triageResultSchema } from "./triage.schemas.js";

type TriageResult = z.infer<typeof triageResultSchema>;
type Customer = NonNullable<TriageResult["cliente"]>;
type CustomerCandidate = TriageResult["candidatos"][number];
type CustomerAlerts = TriageResult["alertas"];

export type CustomerRecord = Omit<Customer, "naCarteira">;

export interface CustomerDirectory extends ContractTermReader {
  findByCnpj(cnpj: string): Promise<CustomerRecord | null>;
  listForNameSearch(): Promise<readonly CustomerRecord[]>;
}

interface CustomerEvidence {
  cnpjNoDocumento: string | null;
  nomeNoDocumento: string | null;
  clienteIndicado: CustomerRecord | null;
}

type CustomerIdentity = Pick<
  TriageResult,
  "identificacao" | "candidatos" | "alertas" | "cnpjNoDocumento"
> & {
  cliente: CustomerRecord | null;
};

export function completeCnpj(value: string | null): string | undefined {
  if (value === null) return undefined;
  // The model may copy a label such as "CNPJ:" along with the number.
  const digits = value.replace(/\D/g, "");
  return digits.length === 14 ? digits : undefined;
}

function nameWords(name: string | null): string[] {
  return (
    name
      ?.normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function containsEveryWord(registered: string[], document: string[]): boolean {
  return document.every((word) => registered.includes(word));
}

export async function findCustomersByName(
  name: string | null,
  directory: Pick<CustomerDirectory, "listForNameSearch">,
): Promise<CustomerRecord[]> {
  const documentWords = nameWords(name);
  if (documentWords.length === 0) return [];

  const normalizedName = documentWords.join(" ");
  return (await directory.listForNameSearch())
    .map((customer) => ({ customer, words: nameWords(customer.razaoSocial) }))
    .filter(({ words }) => containsEveryWord(words, documentWords))
    .map(({ customer, words }) => ({
      customer,
      nameRank: words.join(" ") === normalizedName ? 0 : 1,
    }))
    .sort(
      (left, right) =>
        left.nameRank - right.nameRank ||
        left.customer.codigoErp.localeCompare(right.customer.codigoErp, "en"),
    )
    .slice(0, 5)
    .map(({ customer }) => customer);
}

function asCandidate({
  id,
  codigoErp,
  razaoSocial,
  cnpj,
  cidade,
  uf,
  codigoVendedor,
}: CustomerRecord): CustomerCandidate {
  return { id, codigoErp, razaoSocial, cnpj, cidade, uf, codigoVendedor };
}

export function customerForViewer(
  customer: CustomerRecord,
  viewer: PortfolioUser,
): Customer {
  const canViewTriage =
    viewer.papel === "GERENTE" || viewer.papel === "VENDEDOR";
  return {
    ...asCandidate(customer),
    status: customer.status,
    naCarteira:
      canViewTriage && canAccessClient(viewer, customer.codigoVendedor),
  };
}

// `today` is the business date in Recife of the caller's clock, so triage
// agrees with the customer profile and the order on the same day.
// The person reviewing the triage reads the alerts, so they are in
// Portuguese, with dates as DD/MM/AAAA.
export function brazilianDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day ?? ""}/${month ?? ""}/${year ?? ""}`;
}

export async function customerAlerts(
  customer: CustomerRecord,
  reader: ContractTermReader,
  today: string,
): Promise<CustomerAlerts> {
  const alerts = customerStatusAlerts(customer);
  const expiry = expiredContractDate(
    await reader.findContractTerms(customer.id),
    today,
  );
  if (expiry !== null)
    alerts.push({
      categoria: "CONTRATO_VENCIDO",
      detalhe: `O contrato do cliente venceu em ${brazilianDate(expiry)}. O pedido não pode ser enviado até a renovação do contrato.`,
    });
  return alerts;
}

function customerStatusAlerts(customer: CustomerRecord): CustomerAlerts {
  switch (customer.status) {
    case "BLOQUEADO":
      return [
        {
          categoria: "CLIENTE_BLOQUEADO",
          detalhe: "O cliente está bloqueado no ERP.",
        },
      ];
    case "INATIVO":
      return [
        {
          categoria: "CLIENTE_INATIVO",
          detalhe: "O cliente está inativo no ERP.",
        },
      ];
    case "ATIVO":
      return [];
  }
}

function isCompatibleIndication(
  customer: CustomerRecord,
  { nomeNoDocumento }: CustomerEvidence,
  documentCnpj: string | undefined,
): boolean {
  // Only a complete CNPJ can contradict the indication; partial OCR text or
  // a format completeCnpj cannot read falls back to the name comparison.
  if (documentCnpj !== undefined) {
    return documentCnpj === completeCnpj(customer.cnpj);
  }

  return containsEveryWord(
    nameWords(customer.razaoSocial),
    nameWords(nomeNoDocumento),
  );
}

export async function identifyCustomer(
  evidence: CustomerEvidence,
  directory: CustomerDirectory,
  today: string = businessDate(new Date()),
): Promise<CustomerIdentity> {
  const { cnpjNoDocumento, nomeNoDocumento, clienteIndicado } = evidence;
  const documentCnpj = completeCnpj(cnpjNoDocumento);
  const match = documentCnpj ? await directory.findByCnpj(documentCnpj) : null;

  if (match) {
    const alertas = await customerAlerts(match, directory, today);
    if (clienteIndicado && clienteIndicado.id !== match.id) {
      alertas.push({
        categoria: "NOME_DIFERENTE_DO_CADASTRO",
        detalhe: "O CNPJ do documento é de um cliente diferente do indicado.",
      });
    }
    return {
      identificacao: "CNPJ",
      cliente: match,
      candidatos: [],
      alertas,
      cnpjNoDocumento,
    };
  }

  if (
    clienteIndicado &&
    isCompatibleIndication(clienteIndicado, evidence, documentCnpj)
  ) {
    return {
      identificacao: "INDICADO",
      cliente: clienteIndicado,
      candidatos: [],
      alertas: await customerAlerts(clienteIndicado, directory, today),
      cnpjNoDocumento,
    };
  }

  const candidates = await findCustomersByName(nomeNoDocumento, directory);
  return {
    identificacao: candidates.length > 0 ? "NOME" : "NAO_IDENTIFICADO",
    cliente: null,
    candidatos: candidates.map(asCandidate),
    alertas: [],
    cnpjNoDocumento,
  };
}
