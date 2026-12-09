-- CreateEnum
CREATE TYPE "ResultadoContato" AS ENUM ('VAI_VOLTAR_A_COMPRAR', 'SEM_INTERESSE', 'PROBLEMA_COM_A_DISTRILUX', 'SEM_RESPOSTA', 'CLIENTE_PERDIDO');

-- AlterTable
ALTER TABLE "RiscoChurn" ADD COLUMN     "contatoProximaAcao" TEXT,
ADD COLUMN     "contatoResultado" "ResultadoContato";
