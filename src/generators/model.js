// OpenRouter API integration for AI-powered image generation
import { apiConfig } from '../config/api.js';
import { buildImagePrompt, buildSimplePrompt } from '../utils/promptBuilder.js';
import { buildEnhancedPrompt } from '../utils/csvImageAnalyzer.js';
import { showToast } from '../utils/toast.js';

// Generate loading SVG while API call is in progress
function loadingSvg(width, height, message = 'Generating with AI...') {
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">
      <rect x="0" y="0" width="${width}" height="${height}" fill="transparent"/>
      <rect x="80" y="80" width="${width - 160}" height="${height - 160}" rx="16" ry="16" fill="none" stroke="#0A84FF" stroke-dasharray="8 8"/>
      <text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="#0A84FF" font-size="18" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">${message}</text>
      <circle cx="${width / 2}" cy="${height / 2 + 50}" r="20" fill="none" stroke="#0A84FF" stroke-width="3">
        <animate attributeName="stroke-dasharray" values="0 126;126 0" dur="2s" repeatCount="indefinite"/>
      </circle>
    </svg>
  `;
}

// Error SVG fallback with detailed explanations
function errorSvg(width, height, errorInfo) {
  // Extract error details
  const { message, type, suggestion } = typeof errorInfo === 'string' 
    ? { message: errorInfo, type: 'unknown', suggestion: '' }
    : errorInfo;
  
  const lines = [];
  let yPos = height / 2 - 40;
  
  // Title
  lines.push(`<text x="${width / 2}" y="${yPos}" text-anchor="middle" fill="#FF3B30" font-size="18" font-weight="bold" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">Generation Error</text>`);
  yPos += 30;
  
  // Error message (split into multiple lines if needed)
  const words = message.split(' ');
  let currentLine = '';
  const maxWidth = 50; // approximate chars per line
  
  for (const word of words) {
    if ((currentLine + word).length > maxWidth) {
      lines.push(`<text x="${width / 2}" y="${yPos}" text-anchor="middle" fill="#666" font-size="14" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">${currentLine.trim()}</text>`);
      currentLine = word + ' ';
      yPos += 20;
    } else {
      currentLine += word + ' ';
    }
  }
  if (currentLine.trim()) {
    lines.push(`<text x="${width / 2}" y="${yPos}" text-anchor="middle" fill="#666" font-size="14" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">${currentLine.trim()}</text>`);
    yPos += 30;
  }
  
  // Suggestion
  if (suggestion) {
    lines.push(`<text x="${width / 2}" y="${yPos}" text-anchor="middle" fill="#0A84FF" font-size="13" font-weight="600" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">💡 ${suggestion}</text>`);
  }
  
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">
      <rect x="0" y="0" width="${width}" height="${height}" fill="transparent"/>
      <rect x="80" y="80" width="${width - 160}" height="${height - 160}" rx="16" ry="16" fill="none" stroke="#FF3B30" stroke-dasharray="8 8"/>
      ${lines.join('\n')}
    </svg>
  `;
}

// Parse error and provide user-friendly explanation
function parseApiError(error, response = null) {
  const errorStr = error.message || String(error);
  
  // Model returned no image payload (often transient)
  if (errorStr.includes('No image data returned') || errorStr.includes('no image data')) {
    return {
      message: 'No image data returned from the model.',
      type: 'no_image_data',
      suggestion: 'Retrying usually fixes this',
      retryable: true,
      retryDelay: 1500
    };
  }
  
  // Rate limiting
  if (errorStr.includes('429') || errorStr.includes('rate limit') || errorStr.includes('Too Many Requests')) {
    return {
      message: 'Rate limit exceeded. The API is receiving too many requests.',
      type: 'rate_limit',
      suggestion: 'Wait a moment and try again',
      retryable: true,
      retryDelay: 5000
    };
  }
  
  // Authentication errors
  if (errorStr.includes('401') || errorStr.includes('403') || errorStr.includes('unauthorized') || errorStr.includes('forbidden')) {
    return {
      message: 'Authentication failed. API key may be invalid or expired.',
      type: 'auth',
      suggestion: 'Check your API key configuration',
      retryable: false
    };
  }
  
  // Network errors
  if (errorStr.includes('network') || errorStr.includes('fetch') || errorStr.includes('Failed to fetch')) {
    return {
      message: 'Network connection error. Please check your internet connection.',
      type: 'network',
      suggestion: 'Check connection and try again',
      retryable: true,
      retryDelay: 2000
    };
  }
  
  // Timeout errors
  if (errorStr.includes('timeout') || errorStr.includes('timed out')) {
    return {
      message: 'Request timed out. The server took too long to respond.',
      type: 'timeout',
      suggestion: 'Try again with a simpler question',
      retryable: true,
      retryDelay: 3000
    };
  }
  
  // Model/capacity errors
  if (errorStr.includes('model') || errorStr.includes('capacity') || errorStr.includes('overloaded')) {
    return {
      message: 'Model is currently unavailable or overloaded.',
      type: 'capacity',
      suggestion: 'Try again in a few moments',
      retryable: true,
      retryDelay: 3000
    };
  }
  
  // Content filtering
  if (errorStr.includes('content') || errorStr.includes('policy') || errorStr.includes('filter')) {
    return {
      message: 'Content was blocked by safety filters.',
      type: 'content_filter',
      suggestion: 'Try rephrasing your question',
      retryable: false
    };
  }
  
  // Generic API errors
  if (errorStr.includes('API error') || errorStr.includes('500') || errorStr.includes('502') || errorStr.includes('503')) {
    return {
      message: 'API server error. The service may be temporarily unavailable.',
      type: 'server_error',
      suggestion: 'Try again in a moment',
      retryable: true,
      retryDelay: 2000
    };
  }
  
  // Default
  return {
    message: errorStr || 'Unknown error occurred',
    type: 'unknown',
    suggestion: 'Try again or contact support if the issue persists',
    retryable: true,
    retryDelay: 2000
  };
}

// Sleep utility for retry delays
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Call OpenRouter API to generate image using Google Gemini Flash (with retry logic)
async function callOpenRouterImageGeneration({ prompt, width, height, signal, maxRetries = 3, referenceImage = null }) {
  const { apiKey, baseUrl, imageModel } = apiConfig.openRouter;
  
  let lastError = null;
  
  // Retry loop
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      // Check if aborted before making request
      if (signal && signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      
      if (attempt > 0) {
        console.log(`🔄 Retry attempt ${attempt}/${maxRetries}...`);
        showToast(`Retrying request (attempt ${attempt}/${maxRetries})...`, 'warning', 3000);
      } else {
        console.log('Making OpenRouter API request for image generation...');
      }
      
      console.log('API Key (first 10 chars):', apiKey.substring(0, 10) + '...');
      console.log('Model:', imageModel);
      console.log('URL:', `${baseUrl}/chat/completions`);
      console.log('Reference image provided:', !!referenceImage);
      
      // Build the request body - multimodal if we have a reference image
      let requestBody;
      
      if (referenceImage) {
        // EDIT MODE: Include reference image for the model to edit
        // Keep prompt minimal - the model can see the image
        const editPrompt = `Edit this image: ${prompt}

Output an edited image, not text.`;

        requestBody = {
          model: imageModel,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image_url',
                  image_url: {
                    url: referenceImage
                  }
                },
                {
                  type: 'text',
                  text: editPrompt
                }
              ]
            }
          ]
        };
        
        console.log('Request body: multimodal (image + text) for editing');
      } else {
        // GENERATE MODE: Text-only prompt for new image generation
        const imagePrompt = `GENERATE AN IMAGE. DO NOT RESPOND WITH TEXT.

${prompt}

IMPORTANT: You must generate an actual image, not text. Create the illustration as described above.`;

        requestBody = {
          model: imageModel,
          messages: [
            {
              role: 'user',
              content: imagePrompt
            }
          ]
        };
        
        console.log('Request body: text prompt only');
      }
      
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': window.location.origin || 'http://localhost:8080',
          'X-Title': 'Math Image Generator'
        },
        body: JSON.stringify(requestBody),
        signal: signal // Add abort signal
      });

      console.log('Response status:', response.status);
      console.log('Response headers:', [...response.headers.entries()]);

      if (!response.ok) {
        const errorText = await response.text();
        console.error('API error response:', errorText);
        let errorData;
        try {
          errorData = JSON.parse(errorText);
        } catch {
          errorData = { error: { message: errorText } };
        }
        throw new Error(errorData.error?.message || errorData.message || `API error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      console.log('✓ API Response received successfully');
      console.log('Full API response:', JSON.stringify(data, null, 2));
      
      // Extract image from response
      // OpenRouter returns Gemini images in message.images array, NOT in content
      const message = data.choices?.[0]?.message;
      
      if (!message) {
        if (data.error) {
          throw new Error(`API error: ${data.error.message || JSON.stringify(data.error)}`);
        }
        throw new Error('No message in API response');
      }
      
      let imageData = null;
      
      // Check if message has images array (OpenRouter format for image generation)
      if (message.images && Array.isArray(message.images) && message.images.length > 0) {
        console.log('✓ Found images array with', message.images.length, 'image(s)');
        
        // Extract the first image
        const firstImage = message.images[0];
        
        if (firstImage.image_url && firstImage.image_url.url) {
          imageData = firstImage.image_url.url;
          console.log('✓ Extracted image data from images[0].image_url.url');
        } else if (firstImage.url) {
          imageData = firstImage.url;
          console.log('✓ Extracted image data from images[0].url');
        } else if (typeof firstImage === 'string') {
          imageData = firstImage;
          console.log('✓ Extracted image data from images[0] (string)');
        }
      }
      // Check content field with more extensive parsing
      else if (message.content) {
        const messageContent = message.content;
        console.log('Checking content field, type:', typeof messageContent);
        
        if (typeof messageContent === 'string') {
          // Check if it's a data URI
          if (messageContent.startsWith('data:image/')) {
            imageData = messageContent;
            console.log('✓ Found base64 image in content (string)');
          } 
          // Check if it's an HTTP(S) URL
          else if (messageContent.startsWith('http://') || messageContent.startsWith('https://')) {
            imageData = messageContent;
            console.log('✓ Found image URL in content (string)');
          }
          // Check if it's just base64 data without the data URI prefix
          else if (messageContent.length > 100 && /^[A-Za-z0-9+/=]+$/.test(messageContent.substring(0, 100))) {
            imageData = `data:image/png;base64,${messageContent}`;
            console.log('✓ Found raw base64 in content, added data URI prefix');
          }
        } 
        // Handle array format (multimodal content)
        else if (Array.isArray(messageContent)) {
          console.log('Content is array with', messageContent.length, 'parts');
          
          for (const part of messageContent) {
            console.log('Checking part, type:', part.type);
            
            // Check for image_url format
            if (part.type === 'image_url' && part.image_url?.url) {
              imageData = part.image_url.url;
              console.log('✓ Found image in content array (image_url format)');
              break;
            }
            // Check for inline_data format (Gemini native format)
            else if (part.type === 'inline_data' && part.inline_data) {
              const mimeType = part.inline_data.mime_type || 'image/png';
              const base64Data = part.inline_data.data;
              imageData = `data:${mimeType};base64,${base64Data}`;
              console.log('✓ Found image in content array (inline_data format)');
              break;
            }
            // Check for image format with data
            else if (part.type === 'image' && part.data) {
              const mimeType = part.mime_type || 'image/png';
              imageData = `data:${mimeType};base64,${part.data}`;
              console.log('✓ Found image in content array (image format)');
              break;
            }
          }
        }
        // Handle object format
        else if (typeof messageContent === 'object') {
          console.log('Content is object:', Object.keys(messageContent));
          
          // Check for inline_data
          if (messageContent.inline_data) {
            const mimeType = messageContent.inline_data.mime_type || 'image/png';
            const base64Data = messageContent.inline_data.data;
            imageData = `data:${mimeType};base64,${base64Data}`;
            console.log('✓ Found image in content (inline_data)');
          }
        }
      }
      
      if (!imageData) {
        console.error('❌ No image data found in response');
        console.error('Message structure:', JSON.stringify(message, null, 2));
        // Treat this as a retryable error (often the model responds with text instead of an image)
        throw new Error('No image data returned from API');
      } else {
        console.log('✓ Image data extracted successfully (length:', imageData.length, 'chars)');
      }
      
      // Success! Return the result
      if (attempt > 0) {
        showToast(`✓ Successfully generated after ${attempt + 1} attempts`, 'success', 3000);
      }
      
      return {
        success: true,
        imageData: imageData,
        prompt: prompt,
        model: imageModel,
        attempts: attempt + 1
      };
      
    } catch (error) {
      // Handle abort errors immediately
      if (error.name === 'AbortError') {
        console.log('Request was aborted');
        throw error;
      }
      
      lastError = error;
      console.error(`Attempt ${attempt + 1} failed:`, error.message);
      
      // Parse the error to determine if we should retry
      const errorInfo = parseApiError(error);
      
      // If not retryable or we've exhausted retries, break the loop
      if (!errorInfo.retryable || attempt >= maxRetries) {
        console.error('❌ Max retries exhausted or error not retryable');
        break;
      }
      
      // Calculate delay with exponential backoff
      const baseDelay = errorInfo.retryDelay || 2000;
      const exponentialDelay = baseDelay * Math.pow(2, attempt);
      const jitter = Math.random() * 500; // Add random jitter to avoid thundering herd
      const delayMs = exponentialDelay + jitter;
      
      console.log(`⏳ Waiting ${Math.round(delayMs / 1000)}s before retry...`);
      
      // Check if aborted during delay
      if (signal && signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      
      await sleep(delayMs);
      
      // Check again after sleep
      if (signal && signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
    }
  }
  
  // If we get here, all retries failed
  console.error('❌ All retry attempts failed');
  const errorInfo = parseApiError(lastError);
  
  // Show error toast with suggestion
  showToast(`❌ Failed after ${maxRetries + 1} attempts: ${errorInfo.message}. ${errorInfo.suggestion}`, 'error', 6000);
  
  return {
    success: false,
    error: errorInfo.message,
    errorType: errorInfo.type,
    suggestion: errorInfo.suggestion,
    attempts: maxRetries + 1
  };
}

// Convert image URL to embedded SVG with image element
function createSvgWithImage(imageUrl, width, height) {
  return `
    <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <rect x="0" y="0" width="${width}" height="${height}" fill="transparent"/>
      <image href="${imageUrl}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet"/>
    </svg>
  `;
}

// Main generation function with OpenRouter API integration
export async function generateWithModel({ questionText, width, height, style, skillCode, imageAnalysis, customPrompt, signal, referenceImage = null }) {
  // Check if aborted at start
  if (signal && signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  
  if (!questionText || !questionText.trim()) {
    return {
      svgFallback: errorSvg(width, height, 'Please enter a question'),
      meta: { route: 'model', skillCode, error: 'No question provided' }
    };
  }

  // Build the prompt - use custom prompt if provided, otherwise build one
  let promptToUse;
  
  if (customPrompt) {
    // Use the custom/edited prompt provided by the user
    promptToUse = customPrompt;
    console.log('Using custom/edited prompt');
  } else if (imageAnalysis) {
    // Use enhanced prompt based on CSV image analysis
    promptToUse = buildEnhancedPrompt({ 
      questionText: questionText, 
      analysis: imageAnalysis, 
      width, 
      height 
    });
    console.log('Using analysis-enhanced prompt');
  } else {
    // Use standard prompt (with AI visual element extraction)
    promptToUse = await buildSimplePrompt({ questionText: questionText });
    console.log('Using standard prompt (with AI visual element extraction)');
  }
  
  console.log('Generating image with Google Gemini Flash...');
  console.log('Question:', questionText);
  console.log('Prompt length:', promptToUse.length, 'chars');
  console.log('CSV Analysis:', imageAnalysis ? 'provided' : 'none');
  console.log('Reference image for editing:', referenceImage ? 'provided' : 'none');
  
  try {
    // Call OpenRouter API with Gemini model (pass signal and optional reference image)
    const result = await callOpenRouterImageGeneration({
      prompt: promptToUse,
      width,
      height,
      signal: signal, // Pass abort signal
      referenceImage: referenceImage // Pass reference image for editing
    });

    if (!result.success) {
      // Create detailed error info for display
      const errorInfo = {
        message: result.error || 'API call failed',
        type: result.errorType || 'unknown',
        suggestion: result.suggestion || 'Try again'
      };
      
      // Log retry information
      if (result.attempts > 1) {
        console.log(`❌ Failed after ${result.attempts} attempts`);
      }
      
      return {
        svgFallback: errorSvg(width, height, errorInfo),
        meta: { 
          route: 'model', 
          skillCode, 
          error: result.error,
          errorType: result.errorType,
          attempts: result.attempts,
          apiUsed: 'OpenRouter', 
          model: apiConfig.openRouter.imageModel 
        }
      };
    }

    // Check if we got image data
    if (result.imageData) {
      // Create SVG with embedded image
      const imageSvg = createSvgWithImage(result.imageData, width, height);
      
      // Log retry information if applicable
      if (result.attempts > 1) {
        console.log(`✓ Succeeded after ${result.attempts} attempts`);
      }
      
      return {
        svgFallback: imageSvg,
        meta: {
          route: 'model',
          skillCode,
          prompt: result.prompt,
          apiUsed: 'OpenRouter',
          model: result.model,
          attempts: result.attempts
        }
      };
    } else {
      // No image data - show error
      const errorInfo = {
        message: 'No image data returned from API. The model may not support image generation.',
        type: 'no_image_data',
        suggestion: 'Try a different question or contact support'
      };
      
      return {
        svgFallback: errorSvg(width, height, errorInfo),
        meta: { 
          route: 'model', 
          skillCode, 
          error: 'API returned success but no image data',
          apiUsed: 'OpenRouter',
          model: result.model,
          attempts: result.attempts
        }
      };
    }

  } catch (error) {
    // Handle abort errors gracefully
    if (error.name === 'AbortError') {
      console.log('Generation was aborted');
      throw error;
    }
    
    console.error('Error in generateWithModel:', error);
    
    // Parse the error for user-friendly display
    const errorInfo = parseApiError(error);
    
    return {
      svgFallback: errorSvg(width, height, errorInfo),
      meta: { 
        route: 'model', 
        skillCode, 
        error: error.message,
        errorType: errorInfo.type,
        apiUsed: 'OpenRouter', 
        model: apiConfig.openRouter.imageModel 
      }
    };
  }
}


