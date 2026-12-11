import { VERSAO_MODELO_SEED } from "../src/shared/churn/model-version.js";
import { calcularDataLimiteAviso } from "../src/shared/contracts/notice-deadline.js";
import {
  addDays,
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
  {
    codigoErp: "C9005",
    razaoSocial: "Elétrica Exemplo Ltda",
    cnpj: "77788899900095",
    cidade: "Recife",
    uf: "PE",
    segmento: "Revenda",
    codigoVendedor: "Patrícia Lins",
    limiteCreditoCentavos: 1_200_000,
    status: "ATIVO",
  },
  {
    codigoErp: "C9006",
    razaoSocial: "Materiais Belo Jardim S.A.",
    cnpj: "11234567000149",
    cidade: "Recife",
    uf: "PE",
    segmento: "Revenda",
    codigoVendedor: "Patrícia Lins",
    limiteCreditoCentavos: 1_000_000,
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
  { numero: "CT-SEED-04", clientCode: "C9006", endOffset: -10 },
];
const avisoPrevioDias = 30;

// S3T05: ERP receivables, so the churn-risk list shows revenue and last
// purchase. C9001's last purchase is 75 days ago, as its risk reason says.
const receivables = [
  {
    numero: "NF-SEED-01",
    clientCode: "C9001",
    issueOffset: -75,
    valorCentavos: 1_250_000,
  },
  {
    numero: "NF-SEED-02",
    clientCode: "C9001",
    issueOffset: -140,
    valorCentavos: 980_000,
  },
  {
    numero: "NF-SEED-03",
    clientCode: "C9005",
    issueOffset: -20,
    valorCentavos: 310_000,
  },
  {
    numero: "NF-SEED-04",
    clientCode: "C9005",
    issueOffset: -110,
    valorCentavos: 520_000,
  },
];
const receivableTermDays = 30;

// S3T05: one churn-risk calculation dated the day the seed runs, until the
// weekly calculation of S3T06 writes real ones. S3T06 should not count
// VERSAO_MODELO_SEED rows when it checks for a recent calculation. C9002 is
// blocked and Juliana's C9003 and C9004 stay out, so they get no risk.
const seedRisks = [
  {
    clientCode: "C9001",
    faixa: "ALTO",
    probabilidade: 0.82,
    motivoPrincipal: "Está há 75 dias sem comprar.",
  },
  {
    clientCode: "C9005",
    faixa: "MEDIO",
    probabilidade: 0.48,
    motivoPrincipal: "Comprou 40% menos nos últimos 3 meses.",
  },
] as const;

function offsetDate(date: string, days: number): Date {
  return toUtcDate(addDays(date, days));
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
      // Every run leaves the seed notices unhandled, so the E03 check repeats.
      avisoTratadoEm: null,
      avisoTratadoPorId: null,
    };
    await database.contrato.upsert({
      where: { numero },
      update: data,
      create: { ...data, numero },
    });
  }

  for (const {
    numero,
    clientCode,
    issueOffset,
    valorCentavos,
  } of receivables) {
    const { id: clienteId } = await database.cliente.findUniqueOrThrow({
      where: { codigoErp: clientCode },
      select: { id: true },
    });
    const vencimento = offsetDate(today, issueOffset + receivableTermDays);
    const paid = toDateOnly(vencimento) < today;
    const data = {
      clienteId,
      pedidoErp: numero.replace("NF", "PE"),
      valorCentavos,
      emissao: offsetDate(today, issueOffset),
      vencimento,
      pagamento: paid ? vencimento : null,
      status: paid ? ("PAGO" as const) : ("EM_ABERTO" as const),
      origem: "ERP" as const,
      atualizadoNoErpEm,
    };
    await database.titulo.upsert({
      where: { numero_parcela: { numero, parcela: 1 } },
      update: data,
      create: { ...data, numero, parcela: 1 },
    });
  }

  // Midnight in Recife (UTC-3, no daylight saving) on the seed day, so the
  // calculation is never later than the run itself and a contact recorded
  // today counts within the ALTO run. A rerun keeps a recorded contact.
  const calculadoEm = new Date(`${today}T03:00:00Z`);
  // Once the churn model (S3T06) has written a real calculation, a newer seed
  // calculation would hide it from the list and the dashboard.
  const realCalculations = await database.riscoChurn.count({
    where: { versaoModelo: { not: VERSAO_MODELO_SEED } },
  });
  // A seed run on an earlier day left its own calculation; kept, it would
  // join today's in one ALTO run and show C9001 as late right after a seed.
  if (realCalculations === 0) {
    await database.riscoChurn.deleteMany({
      where: {
        versaoModelo: VERSAO_MODELO_SEED,
        calculadoEm: { not: calculadoEm },
      },
    });
  }
  for (const { clientCode, ...risk } of realCalculations > 0 ? [] : seedRisks) {
    const { id: clienteId } = await database.cliente.findUniqueOrThrow({
      where: { codigoErp: clientCode },
      select: { id: true },
    });
    const data = { ...risk, versaoModelo: VERSAO_MODELO_SEED };
    await database.riscoChurn.upsert({
      where: { clienteId_calculadoEm: { clienteId, calculadoEm } },
      update: data,
      create: { ...data, clienteId, calculadoEm },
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
