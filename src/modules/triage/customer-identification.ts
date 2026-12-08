import type { z } from "zod";

import { cnpjSearchDigits } from "../../shared/database/cnpj-search-digits.js";
import { canAccessClient } from "../../shared/http/require-role.js";
import type { PortfolioUser } from "../../shared/http/require-role.js";

import type { triageResultSchema } from "./triage.schemas.js";

type TriageResult = z.infer<typeof triageResultSchema>;
type Customer = NonNullable<TriageResult["cliente"]>;
type CustomerCandidate = TriageResult["candidatos"][number];
type CustomerAlerts = TriageResult["alertas"];

export type CustomerRecord = Omit<Customer, "naCarteira">;

export interface CustomerDirectory {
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
  const digits = cnpjSearchDigits(value);
  return digits?.length === 14 ? digits : undefined;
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

export function customerStatusAlerts(customer: CustomerRecord): CustomerAlerts {
  switch (customer.status) {
    case "BLOQUEADO":
      return [
        { categoria: "CLIENTE_BLOQUEADO", detalhe: "The customer is blocked." },
      ];
    case "INATIVO":
      return [
        { categoria: "CLIENTE_INATIVO", detalhe: "The customer is inactive." },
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
): Promise<CustomerIdentity> {
  const { cnpjNoDocumento, nomeNoDocumento, clienteIndicado } = evidence;
  const documentCnpj = completeCnpj(cnpjNoDocumento);
  const match = documentCnpj ? await directory.findByCnpj(documentCnpj) : null;

  if (match) {
    const alertas = customerStatusAlerts(match);
    if (clienteIndicado && clienteIndicado.id !== match.id) {
      alertas.push({
        categoria: "NOME_DIFERENTE_DO_CADASTRO",
        detalhe:
          "The document CNPJ belongs to a different customer than the one indicated.",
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
      alertas: customerStatusAlerts(clienteIndicado),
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
