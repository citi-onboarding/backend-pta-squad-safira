import { expect, it } from "vitest";

import segmentLossDays from "../../../ml/churn/tests/segment-loss-days.json" with { type: "json" };
import { diasSemComprarParaAlerta } from "./churn-window.js";

it.each(Object.entries(segmentLossDays))(
  "matches the shared loss window for %j",
  (segment, days) => {
    expect(diasSemComprarParaAlerta(segment)).toBe(days);
  },
);
