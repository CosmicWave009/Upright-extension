/**
 * Field mapping configuration for autofilling Upright product forms.
 * Maps API response attributes to form fields on app.uprightlabs.com
 */

const FIELD_MAP = [
  // Text input fields
  {
    labels: ["Size", "Dimension"],
    path: "attributes.size",
    required: true
  },
  {
    labels: ["brand", "Brand"],
    path: "attributes.brand",
    required: true,
    fallbackPaths: ["attributes.brandLevel", "attributes.brand_name"]
  },
  {
    labels: ["Season", "season"],
    path: "attributes.season"
  },
  {
    labels: ["Style", "style"],
    path: "attributes.style"
  },
  {
    labels: ["Color/Pattern", "color/pattern", "Color", "color", "Product Color", "product color", "Color Name", "color name"],
    path: "attributes.product_color"
  },

  // Dimension fields
  {
    labels: ["Length (in)", "Length", "Length in", "Length (Inches)"],
    path: "attributes.dimensions.length"
  },
  {
    labels: ["Width (in)", "Width", "Width in", "Width (Inches)"],
    path: "attributes.dimensions.width"
  },
  {
    labels: ["Height (in)", "Height", "Height in", "Height (Inches)"],
    path: "attributes.dimensions.height"
  },
  {
    labels: ["Item weight", "Weight", "Item Weight", "Weight (lb)", "Weight (lbs)"],
    path: "attributes.weight"
  },
  // Select dropdown fields
  {
    label: "Gender",
    path: "attributes.gender",
    type: "select",
    required: true,
    transform: (v) => canonicalGender(v),
    setValue: (el, value) => setSelectByBestMatch(el, value)
  },

  {
    label: "Condition",
    path: "attributes.condition",
    type: "select",
    required: true,
    transform: (v) => canonicalCondition(v),
    setValue: (el, value) => setSelectByBestMatch(el, value)
  },
  {
    label: "Pattern",
    path: "attributes.pattern",
    type: "select",
    transform: (v) => canonicalPattern(v),
    setValue: (el, value) => setSelectByBestMatch(el, value)
  },
  {
    label: "Material",
    path: "attributes.materials",
    type: "select",
    setValue: (el, value) => setNativeSelectByBestMatchFromArray(el, value)
  },
  // Checkbox fields
  {
    label: "Fabric Wash",
    path: "attributes.fabricWashDarkLight",
    type: "checkbox",
    getValue: (p) => {
      const raw = p.attributes?.fabricWash || p.attributes?.fabricWashDarkLight;
      if (!raw) return false;

      if (typeof raw === "boolean") return raw;

      const s = String(raw).toLowerCase();
      return s.includes("dark") && s.includes("light");
    }
  }
];

/**
 * Normalizes text for comparison by converting to lowercase,
 * removing quotes, and collapsing whitespace.
 */function normalizeOptionText(s) {
  return (s || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Picks best <option> based on option visible text (NOT the option value).
 * Works across different Upright dropdown configurations.
 */
function setSelectByBestMatch(selectEl, desiredText) {
  if (!selectEl || selectEl.tagName.toLowerCase() !== "select") return false;
  if (!desiredText) return false;

  const desired = normalizeOptionText(desiredText);
  const options = Array.from(selectEl.options || []);

  const candidates = options
    .map(opt => ({
      text: normalizeOptionText(opt.textContent),
      value: opt.value
    }))
    .filter(o => o.text && o.text !== "select");

  // 1) exact
  let match = candidates.find(o => o.text === desired);

  // 2) starts-with
  if (!match) match = candidates.find(o => o.text.startsWith(desired));

  // 3) contains (either direction)
  if (!match) match = candidates.find(o => o.text.includes(desired));
  if (!match) match = candidates.find(o => desired.includes(o.text));

  if (!match) return false;

  selectEl.value = match.value;
  selectEl.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

/**
 * Returns canonical gender token.
 * Converts various gender terms to standardized values:
 * "women", "men", "boy", "girl", "baby", "toddler"
 */
function canonicalGender(apiValue) {
  const v = normalizeOptionText(apiValue);

  if (["women", "womens", "woman", "female", "ladies"].includes(v)) {
    return "women";
  }
  if (["men", "mens", "man", "male", "gents"].includes(v)) {
    return "men";
  }
  if (["boy", "boys"].includes(v)) {
    return "boy";
  }
  if (["girl", "girls"].includes(v)) {
    return "girl";
  }
  if (["baby", "babies", "infant", "newborn"].includes(v)) {
    return "baby";
  }
  if (["toddler", "toddlers"].includes(v)) {
    return "toddler";
  }

  return v;
}

/**
 * Canonicalizes condition values to match Upright dropdown options.
 * Maps various condition terms to standardized categories.
 */
function canonicalCondition(apiValue) {
  const v = normalizeOptionText(apiValue);

  // If API already matches dropdown terms
  if (["new with box", "new without box", "pre-owned", "pre owned", "preowned", "gently used"].includes(v)) {
    if (v === "pre owned" || v === "preowned") {
      return "pre-owned";
    }
    return v;
  }

  // Map common thrift conditions to best category
  if (["new", "brand new", "nwt", "new with tags"].includes(v)) {
    return "new without box";
  }
  if (["like new", "excellent", "very good", "mint"].includes(v)) {
    return "pre-owned";
  }
  if (["good", "fair", "poor", "worn"].includes(v)) {
    return "gently used";
  }

  return v;
}

/**
 * Canonicalizes pattern values to match Upright dropdown options.
 */
function canonicalPattern(apiValue) {
  const v = normalizeOptionText(apiValue);
  if (!v) {
    return "solid";
  }
  if (["polka dot", "polkadot", "dots", "dot"].includes(v)) {
    return "polka";
  }
  return v;
}

