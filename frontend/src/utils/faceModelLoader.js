/**
 * Shared Face Model Loader Service
 * 
 * Ensures face-api.js models are loaded only once and reused across all components.
 * Models are loaded from self-hosted /models first (works offline / on LAN without external CDN),
 * with automatic fallback to CDN only if local files are unavailable.
 */
import * as faceapi from '@vladmandic/face-api';

let modelsLoaded = false;
let loadingPromise = null;

const LOCAL_MODEL_URL = '/models';
const CDN_MODEL_URL = 'https://vladmandic.github.io/face-api/model/';

const loadFromBaseUrl = async (baseUrl) => {
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(baseUrl),
    faceapi.nets.faceLandmark68Net.loadFromUri(baseUrl),
    faceapi.nets.faceRecognitionNet.loadFromUri(baseUrl)
  ]);
};

/**
 * Load face recognition models (singleton pattern).
 * If models are already loaded, returns immediately.
 * If models are currently loading, returns the existing promise.
 * 
 * @returns {Promise<boolean>} true when models are ready
 */
export const loadFaceModels = async () => {
  if (modelsLoaded) return true;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      await loadFromBaseUrl(LOCAL_MODEL_URL);
      modelsLoaded = true;
      console.log('[FaceModelLoader] All models loaded from local /models');
      return true;
    } catch (localErr) {
      console.warn('[FaceModelLoader] Local /models failed, falling back to CDN:', localErr?.message || localErr);
      try {
        await loadFromBaseUrl(CDN_MODEL_URL);
        modelsLoaded = true;
        console.log('[FaceModelLoader] All models loaded from CDN fallback');
        return true;
      } catch (cdnErr) {
        console.error('[FaceModelLoader] Failed to load models from both local and CDN:', cdnErr);
        loadingPromise = null; // Allow retry on failure
        throw cdnErr;
      }
    }
  })();

  return loadingPromise;
};

/**
 * Check if models are already loaded
 * @returns {boolean}
 */
export const areModelsLoaded = () => modelsLoaded;

export { faceapi };
