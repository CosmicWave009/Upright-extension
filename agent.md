# ⚡ Upright Draft Autofill Agent Module

This module provides advanced automation capabilities to streamline data entry across multiple partner platforms. It intercepts product data retrieved from an external inventory API and intelligently maps, transforms, and injects the resulting information into target web forms.

## ✨ Primary Function

The core purpose of this agent is to **Automate Form Filling and Product Categorization**. Given a product identifier (like a serial number) found on the current page, the agent orchestrates a multi-step process:
1.  Fetch comprehensive product details from an external API using the identifier.
2.  Map these varied product attributes (e.g., `product.title`, `product.attributes.brand`) to specific form fields on the target website.
3.  Generate the most appropriate product category by calling a specialized, cloud-based Machine Learning API service.
4.  Inject the finalized, structured data into the appropriate UI fields.

## 🌐 Execution Flow Breakdown

### 1. Initialization
The agent starts by continuously scanning the DOM to detect crucial unique identifiers, specifically focusing on **Serial Numbers** (via URL query parameters, URL hashes, or pattern matching on the page body). Once detected, it initiates the autofill sequence.

### 2. Data Acquisition (The Bridge)
*   **API Connection:** The agent first reads configuration parameters (`API_BASE_URL`, `API_KEY`) from the browser's `localStorage`. It uses `portal-inject.js` to synchronize these credentials if the hosting page sets them.
*   **Product Object Fetching:** It uses the detected serial number to call the external inventory API, receiving a rich JSON representation of the product.

### 3. State Transformation & Mapping
The central intelligence lies in `content.js`. It performs data conversion through several layers:
*   **Field Resolution:** It uses stored `fieldMapData` (or falls back to `local/mapping.json`) to understand which API field corresponds to which visible form element on the target website.
*   **Data Mapping:** It handles complex mappings, such as translating generic API descriptions into specific local values (e.g., using `optionMap` for controlled vocabularies).
*   **DOM Simulation:** It simulates accurate user input by dispatching necessary `input` and `change` events on target fields, ensuring that single-page applications (SPAs) properly update state and trigger dependent processes.

### 4. Machine Learning (AI) Module
The agent performs highly accurate, AI-backed category assignment:
*   **AI API Call:** The raw product data is packaged and sent to a dedicated Azure endpoint (`api/ai/chat3`). This endpoint uses advanced models (indicated by `transformers.min.js` usage) to analyze provided text and images/properties.
*   **Fallback Logic:** If the external AI API call fails, the system intelligently falls back to a robust scoring algorithm based on known category hierarchies (`categories.json`) to still attempt an educated guess.

## ⚙️ Prerequisites & Dependencies (Developer Guide)

To successfully run or debug this module, ensure the following dependencies and environmental conditions are met:

### 🛠 Dependencies
*   **API Credentials:** The external system *must* be configured to set the API credentials (`tmiEndpoint` and `tmiApiKey`) into the `localStorage` of the origin site.
*   **Structural Files:** The following assets must be correctly bundled:
    *   `mapping.json`: Defines the field-to-attribute translation matrix.
    *   `categories.json`: Contains the hierarchical data necessary for the fall-back category scoring.
*   **Machine Learning Libraries:** The inclusion of `tf.min.js` and `transformers.min.js` confirms the reliance on a full ML stack for its most advanced features.

### 🚀 Setup Checklist
1.  **API Key Check:** Verify that `localStorage` is writable and contains valid API credentials.
2.  **Cache/Storage:** Ensure the browser's `chrome.storage.local` is accessible for persisting API credentials and field mapping data.
3.  **Environmental Context:** The code expects the presence of standard form elements and assumes a modern browser environment capable of handling `window.postMessage` cross-origin communication.

### 💡 Areas for Enhancement
*   **Manual Mapping:** The current field mapping process is entirely data-driven and relies on the stored JSON files. Developing a visual or programmatic way to update `mapping.json` would improve maintainability.
*   **Error Handling:** The API and DOM interaction logic is extensive; adding more granular visual debugging hooks would help diagnose specific UI mismatches.