-- CreateTable
CREATE TABLE "Substituicao" (
    "id" TEXT NOT NULL,
    "vendedorId" TEXT NOT NULL,
    "substitutoId" TEXT NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE NOT NULL,
    "criadoPorId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "encerradaEm" TIMESTAMP(3),

    CONSTRAINT "Substituicao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Substituicao_vendedorId_inicio_fim_idx" ON "Substituicao"("vendedorId", "inicio", "fim");

-- CreateIndex
CREATE INDEX "Substituicao_substitutoId_inicio_fim_idx" ON "Substituicao"("substitutoId", "inicio", "fim");

-- AddForeignKey
ALTER TABLE "Substituicao" ADD CONSTRAINT "Substituicao_vendedorId_fkey" FOREIGN KEY ("vendedorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Substituicao" ADD CONSTRAINT "Substituicao_substitutoId_fkey" FOREIGN KEY ("substitutoId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Substituicao" ADD CONSTRAINT "Substituicao_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
