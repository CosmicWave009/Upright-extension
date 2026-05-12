// // background.js
// // Static import of the local ES module build
// import { env, pipeline } from './transformers.min.js';
// env.wasm.wasmPaths = chrome.runtime.getURL('');

// let extractor = null;
// let categoryVectors = [];
// let loadPromise = null;

// async function loadModelAndVectors() {
//   if (extractor && categoryVectors.length) return;

//   if (!loadPromise) {
//     loadPromise = (async () => {
//       try {
//         console.log('[Background] Loading category vectors...');
//         const vectorsUrl = chrome.runtime.getURL('category_vectors.json');
//         const resp = await fetch(vectorsUrl);
//         const data = await resp.json();
//         categoryVectors = data.categories;
        
//         console.log('[Background] Initializing embedding model...');
//         extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
        
//         console.log('[Background] ✅ Ready');
//       } catch (error) {
//         console.error('[Background] Initialization error:', error);
//         loadPromise = null;
//         throw error;
//       }
//     })();
//   }
//   await loadPromise;
// }

// function cosineSim(a, b) {
//   let dot = 0, normA = 0, normB = 0;
//   for (let i = 0; i < a.length; i++) {
//     dot += a[i] * b[i];
//     normA += a[i] * a[i];
//     normB += b[i] * b[i];
//   }
//   return dot / (Math.sqrt(normA) * Math.sqrt(normB));
// }

// chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
//   if (message.type === 'CATEGORIZE_PRODUCT') {
//     (async () => {
//       try {
//         await loadModelAndVectors();
        
//         const productText = message.productText;
//         if (!productText) {
//           sendResponse({ error: 'No product text' });
//           return;
//         }

//         const output = await extractor(productText, { pooling: 'mean', normalize: true });
//         const productVec = Array.from(output.data);

//         let bestCat = null;
//         let bestScore = -Infinity;
//         for (const cat of categoryVectors) {
//           const sim = cosineSim(productVec, cat.vector);
//           if (sim > bestScore) {
//             bestScore = sim;
//             bestCat = cat;
//           }
//         }

//         sendResponse({
//           category: {
//             id: bestCat.id,
//             name: bestCat.name,
//             path_cache: bestCat.path_cache,
//             depth_cache: bestCat.depth_cache
//           },
//           score: bestScore
//         });
//       } catch (err) {
//         console.error('[Background] Error:', err);
//         sendResponse({ error: err.message });
//       }
//     })();
//     return true;
//   }
// });

// background.js

function extractAiResult(responseJson) {
  try {
    let data = responseJson;
    if (typeof data === 'string') data = JSON.parse(data);

    if (data.result?.chatResponse?.responseJson) {
      let inner = data.result.chatResponse.responseJson;
      if (typeof inner === 'string') inner = JSON.parse(inner);
      return inner;
    }
    if (data.result?.inventory?.properties?.ai) {
      return data.result.inventory.properties.ai;
    }
    if (data.responseJson) {
      let inner = data.responseJson;
      if (typeof inner === 'string') inner = JSON.parse(inner);
      return inner;
    }
    if (data.category_id !== undefined && data.category_name !== undefined) {
      return data;
    }
    return null;
  } catch (e) {
    console.error('[Background] Extract error:', e);
    return null;
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'callAiApi') {
    fetch('https://tm-gen2-sbx-api-tenant-gwctx-app.azurewebsites.net/api/ai/chat3?Code=586a181d-98c6-4018-897a-67436d23214c&Format=json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request.payload)
    })
      .then(response => {
        if (!response.ok) throw new Error(`API error ${response.status}`);
        return response.json();
      })
      .then(data => {
        const aiResult = extractAiResult(data);
        sendResponse({ success: true, aiResult });
      })
      .catch(error => {
        console.error('[Background] API call failed:', error);
        sendResponse({ success: false, error: error.message });
      });

    return true; // Keeps the message channel open for async response
  }
});