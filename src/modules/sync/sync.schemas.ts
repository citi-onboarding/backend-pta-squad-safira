import {
  ResultadoRegistro,
  StatusCliente,
} from "../../shared/database/generated/enums.js";
import { z } from "../../shared/http/openapi-zod.js";
import { RUN_PAGE_SIZE } from "./sync.service.js";

export const clienteCodeSchema = z.object({
  codigo: z.string().trim().min(1).max(40),
});

export const syncStatusSchema = z.strictObject({
  ultimaSincronizacaoOk: z.iso.datetime().nullable(),
  ultimoResultado: z.enum(ResultadoRegistro).nullable(),
  ultimaSincronizacaoOkPorTipo: z.strictObject({
    clientes: z.iso.datetime().nullable(),
    produtos: z.iso.datetime().nullable(),
    titulos: z.iso.datetime().nullable(),
  }),
});

// Same pagination as the client search (BACK-05): page number, fixed size.
export const syncRunsQuerySchema = z.strictObject({
  pagina: z.coerce.number().int().min(1).default(1).openapi({
    description: "Page number, starting at 1.",
    example: 1,
  }),
});

export const syncRunItemSchema = z
  .strictObject({
    iniciouEm: z.iso.datetime(),
    tipo: z.string().openapi({
      example: "Incremental · clientes, produtos, títulos",
    }),
    resultado: z.enum(ResultadoRegistro),
    resultadoTexto: z.string().openapi({
      example: "Limite de uso atingido (429) · aguardou 60 s e continuou",
    }),
    detalhe: z.string().openapi({ example: "8 lidos · 2 alterados" }),
  })
  .openapi("SyncRun");

export const syncRunPageSchema = z
  .strictObject({
    itens: z.array(syncRunItemSchema),
    total: z.int().min(0).openapi({ description: "Number of cycles." }),
    pagina: z.int().min(1),
    tamanhoPagina: z.literal(RUN_PAGE_SIZE),
  })
  .openapi("SyncRunPage");

export const clienteSyncResultSchema = z.strictObject({
  codigo: z.string(),
  status: z.enum(StatusCliente),
});
