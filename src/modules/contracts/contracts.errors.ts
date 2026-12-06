import type { ContractProblemCode } from "./contracts.schemas.js";

export class ContractCreateError extends Error {
  constructor(readonly codigo: ContractProblemCode) {
    super(codigo);
    this.name = "ContractCreateError";
  }
}
