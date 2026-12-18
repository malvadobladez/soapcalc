// Soap Calculator math. Pure functions only, so the page, saved recipes and tests share one copy.
// Ported from Brenda (services/soapcalc.py, static/assets/soapcalc_math.js) with these corrections:
// - conditioning includes ricinoleic; saturated excludes it (SoapCalc conventions)
// - INS and iodine are averaged over the same oils, so a missing profile cannot inflate INS
// - an oil with no SAP stops the calculation instead of being dropped from total oils
// - lye concentration, superfat and KOH purity are range-checked

export const G_PER_OZ = 28.349523125;
// Molar mass KOH / NaOH (56.1056 / 39.9971). Used only to derive a missing SAP from the other alkali.
export const KOH_PER_NAOH = 1.403;

export const FATTY_ACIDS = ["lauric", "myristic", "palmitic", "stearic", "ricinoleic", "oleic", "linoleic", "linolenic"];

export const LIMITS = {
  superfat: [0, 20],
  koh_purity: [80, 100],
  lye_concentration: [20, 50],
  water_ratio: [1, 4],
  water_percent_of_oils: [20, 45],
};

const BASE_RANGES = {
  naoh: { label: "Solid bar (NaOH)", hardness: [29, 54], cleansing: [12, 22], conditioning: [44, 69], bubbly: [14, 46], creamy: [16, 48], iodine: [41, 70], ins: [136, 165] },
  koh: { label: "Liquid soap (KOH)", hardness: [20, 45], cleansing: [8, 18], conditioning: [50, 75], bubbly: [10, 40], creamy: [10, 40] },
};

// Bar styles from Brenda. They adjust the NaOH ranges only.
export const BAR_STYLES = {
  balanced: { label: "Balanced" },
  hard: { label: "Hard bar", hardness: [40, 62], cleansing: [10, 20], conditioning: [38, 60], bubbly: [12, 34], creamy: [22, 46] },
  creamy: { label: "Creamy", hardness: [28, 52], cleansing: [8, 16], conditioning: [48, 72], bubbly: [10, 28], creamy: [28, 52] },
  bubbly: { label: "Bubbly", hardness: [30, 56], cleansing: [16, 26], conditioning: [38, 62], bubbly: [26, 55], creamy: [14, 36] },
  conditioning: { label: "Conditioning", hardness: [26, 48], cleansing: [8, 16], conditioning: [56, 76], bubbly: [10, 28], creamy: [20, 42] },
  dish: { label: "Dish soap", hardness: [70, 100], cleansing: [60, 100], conditioning: [0, 15], bubbly: [50, 100], creamy: [0, 10] },
};

export function targetRanges(alkali, style = "balanced") {
  if (alkali === "koh") return { ...BASE_RANGES.koh };
  const { label, ...overrides } = BAR_STYLES[style] ?? BAR_STYLES.balanced;
  return { ...BASE_RANGES.naoh, ...overrides, label: BASE_RANGES.naoh.label + (style && style !== "balanced" ? " · " + label : "") };
}

const finite = value => value !== null && value !== "" && Number.isFinite(Number(value));
const positive = value => finite(value) && Number(value) > 0;
const inRange = (value, [low, high]) => finite(value) && Number(value) >= low && Number(value) <= high;

export function sapFor(oil, alkali) {
  const naoh = positive(oil.sap_naoh) ? Number(oil.sap_naoh) : null;
  const koh = positive(oil.sap_koh) ? Number(oil.sap_koh) : null;
  if (alkali === "koh") {
    if (koh !== null) return { value: koh, derived: false };
    if (naoh !== null) return { value: naoh * KOH_PER_NAOH, derived: true };
  } else {
    if (naoh !== null) return { value: naoh, derived: false };
    if (koh !== null) return { value: koh / KOH_PER_NAOH, derived: true };
  }
  return null;
}

const hasProfile = oil => FATTY_ACIDS.every(acid => finite(oil["fa_" + acid])) && finite(oil.iodine_value);

// Converts oil percentages to grams for a total oil weight. Percentages must add up to 100.
export function weightsFromPercents(rows, totalOilsG) {
  const sum = rows.reduce((total, row) => total + (Number(row.percent) || 0), 0);
  if (!positive(totalOilsG) || Math.abs(sum - 100) > 0.01) return null;
  return rows.map(row => ({ ...row, weight_g: Number(row.percent) * Number(totalOilsG) / 100 }));
}

/**
 * @param {object} input
 * @param {Array} input.oils rows with name, weight_g, sap_naoh, sap_koh, fa_*, iodine_value
 * @param {"naoh"|"koh"} input.alkali
 * @param {number} input.superfat percent
 * @param {number} [input.koh_purity] percent, KOH only
 * @param {{method:"lye_concentration"|"water_ratio"|"water_percent_of_oils", value:number}} input.water
 * @param {string} [input.style] bar style key, NaOH only
 */
export function calculateSoap(input) {
  const errors = [];
  const notes = [];
  const alkali = input.alkali === "koh" ? "koh" : "naoh";
  const oils = (input.oils ?? []).filter(oil => finite(oil.weight_g) && Number(oil.weight_g) !== 0);

  if (!oils.length) errors.push("Add at least one oil with a weight.");
  if (oils.some(oil => Number(oil.weight_g) < 0)) errors.push("Oil weights can't be negative.");
  if (!inRange(input.superfat, LIMITS.superfat)) errors.push("Superfat must be between 0% and 20%.");
  const purity = alkali === "koh" ? (finite(input.koh_purity) ? Number(input.koh_purity) : 90) : 100;
  if (alkali === "koh" && !inRange(purity, LIMITS.koh_purity)) errors.push("KOH purity must be between 80% and 100%.");
  const water = input.water ?? { method: "lye_concentration", value: 33 };
  if (!(water.method in LIMITS) || !inRange(water.value, LIMITS[water.method])) {
    const [low, high] = LIMITS[water.method] ?? LIMITS.lye_concentration;
    const label = { lye_concentration: "Lye concentration", water_ratio: "Water to lye ratio", water_percent_of_oils: "Water as % of oils" }[water.method] ?? "Water setting";
    errors.push(label + " must be between " + low + " and " + high + ".");
  }

  const perOil = oils.map(oil => {
    const sap = sapFor(oil, alkali);
    if (!sap) errors.push((oil.name || "An oil") + " has no SAP value, so its lye can't be calculated.");
    else if (sap.derived) notes.push((oil.name || "An oil") + " has no " + alkali.toUpperCase() + " SAP; it was converted from the other alkali (×" + KOH_PER_NAOH + ").");
    return { ...oil, weight_g: Number(oil.weight_g), sap: sap?.value ?? null, sap_derived: sap?.derived ?? false };
  });
  if (errors.length) return { ok: false, errors, notes };

  const totalOils = perOil.reduce((total, oil) => total + oil.weight_g, 0);
  const superfatFactor = 1 - Number(input.superfat) / 100;
  for (const oil of perOil) {
    oil.percent = oil.weight_g / totalOils * 100;
    oil.lye_g = oil.weight_g * oil.sap * superfatFactor / (purity / 100);
  }
  const lye = perOil.reduce((total, oil) => total + oil.lye_g, 0);
  const waterG = water.method === "water_ratio" ? lye * Number(water.value)
    : water.method === "water_percent_of_oils" ? totalOils * Number(water.value) / 100
    : lye * (100 - Number(water.value)) / Number(water.value);

  const profiled = perOil.filter(hasProfile);
  const profiledWeight = profiled.reduce((total, oil) => total + oil.weight_g, 0);
  let fattyAcids = null;
  let properties = null;
  if (profiledWeight > 0) {
    const average = key => profiled.reduce((total, oil) => total + oil.weight_g * Number(oil[key]), 0) / profiledWeight;
    fattyAcids = Object.fromEntries(FATTY_ACIDS.map(acid => [acid, average("fa_" + acid)]));
    const { lauric, myristic, palmitic, stearic, ricinoleic, oleic, linoleic, linolenic } = fattyAcids;
    const iodine = average("iodine_value");
    const sapKoh = profiled.reduce((total, oil) => total + oil.weight_g * (sapFor(oil, "koh")?.value ?? 0), 0) / profiledWeight;
    const saturated = lauric + myristic + palmitic + stearic;
    const unsaturated = ricinoleic + oleic + linoleic + linolenic;
    properties = {
      hardness: saturated,
      cleansing: lauric + myristic,
      conditioning: ricinoleic + oleic + linoleic + linolenic,
      bubbly: lauric + myristic + ricinoleic,
      creamy: palmitic + stearic + ricinoleic,
      longevity: palmitic + stearic,
      iodine,
      ins: sapKoh * 1000 - iodine,
      saturated,
      unsaturated,
    };
  }
  const coverage = profiledWeight / totalOils * 100;
  if (coverage < 100) {
    const missing = perOil.filter(oil => !hasProfile(oil)).map(oil => oil.name || "an oil");
    notes.push("Soap qualities cover " + coverage.toFixed(0) + "% of the oils. No fatty-acid profile for: " + missing.join(", ") + ".");
  }

  return {
    ok: true,
    errors,
    notes,
    alkali,
    oils: perOil,
    total_oils_g: totalOils,
    lye_g: lye,
    water_g: waterG,
    lye_concentration: lye / (lye + waterG) * 100,
    water_ratio: waterG / lye,
    water_percent_of_oils: waterG / totalOils * 100,
    batch_g: totalOils + lye + waterG,
    fatty_acids: fattyAcids,
    properties,
    profile_coverage_pct: coverage,
    ranges: targetRanges(alkali, input.style),
  };
}
