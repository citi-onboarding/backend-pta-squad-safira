import { Papel } from "../../shared/database/generated/enums.js";
import { z } from "../../shared/http/openapi-zod.js";

export const signInSchema = z.strictObject({
  // Same normalization as user creation, so any letter case signs in.
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email())
    .openapi({ format: "email" }),
  senha: z.string().min(1),
});

export const currentUserSchema = z.strictObject({
  id: z.uuid(),
  nome: z.string(),
  papel: z.enum(Papel),
});

const activeSubstitutionSchema = z
  .strictObject({
    id: z.uuid(),
    vendedorNome: z.string().openapi({ example: "Patrícia" }),
    codigoVendedor: z.string().openapi({ example: "Patrícia Lins" }),
    fim: z.iso.date().openapi({ description: "Last day, included." }),
  })
  .openapi("ActiveSubstitution");

// Only GET /auth/me reports the substitutions; the sign-in answer does not.
export const currentUserProfileSchema = z
  .strictObject({
    ...currentUserSchema.shape,
    substituicoesEmVigor: z.array(activeSubstitutionSchema).openapi({
      description:
        "The portfolios the user covers today (America/Recife), by salesperson name. Empty for who covers nobody and for other roles.",
    }),
  })
  .openapi("CurrentUserProfile");

export type SignInInput = z.infer<typeof signInSchema>;
