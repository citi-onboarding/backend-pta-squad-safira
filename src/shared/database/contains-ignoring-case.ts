// Prisma turns contains into LIKE, where %, _ and the backslash are special.
// Escaping them makes a search match exactly what the user typed.
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** A case-insensitive Prisma `contains` filter for a user's search term. */
export function containsIgnoringCase(value: string) {
  return { contains: escapeLikePattern(value), mode: "insensitive" as const };
}
