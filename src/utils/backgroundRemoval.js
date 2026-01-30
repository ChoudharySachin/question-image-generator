/**
 * Background Removal Utility
 * Uses @imgly/background-removal library for client-side background removal
 */

let isLibraryLoaded = false;
let isLoadingLibrary = false;
let loadPromise = null;

/**
 * Load the background removal library dynamically via script tag
 */
async function loadBackgroundRemovalLibrary() {
  if (isLibraryLoaded) return;
  
  // If already loading, return the existing promise
  if (loadPromise) return loadPromise;
  
  loadPromise = new Promise((resolve, reject) => {
    if (isLibraryLoaded) {
      resolve();
      return;
    }
    
    isLoadingLibrary = true;
    console.log('Loading background removal library...');
    
    // Check if already loaded in window
    if (window.removeBackground) {
      isLibraryLoaded = true;
      isLoadingLibrary = false;
      console.log('✓ Background removal library already available');
      resolve();
      return;
    }
    
    // Create script tag
    const script = document.createElement('script');
    script.type = 'module';
    script.innerHTML = `
      import { removeBackground } from 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.4.5/+esm';
      window.removeBackground = removeBackground;
      window.dispatchEvent(new Event('bgremoval-loaded'));
    `;
    
    const timeoutId = setTimeout(() => {
      isLoadingLibrary = false;
      reject(new Error('Library load timeout. Please check your internet connection.'));
    }, 30000); // 30 second timeout
    
    window.addEventListener('bgremoval-loaded', () => {
      clearTimeout(timeoutId);
      isLibraryLoaded = true;
      isLoadingLibrary = false;
      console.log('✓ Background removal library loaded successfully');
      resolve();
    }, { once: true });
    
    script.onerror = () => {
      clearTimeout(timeoutId);
      isLoadingLibrary = false;
      document.head.removeChild(script);
      reject(new Error('Failed to load background removal library. Please check your internet connection.'));
    };
    
    document.head.appendChild(script);
  });
  
  return loadPromise;
}

/**
 * Remove background from an image
 * @param {File|Blob|string} imageSource - Image file, blob, or data URL
 * @param {Function} onProgress - Progress callback (value: 0-1)
 * @returns {Promise<Blob>} - Processed image as Blob
 */
export async function processImageRemoveBackground(imageSource, onProgress) {
  // Load library if not already loaded
  try {
    await loadBackgroundRemovalLibrary();
  } catch (error) {
    console.error('Failed to load library:', error);
    throw error;
  }
  
  if (!window.removeBackground) {
    throw new Error('Background removal library not loaded properly');
  }
  
  try {
    // Process the image
    const blob = await window.removeBackground(imageSource, {
      progress: (key, current, total) => {
        const progress = current / total;
        if (onProgress) {
          onProgress(progress);
        }
      },
      output: {
        format: 'image/png',
        quality: 1.0,
        type: 'blob'
      }
    });
    
    return blob;
  } catch (error) {
    console.error('Error removing background:', error);
    throw new Error('Failed to remove background. Please try again with a different image.');
  }
}

/**
 * Convert a File/Blob to a data URL
 * @param {File|Blob} file - File or Blob to convert
 * @returns {Promise<string>} - Data URL string
 */
export function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Download a blob as a file
 * @param {Blob} blob - Blob to download
 * @param {string} filename - Filename for download
 */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Pre-load the library in the background
 * Call this on page load to have the library ready when needed
 */
export function preloadLibrary() {
  // Start loading in background, but don't await
  loadBackgroundRemovalLibrary().catch(error => {
    console.warn('Background removal library pre-load failed:', error.message);
  });
}

