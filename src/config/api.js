// OpenRouter API Configuration
export const apiConfig = {
  openRouter: {
    get apiKey() {
      return localStorage.getItem('openrouter_api_key') || '';
    },
    baseUrl: 'https://openrouter.ai/api/v1',
    // Model for image generation using Google Gemini 2.5 Flash Image ("Nano Banana")
    // Reference: client.models.generate_content(model="gemini-2.5-flash-image", ...)
    imageModel: 'google/gemini-2.5-flash-image'
  }
};
