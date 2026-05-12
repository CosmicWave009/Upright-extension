# Upright Autofill Extension - Agent Instructions

This agent handles complex, stateful form automation and data enrichment.

## 🚀 Workflow & Execution Order (Critical)
1.  **Prerequisite: API Configuration:** The external **Portal** *must* be visited first. The agent relies on the Portal to write the `API_BASE_URL` and `API_KEY` to `chrome.storage.local`.
2.  **Trigger:** The agent continuously monitors the DOM for the serial code (detecting via URL query params `?serialCode=` or hash `#serialCode=`).
3.  **Core Logic:** Upon detection, the process must run:
    *   `fetch(API_BASE_URL/inventory/list?...)` $\rightarrow$ Get Product Data.
    *   `getFieldMapFromAPI()` $\rightarrow$ Determine Form Mappings (Uses stored/local `mapping.json`).
    *   Loop through fields $\rightarrow$ `setFieldValue()` / `setSelectByBestMatch()` (Must dispatch `input` and `change` events).
    *   `autofillCategory()` $\rightarrow$ Call ML API/Fallback Scoring.
    *   **Final Step:** Manually trigger the Autofill button click.

## 🧩 Key Code & Process Quirks
*   **DOM Interaction Event:** Always dispatch both `Event("input", { bubbles: true })` and `Event("change", { bubbles: true })` after setting a field value to ensure SPAs register the change correctly.
*   **Serial Detection Priority:** The search order is:
    1.  URL Query Params (`?serialCode=...`)
    2.  URL Hash (`#serialCode=...`)
    3.  Page Body Pattern Match (`\b(?:UPS|TST)\d{6,}\b`)
*   **Fallback Logic (High Signal):** The ML category assignment must fall back to the robust scoring algorithm using `categories.json` if the Azure API call fails or returns an unusable result.

## ⚙️ Tools & Artifacts
*   **Data Definitions:**
    *   `mapping.json`: Links API attributes to UI field labels.
    *   `categories.json`: Source for fallback category scoring.
*   **External API Details:**
    *   **ML Endpoint:** `https://tm-gen2-sbx-api-tenant-gwctx-app.azurewebsites.net/api/ai/chat3...`
    *   **Inventory API:** Requires `API_BASE_URL` to form the endpoint: `${API_BASE_URL}/inventory/list?serialCodes=...&ApiKey=...`
*   **Local Development:** To test backend logic, run the local API server: `cd local-api && node server.js`