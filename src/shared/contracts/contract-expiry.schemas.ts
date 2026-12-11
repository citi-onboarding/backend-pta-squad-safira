import { z } from "../http/openapi-zod.js";

export const contractExpiryDateSchema = z.iso.date();

export const customerContractExpirySchema = contractExpiryDateSchema
  .nullable()
  .openapi({
    description:
      "Latest expired contract end date, or null when the customer has no contract, a current contract, or a registered renewal starting in the future.",
  });
