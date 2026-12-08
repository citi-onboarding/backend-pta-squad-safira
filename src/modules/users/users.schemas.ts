import { Papel } from "../../shared/database/generated/enums.js";
import { z } from "../../shared/http/openapi-zod.js";
import { VALIDATION_ERROR_TYPE } from "../../shared/http/problem.js";

export const userIdSchema = z.object({ id: z.uuid() });

// Emails are stored and compared trimmed and in lowercase.
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email())
  .openapi({ format: "email" });
const newPasswordSchema = z.string().min(8);

export const createUserSchema = z
  .strictObject({
    nome: z.string().trim().min(1),
    email: emailSchema,
    senha: newPasswordSchema,
    papel: z.enum(Papel),
    codigoVendedor: z.string().trim().min(1).nullable().optional(),
  })
  .refine((user) => user.papel !== "VENDEDOR" || Boolean(user.codigoVendedor), {
    message: "A salesperson needs a salesperson code.",
    path: ["codigoVendedor"],
  });

export const updateUserSchema = z
  .strictObject({
    nome: z.string().trim().min(1).optional(),
    papel: z.enum(Papel).optional(),
    ativo: z.boolean().optional(),
    codigoVendedor: z.string().trim().min(1).nullable().optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one property must be provided.",
  );

export const resetPasswordSchema = z.strictObject({
  senha: newPasswordSchema,
});

export const userSchema = z.strictObject({
  id: z.uuid(),
  nome: z.string(),
  email: z.string(),
  papel: z.enum(Papel),
  ativo: z.boolean(),
  codigoVendedor: z.string().nullable(),
});

export const userListSchema = z.array(userSchema);

const erpSalespersonSchema = z
  .strictObject({
    codigoVendedor: z.string().min(1),
    usuario: z
      .strictObject({
        id: z.uuid(),
        nome: z.string(),
        ativo: z.boolean(),
        papel: z.enum(Papel),
      })
      .nullable()
      .openapi({
        description:
          "User occupying this ERP name, regardless of role or active status. Null when the name is available.",
      }),
  })
  .openapi("ErpSalesperson");

export type ErpSalesperson = z.infer<typeof erpSalespersonSchema>;
export const erpSalespeopleSchema = z.array(erpSalespersonSchema);

export const USER_PROBLEM_CODES = [
  "EMAIL_JA_CADASTRADO",
  "VENDEDOR_JA_LIGADO",
  "ULTIMO_ADMINISTRADOR",
  "VENDEDOR_DESCONHECIDO",
  "VENDEDOR_SEM_CODIGO",
] as const;

export type UserProblemCode = (typeof USER_PROBLEM_CODES)[number];

export const USER_PROBLEM_TYPES: Record<UserProblemCode, string> = {
  EMAIL_JA_CADASTRADO:
    "https://distrilux.dev/problems/email-already-registered",
  VENDEDOR_JA_LIGADO:
    "https://distrilux.dev/problems/salesperson-already-linked",
  ULTIMO_ADMINISTRADOR: "https://distrilux.dev/problems/last-administrator",
  VENDEDOR_DESCONHECIDO: "https://distrilux.dev/problems/unknown-salesperson",
  VENDEDOR_SEM_CODIGO:
    "https://distrilux.dev/problems/salesperson-code-required",
};

export const USER_PROBLEM_STATUS = {
  EMAIL_JA_CADASTRADO: {
    status: 409,
    type: USER_PROBLEM_TYPES.EMAIL_JA_CADASTRADO,
  },
  VENDEDOR_JA_LIGADO: {
    status: 409,
    type: USER_PROBLEM_TYPES.VENDEDOR_JA_LIGADO,
  },
  ULTIMO_ADMINISTRADOR: {
    status: 409,
    type: USER_PROBLEM_TYPES.ULTIMO_ADMINISTRADOR,
  },
  VENDEDOR_DESCONHECIDO: {
    status: 422,
    type: USER_PROBLEM_TYPES.VENDEDOR_DESCONHECIDO,
  },
  VENDEDOR_SEM_CODIGO: {
    status: 400,
    type: USER_PROBLEM_TYPES.VENDEDOR_SEM_CODIGO,
  },
} as const satisfies Record<UserProblemCode, { status: number; type: string }>;

export const USER_VALIDATION_PROBLEM_TYPE = VALIDATION_ERROR_TYPE;

const userProblemStatuses = [
  ...new Set(Object.values(USER_PROBLEM_STATUS).map(({ status }) => status)),
].sort((left, right) => left - right);

const userProblemCodeDescription = [
  ...USER_PROBLEM_CODES.map((codigo) => {
    const { status, type } = USER_PROBLEM_STATUS[codigo];
    return `${codigo} returns ${String(status)} with type ${type}.`;
  }),
  "The web client selects its display message using codigo alone.",
].join(" ");

const problemFields = {
  title: z.string(),
  detail: z
    .string()
    .openapi({ description: "Explanation for developers in English." }),
  instance: z.string(),
  requestId: z.string(),
};

export const userProblemSchema = z
  .strictObject({
    type: z.url(),
    status: z.union(userProblemStatuses.map((status) => z.literal(status))),
    ...problemFields,
    codigo: z.enum(USER_PROBLEM_CODES).openapi({
      description: userProblemCodeDescription,
    }),
  })
  .superRefine((problem, context) => {
    const { status, type } = USER_PROBLEM_STATUS[problem.codigo];
    if (problem.status !== status) {
      context.addIssue({
        code: "custom",
        path: ["status"],
        message: `Expected status ${String(status)} for ${problem.codigo}.`,
      });
    }
    if (problem.type !== type) {
      context.addIssue({
        code: "custom",
        path: ["type"],
        message: `Expected type ${type} for ${problem.codigo}.`,
      });
    }
  })
  .openapi("UserProblem");

const userValidationProblemSchema = z.strictObject({
  type: z.literal(USER_VALIDATION_PROBLEM_TYPE),
  status: z.literal(400),
  ...problemFields,
  errors: z.array(z.strictObject({ path: z.string(), message: z.string() })),
});

export const userBadRequestSchema = z
  .union([userValidationProblemSchema, userProblemSchema])
  .openapi("UserBadRequest");
