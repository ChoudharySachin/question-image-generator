// CSV Image Analyzer - Searches CSV for skill codes and analyzes existing images
import { apiConfig } from '../config/api.js';

/**
 * Check if a value is null, empty, or the string "null"
 */
function isNullOrEmpty(value) {
  if (!value) return true; // null, undefined, empty string
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '' || trimmed.toLowerCase() === 'null') {
      return true;
    }
  }
  return false;
}

/**
 * Parse CSV content and search for all entries with a specific skill code
 */
export function searchCsvBySkillCode(csvContent, skillCode) {
  // Parse CSV properly handling multiline quoted fields
  const rows = parseCSVContent(csvContent);
  
  if (rows.length === 0) {
    console.warn('CSV appears to be empty');
    return [];
  }
  
  const headers = rows[0].map(h => h.trim().toLowerCase());
  
  const skillCodeIndex = headers.findIndex(h => h.includes('skill'));
  const questionIndex = headers.findIndex(h => h.includes('question') || h.includes('content'));
  const figureUrlIndex = headers.findIndex(h => h.includes('figure') || h.includes('url'));
  
  if (skillCodeIndex === -1 || figureUrlIndex === -1) {
    console.warn('Could not find required columns in CSV');
    console.warn('Headers found:', headers);
    return [];
  }
  
  console.log(`📋 CSV columns detected - SkillCode: ${skillCodeIndex}, Question: ${questionIndex}, FigureURL: ${figureUrlIndex}`);
  
  const results = [];
  
  // Parse each row (skip header)
  for (let i = 1; i < rows.length; i++) {
    const values = rows[i];
    
    if (values.length === 0) continue; // Skip empty rows
    
    const rowSkillCode = values[skillCodeIndex]?.trim();
    const questionContent = values[questionIndex]?.trim();
    const figureUrl = values[figureUrlIndex]?.trim();
    
    // Match skill code (case-insensitive) and only include rows with valid image URLs
    if (rowSkillCode && rowSkillCode.toUpperCase() === skillCode.toUpperCase()) {
      // Only add if the imageUrl is not null/empty
      if (!isNullOrEmpty(figureUrl)) {
        results.push({
          skillCode: rowSkillCode,
          question: questionContent || '',
          imageUrl: figureUrl
        });
      } else {
        console.log(`⊘ Skipping null/empty image URL for question: ${questionContent?.substring(0, 50)}...`);
      }
    }
  }
  
  console.log(`Found ${results.length} entries with valid images for skill code ${skillCode}`);
  return results;
}

/**
 * Parse entire CSV content handling multiline quoted fields
 */
function parseCSVContent(csvContent) {
  const rows = [];
  let currentRow = [];
  let currentField = '';
  let inQuotes = false;
  
  for (let i = 0; i < csvContent.length; i++) {
    const char = csvContent[i];
    const nextChar = csvContent[i + 1];
    
    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        // Escaped quote
        currentField += '"';
        i++; // Skip next quote
      } else {
        // Toggle quote state
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      // End of field
      currentRow.push(currentField.trim());
      currentField = '';
    } else if ((char === '\n' || char === '\r') && !inQuotes) {
      // End of row
      if (char === '\r' && nextChar === '\n') {
        i++; // Skip \n in \r\n
      }
      
      if (currentField || currentRow.length > 0) {
        currentRow.push(currentField.trim());
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      }
    } else {
      // Regular character
      currentField += char;
    }
  }
  
  // Add last field and row if any
  if (currentField || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    rows.push(currentRow);
  }
  
  return rows;
}

/**
 * Load the hardcoded CSV file from the project
 */
export async function loadProjectCsv() {
  try {
    console.log('📂 Loading CSV file: All images - Fluency.csv');
    const response = await fetch('All images - Fluency.csv');
    
    if (!response.ok) {
      throw new Error(`Failed to load CSV: ${response.status} ${response.statusText}`);
    }
    
    const csvContent = await response.text();
    console.log('✓ Successfully loaded project CSV file');
    console.log(`📊 CSV size: ${csvContent.length} characters, ${csvContent.split('\n').length} lines`);
    return csvContent;
  } catch (error) {
    console.error('❌ Error loading CSV:', error);
    console.error('💡 Make sure "All images - Fluency.csv" is in the project root directory');
    throw error;
  }
}

/**
 * Analyze images using OpenRouter API (vision model)
 * Takes image URLs and analyzes them to understand the visual style
 */
export async function analyzeImagesWithAI(imageUrls, questions, signal) {
  const { apiKey, baseUrl } = apiConfig.openRouter;
  
  // Check if aborted at start
  if (signal && signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  
  // Filter out null/empty URLs more thoroughly
  const validUrls = imageUrls.filter(url => !isNullOrEmpty(url));
  
  if (validUrls.length === 0) {
    console.log('⚠ No valid image URLs to analyze (all were null or empty)');
    return null;
  }
  
  // Limit to 6 images max for analysis (good representative sample without overwhelming the model)
  const urlsToAnalyze = validUrls.slice(0, 6);
  
  console.log(`📊 Analyzing ${urlsToAnalyze.length} reference image(s) (out of ${validUrls.length} available)...`);
  
  try {
    // Build multimodal content with all images
    const messageContent = [
      {
        type: 'text',
        text: `You are analyzing existing mathematics education images. I will show you ${urlsToAnalyze.length} reference image(s).

CRITICAL: I need you to analyze these images so I can generate NEW images in the EXACT SAME STYLE.

Please provide a detailed analysis covering:

1. **IMAGE TYPE & STYLE** (MOST IMPORTANT):
   - What type of image is this? (cartoon illustration, diagram, photo-realistic, etc.)
   - What is the overall visual style? (clean cartoon, detailed illustration, simple icons, etc.)
   - Is it contextual/illustrative or technical/mathematical?

2. **Visual Elements & Objects**:
   - What objects are shown? (coins, dice, balls, animals, shapes, etc.)
   - How are objects drawn? (cartoon style, realistic, simple shapes?)
   - What is the level of detail? (highly detailed, simplified, minimalist?)
   - Are objects 2D or 3D looking?

3. **Color Palette**:
   - What colors are predominantly used?
   - Are colors vibrant and bright, or muted and soft?
   - What specific colors appear? (e.g., blue #478CFF, orange #FFAA00)
   - Is there a consistent color scheme?

4. **Layout & Composition**:
   - How are objects arranged? (centered, scattered, in rows, etc.)
   - Is there a background? (white, transparent, colored, scene?)
   - What is the spacing between objects?
   - Is there a clear focal point?

5. **Drawing Style Details**:
   - Line thickness (thin outlines, thick bold lines, no outlines?)
   - Are outlines present on objects?
   - What is the shading style? (flat colors, gradients, shadows?)
   - How detailed are the objects?

6. **Text & Labels**:
   - Is there any text in the images? What kind?
   - Are there numbers shown? How are they styled?
   - Font style if text is present
   - Position and size of any text

7. **Contextual Elements**:
   - What scenario or context do the images depict?
   - How do the images relate to the math questions?
   - Are there specific quantities shown visually?
   - How are mathematical concepts represented visually?

8. **Common Patterns** (CRITICAL):
   - What elements appear in ALL images consistently?
   - What is the common visual style across all images?
   - Are there any variations between images that should be noted?

Here are the questions these images answer:
${questions.map((q, i) => `${i + 1}. ${q || '(no question text)'}`).join('\n')}

BE VERY SPECIFIC about:
- The exact illustration/drawing style
- Object appearance and level of detail
- Color palette and how colors are used
- Layout and composition style
- Any text or numbers and how they're displayed
- Common visual patterns across ALL images

I will use your analysis to generate a NEW image that must match the visual style of these references while being appropriate for a new math question.`
      }
    ];
    
    // Add each valid image to the message
    for (const url of urlsToAnalyze) {
      messageContent.push({
        type: 'image_url',
        image_url: {
          url: url
        }
      });
    }
    
    // Use a vision-capable model (Claude or Gemini Vision)
    const visionModel = 'anthropic/claude-3.5-sonnet';
    
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': window.location.origin || 'http://localhost:8080',
        'X-Title': 'Math Image Generator'
      },
      body: JSON.stringify({
        model: visionModel,
        messages: [
          {
            role: 'user',
            content: messageContent
          }
        ],
        max_tokens: 2000
      }),
      signal: signal // Add abort signal
    });
    
    if (!response.ok) {
      const errorText = await response.text();
      console.error('Vision API error:', errorText);
      throw new Error(`Vision API error: ${response.status}`);
    }
    
    const data = await response.json();
    const analysis = data.choices?.[0]?.message?.content;
    
    if (!analysis) {
      throw new Error('No analysis returned from vision model');
    }
    
    console.log('✓ Image analysis complete');
    console.log('📋 Analysis Summary:');
    console.log(analysis.substring(0, 500) + (analysis.length > 500 ? '...' : ''));
    
    return analysis;
  } catch (error) {
    // Re-throw abort errors
    if (error.name === 'AbortError') {
      throw error;
    }
    console.error('Error analyzing images:', error);
    return null;
  }
}

/**
 * Extract visual and contextual elements from question text
 */
function extractContextualRequirements(questionText) {
  const requirements = {
    objects: [],
    quantities: [],
    colors: [],
    actions: [],
    scenarios: []
  };
  
  // Extract numbers from the question
  const numberMatches = questionText.match(/\b(\d+(?:\.\d+)?)\b/g);
  if (numberMatches) {
    requirements.quantities = numberMatches.map(n => parseFloat(n));
  }
  
  // Extract common objects in math word problems
  const objectPatterns = [
    'coin', 'dice', 'die', 'card', 'ball', 'apple', 'orange', 'banana',
    'book', 'pencil', 'pen', 'toy', 'dog', 'cat', 'fish', 'bird',
    'car', 'box', 'basket', 'jar', 'cup', 'person', 'people', 'student',
    'flower', 'tree', 'candy', 'cookie', 'marble', 'balloon'
  ];
  
  for (const obj of objectPatterns) {
    const pattern = new RegExp(`\\b${obj}s?\\b`, 'i');
    if (pattern.test(questionText)) {
      requirements.objects.push(obj);
    }
  }
  
  // Extract colors
  const colorPattern = /\b(red|blue|green|yellow|orange|purple|pink|brown|black|white)\b/gi;
  const colorMatches = questionText.match(colorPattern);
  if (colorMatches) {
    requirements.colors = [...new Set(colorMatches.map(c => c.toLowerCase()))];
  }
  
  // Detect scenarios
  if (/probability|chance|flip|roll|draw|pick/i.test(questionText)) {
    requirements.scenarios.push('probability');
  }
  if (/fraction|part|piece|slice/i.test(questionText)) {
    requirements.scenarios.push('fractions');
  }
  if (/share|divide|split|distribute/i.test(questionText)) {
    requirements.scenarios.push('sharing');
  }
  if (/buy|sell|cost|price|money|dollar|cent/i.test(questionText)) {
    requirements.scenarios.push('money');
  }
  
  return requirements;
}

/**
 * Detect if question needs mathematical diagram or contextual illustration
 */
function needsMathematicalDiagram(questionText) {
  const text = questionText.toLowerCase();
  
  // Keywords that indicate need for mathematical diagrams
  const diagramKeywords = [
    'plot', 'graph', 'sketch',
    'coordinate plane', 'cartesian plane', 'number line',
    'x-axis', 'y-axis', 'axes',
    'linear equation', 'quadratic', 'equation of',
    'gradient', 'slope', 'intercept',
    'function', 'parabola'
  ];
  
  const hasPlottingPattern = 
    /\bplot\b/.test(text) ||
    /\bgraph\b/.test(text) ||
    /y\s*=/.test(text) ||
    /f\(x\)/.test(text);
  
  const hasCoordinates = /\(\s*-?\d+\s*,\s*-?\d+\s*\)/.test(text);
  const hasDiagramKeywords = diagramKeywords.some(keyword => text.includes(keyword));
  
  return hasPlottingPattern || (hasDiagramKeywords && hasCoordinates);
}

/**
 * Generate an enhanced prompt based on image analysis
 */
// Check if the CSV analysis is relevant to the current question
function isAnalysisRelevant(questionText, analysis) {
  if (!analysis || !questionText) return false;
  
  const questionLower = questionText.toLowerCase();
  const analysisLower = analysis.toLowerCase();
  
  // Keywords that indicate specific visual formats
  const formatKeywords = {
    table: /\b(table|row|column|cell|data table|frequency table)\b/i,
    graph: /\b(graph|plot|coordinate|axis|axes|cartesian|line graph|bar graph)\b/i,
    diagram: /\b(diagram|venn diagram|tree diagram|number line)\b/i,
    chart: /\b(chart|pie chart|bar chart|histogram)\b/i,
  };
  
  // Check if question mentions any specific format
  let questionFormat = null;
  for (const [format, pattern] of Object.entries(formatKeywords)) {
    if (pattern.test(questionLower)) {
      questionFormat = format;
      break;
    }
  }
  
  // If question doesn't mention a specific format, analysis is not relevant
  if (!questionFormat) {
    console.log('❌ Analysis not relevant: Question does not specify a table, graph, diagram, or chart');
    return false;
  }
  
  // Check if analysis mentions the same format
  const analysisHasFormat = formatKeywords[questionFormat].test(analysisLower);
  
  if (analysisHasFormat) {
    console.log(`✓ Analysis is relevant: Both question and analysis reference ${questionFormat}s`);
    return true;
  } else {
    console.log(`❌ Analysis not relevant: Question asks for ${questionFormat}, but analysis describes different format`);
    return false;
  }
}

export function buildEnhancedPrompt({ questionText, analysis, width, height }) {
  // IMPORTANT: This function should ONLY be called when CSV analysis is relevant
  // Analysis is relevant when:
  // - Question explicitly mentions "table", "graph", "chart", "diagram", etc.
  // - AND the CSV analysis describes the same type of visual format
  // 
  // For example:
  // - "In a table of x and y values..." → Use table analysis if available
  // - "Plot the graph of y = 2x + 1" → Use graph analysis if available
  // - "There are 15 tulips and 9 daffodils" → DO NOT use table analysis (not relevant)
  
  // Check if the analysis is actually relevant to this question
  const useAnalysis = isAnalysisRelevant(questionText, analysis);
  
  if (!useAnalysis && analysis) {
    console.log('⚠️ CSV analysis available but not relevant to this question - using standard prompt instead');
    // Return null to signal that standard prompt should be used
    return null;
  }
  
  // Smart detection: determine what type of image is needed
  const needsDiagram = needsMathematicalDiagram(questionText);
  
  // Extract requirements based on image type
  const contextReqs = needsDiagram ? null : extractContextualRequirements(questionText);
  
  // Check if question explicitly requires text
  const needsText = /sign|label|text|word|write|written|says|reads/.test(questionText.toLowerCase());
  
  if (needsDiagram) {
    // MATHEMATICAL DIAGRAM PATH
    console.log('📊 Building MATHEMATICAL DIAGRAM prompt with CSV analysis');
    
    const diagramPrompt = !analysis ? 
      // No analysis - basic diagram
      `Create a clean, professional mathematical diagram for this question.

QUESTION: "${questionText}"

🚫 CRITICAL: ${needsText ? 
  'This question mentions specific text. Include ONLY the text explicitly mentioned.' :
  'ABSOLUTELY NO TEXT OR NUMBERS - No axis labels, no scale numbers, no labels. Purely visual diagram.'}

Use Tutero brand colors (Blue #478CFF, Orange #FFAA00, Grey #1D233A).
Include appropriate axes and grids (WITHOUT text/numbers).
White/transparent background only.
Size: ${width}x${height}px` :
      // With analysis - match reference style
      `Create a mathematical diagram matching the reference style.

REFERENCE ANALYSIS:
${analysis}

QUESTION: "${questionText}"

🚫 CRITICAL TEXT RULE: ${needsText ? 
  'This question mentions specific text. Include ONLY that text.' :
  'ABSOLUTELY NO TEXT OR NUMBERS in the image - No axis labels (x/y), no scale numbers, no coordinate labels, nothing written. The diagram must be purely visual.'}

STYLE MATCHING:
- Match the SAME diagram type as references (graph/plot/coordinate plane)
- Use the SAME axis style and grid style
- Use the SAME colors and line thickness
- Follow the SAME layout conventions
- Your diagram must look like it's from the SAME collection
- BUT: NO text or numbers (even if references have them)

Brand colors: Blue #478CFF, Orange #FFAA00, Grey #1D233A
Size: ${width}x${height}px
White/transparent background only`;
    
    console.log('Prompt preview:', diagramPrompt.substring(0, 300) + '...');
    return diagramPrompt;
    
  } else {
    // CONTEXTUAL ILLUSTRATION PATH - ONLY when analysis is relevant
    console.log('🎨 Building CONTEXTUAL ILLUSTRATION prompt with relevant CSV analysis');
    
    // Extract key style elements from analysis without including the full text
    const styleHints = analysis ? extractStyleHints(analysis) : '';
    
    // Build concise object description
    let objectDesc = '';
    if (contextReqs && contextReqs.objects.length > 0) {
      const objectParts = [];
      for (let i = 0; i < contextReqs.objects.length; i++) {
        const obj = contextReqs.objects[i];
        const qty = contextReqs.quantities[i] || '';
        if (qty) {
          objectParts.push(`${qty} ${obj}${qty > 1 ? 's' : ''}`);
        } else {
          objectParts.push(`${obj}s`);
        }
      }
      objectDesc = objectParts.join(' and ');
    }
    
    // Build simplified prompt that matches reference style WITHOUT including full analysis
    const enhancedPrompt = `Create a ${styleHints} illustration showing ${objectDesc}.

**Question:** "${questionText}"

**Visual Style Requirements:**
${styleHints ? `- Match the ${styleHints} style from reference images` : '- Professional cartoon illustration style'}
- Smooth, rounded shapes with soft gradients
- Clean, minimalist appearance
- Gentle lighting
${contextReqs && contextReqs.colors.length > 0 ? `- Use these colors: ${contextReqs.colors.join(', ')}` : ''}

**Tutero Brand Colors:**
- Blue: #478CFF
- Orange: #FFAA00
- Pink: #F391B6

**Technical Requirements:**
- White or transparent background ONLY
- Size: ${width}x${height}px
- No busy backgrounds or unnecessary decoration
- Clean, professional quality

🚫 **CRITICAL:** ${needsText ? 
  'This question mentions specific text - include ONLY the text explicitly mentioned.' :
  'ABSOLUTELY NO TEXT, NUMBERS, OR LABELS - Purely visual illustration.'}

**Key Requirements:**
- Show EXACTLY the quantities mentioned${contextReqs && contextReqs.quantities.length > 0 ? `: ${contextReqs.quantities.join(', ')}` : ''}
- All objects must be clearly visible and recognizable
- Clean, uncluttered composition`;

    console.log('📊 Using analysis-guided prompt (simplified)');
    console.log('Prompt preview:', enhancedPrompt.substring(0, 200) + '...');
    
    return enhancedPrompt;
  }
}

// Helper function to extract concise style hints from analysis
function extractStyleHints(analysis) {
  if (!analysis) return '';
  
  const lower = analysis.toLowerCase();
  
  // Extract style keywords
  if (lower.includes('cartoon') || lower.includes('illustration')) {
    if (lower.includes('soft') || lower.includes('rounded')) {
      return 'soft 3D cartoon';
    }
    return 'cartoon';
  }
  if (lower.includes('minimalist') || lower.includes('simple')) {
    return 'clean, minimalist';
  }
  if (lower.includes('realistic') || lower.includes('photo')) {
    return 'realistic';
  }
  
  return 'professional, clean';
}


