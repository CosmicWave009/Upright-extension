/**
 * Portal inject script for Upright Autofill extension.
 * Reads API config from portal page localStorage and sends it to content script.
 */
(function () {
  function readConfig() {
    // Read from localStorage instead of window globals
    const apiBaseUrl = 
      localStorage.getItem('tmiEndpoint') || 
      localStorage.getItem('tmiEndPoint');

    const apiKey = 
      localStorage.getItem('tmiApiKey');

    return { apiBaseUrl, apiKey };
  }

  function sendIfReady() {
    const cfg = readConfig();

    if (cfg.apiBaseUrl && cfg.apiKey) {
      window.postMessage(
        { type: "UPRIGHT_AUTOFILL_CONFIG", ...cfg },
        window.location.origin
      );
      return true;
    }
    return false;
  }

  // Try immediately
  if (sendIfReady()) return;

  // Retry because portal may set values later
  const start = Date.now();
  const timer = setInterval(() => {
    if (sendIfReady()) clearInterval(timer);
    if (Date.now() - start > 30000) clearInterval(timer);
  }, 500);
})();
