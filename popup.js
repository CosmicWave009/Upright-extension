/**
 * Popup script for Upright Autofill extension.
 * Handles serial detection, API calls, and attribute display.
 */

// Choose storage type:
// Session storage (clears when Chrome closes)
const STORAGE = chrome.storage.session;

// Permanent storage (uncomment if you want persistence across Chrome restarts)
// const STORAGE = chrome.storage.local;

/**
 * Helper functions for Chrome storage API with Promise wrappers.
 */
function storageSet(obj) {
  return new Promise((resolve) => STORAGE.set(obj, resolve));
}

function storageGet(keys) {
  return new Promise((resolve) => STORAGE.get(keys, resolve));
}

function storageRemove(keys) {
  return new Promise((resolve) => STORAGE.remove(keys, resolve));
}

document.addEventListener("DOMContentLoaded", async () => {
  const serialInput = document.getElementById("serial");
  const msg = document.getElementById("msg");
  const badge = document.getElementById("statusBadge");

  // Load previously saved data (persists across popup close)
  const { lastSerial, lastAttributes, savedAt } = await storageGet([
    "lastSerial",
    "lastAttributes",
    "savedAt"
  ]);

  if (lastSerial) serialInput.value = lastSerial;

  if (lastAttributes) {
    renderAttributes(lastAttributes);

    const secondsAgo = savedAt ? Math.round((Date.now() - savedAt) / 1000) : null;
    msg.textContent = secondsAgo !== null
      ? `Showing last fetched attributes (${secondsAgo}s ago).`
      : "Showing last fetched attributes.";
    badge.textContent = "Loaded";
  } else {
    msg.textContent = "Ready. Click Autofill to fetch + fill.";
    badge.textContent = "Ready";
  }

  // Try to detect UPS serial from current page and overwrite if found
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    chrome.tabs.sendMessage(tab.id, { type: "DETECT_SERIAL" }, async (resp) => {
      if (chrome.runtime.lastError) {
        console.warn("Detect serial error:", chrome.runtime.lastError.message);
        return;
      }

      if (resp?.success && resp.serial) {
        serialInput.value = resp.serial;

        // Store detected serial so it remains after popup closes
        await storageSet({
          lastSerial: resp.serial,
          savedAt: Date.now()
        });

        msg.textContent = `Detected serial: ${resp.serial}`;
        badge.textContent = "Detected";
      }
    });
  } catch (e) {
    console.warn("Could not detect serial from active tab:", e);
  }
});

document.getElementById("fillBtn").addEventListener("click", async () => {
  const serialInput = document.getElementById("serial");
  const msg = document.getElementById("msg");
  const badge = document.getElementById("statusBadge");
  const fillBtn = document.getElementById("fillBtn");

  const serialCode = serialInput.value.trim();
  if (!serialCode) {
    msg.textContent = "Please enter a serial code (UPS...).";
    badge.textContent = "Missing serial";
    return;
  }

  msg.textContent = "Fetching attributes & filling form...";
  badge.textContent = "Working";
  fillBtn.disabled = true;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    chrome.tabs.sendMessage(
      tab.id,
      { type: "AUTOFILL_FROM_SERIAL", serialCode },
      (response) => {
        fillBtn.disabled = false;

        if (chrome.runtime.lastError) {
          msg.textContent = "❌ " + chrome.runtime.lastError.message;
          badge.textContent = "Error";
          return;
        }

        if (!response?.success) {
          msg.textContent = "❌ Autofill failed: " + (response?.error || "Unknown error");
          badge.textContent = "Error";
          return;
        }

        const attrs = response.attributes || {};
        renderAttributes(attrs);

        msg.textContent = "✅ Filled mapped fields. Attributes loaded below.";
        badge.textContent = "Done";

        // Persist data so popup remembers after close
        storageSet({
          lastSerial: serialCode,
          lastAttributes: attrs,
          savedAt: Date.now()
        });
      }
    );
  } catch (err) {
    fillBtn.disabled = false;
    msg.textContent = "❌ " + (err?.message || String(err));
    badge.textContent = "Error";
  }
});

// ------------------ Rendering ------------------

/**
 * Renders product attributes in the popup UI.
 * Filters and displays only relevant attributes.
 */
function renderAttributes(attributes) {
  const attrsBlock = document.getElementById("attrsBlock");
  const attrList = document.getElementById("attrList");
  const attrCount = document.getElementById("attrCount");

  // Only show these keys
  const keysToShow = [
    "description",
    "brand",
    "brand_name",
    "model",
    "size",
    "product_color",
    "gender",
    "condition",
    "materials",
    "weight",
    "dimensions",
    "new_price",
    "used_price",
    "thrift_price",
  ];

  const filtered = {};

  for (const k of keysToShow) {
    const v = attributes?.[k];

    // Skip blanks and N/A
    if (v === undefined || v === null) continue;
    if (typeof v === "string" && (!v.trim() || v.trim().toLowerCase() === "n/a")) continue;

    filtered[k] = v;
  }

  // If dimensions exists, show as string too
  if (filtered.dimensions && typeof filtered.dimensions === "object") {
    const d = filtered.dimensions;
    filtered.dimensions = `${d.length ?? "-"} x ${d.width ?? "-"} x ${d.height ?? "-"}`;
  }

  // If brand missing but brand_name exists, show brand as brand_name
  if (!filtered.brand && filtered.brand_name) filtered.brand = filtered.brand_name;

  const entries = Object.entries(filtered);

  attrCount.textContent = `${entries.length} fields`;
  attrList.innerHTML = "";

  if (!entries.length) {
    attrsBlock.style.display = "block";
    attrList.innerHTML = `<div class="item"><div class="val">No attributes found for the selected keys.</div></div>`;
    return;
  }

  for (const [key, value] of entries) {
    let displayHtml;
    let copyText;

    if (Array.isArray(value)) {
      // Format array values as a styled list
      copyText = value.join(", ");
      const arrayItems = value.map(item => 
        `<div class="array-item">• ${escapeHtml(String(item))}</div>`
      ).join("");
      displayHtml = `<div class="array-container">${arrayItems}</div>`;
    } else if (typeof value === "string") {
      copyText = value;
      displayHtml = escapeHtml(value);
    } else {
      copyText = JSON.stringify(value, null, 2);
      displayHtml = escapeHtml(copyText);
    }

    const item = document.createElement("div");
    item.className = "item";

    item.innerHTML = `
      <div class="itemTop">
        <div class="key">${escapeHtml(key.replace(/_/g, " "))}</div>
        <button class="copyBtn" data-copy="${escapeAttr(copyText)}">Copy</button>
      </div>
      <div class="val">${displayHtml}</div>
    `;

    item.querySelector(".copyBtn").addEventListener("click", async (e) => {
      const textToCopy = e.currentTarget.getAttribute("data-copy") || "";
      await navigator.clipboard.writeText(textToCopy);
      const old = e.currentTarget.textContent;
      e.currentTarget.textContent = "Copied ✓";
      setTimeout(() => (e.currentTarget.textContent = old), 900);
    });

    attrList.appendChild(item);
  }

  attrsBlock.style.display = "block";
}

/**
 * Clear button handler - removes saved data from storage.
 */
document.getElementById("clearBtn").addEventListener("click", async () => {
  await storageRemove(["lastSerial", "lastAttributes", "savedAt"]);
  document.getElementById("attrList").innerHTML = "";
  document.getElementById("attrsBlock").style.display = "none";
  document.getElementById("msg").textContent = "Cleared saved attributes.";
  document.getElementById("statusBadge").textContent = "Ready";
});

/**
 * Escapes HTML special characters to prevent XSS.
 */
function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
/**
 * Escapes HTML attributes including newlines.
 */function escapeAttr(s) {
  return escapeHtml(s).replaceAll("\n", "&#10;");
}
