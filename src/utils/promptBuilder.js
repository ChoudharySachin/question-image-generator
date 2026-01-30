// Prompt builder for converting math questions to contextual image generation prompts
// Version: 2.1.0 - Added 3D object detection and dynamic visual styles
//
// STRATEGY:
// Smart detection: Determine if question needs mathematical diagrams or contextual illustrations
// - Mathematical diagrams: graphs, plots, coordinate planes, geometric constructions
// - Contextual illustrations: cartoon objects representing word problem scenarios
//
// Uses AI to dynamically identify visual elements that can be illustrated
// Uses Gemini Flash image generator for both types

import { apiConfig } from '../config/api.js';

// Tutero Brand Colors (for reference in prompts)
const BRAND_COLORS = {
  primary: '#478CFF',      // Blue - main shapes/lines
  secondary: '#FFAA00',    // Orange - points/accents
  contrast: '#F391B6',     // Pink - alternate elements
  lightBlue: '#D6E9FF',    // Light blue fills
  lightOrange: '#FFE799',  // Light orange fills
  axisGrey: '#1D233A',     // Grey for axes in graphs
  black: '#000000',        // Annotations
  annotation: '#000000'    // Annotations
};

// Cache for AI visual analysis to avoid duplicate calls
const visualAnalysisCache = new Map();

/**
 * Detect if a question is an array-type question (mentions rows, columns, or arrays)
 * Returns details about the array structure if detected
 */
function detectArrayQuestion(questionText) {
  const text = questionText.toLowerCase();

  // Improved patterns to handle spaces inside delimiters like $ 2 $ or ( 2 )
  const num = /[\$\(\[]?\s*(\d+)\s*[\$\)\]]?/.source;

  // Pattern 1: "X rows of Y" or "X columns of Y"
  const rowsOfPattern = new RegExp(`${num}\\s*rows?\\s+of\\s+${num}`, 'i');
  const columnsOfPattern = new RegExp(`${num}\\s*columns?\\s+of\\s+${num}`, 'i');

  // Pattern 2: "X by Y array" or "X × Y array" or "X x Y array"
  const arrayPattern = new RegExp(`${num}\\s*(?:by|×|x)\\s*${num}\\s*array`, 'i');

  // Pattern 3: "array with X rows and Y columns"
  const arrayWithPattern = new RegExp(`array\\s+(?:with|of)\\s+${num}\\s*rows?\\s+(?:and|,)\\s*${num}\\s*columns?`, 'i');
  const arrayWithPattern2 = new RegExp(`array\\s+(?:with|of)\\s+${num}\\s*columns?\\s+(?:and|,)\\s*${num}\\s*rows?`, 'i');

  // Pattern 4: "X in each of Y rows"
  const inEachRowPattern = new RegExp(`${num}\\s+in\\s+each\\s+of\\s+${num}\\s+rows?`, 'i');
  const inEachRowPattern2 = new RegExp(`${num}\\s+rows?\\s+with\\s+${num}\\s+in\\s+each`, 'i');

  const hasRowKeyword = /\brows?\b/i.test(text);
  const hasColumnKeyword = /\bcolumns?\b/i.test(text);
  const hasArrayKeyword = /\barray\b/i.test(text);

  let rows = null;
  let columns = null;
  let patternFound = null;

  // Try to match specific patterns
  let match = text.match(rowsOfPattern);
  if (match) {
    rows = parseInt(match[1]);
    columns = parseInt(match[2]);
    patternFound = 'rows_of';
  }

  if (!patternFound) {
    match = text.match(columnsOfPattern);
    if (match) {
      columns = parseInt(match[1]);
      rows = parseInt(match[2]);
      patternFound = 'columns_of';
    }
  }

  if (!patternFound) {
    match = text.match(inEachRowPattern);
    if (match) {
      columns = parseInt(match[1]); // items per row
      rows = parseInt(match[2]);
      patternFound = 'in_each_row';
    }
  }

  if (!patternFound) {
    match = text.match(inEachRowPattern2);
    if (match) {
      rows = parseInt(match[1]);
      columns = parseInt(match[2]);
      patternFound = 'rows_with_each';
    }
  }

  if (!patternFound) {
    match = text.match(arrayPattern);
    if (match) {
      rows = parseInt(match[1]);
      columns = parseInt(match[2]);
      patternFound = 'array_dimensions';
    }
  }

  if (!patternFound) {
    match = text.match(arrayWithPattern);
    if (match) {
      rows = parseInt(match[1]);
      columns = parseInt(match[2]);
      patternFound = 'array_with';
    }
  }

  if (!patternFound) {
    match = text.match(arrayWithPattern2);
    if (match) {
      columns = parseInt(match[1]);
      rows = parseInt(match[2]);
      patternFound = 'array_with';
    }
  }

  // If we found array indicators but no specific dimensions, check for standalone numbers
  if (!patternFound && (hasRowKeyword || hasColumnKeyword || hasArrayKeyword)) {
    const numbersNearRows = text.match(new RegExp(`${num}\\s*rows?`, 'i'));
    const numbersNearColumns = text.match(new RegExp(`${num}\\s*columns?`, 'i'));

    if (numbersNearRows) rows = parseInt(numbersNearRows[1]);
    if (numbersNearColumns) columns = parseInt(numbersNearColumns[1]);

    if (rows || columns) patternFound = 'keyword_based';
  }

  if (patternFound && (rows || columns)) {
    // Items that can be arranged in arrays - expanded list
    const visualNouns = [
      'apple', 'orange', 'banana', 'fruit', 'ball', 'marble', 'bead', 'button',
      'flower', 'tulip', 'rose', 'daisy', 'star', 'heart', 'circle', 'dot', 'point',
      'item', 'object', 'cookie', 'candy', 'cupcake', 'cake', 'book', 'pencil', 'pen',
      'eraser', 'chair', 'desk', 'table', 'car', 'truck', 'bus', 'student', 'person',
      'child', 'tree', 'plant', 'seed', 'egg', 'coin', 'sticker', 'block', 'brick',
      'tile', 'box', 'cup', 'glass', 'bottle', 'toy', 'doll', 'bear', 'robot',
      'fish', 'bird', 'butterfly', 'bee', 'sheep', 'cow', 'pig', 'chicken',
      'shell', 'rock', 'stone', 'gem', 'card', 'ticket', 'stamp', 'pizza', 'sandwich', 'muffin'
    ];

    let mainNoun = 'items';
    let singularNoun = 'item';

    // Search for noun in text
    for (const noun of visualNouns) {
      const regex = new RegExp(`\\b${noun}s?\\b`, 'i');
      if (regex.test(text)) {
        singularNoun = noun;
        mainNoun = noun + 's';
        break;
      }
    }

    if (rows && !columns) columns = 1;
    if (columns && !rows) rows = 1;

    console.log(`🔢 Array question detected: ${rows} rows × ${columns} columns of ${singularNoun}`);

    return {
      isArrayQuestion: true,
      rows: rows,
      columns: columns,
      totalItems: rows * columns,
      mainNoun: mainNoun,
      singularNoun: singularNoun,
      pattern: patternFound,
      isWide: columns > rows * 2,
      isTall: rows > columns * 2
    };
  }

  return { isArrayQuestion: false };
}

/**
 * Build a prompt specifically for array-type questions
 * Creates simple colored icons arranged in the specified grid
 */
function buildArrayPrompt(arrayInfo) {
  const { rows, columns, mainNoun, singularNoun, totalItems, isWide, isTall } = arrayInfo;

  console.log(`📐 Building array prompt: ${rows} rows × ${columns} columns of ${singularNoun} icons`);

  // Generate a visual text representation of the grid to help the AI model
  let visualGrid = '';
  for (let r = 1; r <= Math.min(rows, 10); r++) {
    visualGrid += `Row ${r}: ` + Array(Math.min(columns, 15)).fill('🔴').join('') + (columns > 15 ? '...' : '') + '\n';
  }
  if (rows > 10) visualGrid += '...\n';

  const orientationNote = isWide
    ? `The array is VERY WIDE. Ensure all ${columns} items fit on a single horizontal line before starting the next row.`
    : (isTall ? `The array is VERY TALL. Ensure there are exactly ${rows} rows.` : '');

  const prompt = `**ARRAY ILLUSTRATION - NUMERICAL ACCURACY REQUIRED**

Create a clean, organized array (grid) of simple ${singularNoun} icons.

**EXACT GRID DIMENSIONS:**
- **ROWS: ${rows}** (Horizontal lines of items)
- **COLUMNS: ${columns}** (Vertical lines of items)
- **TOTAL ITEMS: ${totalItems}**
- This must be a PERFECT RECTANGLE of ${rows} rows and ${columns} columns.
${orientationNote}

**VISUAL STRUCTURE TO FOLLOW:**
${visualGrid}
(Note: Use ${singularNoun} icons instead of red circles. Follow the EXACT count of ${rows} rows and ${columns} columns.)

**ICON STYLE:**
- Simple, flat, 2D icons (minimalist style)
- Each ${singularNoun} must be IDENTICAL
- Color: Use a single bright Tutero Blue (#478CFF) or Red (#E53935)
- No shadows, no gradients, no 3D effects
- Maintain consistent spacing between all items

**CRITICAL CONSTRAINTS:**
1. **DO NOT ESTIMATE**: Count the items. There must be EXACTLY ${columns} items in every row.
2. **DO NOT ADD DECORATION**: No boxes, no backgrounds, no extra objects.
3. **NO TEXT**: Do not write "Row 1", "Total", "Items", or any numbers/labels. **DO NOT include hex codes (like #478CFF) or color names as text.**
4. **ALIGNMENT**: Use a strict mathematical grid alignment.

**TECHNICAL:**
- Background: Pure White (#FFFFFF)
- Aspect Ratio: 16:9
- Spacing: Clear, even gaps between all items so they are easy for a student to count.`;

  return prompt;
}

/**
 * Simple noun extraction as a fallback when AI analysis fails
 * Extracts key visual nouns from the question text
 */
function extractKeyNounsFromQuestion(questionText) {
  // Common visual nouns that can be illustrated
  const visualNouns = [
    // Places
    'town', 'city', 'village', 'country', 'farm', 'garden', 'park', 'school', 'house', 'building', 'store', 'shop', 'market', 'factory', 'hospital', 'library', 'museum', 'zoo', 'beach', 'forest', 'mountain', 'river', 'lake', 'ocean', 'island',
    // People
    'population', 'person', 'people', 'student', 'teacher', 'child', 'children', 'boy', 'girl', 'sister', 'brother', 'sibling', 'man', 'woman', 'family', 'team', 'group', 'class', 'crowd', 'baby', 'toddler', 'infant', 'adult', 'teenager',
    // Animals
    'dog', 'cat', 'bird', 'fish', 'horse', 'cow', 'pig', 'sheep', 'chicken', 'rabbit', 'duck', 'frog', 'butterfly', 'bee', 'ant', 'elephant', 'lion', 'tiger', 'bear', 'monkey', 'snake', 'turtle', 'whale', 'dolphin',
    // Plants
    'tree', 'flower', 'plant', 'grass', 'leaf', 'seed', 'fruit', 'vegetable', 'apple', 'orange', 'banana', 'tomato', 'carrot', 'tulip', 'rose', 'sunflower', 'daffodil',
    // Objects
    'car', 'bus', 'truck', 'train', 'plane', 'boat', 'ship', 'bicycle', 'ball', 'book', 'pen', 'pencil', 'paper', 'box', 'bag', 'basket', 'bottle', 'cup', 'plate', 'chair', 'table', 'desk', 'meeting room', 'office', 'bed', 'door', 'window', 'clock', 'phone', 'computer', 'pizza', 'cake', 'cookie', 'candy', 'ice cream', 'marble', 'coin', 'card', 'ticket', 'toy', 'block', 'brick', 'tile', 'shelf', 'jar', 'container', 'calendar', 'plank', 'wood', 'board', 'log', 'stick', 'pole', 'hammer', 'tool', 'shoe', 'socks', 'hat', 'shirt',
    // Food
    'food', 'meal', 'breakfast', 'lunch', 'dinner', 'snack', 'meeting', 'bread', 'rice', 'pasta', 'meat', 'cheese', 'egg', 'milk', 'juice', 'water', 'donut', 'muffin', 'pizza', 'cookie', 'apple', 'orange', 'banana',
    // Nature
    'sun', 'moon', 'star', 'cloud', 'rain', 'snow', 'wind', 'fire', 'rock', 'sand', 'dirt', 'water',
    // Shapes (as objects)
    'circle', 'square', 'triangle', 'rectangle', 'cube', 'sphere', 'cylinder', 'cone', 'pyramid',
    // Money/Currency
    'money', 'dollar', 'cent', 'wallet', 'bank',
    // Measurement tools
    'ruler', 'scale', 'thermometer', 'meter', 'tape'
  ];

  // Months - when mentioned, should suggest calendar as the visual
  const months = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ];

  // Days of the week - also suggest calendar
  const daysOfWeek = [
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'
  ];

  // Concept-to-visual mapping: when these concepts appear, suggest specific visuals
  const conceptToVisualMap = {
    // Time concepts
    'day': 'calendar',
    'days': 'calendar',
    'week': 'calendar',
    'weeks': 'calendar',
    'month': 'calendar',
    'months': 'calendar',
    'year': 'calendar',
    'years': 'calendar',
    'date': 'calendar',
    'dates': 'calendar',
    // Money concepts
    'price': 'money',
    'cost': 'money',
    'pay': 'money',
    'buy': 'shopping',
    'sell': 'shopping',
    'purchase': 'shopping',
    // Distance/measurement
    'distance': 'road',
    'length': 'ruler',
    'height': 'ruler',
    'width': 'ruler',
    'area': 'grid',
    'perimeter': 'shape',
    // Speed/motion
    'travel': 'road',
    'drive': 'car',
    'walk': 'person',
    'run': 'person',
  };

  // Abstract nouns that should be translated to concrete visuals
  const abstractToConcreteMap = {
    'population': 'people',
    'inhabitants': 'people',
    'residents': 'people',
    'citizens': 'people',
    'workforce': 'workers',
    'audience': 'people',
    'community': 'people',
    'society': 'people'
  };

  const text = questionText.toLowerCase();
  const foundNouns = [];
  const foundAbstract = [];
  const foundConcepts = [];
  const impliedVisuals = [];

  // Check for months (implies calendar)
  let hasMonth = false;
  const foundMonths = [];
  for (const month of months) {
    const regex = new RegExp(`\\b${month}\\b`, 'i');
    if (regex.test(text)) {
      hasMonth = true;
      foundMonths.push(month.charAt(0).toUpperCase() + month.slice(1));
    }
  }
  if (hasMonth) {
    impliedVisuals.push('calendar');
    // Add the specific months found
    foundNouns.push(...foundMonths.map(m => m + ' calendar'));
    console.log(`📅 Months detected: ${foundMonths.join(', ')} → suggesting calendar visual`);
  }

  // Check for days of week (implies calendar)
  let hasDayOfWeek = false;
  for (const day of daysOfWeek) {
    const regex = new RegExp(`\\b${day}\\b`, 'i');
    if (regex.test(text)) {
      hasDayOfWeek = true;
      break;
    }
  }
  if (hasDayOfWeek && !impliedVisuals.includes('calendar')) {
    impliedVisuals.push('calendar');
  }

  // Check for concept-to-visual mappings
  for (const [concept, visual] of Object.entries(conceptToVisualMap)) {
    const regex = new RegExp(`\\b${concept}\\b`, 'i');
    if (regex.test(text)) {
      // Special check: Don't suggest calendar for age/time measurements (e.g. "5 years old")
      if (visual === 'calendar' && /\b(old|age)\b/i.test(text)) {
        continue;
      }

      foundConcepts.push(concept);
      if (!impliedVisuals.includes(visual) && !foundNouns.includes(visual)) {
        impliedVisuals.push(visual);
      }
    }
  }

  // Check for visual nouns
  for (const noun of visualNouns) {
    // Use word boundary to avoid partial matches
    const regex = new RegExp(`\\b${noun}s?\\b`, 'i');
    if (regex.test(text)) {
      foundNouns.push(noun);
    }
  }

  // Check for abstract nouns and translate them
  for (const [abstract, concrete] of Object.entries(abstractToConcreteMap)) {
    const regex = new RegExp(`\\b${abstract}\\b`, 'i');
    if (regex.test(text)) {
      foundAbstract.push(abstract);
      if (!foundNouns.includes(concrete)) {
        foundNouns.push(concrete);
      }
    }
  }

  // Add implied visuals to the found nouns ONLY if no explicit nouns were found
  // This prevents "ruler" (from length) overpowering "wooden plank" (explicit object)
  if (foundNouns.length === 0) {
    for (const visual of impliedVisuals) {
      if (!foundNouns.includes(visual)) {
        foundNouns.push(visual);
      }
    }
  }

  // Build scenario from found nouns
  let scenario = '';
  if (foundNouns.length > 0) {
    scenario = foundNouns.join(' and ');
  }

  // Extract spatial relationships from the text using regex patterns
  const spatialRelationships = [];
  const spatialPrepositions = [
    'in', 'on', 'under', 'inside', 'outside', 'next to', 'beside', 'behind',
    'in front of', 'above', 'below', 'between', 'around', 'within', 'near',
    'into', 'onto', 'through', 'across', 'among'
  ];
  
  for (const prep of spatialPrepositions) {
    // Match patterns like "X in/on/under Y" or "X is in/on/under Y"
    const regex = new RegExp(`(\\w+(?:\\s+\\w+)?)\\s+(?:is\\s+|are\\s+)?${prep}\\s+(?:a\\s+|an\\s+|the\\s+)?(\\w+(?:\\s+\\w+)?)`, 'gi');
    let match;
    while ((match = regex.exec(text)) !== null) {
      const subject = match[1].trim();
      const location = match[2].trim();
      // Filter out common false positives
      if (subject.length > 1 && location.length > 1 && 
          !['what', 'how', 'many', 'much', 'there', 'are', 'is', 'it'].includes(subject.toLowerCase())) {
        spatialRelationships.push(`${subject} ${prep} ${location}`);
      }
    }
  }

  console.log(`📋 Fallback noun extraction found: ${foundNouns.join(', ') || 'none'}`);
  if (foundAbstract.length > 0) {
    console.log(`📋 Abstract nouns translated: ${foundAbstract.join(', ')}`);
  }
  if (impliedVisuals.length > 0) {
    console.log(`📋 Implied visuals from concepts: ${impliedVisuals.join(', ')}`);
  }
  if (spatialRelationships.length > 0) {
    console.log(`📍 Spatial relationships found: ${spatialRelationships.join(', ')}`);
  }

  return {
    objects: foundNouns,
    abstractNouns: foundAbstract,
    impliedVisuals: impliedVisuals,
    spatialRelationships: spatialRelationships,
    scenario: scenario
  };
}

/**
 * Use AI to analyze question and extract visual elements that can be illustrated
 * This replaces hardcoded keyword matching with intelligent analysis
 */
async function analyzeVisualElements(questionText) {
  // Check cache first
  const cacheKey = questionText.trim().toLowerCase();
  if (visualAnalysisCache.has(cacheKey)) {
    console.log('✓ Using cached visual analysis');
    return visualAnalysisCache.get(cacheKey);
  }

  try {
    const { apiKey, baseUrl } = apiConfig.openRouter;

    const analysisPrompt = `You are analyzing a math question to determine what visual elements can be illustrated in an image.

QUESTION: "${questionText}"

Your task is to identify:
1. What TYPE of image is needed (diagram, contextual_illustration, or none)
2. What KEY NOUNS should be shown - extract ALL concrete nouns that can be visualized
3. What QUANTITIES are mentioned
4. What CONTEXT or SCENARIO should be depicted
5. What is the STUDENT LEVEL (primary or secondary) based on the math/language complexity
6. What SPATIAL RELATIONSHIPS exist between objects (in, on, under, next to, inside, outside, around, between, behind, in front of, etc.)
7. What LOCATION CLUES describe WHERE objects are positioned relative to each other

CRITICAL: You MUST extract key nouns AND infer appropriate visuals.
- EDUCATIONAL STYLE: These images are for schools. While the subject might include buildings or offices, the visual style must remain educational and school-appropriate.
- SETTINGS: Use school, classroom, home, park, or natural settings where appropriate. Corporate buildings and offices are allowed if mentioned in the question, but should be rendered in an educational style.
- **NO ABSTRACT DECORATION**: Do NOT allow abstract swooshes, floating curves, or decorative background shapes. All elements must be physical objects that belong in the school/educational scene.
- STUDENT LEVEL DETECTION:
  * PRIMARY: Simple arithmetic (addition, subtraction, basic multiplication), friendly language, topics like toys, animals, local park.
  * SECONDARY: Algebra, geometry, complex word problems, more formal language.
- PRIORITIZE the main physical object mentioned in the text.
- ONLY infer tools/symbols (like "ruler" for length, "money" for cost) if NO specific noun is clearly the main subject, or if they are secondary context.
- For word problems, ALWAYS describe a single, cohesive scene where elements interact.
- LOGICAL REALISM: The scene must be grounded in reality. NO floating abstract symbols, connections, or diagrams above the real-world objects.
- SIMPLICITY: Avoid crowded scenes with dozens of small elements. Focus on a few representative objects.
- If multiple related events (class, dinner), combine them logically (e.g., "student eating dinner at a desk with a laptop showing a class").
- Places: town, city, village, farm, garden, school, etc.
- People: population (→ people), students, teachers, children, etc.
- Animals: any animal mentioned
- Objects: any physical object mentioned
- Plants: flowers, trees, etc.
- Time concepts: months/days/weeks (→ calendar ONLY if dates/scheduling; otherwise illustrate subject)
- Money concepts: price, cost, pay (→ money, coins)
- Travel concepts: distance, speed, travel (→ road, car, vehicle)

AMBIGUITY CHECK (CRITICAL):
- "Plank": If question mentions length, cutting, wood, cm, m -> "WOODEN PLANK/BOARD". If fitness context -> "PERSON DOING PLANK". (Default to WOODEN PLANK for math problems involving length).
- "Bank": If question mentions river/water -> "RIVER BANK". If money -> "BANK BUILDING".
- "Bat": If sports -> "BASEBALL BAT". If animal -> "BAT ANIMAL".
- "Scale": If map -> "MAP SCALE". If weight -> "WEIGHING SCALE".
- "Pair": DO NOT assume "shoes". Only show shoes if explicitly mentioned. Otherwise, illustrate the items being paired (e.g., "pair of sisters" -> two girls).
- "Ages": If question is about ages of people, illustrate the PEOPLE (e.g. sisters, students) in a relevant setting. Do NOT show generic symbols or shoes.

Return a JSON object with this exact structure:
{
  "imageType": "diagram" | "contextual_illustration" | "none",
  "canBeIllustrated": true | false,
  "visualDescription": "Brief description of what should be shown",
  "objects": ["MUST contain the key visual nouns from the question"],
  "quantities": [numbers from the question],
  "scenario": "The context or setting (e.g., 'students in a classroom', 'children playing in a park')",
  "spatialRelationships": ["Array of spatial relationship phrases describing WHERE objects are, e.g., 'bananas inside box', 'apples on table', 'bird under tree'"],
  "studentLevel": "primary" | "secondary",
  "reasoning": "Why this should/shouldn't be illustrated"
}

RULES:
- imageType "diagram": For graphs, plots, coordinate planes, equations, geometric diagrams

- imageType "contextual_illustration": For word problems. MUST be a single cohesive, LOGICAL scene. NO abstract diagrams, NO floating symbols, NO connection lines unless it's a map.

- imageType "none": ONLY for pure unit conversion with NO context (e.g., "convert 3 hours to minutes")
- ALWAYS translate abstract concepts to concrete visuals:
  * "population" → ["people", "town"] or ["people", "city"]
  * "class of students" → ["students", "classroom"]
  * "team" → ["students", "group"]
  * "meeting" → ["students", "classroom", "desks"] or ["teachers", "staff room"]
- INFER appropriate visual objects from context:
  * Specific dates mentioned (January 1st, Monday) → include "calendar" in objects
  * Question asks about scheduling/dates → include "calendar" in objects
  * BUT if time is measuring age (e.g. "22 months old") → illustrate the SUBJECT (baby), DO NOT include "calendar"
  * Money/price/cost mentioned → include "money" or "coins" in objects, BUT prioritize the item being bought (e.g. if "tickets cost $60", show "tickets" AND "money" - tickets first)
  * Distance/travel mentioned → include "road" or "path" in objects
  * Quantity/Length/Width mentioned (e.g. "plank is 10cm") → illustrate the OBJECT (plank), DO NOT include "ruler" unless asked to measure.
  * Speed mentioned → include "vehicle" or "car" in objects
- The "objects" array should contain the KEY NOUNS that make this question unique
- Be AGGRESSIVE about extracting nouns and inferring visual objects
- ALMOST EVERY question can be illustrated - think creatively!
- For questions involving multiple activities (e.g., someone doing X and Y), visualize the subject doing the main action with context for the other.

**CRITICAL - SPATIAL RELATIONSHIPS:**
- ALWAYS extract location/positional prepositions that describe WHERE objects are relative to each other
- Common spatial prepositions: in, on, under, inside, outside, next to, beside, behind, in front of, above, below, between, around, within, through, across, near, far from
- These are ESSENTIAL for the image to correctly depict the scene
- Examples:
  * "apples in a basket" → spatialRelationships: ["apples inside basket"]
  * "cat on the table" → spatialRelationships: ["cat on top of table"]
  * "fish in a tank" → spatialRelationships: ["fish inside tank"]
  * "books between bookends" → spatialRelationships: ["books positioned between bookends"]
  * "bird under the tree" → spatialRelationships: ["bird underneath tree"]
- If objects have NO explicit spatial relationship, leave spatialRelationships as empty array []
- But if the question says objects are "in", "on", "inside" something, you MUST capture this!

EXAMPLES:

Question: "How many more days does July have than June?"
Response: {
  "imageType": "contextual_illustration",
  "canBeIllustrated": true,
  "visualDescription": "Two calendar pages showing July and June side by side",
  "objects": ["calendar", "July", "June"],
  "quantities": [],
  "scenario": "two calendar months for comparison",
  "reasoning": "Comparing days in months - show two calendar pages for July and June"
}

Question: "The population of a town is modelled by P(t). If the population doubles every 10 years, what is k?"
Response: {
  "imageType": "contextual_illustration",
  "canBeIllustrated": true,
  "visualDescription": "A town with people representing population growth",
  "objects": ["town", "people", "buildings"],
  "quantities": [10],
  "scenario": "people in a growing town",
  "reasoning": "Population of a town - show town with people to represent the concept"
}

Question: "The population of a city is 910000. What is the order of magnitude?"
Response: {
  "imageType": "contextual_illustration",
  "canBeIllustrated": true,
  "visualDescription": "A group of people in a city setting to represent population",
  "objects": ["city", "people", "buildings"],
  "quantities": [910000],
  "scenario": "people in a city",
  "reasoning": "Population is abstract but can be visualized as people in an urban setting"
}

Question: "A car travels 120 km in 2 hours. What is its speed?"
Response: {
  "imageType": "contextual_illustration",
  "canBeIllustrated": true,
  "visualDescription": "A car on a road with distance markers",
  "objects": ["car", "road"],
  "quantities": [120, 2],
  "scenario": "car traveling on a road",
  "reasoning": "Speed problem - show a car on a road to represent travel"
}

Question: "Convert 3 hours 45 minutes to minutes"
Response: {
  "imageType": "none",
  "canBeIllustrated": false,
  "visualDescription": null,
  "objects": [],
  "quantities": [3, 45],
  "scenario": null,
  "reasoning": "Pure time conversion with no concrete visual elements or context"
}

Question: "There are 15 tulips and 9 daffodils. How many flowers?"
Response: {
  "imageType": "contextual_illustration",
  "canBeIllustrated": true,
  "visualDescription": "Tulips and daffodils in a garden",
  "objects": ["tulips", "daffodils", "flowers"],
  "quantities": [15, 9],
  "scenario": "flowers in a garden",
  "spatialRelationships": ["tulips growing in garden", "daffodils growing in garden"],
  "reasoning": "Concrete objects that can be clearly illustrated"
}

Question: "There are 5 bananas in a box. 2 are removed. How many are left?"
Response: {
  "imageType": "contextual_illustration",
  "canBeIllustrated": true,
  "visualDescription": "Bananas inside an open box with some remaining",
  "objects": ["bananas", "box"],
  "quantities": [5, 2],
  "scenario": "bananas contained inside a box",
  "spatialRelationships": ["bananas inside box", "bananas contained within box"],
  "reasoning": "The bananas must be shown INSIDE the box, not next to it - the 'in a box' location is critical"
}

Question: "A cat sits on a mat. There are 3 toys around the cat."
Response: {
  "imageType": "contextual_illustration",
  "canBeIllustrated": true,
  "visualDescription": "A cat sitting on a mat with toys surrounding it",
  "objects": ["cat", "mat", "toys"],
  "quantities": [3],
  "scenario": "cat on mat with toys around",
  "spatialRelationships": ["cat sitting on top of mat", "toys positioned around cat"],
  "reasoning": "Clear spatial relationships: cat ON mat, toys AROUND cat"
}

Now analyze this question and return ONLY the JSON object, no other text:`;

    console.log('🤖 Calling AI to analyze visual elements...');

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': window.location.origin || 'http://localhost:8080',
        'X-Title': 'Math Image Generator'
      },
      body: JSON.stringify({
        model: 'google/gemini-1.5-flash', // Fast, reliable, and consistent with the stack
        messages: [
          {
            role: 'user',
            content: analysisPrompt
          }
        ],
        // response_format: { type: 'json_object' }, // Removed: can cause issues with non-OpenAI models
        temperature: 0.3, // Lower temperature for more consistent analysis
        max_tokens: 500
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Visual analysis API error:', errorText);
      throw new Error(`API error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;

    if (!content) {
      throw new Error('No content in API response');
    }

    // Try to parse JSON, handling potential markdown code blocks
    let jsonContent = content.trim();
    if (jsonContent.startsWith('```')) {
      // Remove markdown code blocks
      jsonContent = jsonContent.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    }

    const analysis = JSON.parse(jsonContent);
    console.log('✓ Visual analysis complete:', analysis);

    // Cache the result
    visualAnalysisCache.set(cacheKey, analysis);

    return analysis;
  } catch (error) {
    console.error('Error analyzing visual elements:', error);

    // SMART FALLBACK: Extract nouns directly from the question
    console.log('🔄 Using fallback noun extraction...');
    const extracted = extractKeyNounsFromQuestion(questionText);

    // If we found nouns, use them
    if (extracted.objects.length > 0) {
      console.log(`✓ Fallback found ${extracted.objects.length} visual nouns: ${extracted.objects.join(', ')}`);
      if (extracted.spatialRelationships && extracted.spatialRelationships.length > 0) {
        console.log(`✓ Fallback found ${extracted.spatialRelationships.length} spatial relationships`);
      }
      return {
        imageType: 'contextual_illustration',
        canBeIllustrated: true,
        visualDescription: `Illustration showing ${extracted.objects.join(' and ')}`,
        objects: extracted.objects,
        quantities: [],
        scenario: extracted.scenario,
        spatialRelationships: extracted.spatialRelationships || [],
        studentLevel: questionText.length < 50 ? 'primary' : 'secondary', // Crude heuristic for fallback
        reasoning: 'Fallback noun extraction from question text'
      };
    }

    // No nouns found - truly generic fallback
    return {
      imageType: 'contextual_illustration',
      canBeIllustrated: true,
      visualDescription: 'Generic illustration',
      objects: [],
      quantities: [],
      scenario: null,
      spatialRelationships: [],
      studentLevel: 'primary',
      reasoning: 'Fallback due to analysis error - no visual nouns detected'
    };
  }
}

// Detect if question requires mathematical diagram with axes/grids
function needsMathematicalDiagram(questionText) {
  const text = questionText.toLowerCase();

  // Keywords that indicate need for mathematical diagrams with axes/grids
  const diagramKeywords = [
    'plot', 'graph', 'sketch',
    'coordinate plane', 'cartesian plane', 'number line',
    'x-axis', 'y-axis', 'axes',
    'linear equation', 'quadratic equation', 'equation of',
    'gradient', 'slope', 'intercept',
    'function', 'relation',
    'parabola', 'hyperbola', 'exponential',
    'scatter plot', 'line of best fit',
    'simultaneous equations'
  ];

  // Check for plotting/graphing patterns
  const hasPlottingPattern =
    /\bplot\b/.test(text) ||
    /\bgraph\b/.test(text) ||
    /\bsketch\b/.test(text) ||
    /y\s*=/.test(text) ||
    /f\(x\)/.test(text);

  // Check for coordinate patterns like (x, y) or specific coordinates
  const hasCoordinates = /\(\s*-?\d+\s*,\s*-?\d+\s*\)/.test(text);

  // Check if question contains diagram keywords
  const hasDiagramKeywords = diagramKeywords.some(keyword => text.includes(keyword));

  return hasPlottingPattern || (hasDiagramKeywords && hasCoordinates);
}

// NOTE: The old extractContextualElements function with hardcoded keyword matching has been removed.
// Visual element extraction is now done dynamically via AI (see analyzeVisualElements function above).

// Build a descriptive contextual illustration prompt using AI analysis
// This is used when the question does NOT specify a particular format (table, graph, etc.)
// It uses AI-extracted visual elements to generate an appropriate illustration
function buildContextualPrompt(questionText, contextText, visualAnalysis) {
  const fullQuestion = contextText ? `${questionText}\n\nContext: ${contextText}` : questionText;

  // Check if question explicitly requires text (like signs, labels, etc.)
  const needsText = /sign|label|text|word|write|written|says|reads/.test(fullQuestion.toLowerCase());

  // Check if question involves inherently 3D objects that should be rendered in 3D
  const threeDObjects = [
    'pyramid', 'pyramids',
    'cone', 'cones',
    'sphere', 'spheres',
    'cylinder', 'cylinders',
    'cube', 'cubes',
    'prism', 'prisms',
    'tetrahedron', 'tetrahedra',
    'octahedron', 'octahedra',
    'dodecahedron',
    'icosahedron',
    'cuboid', 'cuboids',
    'hemisphere', 'hemispheres',
    'torus',
    '3d', '3-d', 'three-dimensional', 'three dimensional',
    'solid', 'solids',
    'volume', 'surface area'
  ];

  const text = fullQuestion.toLowerCase();
  const needs3D = threeDObjects.some(obj => {
    const regex = new RegExp(`\\b${obj}\\b`, 'i');
    return regex.test(text);
  });

  if (needs3D) {
    console.log('🎲 3D objects detected - enabling 3D rendering style');
  }

  // Extract key nouns/objects to make prompt VERY specific
  const keyObjects = visualAnalysis.objects && visualAnalysis.objects.length > 0
    ? visualAnalysis.objects
    : [];

  // Extract spatial relationships - CRITICAL for correct object positioning
  const spatialRelationships = visualAnalysis.spatialRelationships && visualAnalysis.spatialRelationships.length > 0
    ? visualAnalysis.spatialRelationships
    : [];

  // Build a highly specific object list for the prompt
  const objectListForPrompt = keyObjects.length > 0
    ? keyObjects.map(obj => obj.toUpperCase()).join(', ')
    : 'OBJECTS FROM THE QUESTION';

  // Use AI analysis to determine what to show, but be very explicit
  const scenario = visualAnalysis.scenario || '';
  const visualDescription = visualAnalysis.visualDescription || '';

  console.log(`📋 Key objects identified: ${objectListForPrompt}`);
  console.log(`📋 Scenario: ${scenario}`);
  if (spatialRelationships.length > 0) {
    console.log(`📍 Spatial relationships: ${spatialRelationships.join(', ')}`);
  }

  // Build quantity information with specifics
  let quantityContext = '';
  if (visualAnalysis.quantities && visualAnalysis.quantities.length > 0 && keyObjects.length > 0) {
    // Try to associate quantities with objects
    const quantities = visualAnalysis.quantities;
    quantityContext = `\nQuantities mentioned: ${quantities.join(', ')}`;
  }

  // Check for real-world textures/materials that should NOT be abstract geometry
  const realWorldMaterials = ['wood', 'glass', 'water', 'liquid', 'juice', 'stone', 'rock', 'metal', 'plastic', 'fabric', 'food', 'fruit', 'vegetable', 'bottle', 'jar', 'container'];
  const textLower = fullQuestion.toLowerCase();
  const hasRealWorldMaterial = realWorldMaterials.some(mat => textLower.includes(mat) || objectListForPrompt.toLowerCase().includes(mat));

  // Build visual style section
  let visualStyleSection;
  let technicalRequirementsSection;
  let colorConstraintSection;

  // Case 1: Pure Abstract Geometric Solids (Volume/SA of Cube/Sphere/etc) - AND NOT specific real material
  if (needs3D && !hasRealWorldMaterial) {
    visualStyleSection = `**Visual Style:**
- Simple, clean geometric diagram style (textbook style)
- SINGLE COLOR for the entire shape (use Tutero Blue #478CFF)
- Subtle shading ONLY to show 3D depth
- Show hidden edges with DASHED LINES
- Professional educational diagram quality

**CRITICAL - DO NOT:**
- Do NOT use different colors for different faces
- Do NOT add ground shadows or reflections
- Do NOT make it look like a realistic photo`;

    technicalRequirementsSection = `**Technical Requirements:**
- Pure white or transparent background ONLY
- NO ground shadows, NO reflections
- Single color with minimal shading
- Clean outlines and edges
- Dashed lines for hidden/back edges
- Size: 1200x675px`;

    colorConstraintSection = `**Color Palette:**
- STRICTLY use Tutero Brand Colors:
  * Blue: #478CFF (primary)
  * Orange: #FFAA00 (accent)
- Single color per object`;
  }
  // Case 2: Contextual Illustrations & Real World Objects (Bottles, Wood, Apples, Cars, People)
  else {
    const isPrimary = visualAnalysis.studentLevel === 'primary';

    visualStyleSection = `**Visual Style:**
- Clean, SIMPLE illustration style
- **GROUNDED IN REALITY**: All elements must exist logically within the scene (no floating symbols, abstract shapes, or diagrams above objects)
- **NO ABSTRACT ELEMENTS**: ABSOLUTELY NO abstract swooshes, floating curves, or decorative backdrops. The background must be clean and empty (white) OR a realistic setting.
- **EDUCATIONAL STYLE**: While images may include buildings or corporate items if specified in the subject, the overall visual style must remain school-appropriate and educational. Avoid overly formal or cold corporate aesthetics.
- ${isPrimary ?
        '**PRIMARY SCHOOL STYLE**: Vibrant, friendly, and playful. Use bright colors and simple, relatable shapes suitable for young children (ages 5-11).' :
        '**HIGH SCHOOL STYLE**: Sophisticated, clean, and modern. Use a polished "textbook" illustration style that is engaging for teenagers (ages 12-18).'}
- "Real world" objects THAT ARE SPECIFIED IN THE SUBJECT should be rendered with their appropriate physical properties and materials
- **SIMPLE, ICONIC LOOK** - avoid excessive detail, clutter, or "crowded" scenes
- For real-world objects, use simple NATURAL colors and textures appropriate for the object's material
- Modern, minimalist aesthetic
- Educational and professional quality`;


    technicalRequirementsSection = `**Technical Requirements:**
- Pure white or transparent background ONLY
- Soft, natural lighting (if 3D)
- Clean, vector-style appearance or simple 3D render
- Size: 1200x675px`;

    colorConstraintSection = `**Color Palette:**
- Use Tutero Brand Colors for abstract elements (Blue #478CFF, Orange #FFAA00)
- **FOR REAL WORLD OBJECTS:** Use appropriate NATURAL colors for the specific object (e.g., realistic colors for animals, plants, or materials)
- Keep colors vibrant, simple, and clean`;
  }

  // Build spatial positioning instructions - CRITICAL for correct object placement
  let spatialInstructions = '';
  if (spatialRelationships.length > 0) {
    spatialInstructions = `

**⚠️ CRITICAL SPATIAL POSITIONING (MUST FOLLOW):**
The following spatial relationships are ESSENTIAL to the image - objects MUST be positioned exactly as described:
${spatialRelationships.map(rel => `- ${rel.toUpperCase()}`).join('\n')}

DO NOT place objects randomly next to each other. The spatial relationships above are critical to the meaning of the image.`;
  }

  // Build the complete prompt - START with the specific objects to make it VERY clear
  const prompt = `**SUBJECT:** ${objectListForPrompt}

Create a clean, SIMPLE illustration of ${keyObjects.length > 0 ? keyObjects.join(' and ') : 'the key visual elements'}.
${scenario ? `**CONTEXT:** ${scenario}` : ''}
${visualDescription ? `**DESCRIPTION:** ${visualDescription}` : ''}${quantityContext}${spatialInstructions}

**SCENE COMPOSITION:**
Combine the following elements into a SINGLE COHESIVE SCENE (do not create separate isolated icons):
${keyObjects.length > 0
      ? keyObjects.map((obj, i) => `- ${obj.charAt(0).toUpperCase() + obj.slice(1)}`).join('\n')
      : '- The main visual elements from the question'}

${visualStyleSection}

${colorConstraintSection}

${technicalRequirementsSection}

**Important Guidelines:**
- For people: Use GENDER-NEUTRAL representation
- For people: Represent them as ${visualAnalysis.studentLevel === 'primary' ? 'CHILDREN or STUDENTS' : 'TEENAGERS or STUDENTS'} unless adults are specifically mentioned.
- For animals: Show ONLY the type explicitly mentioned
- Do NOT include names or personal identifiers

🚫 **CRITICAL TEXT & GRAPHICS RULE:**
- **DO NOT include hex codes (e.g., #478CFF), color names, or technical data as text.**
- **DO NOT ADD DECORATIVE CURVES, SWOOSHES, OR ABSTRACT BACKGROUND SHAPES.**
- ${needsText ?
      'Include ONLY text explicitly mentioned in the question (e.g. on signs or labels).' :
      'ABSOLUTELY NO TEXT, NUMBERS, OR LABELS - The image must be purely visual with NO writing of any kind.'}

**Key Requirements:**
- ${keyObjects.length > 0 ? keyObjects.join(', ') : 'All objects'} must be clearly visible and recognizable
- Clean, uncluttered composition
- Professional educational quality`;

  return prompt;
}

// Build prompt for mathematical diagrams (graphs, plots, coordinate planes)
function buildMathematicalDiagramPrompt(questionText, contextText) {
  const fullQuestion = contextText ? `${questionText}\n\nContext: ${contextText}` : questionText;

  // Check if question explicitly requires text (like signs, labels on objects, etc.)
  const needsText = /sign|label|text|word|write|written|says|reads/.test(questionText.toLowerCase());

  // Extract specific mathematical requirements
  const hasEquation = /y\s*=|f\(x\)|equation/.test(questionText.toLowerCase());
  const hasCoordinates = /\(\s*-?\d+\s*,\s*-?\d+\s*\)/.test(questionText);
  const isNumberLine = /number\s+line/.test(questionText.toLowerCase());

  const prompt = `Create a clean, professional mathematical diagram for this question.

QUESTION: ${fullQuestion}

##CRITICAL TEXT RULE
- **DO NOT include hex codes (e.g., #478CFF), color names, or scale numbers as text in the image.**
${needsText ?
      '- Include ONLY the text explicitly mentioned in the question.' :
      '- ABSOLUTELY NO TEXT OR NUMBERS IN THE IMAGE - No axis labels, no scale numbers, no coordinates, no labels of any kind. The diagram must be purely visual.'}

##Diagram Requirements
- Professional mathematics textbook quality
- Clean, precise rendering
- Appropriate mathematical diagram type based on the question
${hasEquation ? '- Plot the equation/function accurately' : ''}
${hasCoordinates ? '- Mark specific coordinate points clearly with colored dots (NO coordinate labels)' : ''}
${isNumberLine ? '- Create a clear number line with tick marks (NO numbers on the ticks)' : ''}

##Visual Style
- Use Tutero brand colors:
  * Main lines/curves: Blue #478CFF
  * Points/markers: Orange #FFAA00
  * Axes: Grey #1D233A or Black #000000
- Clean coordinate axes with arrows (NO x/y labels)
- Grid lines if appropriate (light grey, subtle)
- Tick marks WITHOUT numbers
- Smooth, professional curves

##Layout
- White or transparent background ONLY
- Appropriate axis ranges for the data
- NO text, NO numbers, NO labels anywhere
- No question text in the image
- Professional spacing and padding

##Technical Details
- If plotting equations: use smooth curves with sufficient sampling
- If marking points: use filled circles in orange (NO coordinate text)
- Axes should have arrow tips (NO axis labels)
- Scale should match the numbers in the question but WITHOUT displaying numbers
- All elements clearly visible and properly sized
- Purely visual diagram - let the image speak through shapes, lines, and colors only

REMEMBER: NO TEXT OR NUMBERS unless explicitly required by the question. The diagram communicates through visual elements only.`;

  return prompt;
}

// Main export: Build appropriate prompt based on question type (with AI analysis)
export async function buildSimplePrompt({ questionText, contextText }) {
  if (!questionText || !questionText.trim()) {
    return 'Please provide a valid question to generate an image.';
  }

  // FIRST: Check if this is an array-type question (rows, columns, arrays)
  // These get special treatment with simple icon grids
  const arrayInfo = detectArrayQuestion(questionText);

  if (arrayInfo.isArrayQuestion) {
    console.log('🔢 Array question detected! Building specialized array prompt...');
    console.log(`📐 Layout: ${arrayInfo.rows} rows × ${arrayInfo.columns} columns of ${arrayInfo.mainNoun}`);

    const arrayPrompt = buildArrayPrompt(arrayInfo);
    console.log('✅ Generated array prompt preview:', arrayPrompt.substring(0, 150) + '...');

    return arrayPrompt;
  }

  // Use AI to analyze what visual elements can be illustrated
  console.log('🤖 Analyzing question with AI to extract visual elements...');
  const visualAnalysis = await analyzeVisualElements(questionText);

  console.log('📋 AI Analysis Result:', visualAnalysis);

  // Check if image can be illustrated
  if (!visualAnalysis.canBeIllustrated || visualAnalysis.imageType === 'none') {
    console.log('❌ AI determined this question cannot be illustrated');
    return `ERROR: This question does not contain visual elements that can be illustrated. ${visualAnalysis.reasoning || 'It appears to be a pure calculation question.'}`;
  }

  // Determine prompt type based on AI analysis
  if (visualAnalysis.imageType === 'diagram') {
    // Mathematical diagram with axes/grids
    console.log('📊 Building MATHEMATICAL DIAGRAM prompt (graph/plot/coordinate plane)');
    return buildMathematicalDiagramPrompt(questionText, contextText);
  } else {
    // Contextual illustration with objects
    console.log('🎨 Building CONTEXTUAL ILLUSTRATION prompt (using AI-extracted elements)');

    // Build the contextual illustration prompt using AI analysis
    const prompt = buildContextualPrompt(questionText, contextText, visualAnalysis);

    console.log('✅ Generated prompt preview:', prompt.substring(0, 150) + '...');

    return prompt;
  }
}

// Legacy export for compatibility
export async function buildImagePrompt({ questionText, skillCode, width, height }) {
  return await buildSimplePrompt({ questionText });
}
