// Toast Notification Utility
// Can be used across different modules

let toastContainer = null;

// Initialize toast container (call this on page load)
export function initToastSystem() {
  toastContainer = document.getElementById('toastContainer');
  if (!toastContainer) {
    console.error('Toast container not found in DOM');
  }
}

// Show a toast notification
export function showToast(message, type = 'info', duration = 4000) {
  // Popups disabled by request:
  // keep this function as a no-op so callers don't need changes.
  void duration;
  console.log(`[toast:${type}]`, message);
  return null;
}

// Clear all toasts
export function clearAllToasts() {
  if (toastContainer) {
    toastContainer.innerHTML = '';
  }
}

