# Upright Autofill Extension – Usage & Debugging

## Quick Start (Users)
1. Open the **portal** first so the extension can load API config (endpoint + API key).
2. From the portal, click the link/button that **redirects to Upright**.
3. On the Upright page, open the extension popup and click **Autofill**.

> Why the portal step is required: the extension reads API settings from the portal and stores them in Chrome storage. If users go directly to Upright without visiting the portal, the extension can’t read the API config and will error.

---

## Redirect Requirement (Portal → Upright)
To prevent errors when users skip the portal, ensure the portal always redirects users into Upright with a serial code. The extension supports these entry methods:

- **Query string**: `?serialCode=UPS123456`
- **Hash**: `#serialCode=UPS123456`
- **Page body**: any visible text like `UPS123456`

If the serial is present, the extension will attempt to auto-detect and autofill.

---

## How to Use (Step-by-step)
1. Visit the portal and login.
2. Use the portal action to open Upright (this stores API config).
3. Verify the Upright page contains a `UPS...` or `TST...` serial.
4. Click the extension icon → **Autofill**.
5. If needed, copy any missing fields from the Attributes list in the popup.

---

## Debugging
### 1) Content Script Logs (Upright page)
- Open Chrome DevTools on the Upright page (F12 → Console).
- Look for logs starting with **[Upright Autofill]**.

### 2) Popup Logs
- Right‑click the extension icon → **Inspect popup**.

### 3) Storage Checks
- DevTools → **Application** → **Storage** → **Extension Storage**.
- Verify these keys exist:
  - `API_BASE_URL`
  - `API_KEY`
  - `CONFIG_SOURCE` (should be `portal`)

### 4) Local API (Dev Only)
```text
cd local-api
node server.js
```
Then update the API URL in the content script if you are testing locally.

---

## Common Errors & Fixes
### Error: “API config missing. Please open portal first”
**Cause:** User went directly to Upright, so the portal never stored the API endpoint and key.

**Fix:**
1. Go to the portal first.
2. Use the portal link/button to open Upright.
3. Retry Autofill.

### Error: “HTTP 401/403”
**Cause:** Invalid or missing API key.

**Fix:**
- Confirm portal is sending the correct API key.
- Clear extension storage and reload the portal.

### Error: “No UPS serial found”
**Cause:** The page doesn’t contain a serial code.

**Fix:**
- Ensure the portal redirects with `?serialCode=UPS...` or `#serialCode=UPS...`.
- Or make sure the serial is visible on the Upright page.

---

## Updating the Portal
If your portal uses different global variables for the API config, update these in [portal-inject.js](portal-inject.js):
- `window.tmiEndPoint`
- `window.tmiApiKey`

---

## Support Checklist
When reporting a bug, include:
- The page URL
- Serial code used
- Screenshot of DevTools Console
- Popup error message
- Whether the portal was opened first
