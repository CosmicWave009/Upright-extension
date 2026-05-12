let cachedConfig = null;
let cachedFieldMap = null;
var  currentSerial = null;
var selectedCategoryId = null;
var nextPageFilled = null
var catFieldsJson = null;

if (chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.API_BASE_URL || changes.API_KEY)) {
      cachedConfig = null;
      console.log("[Upright Autofill] 🔄 Config changed, cache reset.");
    }
    if (area === "local" && changes.fieldMapData) {
      cachedFieldMap = null;
      console.log("[Upright Autofill] 🔄 Field mapping updated, cache reset.");
    }
  });
}

async function getConfigWithRetry(timeoutMs = 15000) {
  if (cachedConfig?.API_BASE_URL && cachedConfig?.API_KEY) return cachedConfig;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const cfg = await chrome.storage.local.get(["API_BASE_URL", "API_KEY"]);
    if (cfg.API_BASE_URL && cfg.API_KEY) { cachedConfig = cfg; return cfg; }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Please open portal first. The extension needs to load API settings from the portal before it can autofill.");
}

async function loadLocalMappingFile() {
  try {
    const url = chrome.runtime.getURL('mapping.json');
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to load local mapping.json: ${res.status}`);
    const data = await res.json();
    console.log("[Upright Autofill] 📄 Loaded fallback mapping from local file");
    return data.fieldMap || [];
  } catch (err) {
    console.error("[Upright Autofill] ❌ Failed to load local mapping file:", err);
    throw err;
  }
}

async function getFieldMapFromAPI() {
  if (cachedFieldMap) {
    console.log("[Upright Autofill] 💾 Using cached field mapping");
    return cachedFieldMap;
  }

  let fieldMap = null;

  try {
    const stored = await chrome.storage.local.get(['fieldMapData', 'fieldMapLastUpdated', 'fieldMapSourceUrl']);
    if (stored.fieldMapData && Array.isArray(stored.fieldMapData)) {
      fieldMap = stored.fieldMapData;
      const age = stored.fieldMapLastUpdated ? Date.now() - stored.fieldMapLastUpdated : 0;
      console.log("[Upright Autofill] 📦 Using stored field mapping (age:", Math.round(age / 1000 / 60), "minutes)");
    }
  } catch (err) {
    console.warn("[Upright Autofill] Failed to load mapping from storage:", err);
  }

  if (!fieldMap) {
    console.log("[Upright Autofill] ⚠️ No stored mapping, loading from local file...");
    fieldMap = await loadLocalMappingFile();
  }

  const processedFieldMap = fieldMap.map(field => {
    const processed = { ...field };
    if (typeof processed.transform === 'string') processed.transform = window[processed.transform] || eval(processed.transform);
    if (typeof processed.setValue === 'string') processed.setValue = window[processed.setValue] || eval(processed.setValue);
    if (typeof processed.getValue === 'string') processed.getValue = window[processed.getValue] || eval(processed.getValue);
    return processed;
  });

  cachedFieldMap = processedFieldMap;
  console.log("[Upright Autofill] ✅ Field mapping ready:", processedFieldMap.length, "fields");
  return processedFieldMap;
}

function getByPath(obj, path) {
  if (!path) return undefined;
  return path.split(".").reduce((acc, key) => acc?.[key], obj);
}

function setFieldValue(el, value, type = "input") {
  if (value === undefined || value === null || value === "") return false;
  const strVal = String(value);
  if (type === "select") {
    el.value = strVal;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }
  setNativeValue(el, strVal);
  return true;
}

function setNativeValue(el, value) {
  const lastValue = el.value;
  el.value = value;
  const event = new Event("input", { bubbles: true });
  const tracker = el._valueTracker;
  if (tracker) tracker.setValue(lastValue);
  el.dispatchEvent(event);
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function findFieldByLabelText(labelText) {
  const labels = Array.from(document.querySelectorAll("label.bp3-label"));
  for (const label of labels) {
    const text = label.childNodes[0]?.textContent?.trim();
    if (text === labelText) {
      return label.querySelector("input") || label.querySelector("select") || null;
    }
  }
  return null;
}

async function fetchDraftProduct(serialCode) {
  const { API_BASE_URL, API_KEY } = await getConfigWithRetry();
  const url = `${API_BASE_URL}/inventory/list?serialCodes=${encodeURIComponent(serialCode)}&ApiKey=${encodeURIComponent(API_KEY)}`;

  try {
    const res = await fetch(url, { method: "GET", headers: { "Content-Type": "application/json" } });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}\n${text}`);
    let json;
    try { json = JSON.parse(text); } catch (e) { throw new Error(`JSON parse failed: ${e.message}\n${text}`); }
    if (!json.success || !json.result?.length) throw new Error(`API returned success=false or empty result.\n${JSON.stringify(json, null, 2)}`);
    return json.result[0];
  } catch (err) {
    console.error("❌ [fetchDraftProduct] Fetch failed:", err);
    throw err;
  }
}

function getMappedValue(product, field) {
  
  
  if (field.getValue) {
    const v = field.getValue(product);
    if (v !== undefined && v !== null && String(v).trim() !== "") return v;
  }
  if (field.path) {
    const v = getByPath(product, field.path);
    if (v !== undefined && v !== null && String(v).trim() !== "") return v;
  }
  if (field.fallbackPaths?.length) {
    for (const p of field.fallbackPaths) {
      const v = getByPath(product, p);
      if (v !== undefined && v !== null && String(v).trim() !== "") return v;
    }
  }
  return undefined;
}

async function applyFieldMapAndFill(product) {
  const FIELD_MAP = await getFieldMapFromAPI();
  const report = { filled: [], notFoundInUI: [], missingValue: [] };

  for (const field of FIELD_MAP) {
    
    const el = field.labels ? findFieldByAnyLabel(field.labels) : findFieldByAnyLabel(field.label);
    if (!el) { report.notFoundInUI.push(field.label || field.labels?.[0] || "unknown"); continue; }

    let value = getMappedValue(product, field);
    if (field.valueMap && value !== undefined && value !== null) {
      const str = String(value).trim();
      if (str in field.valueMap) value = field.valueMap[str];
    }
    if (field.transform) value = field.transform(value, product);

    let didSet = false;
    if (field.setValue) didSet = await field.setValue(el, value, product);
    else didSet = setFieldValue(el, value, field.type || "input");

        if (didSet) {
          const logEntry = {
            key: field.label || field.labels?.[0] || "unknown",
            value: value
          };
          console.log(`✅ Field Filled: ${JSON.stringify(logEntry)}`);
          report.filled.push(field.label || field.labels?.[0] || "unknown");
        }
    else report.missingValue.push(field.label || field.labels?.[0] || "unknown");
  }

  console.log("[Upright Autofill] Fill report:", report);
  return report;
}

function norm(s) {
  return (s || "").toLowerCase().replace(/['']/g, "").replace(/\s+/g, " ").replace(/\(.*?\)/g, "").replace(/[^a-z0-9 ]/g, "").trim();
}

function scoreLabelMatch(actual, target) {
  const a = norm(actual), t = norm(target);
  if (!a || !t) return 0;
  if (a === t) return 100;
  if (a.startsWith(t)) return 80;
  if (a.includes(t)) return 60;
  const aWords = new Set(a.split(" ")), tWords = t.split(" ").filter(Boolean);
  let score = 0;
  for (const w of tWords) if (aWords.has(w)) score += 10;
  return score;
}

function findFieldByAnyLabel(labels) {
  if (!Array.isArray(labels)) labels = [labels];
  const bpLabels = Array.from(document.querySelectorAll("label.bp3-label"));
  let best = { el: null, score: 0, label: null };
  for (const labelEl of bpLabels) {
    const actualText = labelEl.childNodes[0]?.textContent?.trim() || "";
    for (const wanted of labels) {
      const s = scoreLabelMatch(actualText, wanted);
      if (s > best.score) {
        const input = labelEl.querySelector("input");
        const select = labelEl.querySelector("select");
        best = { el: input || select || null, score: s, label: actualText };
      }
    }
  }
  return best.score < 40 ? null : best.el;
}

function normalizeText(s) {
  return String(s || "").toLowerCase().trim().replace(/\s+/g, " ").replace(/[^a-z0-9 ]/g, "");
}

function scoreMatch(optionText, candidates) {
  const opt = normalizeText(optionText);
  if (!opt) return 0;
  let best = 0;
  for (const c of candidates) {
    const cand = normalizeText(c);
    if (!cand) continue;
    if (opt === cand) return 100;
    if (opt.includes(cand) || cand.includes(opt)) best = Math.max(best, 80);
    const overlap = opt.split(" ").filter(w => cand.split(" ").includes(w)).length;
    best = Math.max(best, overlap * 12);
  }
  return best;
}

function setNativeSelectByBestMatchFromArray(selectEl, rawValue) {
  if (!selectEl || selectEl.tagName.toLowerCase() !== "select") return false;
  const candidates = Array.isArray(rawValue) ? rawValue.flat().filter(Boolean).map(String) : [String(rawValue)];
  if (!candidates.length) return false;

  let bestOption = null, bestScore = 0;
  for (const opt of Array.from(selectEl.options)) {
    const text = (opt.textContent || "").trim();
    const value = (opt.value || "").trim();
    if (!value || normalizeText(text) === "select") continue;
    const score = scoreMatch(text || value, candidates);
    if (score > bestScore) { bestScore = score; bestOption = opt; }
  }

  if (!bestOption || bestScore < 20) {
    console.warn("[Upright Autofill] No confident match.", { candidates, bestScore });
    return false;
  }
  selectEl.value = bestOption.value;
  selectEl.dispatchEvent(new Event("change", { bubbles: true }));
  console.log("[Upright Autofill] Select set to:", bestOption.value, "(score:", bestScore + ")");
  return true;
}

function normalizeOptionText(s) {
  return (s || "").toLowerCase().replace(/['']/g, "").replace(/\s+/g, " ").trim();
}

function setSelectByBestMatch(selectEl, desiredText) {
  if (!selectEl || selectEl.tagName.toLowerCase() !== "select") return false;
  if (!desiredText) return false;
  const desired = normalizeOptionText(desiredText);
  const candidates = Array.from(selectEl.options || [])
    .map(opt => ({ text: normalizeOptionText(opt.textContent), value: opt.value }))
    .filter(o => o.text && o.text !== "select");

  let match = candidates.find(o => o.text === desired)
    || candidates.find(o => o.text.startsWith(desired))
    || candidates.find(o => o.text.includes(desired))
    || candidates.find(o => desired.includes(o.text));

  if (!match) return false;
  selectEl.value = match.value;
  selectEl.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function canonicalGender(apiValue) {
  const v = normalizeOptionText(apiValue);
  if (["women","womens","woman","female","ladies"].includes(v)) return "women";
  if (["men","mens","man","male","gents"].includes(v)) return "men";
  if (["boy","boys"].includes(v)) return "boy";
  if (["girl","girls"].includes(v)) return "girl";
  if (["baby","babies","infant","newborn"].includes(v)) return "baby";
  if (["toddler","toddlers"].includes(v)) return "toddler";
  return v;
}

function canonicalCondition(apiValue) {
  const v = normalizeOptionText(apiValue);
  if (["new with box","new without box","pre-owned","pre owned","preowned","gently used"].includes(v)) {
    return (v === "pre owned" || v === "preowned") ? "pre-owned" : v;
  }
  if (["new","brand new","nwt","new with tags"].includes(v)) return "new without box";
  if (["like new","excellent","very good","mint"].includes(v)) return "pre-owned";
  if (["good","fair","poor","worn"].includes(v)) return "gently used";
  return v;
}

function canonicalPattern(apiValue) {
  const v = normalizeOptionText(apiValue);
  if (!v) return "solid";
  if (["polka dot","polkadot","dots","dot"].includes(v)) return "polka";
  return v;
}

function fabricWashGetValue(product) {
  const raw = product.attributes?.fabricWash || product.attributes?.fabricWashDarkLight;
  if (!raw) return false;
  if (typeof raw === "boolean") return raw;
  const s = String(raw).toLowerCase();
  return s.includes("dark") && s.includes("light");
}

function setCheckboxValue(el, value) {
  const shouldCheck = value === true || value === "true" || value === 1;
  if (el.checked !== shouldCheck) el.click();
  return true;
}

// new AI 

async function pickBestCategory(product) {
  // ------------------------------------------------------------
  // 1. Load categories.json
  // ------------------------------------------------------------
  const jsonUrl = chrome.runtime.getURL('categories.json');
  let UPRIGHT_CATEGORIES;

  try {
    const response = await fetch(jsonUrl);
    const data = await response.json();
    // console.log("JSON data loaded:", data);
    UPRIGHT_CATEGORIES = data.categories;
  } catch (error) {
    console.error("Error loading JSON:", error);
    return null;
  }

  if (!Array.isArray(UPRIGHT_CATEGORIES)) {
    console.error("Invalid categories data – expected an array");
    return null;
  }

  // ------------------------------------------------------------
  // 2. Build the API request payload from the product object
  // ------------------------------------------------------------
  const requestPayload = buildApiRequestPayload(product);
  if (!requestPayload.ImageUrls || requestPayload.ImageUrls.length === 0) {
    console.warn("No images available for AI analysis; falling back to scoring method.");
    return scoreBasedCategory(product, UPRIGHT_CATEGORIES);
  }

  // ------------------------------------------------------------
  // 3. Call the AI endpoint
  // ------------------------------------------------------------
  let aiResult = null;
  // console.log("AI : ",JSON.stringify(requestPayload));
  
  try {
    const response = await fetch('https://tm-gen2-sbx-api-tenant-gwctx-app.azurewebsites.net/api/ai/chat3?Code=586a181d-98c6-4018-897a-67436d23214c&Format=json', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(requestPayload)
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    // response.json() already returns a parsed object - no need for JSON.parse()
    const responseJson = await response.json();
    console.log('Response:', responseJson);

    aiResult = extractAiResult(responseJson);
    // console.log("[AI] Extracted result:", aiResult);

  } catch (error) {
    console.error("❌ [AI] API call failed:", error);
    // Fall back to scoring method
    return scoreBasedCategory(product, UPRIGHT_CATEGORIES);
  }

  // ------------------------------------------------------------
  // 4. If we have a valid AI result, try to match it
  // ------------------------------------------------------------
  if (aiResult && aiResult.category_name) {
    const matchedCategory = findCategoryBySmartName(
      aiResult.category_name,
      aiResult.gender,
      UPRIGHT_CATEGORIES
    );

if (matchedCategory) {
  console.log(`[Upright Autofill] 🆔 AI matched category: ${matchedCategory.path_cache} (ID: ${matchedCategory.category_id || 'N/A'})`);
  return matchedCategory;
} else {
  console.warn("[Upright Autofill] ⚠️ AI category could not be matched to a known category; falling back to score-based method.");
}
  } else {
    console.log("[Upright Autofill] ⚠️ AI response did not contain a usable category_name; falling back to score-based method.");
  }

  // ------------------------------------------------------------
  // 5. Fallback: original scoring method
  // ------------------------------------------------------------
  return scoreBasedCategory(product, UPRIGHT_CATEGORIES);
}

// ------------------------------------------------------------------
// Helper: Build the exact API request payload from the product object
// ------------------------------------------------------------------
function buildApiRequestPayload(product) {
  // Normalise the product structure (handle different shapes)
  let item;
  if (Array.isArray(product.result)) {
    item = product.result[0];
  } else if (product.result && product.result.inventory) {
    item = product.result.inventory;
  } else {
    item = product;
  }

  const props = item.properties || {};
  const attrs = item.attributes || {};

  // Get up to two images
  let images = [];
  if (item.images && Array.isArray(item.images)) {
    images = item.images.slice(0, 2).map(img => img.imagePath);
  } else if (item.rawImages && Array.isArray(item.rawImages)) {
    images = item.rawImages.slice(0, 2).map(img => img.imagePath);
  }

  return {
    IsJsonResponse: true,
    ChatPurpose: "ReNu",
    Texts: [
      "Analyze product image and return ONLY a JSON object in this exact format: {\"title\": \"product title\", \"category_id\": number, \"category_name\": \"exact category name from the provided list\", \"brand\": \"brand name\", \"model\": \"model name\", \"size\": \"size or Unknown\", \"gender\": \"Mens/Womens/Kids/N/A/Unknown\", \"condition\": \"Fair\"}. Use the provided category list to map to the most appropriate category ID and name. No markdown, no extra text, just the JSON object."
    ],
    ImageUrls: images,
    Properties: {
      chatPurpose: "System",
      segmentation: (props.processingSegmentation || "softlines").toLowerCase(),
      inventoryId: item.id || props.inventoryId,
      aiType: "detect",
      subjectType: "inventory",
      subjectItemId: item.id || props.inventoryId,
      chatSubPurpose: "ChannelAnalysis",
      processorCode: props.processorCode || "unknown",
      actor: props.processorCode || "unknown",
      appCode: "ReCommend",
      inventorySerialCode: item.serialCode || attrs.serialCode,
      title: props.title || attrs.title,
      brand: props.brand || attrs.brand,
      retailCategory: props.retailCategory || attrs.retailCategory,
      retailClass: props.retailClass || attrs.retailClass,
      retailSubCategory: props.retailSubCategory || attrs.retailSubCategory,
      size: props.size || attrs.size,
      condition: props.condition || attrs.condition
    }
  };
}

// ------------------------------------------------------------------
// Helper: Extract the AI's category object from the full API response
// ------------------------------------------------------------------
function extractAiResult(responseJson) {
  try {
    let data = responseJson;
    if (typeof data === 'string') data = JSON.parse(data);

    // Path 1: result.chatResponse.responseJson (string)
    if (data.result?.chatResponse?.responseJson) {
      let inner = data.result.chatResponse.responseJson;
      if (typeof inner === 'string') inner = JSON.parse(inner);
      return inner;
    }
    // Path 2: result.inventory.properties.ai
    if (data.result?.inventory?.properties?.ai) {
      return data.result.inventory.properties.ai;
    }
    // Path 3: direct responseJson property
    if (data.responseJson) {
      let inner = data.responseJson;
      if (typeof inner === 'string') inner = JSON.parse(inner);
      return inner;
    }
    // Path 4: root object itself has category_id/name
    if (data.category_id !== undefined && data.category_name !== undefined) {
      return data;
    }
    return null;
  } catch (e) {
    console.error("Error extracting AI result:", e);
    return null;
  }
}

function tokWords(str) {
  return (str || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(w => w.length >= 3);
}


function findCategoryBySmartName(aiName, aiGender, categoriesList, aiSignals = {}) {
  // console.log(`🔍 Searching: "${aiName}" | Gender: "${aiGender}"`);

  if (!categoriesList?.length) return null;

  // Normalize inputs
  const normalizedName = aiName.toLowerCase().trim();
  const normalizedGender = aiGender?.toLowerCase().trim() === "n/a" ? null : aiGender?.toLowerCase().trim();
  
  // Tokenize function
  const tokenize = (str) => {
    if (!str) return [];
    return str.toLowerCase()
      .replace(/[^\w\s']/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 1 && !['the', 'and', 'for', 'with', 'by', 'of', 'to'].includes(w));
  };
  
  const nameTokens = tokenize(normalizedName);
  const titleTokens = tokenize(aiSignals.title || "");
  
  // Define gender tokens
  const menTokens = ['men', 'mens', 'male', 'boy', 'boys', 'gentleman'];
  const womenTokens = ['women', 'womens', 'female', 'girl', 'girls', 'lady', 'ladies'];
  const adultMenTokens = ['men', 'mens', 'male', 'gentleman'];
  const adultWomenTokens = ['women', 'womens', 'female', 'lady', 'ladies'];
  const childTokens = ['baby', 'child', 'children', 'kid', 'kids', 'boy', 'girl', 'toddler'];
  
  const hasMenTokens = (text) => menTokens.some(t => text.includes(t));
  const hasWomenTokens = (text) => womenTokens.some(t => text.includes(t));
  const hasAdultMenTokens = (text) => adultMenTokens.some(t => text.includes(t));
  const hasAdultWomenTokens = (text) => adultWomenTokens.some(t => text.includes(t));
  const hasChildTokens = (text) => childTokens.some(t => text.includes(t));
  
  // Detect product type from name
  const isFootwear = normalizedName.includes('boot') || 
                     normalizedName.includes('shoe') || 
                     normalizedName.includes('sandal') || 
                     normalizedName.includes('sneaker') ||
                     normalizedName.includes('heel') ||
                     normalizedName.includes('loafer');
  
  const isHandbag = normalizedName.includes('handbag') || 
                    normalizedName.includes('purse') || 
                    normalizedName.includes('bag');
  
  const isApparel = normalizedName.includes('shirt') || 
                    normalizedName.includes('dress') || 
                    normalizedName.includes('pant') || 
                    normalizedName.includes('jean') ||
                    normalizedName.includes('jacket') ||
                    normalizedName.includes('coat');
  
  // Score each category
  let scoredCategories = [];
  
  for (const cat of categoriesList) {
    // Skip root categories (depth 0)
    if (cat.depth_cache === 0) continue;
    
    const pathLower = cat.path_cache.toLowerCase();
    const nameLower = cat.name.toLowerCase();
    const fullPathTokens = tokenize(cat.path_cache);
    const nameTokens_cat = tokenize(cat.name);
    
    let score = 0;
    
    // ── 1. HEAVY PENALTY FOR CHILD CATEGORIES WITH ADULT GENDER ──
    if (normalizedGender && (normalizedGender === 'mens' || normalizedGender === 'womens')) {
      if (hasChildTokens(pathLower)) {
        score -= 600;
      }
      if (pathLower.includes('baby')) {
        score -= 400;
      }
    }
    
    // ── 2. BOOST FOR ADULT CATEGORIES MATCHING GENDER ──
    if (normalizedGender === 'mens' && hasAdultMenTokens(pathLower) && !hasChildTokens(pathLower)) {
      score += 400;
    }
    if (normalizedGender === 'womens' && hasAdultWomenTokens(pathLower) && !hasChildTokens(pathLower)) {
      score += 400;
    }
    
    // ── 3. PRODUCT TYPE SPECIFIC BOOSTS ──
    
    // Footwear: heavily boost any category with "shoes" or "footwear"
    if (isFootwear) {
      if (pathLower.includes('shoes') || pathLower.includes('footwear')) {
        score += 500;
      }
      // Penalize generic accessories for footwear
      if (pathLower.includes('accessories') && !pathLower.includes('shoes')) {
        score -= 200;
      }
    }
    
    // Handbags: boost categories with "purse" or "handbag"
    if (isHandbag) {
      if (pathLower.includes('purse') || pathLower.includes('handbag')) {
        score += 500;
      }
    }
    
    // Apparel: boost clothing categories (but not accessories for specific items)
    if (isApparel) {
      if (pathLower.includes('clothing') && !pathLower.includes('accessories')) {
        score += 300;
      }
    }
    
    // ── 4. EXACT MATCHES ──
    if (pathLower.includes(normalizedName)) {
      score += 500;
    }
    
    if (nameLower === normalizedName) {
      score += 450;
    }
    
    // ── 5. TOKEN MATCHING ──
    for (const token of nameTokens) {
      if (nameTokens_cat.some(nt => nt === token)) {
        score += 80;
      }
      else if (fullPathTokens.some(pt => pt === token)) {
        score += 40;
      }
      else if (pathLower.includes(token) && token.length > 2) {
        score += 15;
      }
    }
    
    // ── 6. PENALTY FOR GENERIC CATEGORIES WHEN SPECIFIC EXISTS ──
    // "Accessories" is too generic for specific items like sandals
    if (pathLower.includes('accessories') && (isFootwear || isHandbag)) {
      score -= 150;
    }
    
    // ── 7. GENDER MATCHING ──
    if (normalizedGender) {
      const pathHasMen = hasMenTokens(pathLower);
      const pathHasWomen = hasWomenTokens(pathLower);
      const pathIsChild = hasChildTokens(pathLower);
      
      if (normalizedGender === 'mens') {
        if (pathHasMen && !pathIsChild) {
          score += 150;
        } else if (pathHasWomen && !pathIsChild) {
          score -= 200;
        }
      } 
      else if (normalizedGender === 'womens') {
        if (pathHasWomen && !pathIsChild) {
          score += 150;
        } else if (pathHasMen && !pathIsChild) {
          score -= 200;
        }
      }
    }
    
    // ── 8. DEPTH BONUS ──
    score += cat.depth_cache * 5;
    
    scoredCategories.push({ 
      category: cat, 
      score: Math.round(score)
    });
  }
  
  // Sort by score descending
  scoredCategories.sort((a, b) => b.score - a.score);
  
  // Debug output - show top 10 candidates
  // console.log(`📊 Top 10 candidates for "${aiName}" (${aiGender}):`);
  scoredCategories.slice(0, 10).forEach((sc, idx) => {
    // console.log(`  ${idx + 1}. ${sc.category.path_cache} (score: ${sc.score})`);
  });
  
  // Return best match
  const best = scoredCategories[0];
  const MIN_SCORE = 100;
  
  if (best && best.score >= MIN_SCORE) {
    console.log(`✅ Selected: "${best.category.path_cache}" (score: ${best.score})`);
    return best.category;
  }
  
  console.log(`❌ No good match found (best score: ${best?.score || 0})`);
  return null;
}

// ------------------------------------------------------------------
// Original scoring method (fallback)
// ------------------------------------------------------------------
function scoreBasedCategory(product, UPRIGHT_CATEGORIES) {
  const attrs = product.attributes || {};
  const props = product.properties || {};
  const seg = normalizeText(props.processingSegmentation || "");

  const signals = normalizeText([
    product.title || "",
    attrs.title || "",
    product.description || attrs.description || "",
    attrs.brand_name || attrs.brand || "",
    seg
  ].join(" "));

  let best = { cat: null, score: -1 };

  for (const cat of UPRIGHT_CATEGORIES) {
    if (cat.depth_cache === 0) continue;

    const catPath = normalizeText(cat.path_cache);
    const catName = normalizeText(cat.name);
    let score = 0;

    if (cat.depth_cache === 1) score += 5;

    for (const word of catPath.split(" ").filter(w => w.length > 3)) {
      if (signals.includes(word)) score += 15;
    }
    if (signals.includes(catName)) score += 35;

    if (seg.includes("hardline")) {
      if (catPath.includes("appliance") || catPath.includes("small appliance") ||
          catPath.includes("cookware") || catPath.includes("tableware") ||
          catPath.includes("tool") || catPath.includes("gadget") ||
          catPath.includes("home")) score += 40;
    }
    if (seg.includes("softline") || seg.includes("clothing")) {
      if (catPath.includes("clothing") || catPath.includes("shoe") || catPath.includes("accessorie")) score += 40;
    }
    if (seg.includes("electronic")) {
      if (catPath.includes("electronic") || catPath.includes("computer") || catPath.includes("camera")) score += 40;
    }

    if (score > best.score) best = { cat, score };
  }

  if (best.cat) {
    console.log("[Upright Autofill] 🏷️ Best category (fallback scoring):", best.cat.path_cache, "(score:", best.score + ")");
  }
  return best.cat;
}

// Simple text normalisation (used in original scoring)
function normalizeText(str) {
  return (str || "").toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
}


//end new AI
//end

// =====================================================
// ✅ React-Select v1 setter
// Simulates typing to trigger dropdown, then clicks match
// =====================================================
function waitForElement(selector, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const el = document.querySelector(selector);
    if (el) return resolve(el);
    const obs = new MutationObserver(() => {
      const found = document.querySelector(selector);
      if (found) { obs.disconnect(); resolve(found); }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => { obs.disconnect(); resolve(null); }, timeoutMs);
  });
}

function waitForOptions(timeoutMs = 3000) {
  return new Promise((resolve) => {
    const check = () => {
      const opts = document.querySelectorAll(".Select-option");
      if (opts.length) return resolve(Array.from(opts));
    };
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => { obs.disconnect(); resolve([]); }, timeoutMs);
  });
}
async function setReactSelectByLabel(labelText, searchText) {
  // console.log("[Upright Autofill] Setting category:", labelText, "to", searchText);
  
  try {
    // Find the input
    const input = findSelectInput(labelText);
    if (!input) {
      console.warn("[Upright Autofill] Input not found");
      return false;
    }

    // Type search text
    input.focus();
    input.value = searchText;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    
    // console.log("[Upright Autofill] Typed:", searchText);

    // Click the matching option
    const optionClicked = await clickMatchingOption(searchText);
    if (!optionClicked) {
      console.warn("[Upright Autofill] No matching option found");
      return false;
    }

    // Critical: Wait and then simulate EXACTLY what manual Enter does
    await new Promise(resolve => setTimeout(resolve, 150));
    
    // Make sure input is focused
    input.focus();
    
    // Try multiple ways to simulate Enter (some apps block certain methods)
    simulateEnterKeyPress(input);
    
    console.log("[Upright Autofill] ✅ Process completed");
    return true;

  } catch (err) {
    console.error("[Upright Autofill] Error:", err);
    return false;
  }
}

function simulateEnterKeyPress(inputElement) {
  // Method 1: Standard Enter key event
  const enterEvent = new KeyboardEvent('keydown', {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true
  });
  
  inputElement.dispatchEvent(enterEvent);
  
  // Method 2: Also trigger keypress and keyup for completeness
  const keypressEvent = new KeyboardEvent('keypress', {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
    bubbles: true
  });
  
  const keyupEvent = new KeyboardEvent('keyup', {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
    bubbles: true
  });
  
  inputElement.dispatchEvent(keypressEvent);
  inputElement.dispatchEvent(keyupEvent);
  
  // console.log("[Upright Autofill] All Enter events simulated");
}

function findSelectInput(labelText) {
  const allLabels = Array.from(document.querySelectorAll("label.bp3-label"));
  for (const label of allLabels) {
    const text = label.childNodes[0]?.textContent?.trim() || "";
    if (normalizeOptionText(text) === normalizeOptionText(labelText)) {
      return label.querySelector(".Select-input input");
    }
  }
  return Array.from(document.querySelectorAll(".Select-input input"))[0] || null;
}

async function clickMatchingOption(searchText) {
  return new Promise((resolve) => {
    let attempts = 0;
    const maxAttempts = 30;
    
    const tryClick = () => {
      attempts++;
      
      const elements = document.querySelectorAll('*');
      for (const element of elements) {
        const text = (element.textContent || "").trim();
        if (text.toLowerCase() === searchText.toLowerCase()) {
          const rect = element.getBoundingClientRect();
          if (rect.height > 0 && rect.width > 0 && 
              rect.top >= 0 && rect.bottom <= window.innerHeight) {
            // console.log("[Upright Autofill] Clicking option:", text);
            element.click();
            resolve(true);
            return;
          }
        }
      }
      
      if (attempts < maxAttempts) {
        setTimeout(tryClick, 50);
      } else {
        resolve(false);
      }
    };
    
    tryClick();
  });
}




//end 

async function autofillCategory(product) {
  try {
    

    if (product.serialCode && product.serialCode !== currentSerial) {
      // console.log("[Upright Autofill] autofillCategory:", product);
        showCategoryLoader();
        currentSerial = product.serialCode
    }else{

      if(!nextPageFilled){
      var fieldsres = await fetchCategoryFields(selectedCategoryId);
      // console.log("[Upright Autofill] new fields:",fieldsres);
      var resssss = await analyzeProductFields(product, fieldsres);
      // fillFieldsWithDynamicValues(fieldsres,resssss)
      fillFormFromConfigAndValues(catFieldsJson,fieldsres,resssss)
    }
      //fillFieldsWithStaticValuesByNames(fieldsres);

      return;
    }
    const best = await pickBestCategory(product); // ✅ add await
    if (!best) {
      console.warn("[Upright Autofill] Could not determine best category.");
      hideCategoryLoader("❌ Category not found");

      return false;
    }
     console.log("[Upright Autofill] BEST Category ID:", best.id);
      selectedCategoryId = best.id;
    

    // Use leaf name (last segment of path) for search — most specific
    const leafName = best.path_cache.split(">").pop().trim(); // Use leaf name for Category selector
    // return await setReactSelectByLabel("Category", leafName);
    const result = await setReactSelectByLabel("Category", leafName);
    hideCategoryLoader(result ? `✅ Category: ${leafName}` : "❌ Category selection failed");
    return result;
  } catch (err) {
    console.error("[Upright Autofill] Category autofill error:", err);
        hideCategoryLoader("❌ Category error");

    return false;
  }
}


// T new work 


async function fetchCategoryFields(categoryId) {
    // Build the URL with the category ID
    const url = `https://app.uprightlabs.com/api/v5/categories/${categoryId}/listing_configuration`;

    try {
        // Optional: include an API token if required
        const headers = {
            'Content-Type': 'application/json'
            // 'X-Authorization': 'your-api-token-here'   // Uncomment if authentication is needed
        };

        const response = await fetch(url, {
            method: 'GET',
            headers: headers
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        // Parse the JSON response
        const configuration = await response.json();

        // Extract field names – adjust this path to match the API's actual response structure
        const fieldNames = new Set();

        if (configuration.templates && Array.isArray(configuration.templates)) {
          catFieldsJson = configuration;
            for (const template of configuration.templates) {
                if (template.form && Array.isArray(template.form)) {
                    for (const field of template.form) {
                        if (field.variable_name) {
                            fieldNames.add(field.variable_name);
                        }
                    }
                }
            }
        }

        // Return the extracted field names as an array
        return Array.from(fieldNames);

    } catch (error) {
        console.error('Error fetching category fields:', error);
        throw error; // Re‑throw the error so the caller can handle it
    }
}

// function fillFieldsWithStaticValuesByNames(fieldNamesArray) {
//     const staticValues = {
//         type: 'Tablecloth',
//         brand: 'Everyday Home',
//         color: 'White',
//         style: 'Casual',
//         condition: 'Excellent - shows no sign of wear',
//         material: 'Cotton',
//         measurements: true,
//         weight: 1.5,
//         additionalDetails: 'Machine washable, includes 6 matching napkins',
//         length: 60,
//         width: 84,
//         height: 0,
//         usUkShoeSize: '8.5',
//         gender: "Women's",
//         model_name: 'Standard Acoustic',
//         model_number: 'AC-101',
//         case_type: 'Hard Case',
//         condition_of_case: 'Excellent condition - shows no sign of wear',
//         body_style: 'Dreadnought'
//     };

//     for (const fieldName of fieldNamesArray) {
//         if (!(fieldName in staticValues)) {
//             console.warn(`⚠️ No static value defined for field: ${fieldName}`);
//             continue;
//         }
//         const value = staticValues[fieldName];

//         // 1. Convert fieldName to UI label
//         let label = fieldName;
//         const specialLabels = {
//             'usUkShoeSize': 'US/UK Shoe Size',
//             'additionalDetails': 'Additional Details',
//             'model_name': 'Model Name',
//             'model_number': 'Model Number',
//             'body_style': 'Body Style',
//             'case_type': 'Case Type',
//             'condition_of_case': 'Condition of Case (if included)',
//             'measurements': 'Include Measurements?'
//         };
//         if (specialLabels[fieldName]) {
//             label = specialLabels[fieldName];
//         } else {
//             label = fieldName.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()).trim();
//             if (label === 'Length') label = 'Length (in)';
//             else if (label === 'Width') label = 'Width (in)';
//             else if (label === 'Height') label = 'Height (in)';
//             else if (label === 'Weight') label = 'Weight (lbs)';
//         }

//         // 2. Find the label element
//         const labels = Array.from(document.querySelectorAll('label.bp3-label'));
//         const targetLabel = labels.find(lbl => {
//             const text = lbl.innerText.trim();
//             return text === label || text.startsWith(label);
//         });
//         if (!targetLabel) {
//             console.warn(`❌ Could not find label "${label}" for field ${fieldName}`);
//             continue;
//         }

//         // 3. Find the associated input element
//         let element = targetLabel.querySelector('input, select, textarea');
//         if (!element) {
//             const next = targetLabel.nextElementSibling;
//             if (next && next.classList && next.classList.contains('Select')) element = next;
//         }
//         if (!element) {
//             const group = targetLabel.querySelector('.bp3-control-group');
//             if (group) element = group.querySelector('input');
//         }
//         if (!element && targetLabel.querySelector('.bp3-radio')) {
//             element = targetLabel; // will handle radio group later
//         }
//         if (!element) {
//             console.warn(`❌ Could not find element for label "${label}"`);
//             continue;
//         }

//         // 4. Set value depending on element type
//         if (element.tagName === 'LABEL' && element.querySelector('.bp3-radio')) {
//             // Radio group
//             const radios = element.querySelectorAll('.bp3-radio input[type="radio"]');
//             let found = false;
//             for (const radio of radios) {
//                 if (radio.value === value) {
//                     if (radio.type === 'radio') {
//                         radio.checked = true;
//                         radio.dispatchEvent(new Event('click', { bubbles: true }));
//                         radio.dispatchEvent(new Event('change', { bubbles: true }));
//                     }
//                     found = true;
//                     break;
//                 }
//             }
//             if (!found) console.warn(`Radio value "${value}" not found for ${fieldName}`);
//             else console.log(`✅ Filled radio group ${fieldName} = ${value}`);
//         }
//         else if (element.classList && element.classList.contains('Select')) {
//             // React‑Select
//             const control = element.querySelector('.Select-control');
//             if (control) {
//                 control.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
//                 control.dispatchEvent(new MouseEvent('click', { bubbles: true }));
//                 setTimeout(() => {
//                     const option = Array.from(document.querySelectorAll('.Select-option')).find(
//                         opt => opt.innerText.trim() === value
//                     );
//                     if (option) {
//                         option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
//                         option.dispatchEvent(new MouseEvent('click', { bubbles: true }));
//                     } else {
//                         console.warn(`React-Select option "${value}" not found for ${fieldName}`);
//                     }
//                 }, 100);
//                 console.log(`✅ Filled react-select ${fieldName} = ${value}`);
//             } else {
//                 console.warn(`No .Select-control for ${fieldName}`);
//             }
//         }
//         else {
//             // Standard input / select / textarea
//             if (element.type === 'checkbox' || element.type === 'radio') {
//                 element.checked = value === true || value === 'true';
//                 element.dispatchEvent(new Event('click', { bubbles: true }));
//                 element.dispatchEvent(new Event('change', { bubbles: true }));
//             } else if (element.tagName === 'SELECT') {
//                 const nativeSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
//                 nativeSetter.call(element, value);
//                 element.dispatchEvent(new Event('change', { bubbles: true }));
//             } else {
//                 const nativeSetter = element.tagName === 'TEXTAREA'
//                     ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
//                     : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
//                 nativeSetter.call(element, value);
//                 element.dispatchEvent(new Event('input', { bubbles: true }));
//                 element.dispatchEvent(new Event('change', { bubbles: true }));
//             }
//             console.log(`✅ Filled ${fieldName} = ${value}`);
//         }
//     }
//     console.log('Completed filling fields.');
// }

// async function analyzeProductFields(product, fieldNamesArray) {
//     // ------------------------------------------------------------
//     // 1. Build payload using the dynamic method
//     // ------------------------------------------------------------
//     function buildDynamicApiRequestPayload(product, fieldNamesArray) {
//         // Normalise the product structure
//         let item;
//         if (Array.isArray(product.result)) {
//             item = product.result[0];
//         } else if (product.result && product.result.inventory) {
//             item = product.result.inventory;
//         } else {
//             item = product;
//         }

//         const props = item.properties || {};
//         const attrs = item.attributes || {};

//         // Get up to two images
//         let images = [];
//         if (item.images && Array.isArray(item.images)) {
//             images = item.images.slice(0, 2).map(img => img.imagePath);
//         } else if (item.rawImages && Array.isArray(item.rawImages)) {
//             images = item.rawImages.slice(0, 2).map(img => img.imagePath);
//         }

//         // Build dynamic prompt
//         const fieldsList = fieldNamesArray.map(f => `"${f}"`).join(', ');
//         const prompt = `Analyze the product image(s) and return ONLY a JSON object with these fields: ${fieldsList}. Use appropriate values based on the visible product. For unknown fields use "Unknown". No markdown, no extra text, just the JSON object.`;

//         return {
//             IsJsonResponse: true,
//             ChatPurpose: "ReNu",
//             Texts: [prompt],
//             ImageUrls: images,
//             Properties: {
//                 chatPurpose: "System",
//                 segmentation: (props.processingSegmentation || "softlines").toLowerCase(),
//                 inventoryId: item.id || props.inventoryId,
//                 aiType: "detect",
//                 subjectType: "inventory",
//                 subjectItemId: item.id || props.inventoryId,
//                 chatSubPurpose: "ChannelAnalysis",
//                 processorCode: props.processorCode || "unknown",
//                 actor: props.processorCode || "unknown",
//                 appCode: "ReCommend",
//                 inventorySerialCode: item.serialCode || attrs.serialCode,
//                 title: props.title || attrs.title,
//                 brand: props.brand || attrs.brand,
//                 retailCategory: props.retailCategory || attrs.retailCategory,
//                 retailClass: props.retailClass || attrs.retailClass,
//                 retailSubCategory: props.retailSubCategory || attrs.retailSubCategory,
//                 size: props.size || attrs.size,
//                 condition: props.condition || attrs.condition
//             }
//         };
//     }

//     const requestPayload = buildDynamicApiRequestPayload(product, fieldNamesArray);

    
//     // ------------------------------------------------------------
//     // 3. Call the AI endpoint
//     // ------------------------------------------------------------
//     console.log("AI Request Payload:", JSON.stringify(requestPayload));

//     try {
//         const response = await fetch('https://tm-gen2-sbx-api-tenant-gwctx-app.azurewebsites.net/api/ai/chat3?Code=586a181d-98c6-4018-897a-67436d23214c&Format=json', {
//             method: 'POST',
//             headers: {
//                 'Content-Type': 'application/json'
//             },
//             body: JSON.stringify(requestPayload)
//         });

//         if (!response.ok) {
//             throw new Error(`HTTP error! status: ${response.status}`);
//         }

//         const responseJson = await response.json();
//         console.log('AI Response fields : ', responseJson);

//         // The AI should return a JSON object with the requested fields.
//         // It might be nested under responseJson.response or directly.
//         // const aiValues = responseJson.response || responseJson;

//         // // Optionally validate that aiValues contains all fields in fieldNamesArray
//         // for (const field of fieldNamesArray) {
//         //     if (!(field in aiValues)) {
//         //         console.warn(`AI response missing field: ${field}`);
//         //     }
//         // }

//         // return aiValues;
//     } catch (error) {
//         console.error('AI request failed:', error);
//         // Fallback: return an empty object or call scoring
//         return {};
//     }
// }



async function analyzeProductFields(product, fieldNamesArray) {
    // ------------------------------------------------------------
    // 1. Build payload (same as before)
    // ------------------------------------------------------------
    // function buildDynamicApiRequestPayload(product, fieldNamesArray) {
    //     let item;
    //     if (Array.isArray(product.result)) {
    //         item = product.result[0];
    //     } else if (product.result && product.result.inventory) {
    //         item = product.result.inventory;
    //     } else {
    //         item = product;
    //     }

    //     const props = item.properties || {};
    //     const attrs = item.attributes || {};

    //     let images = [];
    //     if (item.images && Array.isArray(item.images)) {
    //         images = item.images.slice(0, 2).map(img => img.imagePath);
    //     } else if (item.rawImages && Array.isArray(item.rawImages)) {
    //         images = item.rawImages.slice(0, 2).map(img => img.imagePath);
    //     }

    //     const fieldsList = fieldNamesArray.map(f => `"${f}"`).join(', ');
    //    const prompt = `Analyze the product image(s) and return ONLY a JSON object with these fields: ${fieldsList}. Use appropriate values based on the visible product. For unknown fields use "Unknown". No markdown, no extra text, just the JSON object.`;

    //     return {
    //         IsJsonResponse: true,
    //         ChatPurpose: "ReNu",
    //         Texts: [prompt],
    //         ImageUrls: images,
    //         Properties: {
    //             chatPurpose: "System",
    //             segmentation: (props.processingSegmentation || "softlines").toLowerCase(),
    //             inventoryId: item.id || props.inventoryId,
    //             aiType: "detect",
    //             subjectType: "inventory",
    //             subjectItemId: item.id || props.inventoryId,
    //             chatSubPurpose: "ChannelAnalysis",
    //             processorCode: props.processorCode || "unknown",
    //             actor: props.processorCode || "unknown",
    //             appCode: "ReCommend",
    //             inventorySerialCode: item.serialCode || attrs.serialCode,
    //             title: props.title || attrs.title,
    //             brand: props.brand || attrs.brand,
    //             retailCategory: props.retailCategory || attrs.retailCategory,
    //             retailClass: props.retailClass || attrs.retailClass,
    //             retailSubCategory: props.retailSubCategory || attrs.retailSubCategory,
    //             size: props.size || attrs.size,
    //             condition: props.condition || attrs.condition
    //         }
    //     };
    // }
    function buildDynamicApiRequestPayload(product, fieldNamesArray) {
    // Normalize product object (same as before)
    let item;
    if (Array.isArray(product.result)) {
        item = product.result[0];
    } else if (product.result && product.result.inventory) {
        item = product.result.inventory;
    } else {
        item = product;
    }

    const props = item.properties || {};
    const attrs = item.attributes || {};

    // Images (first two)
    let images = [];
    if (item.images && Array.isArray(item.images)) {
        images = item.images.slice(0, 2).map(img => img.imagePath);
    } else if (item.rawImages && Array.isArray(item.rawImages)) {
        images = item.rawImages.slice(0, 2).map(img => img.imagePath);
    }

    // ---- Build an enhanced, example‑style prompt ----
    const fieldsList = fieldNamesArray.map(f => `- ${f}`).join('\n');
    const prompt = `Analyze the product image(s) and return JSON.
Focus on the closest/main item only.
Fields to return:
${fieldsList}

Guidelines:
- title: ≤80 chars, include brand if visible.
- description: short sentence (<20 words) describing key features.
- condition: choose from New, LikeNew, Good, Fair, Poor. If unsure, use "Good".
- gender: Mens, Womens, Kids, Unisex, or Unknown.
- color: primary color(s) (e.g., "White/Black").
- measurements (length/width/height/weight): estimate numeric value in inches/lbs, otherwise "Unknown".
- type: specific (e.g., "Electric Guitar", "Tablecloth", "Running Shoes").
- brand: look for logos/text; if none, "Unknown".
- material: common term (Cotton, Leather, Wood, Plastic, Metal, etc.).
- style: concise descriptor (e.g., "Casual", "Traditional", "Modern").
- additionalDetails: short (<10 words) note on notable features.
- For any unknown field output exactly "Unknown".

Return ONLY a valid JSON object. No markdown, no extra text.`;

    // ---- Properties (enriched with more metadata) ----
    const properties = {
        chatPurpose: "System",
        segmentation: (props.processingSegmentation || "softlines").toLowerCase(),
        inventoryId: item.id || props.inventoryId,
        aiType: "detect",
        subjectType: "inventory",
        subjectItemId: item.id || props.inventoryId,
        chatSubPurpose: "ChannelAnalysis",
        processorCode: props.processorCode || "unknown",
        actor: props.processorCode || "unknown",
        appCode: "ReCommend",
        inventorySerialCode: item.serialCode || attrs.serialCode,
        title: props.title || attrs.title,
        brand: props.brand || attrs.brand,
        retailCategory: props.retailCategory || attrs.retailCategory,
        retailClass: props.retailClass || attrs.retailClass,
        retailSubCategory: props.retailSubCategory || attrs.retailSubCategory,
        size: props.size || attrs.size,
        condition: props.condition || attrs.condition,
        // Additional fields from the example request
        processorName: props.processorName || attrs.processorName || "",
        locationCode: props.locationCode || attrs.locationCode || "",
        appVersion: "1.64"  // optional
    };

    // Remove any undefined values to keep payload clean
    Object.keys(properties).forEach(key => {
        if (properties[key] === undefined) delete properties[key];
    });

    return {
        IsJsonResponse: true,
        ChatPurpose: "ReNu",
        Texts: [prompt],
        ImageUrls: images,
        Properties: properties
    };
}

    const requestPayload = buildDynamicApiRequestPayload(product, fieldNamesArray);

    // ------------------------------------------------------------
    // 2. Check images
    // ------------------------------------------------------------
    if (!requestPayload.ImageUrls || requestPayload.ImageUrls.length === 0) {
        console.warn("No images available for AI analysis; falling back to scoring/static.");
        return null;
    }

    // ------------------------------------------------------------
    // 3. Call AI endpoint
    // ------------------------------------------------------------
    // console.log("AI Request Payload:", JSON.stringify(requestPayload));

    try {
        const response = await fetch('https://tm-gen2-sbx-api-tenant-gwctx-app.azurewebsites.net/api/ai/chat3?Code=586a181d-98c6-4018-897a-67436d23214c&Format=json', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestPayload)
        });

        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

        const responseJson = await response.json();
        // console.log('AI Response fields:', responseJson);

        // Extract the values – they are inside result.chatResponse.responseText
        const chatResponse = responseJson.result?.chatResponse;
        if (!chatResponse || !chatResponse.success) {
            console.error('AI response unsuccessful', responseJson);
            return null;
        }

        // Parse the JSON string from responseText
        const aiValues = JSON.parse(chatResponse.responseText);
        // console.log('Parsed AI values:', aiValues);

        // Validate that all requested fields are present (fill missing with "Unknown")
        for (const field of fieldNamesArray) {
            if (!(field in aiValues)) {
                aiValues[field] = "Unknown";
            }
        }
        return aiValues;
    } catch (error) {
        console.error('AI request failed:', error);
        return null;
    }
}

// function fillFieldsWithDynamicValues(fieldNamesArray, valuesObject) {
//     for (const fieldName of fieldNamesArray) {
//         // Get value from the passed object instead of staticValues
//         const value = valuesObject[fieldName];
//         if (value === undefined) {
//             console.warn(`⚠️ No value provided for field: ${fieldName}`);
//             continue;
//         }

//         // ---------- Convert fieldName to UI label (same as before) ----------
//         let label = fieldName;
//         const specialLabels = {
//             'usUkShoeSize': 'US/UK Shoe Size',
//             'additionalDetails': 'Additional Details',
//             'model_name': 'Model Name',
//             'model_number': 'Model Number',
//             'body_style': 'Body Style',
//             'case_type': 'Case Type',
//             'condition_of_case': 'Condition of Case (if included)',
//             'measurements': 'Include Measurements?'
//         };
//         if (specialLabels[fieldName]) {
//             label = specialLabels[fieldName];
//         } else {
//             label = fieldName.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()).trim();
//             if (label === 'Length') label = 'Length (in)';
//             else if (label === 'Width') label = 'Width (in)';
//             else if (label === 'Height') label = 'Height (in)';
//             else if (label === 'Weight') label = 'Weight (lbs)';
//         }

//         // ---------- Find the label element ----------
//         const labels = Array.from(document.querySelectorAll('label.bp3-label'));
//         const targetLabel = labels.find(lbl => {
//             const text = lbl.innerText.trim();
//             return text === label || text.startsWith(label);
//         });
//         if (!targetLabel) {
//             console.warn(`❌ Could not find label "${label}" for field ${fieldName}`);
//             continue;
//         }

//         // ---------- Find the associated input element ----------
//         let element = targetLabel.querySelector('input, select, textarea');
//         if (!element) {
//             const next = targetLabel.nextElementSibling;
//             if (next && next.classList && next.classList.contains('Select')) element = next;
//         }
//         if (!element) {
//             const group = targetLabel.querySelector('.bp3-control-group');
//             if (group) element = group.querySelector('input');
//         }
//         if (!element && targetLabel.querySelector('.bp3-radio')) {
//             element = targetLabel; // handle radio group separately
//         }
//         if (!element) {
//             console.warn(`❌ Could not find element for label "${label}"`);
//             continue;
//         }

//         // ---------- Set value based on element type ----------
//         if (element.tagName === 'LABEL' && element.querySelector('.bp3-radio')) {
//             // Radio group
//             const radios = element.querySelectorAll('.bp3-radio input[type="radio"]');
//             let found = false;
//             for (const radio of radios) {
//                 if (radio.value === value) {
//                     radio.checked = true;
//                     radio.dispatchEvent(new Event('click', { bubbles: true }));
//                     radio.dispatchEvent(new Event('change', { bubbles: true }));
//                     found = true;
//                     break;
//                 }
//             }
//             if (!found) console.warn(`Radio value "${value}" not found for ${fieldName}`);
//             else console.log(`✅ Filled radio group ${fieldName} = ${value}`); // tayyab
//             nextPageFilled = 1;
//         }
//         else if (element.classList && element.classList.contains('Select')) {
//             // React‑Select
//             const control = element.querySelector('.Select-control');
//             if (control) {
//                 control.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
//                 control.dispatchEvent(new MouseEvent('click', { bubbles: true }));
//                 setTimeout(() => {
//                     const option = Array.from(document.querySelectorAll('.Select-option')).find(
//                         opt => opt.innerText.trim() === value
//                     );
//                     if (option) {
//                         option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
//                         option.dispatchEvent(new MouseEvent('click', { bubbles: true }));
//                     } else {
//                         console.warn(`React-Select option "${value}" not found for ${fieldName}`);
//                     }
//                 }, 100);
//                 console.log(`✅ Filled react-select ${fieldName} = ${value}`);
//                 nextPageFilled = 1;
//             } else {
//                 console.warn(`No .Select-control for ${fieldName}`);
//             }
//         }
//         else {
//             // Standard input / select / textarea / checkbox
//             if (element.type === 'checkbox' || element.type === 'radio') {
//                 element.checked = value === true || value === 'true';
//                 element.dispatchEvent(new Event('click', { bubbles: true }));
//                 element.dispatchEvent(new Event('change', { bubbles: true }));
//             } else if (element.tagName === 'SELECT') {
//                 const nativeSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
//                 nativeSetter.call(element, value);
//                 element.dispatchEvent(new Event('change', { bubbles: true }));
//             } else {
//                 const nativeSetter = element.tagName === 'TEXTAREA'
//                     ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
//                     : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
//                 nativeSetter.call(element, value);
//                 element.dispatchEvent(new Event('input', { bubbles: true }));
//                 element.dispatchEvent(new Event('change', { bubbles: true }));
//             }
//             console.log(`✅ Filled ${fieldName} = ${value}`);
//             nextPageFilled = 1;
//         }
//     }
//     console.log('Completed filling fields.');
// }

async function fillFormFromConfigAndValues(configJson, fieldNamesArray, valuesObject, selectors = {}) {
    // Default selectors for Upright Labs (BlueprintJS + React-Select)
    const defaultSelectors = {
        labelClass: 'label.bp3-label',
        radioClass: '.bp3-radio',
        selectControlClass: '.Select-control',
        optionClass: '.Select-option',
        controlGroupClass: '.bp3-control-group'
    };
    const sel = { ...defaultSelectors, ...selectors };

    // 1. Build mapping: variable_name -> UI label and type (completely dynamic from config)
    const fieldMap = new Map();
    if (configJson.templates && Array.isArray(configJson.templates)) {
        for (const template of configJson.templates) {
            if (template.form && Array.isArray(template.form)) {
                for (const field of template.form) {
                    const varName = field.variable_name;
                    const label = field.props?.label || '';
                    const type = field.type;
                    if (varName && label) fieldMap.set(varName, { label, type });
                }
            }
        }
    }

    if (fieldMap.size === 0) {
        console.warn('No fields found in config');
        return;
    }

    // 2. Helper: set React-controlled input value (no hardcoded labels)
    function setReactValue(element, value) {
        if (element.type === 'checkbox' || element.type === 'radio') {
            element.checked = value === true || value === 'true';
            element.dispatchEvent(new Event('click', { bubbles: true }));
            element.dispatchEvent(new Event('change', { bubbles: true }));
            return;
        }
        if (element.tagName === 'SELECT') {
            const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
            setter.call(element, value);
            element.dispatchEvent(new Event('change', { bubbles: true }));
            return;
        }
        const setter = element.tagName === 'TEXTAREA'
            ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
            : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(element, value);
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // 3. Locate UI element by label using the provided selectors
    function findElementByLabel(labelText) {
        const labels = Array.from(document.querySelectorAll(sel.labelClass));
        const target = labels.find(lbl => {
            const text = lbl.innerText.trim();
            return text === labelText || text.startsWith(labelText);
        });
        if (!target) return null;
        let el = target.querySelector('input, select, textarea');
        if (el) return el;
        const next = target.nextElementSibling;
        if (next && next.matches(sel.selectControlClass)) return next;
        const group = target.querySelector(sel.controlGroupClass);
        if (group) return group.querySelector('input');
        if (target.querySelector(sel.radioClass)) return target;
        return null;
    }

    // 4. Handle radio group
    function setRadioGroup(labelEl, value) {
        const radios = labelEl.querySelectorAll(`${sel.radioClass} input[type="radio"]`);
        for (const radio of radios) {
            if (radio.value === value) {
                setReactValue(radio, true);
                return true;
            }
        }
        console.warn(`Radio value "${value}" not found`);
        return false;
    }

    // 5. Handle react-select
    function setReactSelect(container, value) {
        const control = container.querySelector(sel.selectControlClass);
        if (!control) return false;
        control.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        control.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        setTimeout(() => {
            const option = Array.from(document.querySelectorAll(sel.optionClass)).find(
                opt => opt.innerText.trim() === value
            );
            if (option) {
                option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
                option.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            } else {
                console.warn(`React-Select option "${value}" not found`);
            }
        }, 100);
        return true;
    }

    // 6. Loop over requested fields and fill
    for (const varName of fieldNamesArray) {
        const value = valuesObject[varName];
        if (value === undefined) {
            console.warn(`No value provided for field ${varName}`);
            continue;
        }
        const fieldInfo = fieldMap.get(varName);
        if (!fieldInfo) {
            console.warn(`No label mapping for variable "${varName}" in config`);
            continue;
        }
        const label = fieldInfo.label;
        const element = findElementByLabel(label);
        if (!element) {
            // console.warn(`❌ Could not find element for label "${label}" (var: ${varName})`);
            continue;
        }
        if (element.tagName === 'LABEL' && element.querySelector(sel.radioClass)) {
            setRadioGroup(element, value);
            // console.log(`✅ Filled radio group ${varName} = ${value}`);
            nextPageFilled = 1;
        } else if (element.matches && element.matches(sel.selectControlClass)) {
            setReactSelect(element, value);
            // console.log(`✅ Filled react-select ${varName} = ${value}`);
            nextPageFilled = 1;
        } else {
            setReactValue(element, value);
            // console.log(`✅ Filled ${varName} = ${value}`);
            nextPageFilled = 1;
        }
    }
    console.log('Form filling completed.');
}

// end 

// =====================================================
// ✅ Serial detection
// =====================================================
function findSerialCodeInUrl() {
  return new URLSearchParams(window.location.search).get("serialCode");
}
function findSerialCodeInHash() {
  const hash = window.location.hash || "";
  const idx = hash.indexOf("serialCode=");
  if (idx === -1) return null;
  return decodeURIComponent(hash.substring(idx + "serialCode=".length).split("&")[0]);
}
function findSerialCodeInPage() {
  const match = (document.body?.innerText || "").match(/\b(?:UPS|TST)\d{6,}\b/i);
  return match ? match[0].toUpperCase() : null;
}
function getSerialCode() {
  return findSerialCodeInUrl() || findSerialCodeInHash() || findSerialCodeInPage();
}

async function detectAndStoreSerial() {
  const serial = findSerialCodeInPage();
  if (!serial) { console.log("[Upright Autofill] No UPS serial found."); return; }
  console.log("[Upright Autofill] Detected UPS serial:", serial);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ lastDetectedSerial: serial, lastDetectedUrl: window.location.href, lastDetectedAt: Date.now() });
  }
}

function watchForSerialAndStore() {
  try {
    let stored = false;
    const tryStore = async () => {
      try {
        if (stored) return;
        const serial = findSerialCodeInPage();
        if (!serial) return;
        stored = true;
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          await chrome.storage.local.set({ lastDetectedSerial: serial, lastDetectedUrl: window.location.href, lastDetectedAt: Date.now() });
        }
      } catch (err) { console.error("[Upright Autofill] Error storing serial:", err); }
    };
    tryStore();
    const obs = new MutationObserver(() => tryStore());
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => obs.disconnect(), 30000);
  } catch (err) { console.error("[Upright Autofill] Error in watchForSerialAndStore:", err); }
}

function logSelectOptions(labelText) {
  const el = findFieldByAnyLabel(labelText);
  if (!el || el.tagName.toLowerCase() !== "select") { console.warn("No select found for:", labelText); return; }
  console.table(Array.from(el.options).map(o => ({ text: o.textContent.trim(), value: o.value })));
}

try { watchForSerialAndStore(); } catch (err) { console.error("[Upright Autofill] Failed to start serial watcher:", err); }

// =====================================================
// ✅ Auto-run on page load
// =====================================================
// window.addEventListener("load", () => {
//   setTimeout(async () => {
//     try {
//       const serial = getSerialCode();
//       if (!serial) { console.log("[Upright Autofill] No serial found on page."); return; }
//       console.log("[Upright Autofill] Auto-detected serial:", serial);
//       fillSerialField(serial);
//       await autofill(serial);
//     } catch (err) {
//       console.error("[Upright Autofill] Auto-fill on page load failed:", err);
//     }
//   }, 1500);
// });

window.addEventListener("load", () => {
  let _autoFillRunning = false;
  let _autoFillDone = false;
  currentSerial = null;
  selectedCategoryId = null;
  nextPageFilled = null;
  catFieldsJson= null

  async function tryAutoFill() {
    if (_autoFillDone || _autoFillRunning) return;

    const serial = getSerialCode();
    if (!serial) return; // no serial yet, wait next tick

    _autoFillRunning = true;
    try {
      fillSerialField(serial);
      const result = await autofill(serial);

      // Stop retrying only if at least one field was filled
      // console.log("[Upright Autofill] 📋 T Filled fields:", JSON.stringify(result?.report?.filled));
      // console.log("[Upright Autofill] ❌ T Not in UI:", JSON.stringify(result?.report?.notFoundInUI));
      // console.log("[Upright Autofill] ⚠️ T Missing value:", JSON.stringify(result?.report?.missingValue));


     if (result?.report?.filled?.some(f => f.toLowerCase().includes("brand"))) {
        _autoFillDone = true;
        clearInterval(_retryInterval);
        // console.log("[Upright Autofill] ✅ Auto-fill complete, stopping retries.");
        //_autoFillDone = true;
        //clearInterval(_retryInterval);
        // console.log("[Upright Autofill] ✅ Auto-fill complete, stopping retries.");
      } else {
        console.log("[Upright Autofill] ⚠️ No fields filled yet, will retry...");
      }
    } catch (err) {
      console.warn("[Upright Autofill] Retry failed:", err.message);
    } finally {
      _autoFillRunning = false;
    }
  }

  // Start after 1.5s, then retry every 1s until fields are filled
  const _retryInterval = setTimeout(() => {
    tryAutoFill();
    const interval = setInterval(() => {
      if (_autoFillDone) { clearInterval(interval); return; }
      tryAutoFill();
    }, 1000);

    // Hard stop after 30s to avoid infinite loop
    setTimeout(() => {
      clearInterval(interval);
      if (!_autoFillDone) console.warn("[Upright Autofill] ⏱️ Auto-fill timed out after 30s.");
    }, 30000);
  }, 1500);
});

// =====================================================
// ✅ Main autofill function
// =====================================================
async function autofill(serialCode) {
  try {
    const product = await fetchDraftProduct(serialCode);
    const FIELD_MAP = await getFieldMapFromAPI();

    const report = { filled: [], notFoundInUI: [], missingValue: [], requiredMissing: [] };

    for (const field of FIELD_MAP) {
      try {
        const el = field.labels ? findFieldByAnyLabel(field.labels) : findFieldByAnyLabel(field.label);
        const displayName = field.label || (field.labels ? field.labels[0] : "Unknown Field");

        if (!el) { report.notFoundInUI.push(displayName); continue; }

        var brand_name = product.attributes?.brand_name ;
          var brand = product.attributes?.brand ;

          if(brand=="Unknown")
          {
             product.attributes = { brand: brand_name };
          }
           //console.log("✅ brand:",product.attributes?.brand );

        // Get value, prioritizing brand_name if needed
     let value = getMappedValue(product, field);
         //console.log("✅ aa Filled value:",product);

          //console.log("✅ brand_name:",product.attributes?.brand_name );
          


     if (value === null || value === undefined || value === "") {
       if (['brand', 'brand name'].includes(field.label || field.labels?.[0] || 'unknown')) {
         value = product.attributes?.brand_name || product.attributes?.brand || '';

         

       }
     }

        if (value === undefined || value === null || value === "") {
          report.missingValue.push(displayName);
          if (field.required) report.requiredMissing.push(displayName);
          continue;
        }

        if (field.optionMap) value = applyOptionMap(value, field.optionMap);
        if (field.transform) value = field.transform(value, product);

        let didSet = false;
        if (field.setValue) didSet = await field.setValue(el, value, product);
        else if (field.type === "checkbox") didSet = setCheckboxValue(el, value);
        else if (field.type === "select") didSet = setSelectByBestMatch(el, value);
        else didSet = setFieldValue(el, value, "input");

        if (didSet) report.filled.push(displayName);
        else { report.missingValue.push(displayName); if (field.required) report.requiredMissing.push(displayName); }

      } catch (fieldErr) {
        console.error(`[Upright Autofill] Error filling "${field.label || field.labels?.[0]}":`, fieldErr);
        report.notFoundInUI.push(field.label || field.labels?.[0] || "unknown");
      }
    }

    // ✅ Fill Category (react-select — handled separately)
    const catFilled = await autofillCategory(product);
    if (catFilled) report.filled.push("Category");
    else report.notFoundInUI.push("Category");

    console.group("📌 Upright Autofill Report");
    console.log("✅ Filled:", report.filled);
    console.log("❌ Not Found in UI:", report.notFoundInUI);
    console.log("⚠️ Missing Value:", report.missingValue);
    console.log("🚨 Required Missing:", report.requiredMissing);
    console.groupEnd();

    return {
      productSummary: { serialCode: product.serialCode, title: product.title || product.attributes?.title, condition: product.attributes?.condition },
      report,
      rawProduct: product
    };
  } catch (err) {
    console.error("[Upright Autofill] Autofill failed:", err);
    throw err;
  }
}

function applyOptionMap(value, optionMap) {
  if (!value || !optionMap) return value;
  const normalized = normalizeOptionText(value);
  for (const finalValue in optionMap) {
    const synonyms = optionMap[finalValue];
    const list = Array.isArray(synonyms) ? synonyms : [synonyms];
    for (const s of list) {
      if (normalized.includes(normalizeOptionText(s))) return finalValue;
    }
  }
  return value;
}

function fillSerialField(serial) {
  try {
    const serialEl = findFieldByLabelText("Serial Code") || findFieldByLabelText("Serial") || findFieldByLabelText("UPS");
    if (serialEl) { setNativeValue(serialEl, serial); console.log("[Upright Autofill] Serial filled:", serial); }
    else console.log("[Upright Autofill] Serial field not found.");
  } catch (err) { console.error("[Upright Autofill] Error filling serial field:", err); }
}

// =====================================================
// ✅ Message listener (popup)
// =====================================================
if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    try {
      if (msg.type === "DETECT_SERIAL") {
        try { sendResponse({ success: true, serial: findSerialCodeInPage() }); }
        catch (err) { sendResponse({ success: false, error: err?.message || String(err) }); }
        return true;
      }

      if (msg.type === "AUTOFILL_FROM_SERIAL") {
        (async () => {
          try {
            const product = await fetchDraftProduct(msg.serialCode);
            await applyFieldMapAndFill(product);
            const catFilled = await autofillCategory(product);
            sendResponse({ success: true, attributes: product.attributes || {}, categoryFilled: catFilled });
          } catch (err) {
            console.error("[Upright Autofill] Error in autofill from popup:", err);
            sendResponse({ success: false, error: err?.message || String(err) });
          }
        })();
        return true;
      }
    } catch (err) {
      sendResponse({ success: false, error: "Extension error: " + (err?.message || String(err)) });
      return true;
    }
  });
}

// loader


function showCategoryLoader() {
  if (document.getElementById("__uaf_loader")) return;
  const div = document.createElement("div");
  div.id = "__uaf_loader";
  div.style.cssText = `
    position:fixed; bottom:24px; right:24px; z-index:999999;
    background:rgba(15,20,40,0.95); color:#e9ecff;
    padding:12px 18px; border-radius:12px;
    font-family:system-ui,sans-serif; font-size:13px;
    border:1px solid rgba(124,92,255,0.5);
    box-shadow:0 4px 20px rgba(0,0,0,0.4);
    display:flex; align-items:center; gap:10px;
  `;
  div.innerHTML = `
    <div style="width:14px;height:14px;border:2px solid rgba(124,92,255,0.3);border-top-color:#7c5cff;border-radius:50%;animation:__uaf_spin 0.7s linear infinite;"></div>
    <span>Selecting category...</span>
  `;
  const style = document.createElement("style");
  style.textContent = `@keyframes __uaf_spin { to { transform: rotate(360deg); } }`;
  document.head.appendChild(style);
  document.body.appendChild(div);
}

function hideCategoryLoader(message = "✅ Category selected") {
  const div = document.getElementById("__uaf_loader");
  if (!div) return;
  div.querySelector("div").style.cssText = "display:none";
  div.querySelector("span").textContent = message;
  div.style.borderColor = "rgba(45,212,191,0.5)";
  setTimeout(() => div.remove(), 2000);
}
