import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));

// Each module registers its routes in its own *.openapi.ts. The scripts that
// write and check openapi.json import them one by one, so a module left out
// is missing from the published contract while openapi:check still passes.
const moduleDocuments = readdirSync(`${root}src/modules`, {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) =>
    readdirSync(`${root}src/modules/${entry.name}`)
      .filter((file) => file.endsWith(".openapi.ts"))
      .map(
        (file) =>
          `../src/modules/${entry.name}/${file.replace(/\.ts$/, ".js")}`,
      ),
  );

describe("OpenAPI registration", () => {
  it.each(["scripts/generate-openapi.ts", "scripts/check-openapi.ts"])(
    "%s imports every module's OpenAPI document",
    (script) => {
      const source = readFileSync(`${root}${script}`, "utf8");

      for (const document of moduleDocuments) {
        expect(source, document).toContain(`import "${document}";`);
      }
    },
  );
});
