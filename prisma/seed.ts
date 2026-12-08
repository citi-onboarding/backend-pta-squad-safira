import { calcularDataLimiteAviso } from "../src/shared/contracts/notice-deadline.js";
import {
  businessDate,
  toDateOnly,
  toUtcDate,
} from "../src/shared/credit/business-date.js";
import { createDatabase } from "../src/shared/database/create-database.js";
import { hashPassword } from "../src/shared/security/password.js";

// Development-only password shared by every seeded user. It comes only from
// SEED_PASSWORD in .env; never use these users in production.
const seedPassword = process.env.SEED_PASSWORD;
if (!seedPassword) {
  throw new Error("Set SEED_PASSWORD in .env before running the seed.");
}

const users = [
  {
    nome: "Fernanda Cavalcanti",
    email: "fernanda@distrilux.test",
    papel: "GERENTE",
  },
  {
    nome: "Sérgio Barros",
    email: "sergio@distrilux.test",
    papel: "FINANCEIRO",
  },
  {
    nome: "Lucas Moura",
    email: "lucas@distrilux.test",
    papel: "ADMINISTRADOR",
  },
  {
    nome: "Patrícia",
    email: "patricia@distrilux.test",
    papel: "VENDEDOR",
    codigoVendedor: "Patrícia Lins",
  },
  {
    nome: "Juliana Freitas",
    email: "juliana@distrilux.test",
    papel: "VENDEDOR",
    codigoVendedor: "Juliana Freitas",
  },
] as const;

const clientes = [
  {
    codigoErp: "C9001",
    razaoSocial: "Construtora Exemplo Ltda",
    cnpj: "11222333000181",
    cidade: "Recife",
    uf: "PE",
    segmento: "Construtora",
    codigoVendedor: "Patrícia Lins",
    limiteCreditoCentavos: 2_000_000,
    status: "ATIVO",
  },
  {
    codigoErp: "C9002",
    razaoSocial: "Revenda Exemplo ME",
    cnpj: "44555666000172",
    cidade: "Caruaru",
    uf: "PE",
    segmento: "Revenda",
    codigoVendedor: "Patrícia Lins",
    limiteCreditoCentavos: 850_000,
    status: "BLOQUEADO",
  },
  {
    codigoErp: "C9003",
    razaoSocial: "Instaladora Modelo Ltda",
    cnpj: "77888999000181",
    cidade: "Olinda",
    uf: "PE",
    segmento: "Instaladora",
    codigoVendedor: "Juliana Freitas",
    limiteCreditoCentavos: 1_500_000,
    status: "ATIVO",
  },
  {
    codigoErp: "C9004",
    razaoSocial: "Loja de Materiais Modelo ME",
    cnpj: "22333444000181",
    cidade: "Jaboatão dos Guararapes",
    uf: "PE",
    segmento: "Revenda",
    codigoVendedor: "Juliana Freitas",
    limiteCreditoCentavos: 600_000,
    status: "ATIVO",
  },
] as const;

// Fixed, so a second run writes the same rows.
const atualizadoNoErpEm = new Date("2026-11-01T09:00:00-03:00");

const produtos = [
  {
    codigoErp: "P9001",
    descricao: "Cabo flexível 2,5 mm² 100 m",
    categoria: "Cabos",
    unidade: "rolo",
    precoTabelaCentavos: 28_990,
    ativo: true,
  },
  {
    codigoErp: "P9002",
    descricao: "Disjuntor bipolar 32 A",
    categoria: "Disjuntores",
    unidade: "unidade",
    precoTabelaCentavos: 4_750,
    ativo: true,
  },
] as const;

const contracts = [
  { numero: "CT-SEED-01", clientCode: "C9002", endOffset: 90 },
  { numero: "CT-SEED-02", clientCode: "C9002", endOffset: 40 },
  { numero: "CT-SEED-03", clientCode: "C9002", endOffset: 25 },
  { numero: "CT-SEED-04", clientCode: "C9001", endOffset: -10 },
];
const avisoPrevioDias = 30;

function offsetDate(date: string, days: number): Date {
  const shifted = toUtcDate(date);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted;
}

const today = businessDate(new Date());
const database = createDatabase();

try {
  // Every seed uses upsert on a unique key, so running it twice creates nothing new.
  // The password hash is updated too, so a changed SEED_PASSWORD takes effect.
  const senhaHash = await hashPassword(seedPassword);
  for (const user of users) {
    await database.usuario.upsert({
      where: { email: user.email },
      update: { nome: user.nome, papel: user.papel, senhaHash },
      create: { ...user, senhaHash },
    });
  }

  for (const cliente of clientes) {
    await database.cliente.upsert({
      where: { codigoErp: cliente.codigoErp },
      update: { ...cliente, atualizadoNoErpEm },
      create: { ...cliente, atualizadoNoErpEm },
    });
  }

  for (const { numero, clientCode, endOffset } of contracts) {
    const { id: clienteId } = await database.cliente.findUniqueOrThrow({
      where: { codigoErp: clientCode },
      select: { id: true },
    });
    const fim = offsetDate(today, endOffset);
    const deadline = calcularDataLimiteAviso(toDateOnly(fim), avisoPrevioDias);
    const data = {
      clienteId,
      inicio: offsetDate(today, -120),
      fim,
      avisoPrevioDias,
      dataLimiteAviso: toUtcDate(deadline),
      renovacaoAutomatica: false,
      temAditivo: false,
      arquivo: `${numero}.pdf`,
    };
    await database.contrato.upsert({
      where: { numero },
      update: data,
      create: { ...data, numero },
    });
  }

  for (const produto of produtos) {
    await database.produto.upsert({
      where: { codigoErp: produto.codigoErp },
      update: { ...produto, atualizadoNoErpEm },
      create: { ...produto, atualizadoNoErpEm },
    });
  }
} finally {
  await database.$disconnect();
}
