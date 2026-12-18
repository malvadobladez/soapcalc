import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateSoap, weightsFromPercents, targetRanges, sapFor } from "../static/js/soap-math.js";

// Reference oils with SoapCalc's published values.
const olive = { name: "Olive", sap_naoh: 0.135, sap_koh: 0.190, fa_lauric: 0, fa_myristic: 0, fa_palmitic: 14, fa_stearic: 3, fa_ricinoleic: 0, fa_oleic: 69, fa_linoleic: 12, fa_linolenic: 1, iodine_value: 85 };
const coconut = { name: "Coconut", sap_naoh: 0.183, sap_koh: 0.257, fa_lauric: 48, fa_myristic: 19, fa_palmitic: 9, fa_stearic: 3, fa_ricinoleic: 0, fa_oleic: 8, fa_linoleic: 2, fa_linolenic: 0, iodine_value: 10 };
const castor = { name: "Castor", sap_naoh: 0.128, sap_koh: 0.180, fa_lauric: 0, fa_myristic: 0, fa_palmitic: 0, fa_stearic: 0, fa_ricinoleic: 90, fa_oleic: 4, fa_linoleic: 4, fa_linolenic: 0, iodine_value: 86 };
const near = (actual, expected, digits = 2) => assert.ok(Math.abs(actual - expected) < 10 ** -digits, `${actual} ≉ ${expected}`);
const bar = oils => calculateSoap({ oils, alkali: "naoh", superfat: 5, water: { method: "lye_concentration", value: 33 } });

test("100% olive matches SoapCalc qualities and lye", () => {
  const result = bar([{ ...olive, weight_g: 1000 }]);
  assert.equal(result.ok, true);
  near(result.lye_g, 128.25);
  near(result.water_g, 128.25 * 67 / 33);
  near(result.lye_concentration, 33);
  assert.deepEqual(Object.fromEntries(["hardness", "cleansing", "conditioning", "bubbly", "creamy", "iodine", "ins"].map(key => [key, Math.round(result.properties[key])])),
    { hardness: 17, cleansing: 0, conditioning: 82, bubbly: 0, creamy: 17, iodine: 85, ins: 105 });
});

test("ricinoleic counts as conditioning and unsaturated", () => {
  const { properties } = bar([{ ...castor, weight_g: 100 }]);
  near(properties.conditioning, 98);
  near(properties.unsaturated, 98);
  near(properties.saturated, 0);
  near(properties.bubbly, 90);
});

test("blend is weighted by oil weight", () => {
  const result = bar([{ ...olive, weight_g: 700 }, { ...coconut, weight_g: 300 }]);
  near(result.lye_g, (700 * 0.135 + 300 * 0.183) * 0.95);
  near(result.properties.cleansing, 0.3 * 67);
  near(result.properties.ins, (0.7 * 190 + 0.3 * 257) - (0.7 * 85 + 0.3 * 10));
  near(result.oils[1].percent, 30);
});

test("missing SAP stops the calculation instead of dropping the oil", () => {
  const result = bar([{ ...olive, weight_g: 500 }, { name: "Mystery butter", weight_g: 500 }]);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /Mystery butter has no SAP/);
});

test("a missing fatty-acid profile lowers coverage but not INS", () => {
  const partial = { ...coconut, fa_oleic: null };
  const result = bar([{ ...olive, weight_g: 500 }, { ...partial, weight_g: 500 }]);
  near(result.profile_coverage_pct, 50);
  near(result.properties.ins, 105);
  near(result.total_oils_g, 1000);
  assert.match(result.notes.join(" "), /cover 50%/);
});

test("KOH uses purity and converts from NaOH SAP when needed", () => {
  const result = calculateSoap({ oils: [{ ...olive, sap_koh: null, weight_g: 1000 }], alkali: "koh", superfat: 3, koh_purity: 90, water: { method: "water_ratio", value: 3 } });
  near(result.lye_g, 1000 * 0.135 * 1.403 * 0.97 / 0.9);
  near(result.water_g, result.lye_g * 3);
  assert.equal(sapFor(olive, "koh").derived, false);
  assert.match(result.notes.join(" "), /converted/);
  assert.equal(result.ranges.label, "Liquid soap (KOH)");
});

test("water as percent of oils", () => {
  const result = calculateSoap({ oils: [{ ...olive, weight_g: 1000 }], alkali: "naoh", superfat: 5, water: { method: "water_percent_of_oils", value: 38 } });
  near(result.water_g, 380);
});

test("rejects out-of-range settings", () => {
  for (const [field, value] of [["superfat", -1], ["superfat", 25]]) {
    assert.equal(calculateSoap({ oils: [{ ...olive, weight_g: 100 }], alkali: "naoh", [field]: value, water: { method: "lye_concentration", value: 33 } }).ok, false);
  }
  for (const value of [0, 100, 10, 60]) {
    assert.equal(calculateSoap({ oils: [{ ...olive, weight_g: 100 }], alkali: "naoh", superfat: 5, water: { method: "lye_concentration", value } }).ok, false);
  }
  assert.equal(calculateSoap({ oils: [{ ...olive, weight_g: 100 }], alkali: "koh", superfat: 5, koh_purity: 50, water: { method: "lye_concentration", value: 33 } }).ok, false);
});

test("percent entry must add to 100", () => {
  assert.equal(weightsFromPercents([{ percent: 60 }, { percent: 30 }], 1000), null);
  assert.deepEqual(weightsFromPercents([{ percent: 60 }, { percent: 40 }], 500).map(row => row.weight_g), [300, 200]);
});

test("bar styles only change NaOH ranges", () => {
  assert.deepEqual(targetRanges("naoh", "hard").hardness, [40, 62]);
  assert.deepEqual(targetRanges("koh", "hard").hardness, [20, 45]);
});
