import assert from "node:assert/strict";
import { test } from "node:test";
import { unitText } from "../src/text.ts";

test("units are written as people write them", () => {
  assert.deepEqual(["uA/cm^2", "kohm*m", "uohm", "1/us", "um^2"].map(unitText), ["µA/cm²", "kΩ·m", "µΩ", "1/µs", "µm²"]);
  // The atomic mass unit is no prefix
  assert.deepEqual(["u", "MeV/u"].map(unitText), ["u", "MeV/u"]);
});
