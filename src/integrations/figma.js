// Stub Figma client. Future: implement read-only fetches for components/assets by skill codes.

export const figmaClient = {
  isConfigured() {
    return false;
  },
  async getStyleFor({ skillCode }) {
    return { skillCode, styles: {} };
  },
  async getReferences({ skillCode }) {
    return [];
  }
};


