/**
 * Portal content script for Upright Autofill extension.
 * Receives API configuration from portal pages and stores it in chrome.storage.
 * Also downloads field mapping configuration from the current site.
 */
(function () {
  console.log("[Upright Autofill] Portal content script running...");

  /**
   * Downloads field mapping from current site and stores in chrome.storage.
   * Extracts base URL from window.location (e.g., https://retail.gwctx.org)
   * and downloads from {baseUrl}/Data/GetSiteConfig?path=/cards/mapping.json
   */
  async function downloadAndStoreMapping() {
    try {
      // Extract base URL from current page
      const baseUrl = `${window.location.protocol}//${window.location.host}`;
      const url = `${baseUrl}/Data/GetSiteConfig?path=/chrome_extension/mapping.json`;

      console.log("[Upright Autofill] 📥 Downloading field mapping from:", url);

      const res = await fetch(url, {
        method: "GET",
        headers: {
          "Content-Type": "application/json"
        }
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }

      const data = await res.json();
      const fieldMap = data.fieldMap || [];

      // Store raw mapping data in chrome.storage with the site URL
      await chrome.storage.local.set({
        fieldMapData: fieldMap,
        fieldMapLastUpdated: Date.now(),
        fieldMapSourceUrl: baseUrl
      });

      console.log("[Upright Autofill] ✅ Field mapping downloaded and stored:", fieldMap.length, "fields from", baseUrl);
      
      return fieldMap;
    } catch (err) {
      console.error("[Upright Autofill] ❌ Failed to download mapping from site:", err);
      throw err;
    }
  }

  /**
   * Check if we need to download fresh mapping
   */
  async function checkAndDownloadMapping() {
    try {
      const currentBaseUrl = `${window.location.protocol}//${window.location.host}`;
      const stored = await chrome.storage.local.get(['fieldMapData', 'fieldMapLastUpdated', 'fieldMapSourceUrl']);
      
      const ONE_DAY = 24 * 60 * 60 * 1000;
      const age = stored.fieldMapLastUpdated ? Date.now() - stored.fieldMapLastUpdated : Infinity;
      const isSameSite = stored.fieldMapSourceUrl === currentBaseUrl;
      
      // Only download if mapping is old (>1 day) or from different site
      if (!stored.fieldMapData || !isSameSite || age > ONE_DAY) {
        console.log("[Upright Autofill] Downloading fresh mapping...");
        await downloadAndStoreMapping();
      } else {
        console.log("[Upright Autofill] Using existing mapping (age:", Math.round(age / 1000 / 60), "minutes)");
      }
    } catch (err) {
      console.warn("[Upright Autofill] Could not download mapping (will use stored/local fallback):", err.message);
    }
  }

  // Receive config from page context
  window.addEventListener("message", async (event) => {
    try {
    if (event.origin !== window.location.origin) return;

      const data = event.data;
      if (!data || data.type !== "UPRIGHT_AUTOFILL_CONFIG") return;

      const { apiBaseUrl, apiKey } = data;
      if (!apiBaseUrl || !apiKey) return;

      const current = await chrome.storage.local.get(["API_BASE_URL", "API_KEY"]);

      const same =
        current.API_BASE_URL === apiBaseUrl &&
        current.API_KEY === apiKey;

      if (same) {
        console.log("[Upright Autofill] Config unchanged ✅ (no storage update)");
        // Still check if we need to download mapping
        await checkAndDownloadMapping();
        return;
      }

      await chrome.storage.local.set({
        API_BASE_URL: apiBaseUrl,
        API_KEY: apiKey,
        CONFIG_SOURCE: "portal",
        CONFIG_SAVED_AT: Date.now()
      });

      console.log("[Upright Autofill] ✅ Config updated:", apiBaseUrl);
      
      // Download field mapping from current site
      await checkAndDownloadMapping();
    } catch (err) {
      console.error("[Upright Autofill] Failed to store portal config:", err);
    }
  });

  // Inject portal-inject.js into page context
  const s = document.createElement("script");
  s.src = chrome.runtime.getURL("portal-inject.js");
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
})();
