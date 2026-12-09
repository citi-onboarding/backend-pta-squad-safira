import { describe, expect, it } from "vitest";

import { diasSemComprarParaAlerta } from "./churn-window.js";

describe("diasSemComprarParaAlerta (question 18)", () => {
  it.each(["Construtora", "Construtora Civil", " construtora ", "Construção"])(
    "gives 180 days to the construction segment %j",
    (segmento) => {
      expect(diasSemComprarParaAlerta(segmento)).toBe(180);
    },
  );

  it.each(["Revenda", "Instaladora", "Varejo", "", "desconhecido"])(
    "gives 90 days to the regular segment %j",
    (segmento) => {
      expect(diasSemComprarParaAlerta(segmento)).toBe(90);
    },
  );
});
