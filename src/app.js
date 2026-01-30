import { generateWithModel } from './generators/model.js';
import { validateSvg } from './validation/math.js';
import { styleConfig } from './config/guidelines.js';
import { figmaClient } from './integrations/figma.js';
import { searchCsvBySkillCode, loadProjectCsv, analyzeImagesWithAI } from './utils/csvImageAnalyzer.js';
import { initToastSystem, showToast } from './utils/toast.js';
import { buildSimplePrompt, buildImagePrompt } from './utils/promptBuilder.js';
import { buildEnhancedPrompt } from './utils/csvImageAnalyzer.js';

// DOM Elements
const questionEl = document.getElementById('questionText');
const skillEl = document.getElementById('skillCode');
const aspectEl = document.getElementById('aspect');
const routeEl = document.getElementById('route');
const generatePromptBtn = document.getElementById('generatePromptBtn');
const regeneratePromptBtn = document.getElementById('regeneratePromptBtn');
const generateImagesBtn = document.getElementById('generateImagesBtn');
const generateImagesContainer = document.getElementById('generateImagesContainer');
const newQuestionBtn = document.getElementById('newQuestionBtn');
const newSkillBtn = document.getElementById('newSkillBtn');
const stopBtn = document.getElementById('stopBtn');
const promptSection = document.getElementById('promptSection');
const promptText = document.getElementById('promptText');
const generatedImagesEl = document.getElementById('generatedImages');
const historyListEl = document.getElementById('historyList');
const historySearchEl = document.getElementById('historySearch');

// Skill Badge Elements
const currentSkillBadge = document.getElementById('currentSkillBadge');
const currentSkillCodeEl = document.getElementById('currentSkillCode');

// New Skill Modal Elements
const newSkillModal = document.getElementById('newSkillModal');
const closeNewSkillModalBtn = document.getElementById('closeNewSkillModal');
const newSkillCodeInput = document.getElementById('newSkillCodeInput');
const confirmNewSkillBtn = document.getElementById('confirmNewSkillBtn');
const skillExistsWarning = document.getElementById('skillExistsWarning');
const skillConfirmSection = document.getElementById('skillConfirmSection');
const loadExistingSkillBtn = document.getElementById('loadExistingSkillBtn');
const cancelSkillBtn = document.getElementById('cancelSkillBtn');

// Tab Elements
const generateTabBtn = document.getElementById('generateTab');
const editStudioTabBtn = document.getElementById('editStudioTab');
const generateTabContent = document.getElementById('generateTabContent');
const editStudioTabContent = document.getElementById('editStudioTabContent');

// Edit Studio Elements
const editStudioImagePreview = document.getElementById('editStudioImagePreview');
const editStudioPrompt = document.getElementById('editStudioPrompt');
const editStudioGenerateBtn = document.getElementById('editStudioGenerateBtn');
const editStudioStopBtn = document.getElementById('editStudioStopBtn');
const editStudioHistoryTimeline = document.getElementById('editStudioHistoryTimeline');
const editStudioVersionLabel = document.getElementById('editStudioVersionLabel');
const editHistoryCount = document.getElementById('editHistoryCount');

// Lightbox Elements
const lightboxEl = document.getElementById('imageLightbox');
const lightboxBackdrop = lightboxEl.querySelector('.backdrop');
const closeLightboxBtn = document.getElementById('closeLightbox');
const lightboxImageContainer = document.getElementById('lightboxImageContainer');

// Edit Modal Elements
const editModalEl = document.getElementById('editModal');
const editModalBackdrop = editModalEl.querySelector('.backdrop');
const closeEditModalBtn = document.getElementById('closeEditModal');
const editInstructionsEl = document.getElementById('editInstructions');
const submitEditBtn = document.getElementById('submitEdit');

// State
let generatedImages = [];
let imageHistory = JSON.parse(localStorage.getItem('imageHistory') || '[]');
let searchQuery = '';
let currentEditingImageId = null;
let abortController = null;
let isGenerating = false;
let editAbortController = null;
let isEditGenerating = false;
let currentPrompt = '';
let currentAnalysis = null;
let editStudioImageData = null; // Image currently being edited in Edit Studio
let editStudioHistory = []; // Cumulative history of all edits for current question
let editStudioCurrentIndex = -1; // Current position in edit history (-1 = viewing latest)
let currentSkill = null; // Currently active skill code
let pendingSkillCode = null; // Skill code being entered in the modal

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isGenerationErrorResult(result) {
  const svg = result?.svgFallback || '';
  const meta = result?.meta || {};
  return Boolean(meta.error || meta.errorType) || svg.includes('Generation Error');
}

function isRetryableGenerationError(meta = {}) {
  const errorType = meta?.errorType;
  if (errorType === 'auth' || errorType === 'content_filter') return false;
  // Local validation / user-action-needed states shouldn't be retried.
  const errMsg = String(meta?.error || '');
  if (errMsg.includes('No question provided') || errMsg.includes('Please enter a question')) return false;
  return true;
}

async function generateWithModelAutoRetry(generateArgs, { signal, maxAttempts = 2, onAttempt } = {}) {
  let lastResult = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal && signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    if (typeof onAttempt === 'function') {
      try {
        onAttempt(attempt, maxAttempts);
      } catch {
        // ignore UI callback errors
      }
    }

    const result = await generateWithModel({ ...generateArgs, signal });
    lastResult = result;

    if (!isGenerationErrorResult(result)) {
      return result;
    }

    // Don't waste calls on non-retryable failures (auth, content filters, etc.)
    if (!isRetryableGenerationError(result?.meta)) {
      break;
    }

    // If we have attempts left, wait briefly then try again.
    if (attempt < maxAttempts) {
      const delayMs = 800 * attempt + Math.round(Math.random() * 400);
      await sleep(delayMs);
      continue;
    }
  }

  const msg = lastResult?.meta?.error || lastResult?.meta?.errorType || 'Image generation failed';
  const err = new Error(msg);
  err.cause = lastResult?.meta;
  throw err;
}

// Helper function to extract base64 image data from an SVG string
function extractImageFromSvg(svgString) {
  if (!svgString) return null;

  // Create a temporary container to parse the SVG
  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = svgString;

  // Look for an <image> element with href or xlink:href
  const imageEl = tempDiv.querySelector('image');
  if (imageEl) {
    const href = imageEl.getAttribute('href') || imageEl.getAttribute('xlink:href');
    if (href && (href.startsWith('data:image/') || href.startsWith('http'))) {
      console.log('✓ Extracted image from SVG, length:', href.length, 'chars');
      return href;
    }
  }

  console.log('⚠ No embedded image found in SVG');
  return null;
}

// Edit History Management Functions
function initEditStudioHistory(originalImageData) {
  // Clear previous history and start fresh with the original image
  editStudioHistory = [{
    id: originalImageData.id || Date.now(),
    svg: originalImageData.svg,
    prompt: 'Original',
    timestamp: Date.now(),
    isOriginal: true,
    questionText: originalImageData.questionText,
    skillCode: originalImageData.skillCode
  }];
  editStudioCurrentIndex = 0;
  renderEditHistoryTimeline();
  console.log('📜 Initialized edit history with original image');
}

function addToEditHistory(imageData, editPrompt) {
  const historyItem = {
    id: imageData.id || Date.now() + Math.random(),
    svg: imageData.svg,
    prompt: editPrompt,
    timestamp: Date.now(),
    isOriginal: false,
    questionText: imageData.questionText,
    skillCode: imageData.skillCode
  };

  editStudioHistory.push(historyItem);
  editStudioCurrentIndex = editStudioHistory.length - 1;
  renderEditHistoryTimeline();
  console.log(`📜 Added to edit history (now ${editStudioHistory.length} versions)`);
  return historyItem;
}

function selectHistoryItem(index) {
  if (index < 0 || index >= editStudioHistory.length) return;

  editStudioCurrentIndex = index;
  const historyItem = editStudioHistory[index];

  // Update the current image preview
  editStudioImagePreview.innerHTML = historyItem.svg;

  // Update the image data for generating new edits from this version
  editStudioImageData = {
    svg: historyItem.svg,
    originalSvg: historyItem.svg,
    questionText: historyItem.questionText,
    skillCode: historyItem.skillCode,
    id: historyItem.id
  };

  // Update version label
  if (historyItem.isOriginal) {
    editStudioVersionLabel.textContent = 'Original';
  } else {
    editStudioVersionLabel.textContent = `Version ${index} of ${editStudioHistory.length - 1}`;
  }

  // Re-render timeline to update active state
  renderEditHistoryTimeline();

  // Clear the edit prompt for new instructions
  editStudioPrompt.value = '';
  editStudioGenerateBtn.disabled = true;

  showToast(`Switched to ${historyItem.isOriginal ? 'original' : 'version ' + index}. Enter new edit instructions.`, 'info', 3000);
}

function renderEditHistoryTimeline() {
  if (!editStudioHistoryTimeline) return;

  // Update count display
  if (editHistoryCount) {
    const count = editStudioHistory.length;
    editHistoryCount.textContent = `${count} version${count !== 1 ? 's' : ''}`;
  }

  if (editStudioHistory.length === 0) {
    editStudioHistoryTimeline.innerHTML = '<div class="edit-history-placeholder text-muted text-sm">Edit history will appear here</div>';
    return;
  }

  editStudioHistoryTimeline.innerHTML = '';

  editStudioHistory.forEach((item, index) => {
    const historyEl = document.createElement('div');
    historyEl.className = `edit-history-item${index === editStudioCurrentIndex ? ' active' : ''}`;

    // Badge for version number
    const badge = document.createElement('div');
    badge.className = 'edit-history-badge';
    badge.textContent = item.isOriginal ? 'O' : index;
    historyEl.appendChild(badge);

    // Thumbnail (clicking selects for editing)
    const thumbnail = document.createElement('div');
    thumbnail.className = 'edit-history-thumbnail';
    thumbnail.innerHTML = item.svg;
    thumbnail.onclick = () => selectHistoryItem(index);
    thumbnail.style.cursor = 'pointer';
    historyEl.appendChild(thumbnail);

    // Label - truncate long prompts
    const label = document.createElement('div');
    label.className = 'edit-history-label';
    const promptText = item.prompt || 'Edit';
    label.textContent = promptText.length > 15 ? promptText.substring(0, 12) + '...' : promptText;
    label.title = promptText; // Full text on hover
    historyEl.appendChild(label);

    // Actions - Download button only
    const actions = document.createElement('div');
    actions.className = 'edit-history-actions';

    const downloadBtn = document.createElement('button');
    downloadBtn.className = 'btn btn-primary btn-sm';
    downloadBtn.textContent = 'Download';
    downloadBtn.onclick = (e) => {
      e.stopPropagation();
      downloadHistoryItemAsPng(item);
    };
    actions.appendChild(downloadBtn);

    historyEl.appendChild(actions);

    editStudioHistoryTimeline.appendChild(historyEl);
  });

  // Scroll to show the active item
  const activeItem = editStudioHistoryTimeline.querySelector('.edit-history-item.active');
  if (activeItem) {
    activeItem.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}

// Download a history item as PNG
function downloadHistoryItemAsPng(historyItem) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = historyItem.svg;
  const svg = wrapper.firstElementChild;

  if (!svg || svg.tagName.toLowerCase() !== 'svg') {
    console.error('Invalid SVG');
    showToast('Error downloading image', 'error');
    return;
  }

  const serializer = new XMLSerializer();
  const svgText = serializer.serializeToString(svg);
  const svgBlob = new Blob([svgText], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = svg.viewBox?.baseVal?.width || svg.width?.baseVal?.value || 1200;
    canvas.height = svg.viewBox?.baseVal?.height || svg.height?.baseVal?.value || 675;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    canvas.toBlob((blob) => {
      const skillCode = historyItem.skillCode || 'skill';
      const versionSuffix = historyItem.isOriginal ? '_original' : `_v${editStudioHistory.indexOf(historyItem)}`;
      const filename = `${skillCode}${versionSuffix}__image.png`;

      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();

      showToast(`Downloaded ${historyItem.isOriginal ? 'original' : 'version ' + editStudioHistory.indexOf(historyItem)}`, 'success', 2000);
    }, 'image/png');

    URL.revokeObjectURL(url);
  };
  img.src = url;
}

function sizeForAspect(aspect) {
  if (aspect === 'square') return { width: 900, height: 900 };
  return { width: 1200, height: 675 }; // fits 14" screens without horizontal scroll
}

function detectRoute(question) {
  // ALWAYS use the AI model (Gemini Flash) for contextual illustrations
  // No more programmatic diagrams - everything is generated as contextual images
  return 'model';
}

// Stop generation function
function stopGeneration() {
  if (abortController) {
    console.log('🛑 Stopping generation...');
    abortController.abort();
    // Don't null it immediately so the loop catch block can see it's an AbortError if needed
  }

  if (editAbortController) {
    console.log('🛑 Stopping edit generation...');
    editAbortController.abort();
    // Don't null it immediately so the loop catch block can see it's an AbortError if needed
  }

  isGenerating = false;
  isEditGenerating = false;

  // Reset Generate tab UI
  generateImagesBtn.disabled = false;
  generateImagesBtn.textContent = 'Generate Image';
  if (stopBtn) stopBtn.classList.add('hidden');

  // Re-enable main buttons
  generatePromptBtn.disabled = false;
  newQuestionBtn.disabled = false;

  // Reset Edit Studio UI
  if (editStudioGenerateBtn) {
    const hasText = (editStudioPrompt?.value || '').trim().length > 0;
    editStudioGenerateBtn.disabled = isEditGenerating || !editStudioImageData || !hasText;
    editStudioGenerateBtn.textContent = 'Generate Edit';
  }
  if (editStudioStopBtn) editStudioStopBtn.classList.add('hidden');

  // Remove loading message if present - check both global and card-specific ones
  const loadingElements = document.querySelectorAll('.loading');
  loadingElements.forEach(el => {
    el.innerHTML = '<span>Generation stopped by user</span>';
    el.style.color = '#FF3B30';
  });

  console.log('✅ stopGeneration executed');
}

// Make globally accessible for onclick handlers in dynamic HTML
window.stopGeneration = stopGeneration;

// Stop button event listeners
if (stopBtn) stopBtn.addEventListener('click', stopGeneration);
if (editStudioStopBtn) editStudioStopBtn.addEventListener('click', stopGeneration);

// Tab Switching Functions
function switchToTab(tabName) {
  // Update tab buttons
  generateTabBtn.classList.toggle('active', tabName === 'generate');
  editStudioTabBtn.classList.toggle('active', tabName === 'edit-studio');

  // Update tab content
  generateTabContent.classList.toggle('active', tabName === 'generate');
  editStudioTabContent.classList.toggle('active', tabName === 'edit-studio');
}

generateTabBtn.addEventListener('click', () => {
  switchToTab('generate');
});

editStudioTabBtn.addEventListener('click', () => {
  if (!editStudioTabBtn.disabled) {
    switchToTab('edit-studio');
  }
});

// Skill Badge Functions
function updateSkillBadge(skillCode) {
  if (skillCode) {
    currentSkillCodeEl.textContent = skillCode;
    currentSkillBadge.classList.remove('hidden');
  } else {
    currentSkillBadge.classList.add('hidden');
  }
}

// New Skill Modal Functions
function openNewSkillModal() {
  newSkillModal.classList.add('active');
  document.body.style.overflow = 'hidden';
  newSkillCodeInput.value = '';
  confirmNewSkillBtn.disabled = true;
  skillExistsWarning.classList.add('hidden');
  skillConfirmSection.classList.remove('hidden');
  pendingSkillCode = null;
  newSkillCodeInput.focus();
}

function closeNewSkillModal() {
  newSkillModal.classList.remove('active');
  document.body.style.overflow = '';
  pendingSkillCode = null;
}

function validateSkillCodeFormat(value) {
  // Format: 1 letter + up to 3 numbers
  const formatted = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (formatted.length > 0) {
    const letter = formatted.charAt(0).match(/[A-Z]/) ? formatted.charAt(0) : '';
    const numbers = formatted.slice(1).replace(/[^0-9]/g, '').slice(0, 3);
    return letter + numbers;
  }
  return '';
}

function checkSkillExists(skillCode) {
  // Check if this skill code has any images in history
  return imageHistory.some(entry =>
    entry.skillCode && entry.skillCode.toUpperCase() === skillCode.toUpperCase()
  );
}

function getSkillFromHistory(skillCode) {
  // Find the history entry for this skill
  return imageHistory.find(entry =>
    entry.skillCode && entry.skillCode.toUpperCase() === skillCode.toUpperCase()
  );
}

function setCurrentSkill(skillCode) {
  currentSkill = skillCode;
  skillEl.value = skillCode;
  updateSkillBadge(skillCode);
  console.log(`🎯 Current skill set to: ${skillCode}`);
}

function startNewSkill(skillCode) {
  // Save current images to history before starting new skill
  if (generatedImages.length > 0 && currentSkill) {
    const questionText = questionEl.value.trim();
    saveToHistory({
      questionText: questionText || 'Untitled',
      skillCode: currentSkill,
      timestamp: Date.now(),
      images: generatedImages
    });
  }

  // Set the new skill
  setCurrentSkill(skillCode);

  // Immediately add the new skill to history so it appears in the sidebar
  // Check if skill already exists in history
  const skillExists = imageHistory.some(entry =>
    entry.skillCode && entry.skillCode.toUpperCase() === skillCode.toUpperCase()
  );

  if (!skillExists) {
    // Add a placeholder entry for the new skill (no images yet)
    const newSkillEntry = {
      questionText: '',
      skillCode: skillCode,
      timestamp: Date.now(),
      images: []
    };
    imageHistory.unshift(newSkillEntry);

    try {
      localStorage.setItem('imageHistory', JSON.stringify(imageHistory));
    } catch (e) {
      console.warn('Could not save new skill to localStorage:', e);
    }

    renderHistory();
  }

  // Clear everything for fresh start
  questionEl.value = '';
  promptText.value = '';
  generatedImages = [];
  generatedImagesEl.innerHTML = '';

  // Hide prompt section
  promptSection.classList.add('hidden');

  // Show the Generate Prompt button and hide Generate Images container
  generatePromptBtn.classList.remove('hidden');
  generateImagesContainer.classList.add('hidden');

  // Reset state
  currentPrompt = '';
  currentAnalysis = null;

  // Clear edit studio state
  editStudioHistory = [];
  editStudioCurrentIndex = -1;
  editStudioImageData = null;
  if (editStudioHistoryTimeline) {
    editStudioHistoryTimeline.innerHTML = '<div class="edit-history-placeholder text-muted text-sm">Edit history will appear here</div>';
  }
  if (editHistoryCount) {
    editHistoryCount.textContent = '0 versions';
  }
  if (editStudioVersionLabel) {
    editStudioVersionLabel.textContent = 'Original';
  }
  if (editStudioImagePreview) {
    editStudioImagePreview.innerHTML = '<div class="edit-studio-placeholder">Select an image to edit from the Generate tab</div>';
  }
  editStudioTabBtn.disabled = true;

  // Stop any ongoing generation
  if (isGenerating) {
    stopGeneration();
  }

  // Switch to Generate tab
  switchToTab('generate');

  // Focus on question input
  questionEl.focus();

  closeNewSkillModal();
  showToast(`Started new skill: ${skillCode}`, 'success', 3000);
  console.log(`✨ Started new skill: ${skillCode}`);
}

function loadSkillFromHistory(skillCode) {
  const entry = imageHistory.find(e =>
    e.skillCode && e.skillCode.toUpperCase() === skillCode.toUpperCase()
  );

  if (!entry) {
    showToast('Skill not found in history', 'error');
    return;
  }

  // Save current images before switching
  if (generatedImages.length > 0 && currentSkill && currentSkill !== skillCode) {
    const questionText = questionEl.value.trim();
    saveToHistory({
      questionText: questionText || 'Untitled',
      skillCode: currentSkill,
      timestamp: Date.now(),
      images: generatedImages
    });
  }

  // Set the skill
  setCurrentSkill(entry.skillCode);

  // Clear current results
  generatedImages = [];
  generatedImagesEl.innerHTML = '';

  // Load all images for this skill from history
  const skillEntries = imageHistory.filter(e =>
    e.skillCode && e.skillCode.toUpperCase() === skillCode.toUpperCase()
  );

  skillEntries.forEach(historyEntry => {
    if (historyEntry.images && historyEntry.images.length > 0) {
      historyEntry.images.forEach(imageInfo => {
        const imageData = {
          svg: imageInfo.svg,
          initialSvg: imageInfo.initialSvg || imageInfo.svg,
          prompt: imageInfo.prompt,
          questionText: historyEntry.questionText,
          skillCode: historyEntry.skillCode,
          id: imageInfo.id || Date.now() + Math.random()
        };

        generatedImages.push(imageData);
        displayImageCard(imageData);
      });
    }
  });

  // Load the most recent question
  questionEl.value = entry.questionText || '';

  closeNewSkillModal();
  switchToTab('generate');
  showToast(`Loaded skill: ${skillCode} with ${generatedImages.length} images`, 'success', 3000);
}

// New Skill Modal Event Listeners
newSkillBtn.addEventListener('click', openNewSkillModal);
closeNewSkillModalBtn.addEventListener('click', closeNewSkillModal);

newSkillCodeInput.addEventListener('input', (e) => {
  const formatted = validateSkillCodeFormat(e.target.value);
  e.target.value = formatted;

  // Enable confirm button if we have a valid code (at least 2 chars: 1 letter + 1 number)
  const isValid = formatted.length >= 2 && /^[A-Z][0-9]+$/.test(formatted);

  if (isValid) {
    pendingSkillCode = formatted;

    // Check if skill exists
    if (checkSkillExists(formatted)) {
      skillExistsWarning.classList.remove('hidden');
      skillConfirmSection.classList.add('hidden');
    } else {
      skillExistsWarning.classList.add('hidden');
      skillConfirmSection.classList.remove('hidden');
      confirmNewSkillBtn.disabled = false;
    }
  } else {
    pendingSkillCode = null;
    confirmNewSkillBtn.disabled = true;
    skillExistsWarning.classList.add('hidden');
    skillConfirmSection.classList.remove('hidden');
  }
});

confirmNewSkillBtn.addEventListener('click', () => {
  if (pendingSkillCode) {
    startNewSkill(pendingSkillCode);
  }
});

loadExistingSkillBtn.addEventListener('click', () => {
  if (pendingSkillCode) {
    loadSkillFromHistory(pendingSkillCode);
  }
});

cancelSkillBtn.addEventListener('click', closeNewSkillModal);

// Close new skill modal on backdrop click
newSkillModal.querySelector('.backdrop').addEventListener('click', closeNewSkillModal);

function clearResults() {
  generatedImages = [];
  generatedImagesEl.innerHTML = '';
}

// Clear only the question/prompt for a new question within the same skill
function startNewQuestion() {
  // Check if we have a current skill
  if (!currentSkill) {
    showToast('Please start a new skill first', 'info');
    openNewSkillModal();
    return;
  }

  // Save current question's images to history before starting new question
  const questionText = questionEl.value.trim();
  if (generatedImages.length > 0 && questionText && currentSkill) {
    saveToHistory({
      questionText,
      skillCode: currentSkill,
      timestamp: Date.now(),
      images: generatedImages
    });
  }

  // Clear only question and prompt - keep skill
  questionEl.value = '';
  promptText.value = '';

  // Hide prompt section
  promptSection.classList.add('hidden');

  // Show the Generate Prompt button and hide Generate Images container
  generatePromptBtn.classList.remove('hidden');
  generateImagesContainer.classList.add('hidden');

  // Add a visual separator if there are existing images (don't clear them)
  // Images remain visible because they're part of the same skill
  if (generatedImages.length > 0) {
    const separator = document.createElement('div');
    separator.className = 'question-separator';
    separator.innerHTML = `
      <div class="separator-line"></div>
      <span class="separator-text">Previous Question</span>
      <div class="separator-line"></div>
    `;
    generatedImagesEl.appendChild(separator);
  }

  // DON'T clear generated images - keep them visible for same skill
  // The generatedImages array keeps growing within the skill session

  // Reset state for new question
  currentPrompt = '';
  currentAnalysis = null;

  // Clear edit studio state
  editStudioHistory = [];
  editStudioCurrentIndex = -1;
  editStudioImageData = null;
  if (editStudioHistoryTimeline) {
    editStudioHistoryTimeline.innerHTML = '<div class="edit-history-placeholder text-muted text-sm">Edit history will appear here</div>';
  }
  if (editHistoryCount) {
    editHistoryCount.textContent = '0 versions';
  }
  if (editStudioVersionLabel) {
    editStudioVersionLabel.textContent = 'Original';
  }
  if (editStudioImagePreview) {
    editStudioImagePreview.innerHTML = '<div class="edit-studio-placeholder">Select an image to edit from the Generate tab</div>';
  }
  editStudioTabBtn.disabled = true;

  // Stop any ongoing generation
  if (isGenerating) {
    stopGeneration();
  }

  // Switch to Generate tab
  switchToTab('generate');

  // Focus on question input
  questionEl.focus();

  showToast('New question started. Images from this skill are preserved.', 'info', 3000);
  console.log('✨ Started new question - form cleared, skill images preserved');
}

// Generate and display the prompt
async function generatePrompt() {
  const questionText = questionEl.value.trim();
  // Use currentSkill if set, otherwise fall back to skillEl.value for backward compatibility
  const skillCode = currentSkill || skillEl.value.trim();

  if (!skillCode) {
    showToast('Please start a new skill first', 'info');
    openNewSkillModal();
    return;
  }

  // Ensure currentSkill is set if we got it from skillEl
  if (!currentSkill && skillCode) {
    setCurrentSkill(skillCode);
  }

  if (!questionText) {
    alert('Please enter a question to generate a prompt.');
    return;
  }

  console.log('🎯 Generating prompt for mathematical question...');
  console.log('📝 Question:', questionText);
  console.log('🔍 Identifying contextual nouns and building prompt...');

  // Show loading state
  promptText.value = 'Analyzing question and generating prompt...';
  promptSection.classList.remove('hidden');
  generatePromptBtn.disabled = true;
  generatePromptBtn.textContent = 'Generating...';

  try {
    // CSV Analysis: Automatically analyze existing images if skill code is provided
    currentAnalysis = null;
    if (skillCode) {
      try {
        console.log('🔍 Searching CSV for skill code:', skillCode);

        // Load the project CSV
        const csvContent = await loadProjectCsv();

        // Search for this skill code
        const matches = searchCsvBySkillCode(csvContent, skillCode);

        if (matches.length > 0) {
          console.log(`✓ Found ${matches.length} entries for skill ${skillCode}`);

          // Extract image URLs
          const imageUrls = matches
            .map(m => m.imageUrl)
            .filter(url => {
              if (!url) return false;
              const trimmed = url.trim();
              return trimmed !== '' && trimmed.toLowerCase() !== 'null';
            });

          // Extract questions
          const questions = matches
            .map(m => m.question)
            .filter(q => q && q.trim() !== '' && q.toLowerCase() !== 'null');

          if (imageUrls.length > 0) {
            console.log(`📊 Analyzing ${imageUrls.length} reference images...`);

            // Analyze the images with AI
            currentAnalysis = await analyzeImagesWithAI(imageUrls, questions);

            if (currentAnalysis) {
              console.log('✓ Analysis complete, will use enhanced prompt');
            }
          } else {
            console.log(`⚠ All ${matches.length} entries for skill ${skillCode} have null/empty image URLs`);
          }
        } else {
          console.log(`ℹ No existing entries found for skill ${skillCode}`);
        }
      } catch (error) {
        console.error('Error during CSV analysis:', error);
        // Continue without analysis if there's an error
      }
    }

    // Build the prompt
    const { width, height } = sizeForAspect(aspectEl.value);

    if (currentAnalysis) {
      // Try to use enhanced prompt based on CSV image analysis
      const enhancedPrompt = buildEnhancedPrompt({
        questionText: questionText,
        analysis: currentAnalysis,
        width,
        height
      });

      if (enhancedPrompt) {
        // Analysis was relevant, use enhanced prompt
        currentPrompt = enhancedPrompt;
        console.log('✓ Generated analysis-enhanced prompt (analysis was relevant)');
      } else {
        // Analysis not relevant, fall back to standard prompt
        currentPrompt = await buildSimplePrompt({ questionText: questionText });
        console.log('✓ Generated standard prompt (analysis was not relevant to this question)');
      }
    } else {
      // Use standard prompt (with AI visual element extraction)
      currentPrompt = await buildSimplePrompt({ questionText: questionText });
      console.log('✓ Generated standard prompt with AI visual element extraction');
    }

    // Check if prompt generation returned an error
    if (currentPrompt.startsWith('ERROR:')) {
      promptText.value = currentPrompt;
      promptSection.classList.remove('hidden');
      showToast('⚠️ This question does not contain visual elements to illustrate', 'error', 5000);
      generateImagesBtn.disabled = true; // Disable image generation
      return;
    }

    // Display the prompt
    promptText.value = currentPrompt;
    promptSection.classList.remove('hidden');
    generateImagesBtn.disabled = false; // Enable image generation

    // Hide the Generate Prompt button and show Generate Images button
    generatePromptBtn.classList.add('hidden');
    generateImagesContainer.classList.remove('hidden');

    showToast('✓ Prompt generated! Review and edit if needed, then click "Generate Image"', 'success', 4000);

  } catch (error) {
    console.error('Error generating prompt:', error);
    promptText.value = `Error generating prompt: ${error.message}`;
    promptSection.classList.remove('hidden'); // Ensure error is visible
    showToast('Error generating prompt', 'error');
  } finally {
    generatePromptBtn.disabled = false;
    generatePromptBtn.textContent = 'Generate Prompt';
  }
}

async function onGenerate() {
  const questionText = questionEl.value.trim();
  // Use currentSkill if set, otherwise fall back to skillEl.value for backward compatibility
  const skillCode = currentSkill || skillEl.value.trim();

  // Get the edited prompt from the textarea
  const editedPrompt = promptText.value.trim();

  if (!skillCode) {
    showToast('Please start a new skill first', 'info');
    openNewSkillModal();
    return;
  }

  // Ensure currentSkill is set if we got it from skillEl
  if (!currentSkill && skillCode) {
    setCurrentSkill(skillCode);
  }

  if (!questionText) {
    alert('Please enter a question.');
    return;
  }

  if (!editedPrompt) {
    alert('Please generate a prompt first.');
    return;
  }

  console.log('🎯 Generating image using the edited prompt...');
  console.log('📝 Question:', questionText);
  console.log('🏷️ Skill Code:', skillCode);
  console.log('📋 Using prompt:', editedPrompt.substring(0, 100) + '...');

  // Create abort controller
  abortController = new AbortController();
  isGenerating = true;

  // Disable generate button, enable stop button
  generateImagesBtn.disabled = true;
  generateImagesBtn.textContent = 'Generating...';
  if (stopBtn) stopBtn.classList.remove('hidden');

  // Add loading indicator (append, don't replace existing images)
  const loadingEl = document.createElement('div');
  loadingEl.className = 'loading flex flex-col items-center gap-2';
  loadingEl.innerHTML = `
    <span>Generating image...</span>
    <button class="btn btn-destructive btn-xs px-4" onclick="stopGeneration()">Stop Generation</button>
  `;
  generatedImagesEl.appendChild(loadingEl);

  try {
    // Generate a single image
    const variationIndex = generatedImages.length; // Use current count as index
    console.log('🚀 Starting image generation with skill:', skillCode);

    await generateSingleImageWithPrompt({
      questionText,
      skillCode,
      prompt: editedPrompt,
      variationIndex,
      signal: abortController.signal
    });

    console.log('✅ Image generation completed successfully');

    // Remove loading message
    const loadingElement = generatedImagesEl.querySelector('.loading');
    if (loadingElement) loadingElement.remove();

    // Save to history only if completed
    if (isGenerating && !abortController.signal.aborted) {
      saveToHistory({
        questionText,
        skillCode,
        timestamp: Date.now(),
        images: generatedImages
      });
    }

    showToast('Image generated! Click "Generate Image" to create another variation.', 'success', 3000);
  } catch (e) {
    console.error('❌ Generation error:', e);

    // Remove loading message on error
    const loadingElement = generatedImagesEl.querySelector('.loading');
    if (loadingElement) loadingElement.remove();

    // Check if error was due to abort
    if (e.name === 'AbortError') {
      console.log('Generation was aborted');
      showToast('Generation stopped', 'info', 2000);
    } else {
      // Show more detailed error message
      const errorMsg = e.message || 'Unknown error occurred';
      console.error('Full error details:', e);
      showToast(`Error generating image: ${errorMsg}`, 'error', 6000);

      // Also display error in the image area so user can see it
      const errorEl = document.createElement('div');
      errorEl.className = 'loading';
      errorEl.style.color = '#FF3B30';
      errorEl.innerHTML = `<span>Generation failed: ${errorMsg}</span>`;
      generatedImagesEl.appendChild(errorEl);
    }
  } finally {
    // Reset state
    isGenerating = false;
    abortController = null;
    generateImagesBtn.disabled = false;
    generateImagesBtn.textContent = 'Generate Image';
    if (stopBtn) stopBtn.classList.add('hidden');
  }
}

// Generate a single image using a custom prompt (bypasses prompt generation)
async function generateSingleImageWithPrompt({ questionText, skillCode, prompt, variationIndex, signal }) {
  // Check if aborted at start
  if (signal && signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const aspect = aspectEl.value;
  const { width, height } = sizeForAspect(aspect);

  // Placeholder: future use — fetch style refs by skill from Figma
  void figmaClient;

  let svgString = '';
  let metadata = {};

  try {
    // Check abort before generation
    if (signal && signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    // Generate with the provided prompt directly (auto-retry on generation errors)
    const result = await generateWithModelAutoRetry(
      {
        questionText,
        width,
        height,
        style: styleConfig,
        skillCode,
        customPrompt: prompt // Pass the custom prompt
      },
      { signal, maxAttempts: 2 }
    );
    svgString = result.svgFallback;
    metadata = result.meta || {};

    if (metadata.apiUsed) {
      console.log(`✓ Generated using ${metadata.apiUsed} - Model: ${metadata.model || 'default'}`);
    }
  } catch (e) {
    // Re-throw abort errors
    if (e.name === 'AbortError') {
      throw e;
    }
    console.error('Generation error:', e);

    // Throw the error to be handled by the caller
    throw e;
  }

  // Create image card
  const imageData = {
    svg: svgString,
    initialSvg: svgString, // Store initial SVG for revert
    questionText,
    skillCode,
    prompt: metadata.prompt || prompt, // Store the actual prompt used
    id: Date.now() + variationIndex
  };

  generatedImages.push(imageData);
  displayImageCard(imageData);
}

// Legacy function for generating with analysis (kept for edit functionality)
async function generateSingleImage({ questionText, skillCode, variationIndex, signal }) {
  // Check if aborted at start
  if (signal && signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const aspect = aspectEl.value;
  const route = routeEl.value === 'auto' ? detectRoute(questionText) : routeEl.value;
  const { width, height } = sizeForAspect(aspect);

  // CSV Analysis: Automatically analyze existing images if skill code is provided
  let analysis = null;
  if (skillCode) {
    try {
      // Check abort before expensive operation
      if (signal && signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      console.log('🔍 Searching CSV for skill code:', skillCode);

      // Load the project CSV
      const csvContent = await loadProjectCsv();

      // Check abort after async operation
      if (signal && signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      // Search for this skill code
      const matches = searchCsvBySkillCode(csvContent, skillCode);

      if (matches.length > 0) {
        console.log(`✓ Found ${matches.length} entries for skill ${skillCode}`);

        // Extract image URLs - they're already filtered in searchCsvBySkillCode
        const imageUrls = matches
          .map(m => m.imageUrl)
          .filter(url => {
            if (!url) return false;
            const trimmed = url.trim();
            return trimmed !== '' && trimmed.toLowerCase() !== 'null';
          });

        // Extract questions (also filter out null/empty)
        const questions = matches
          .map(m => m.question)
          .filter(q => q && q.trim() !== '' && q.toLowerCase() !== 'null');

        if (imageUrls.length > 0) {
          // Check abort before expensive AI analysis
          if (signal && signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }

          console.log(`📊 Analyzing ${imageUrls.length} reference images (${matches.length - imageUrls.length} entries had null/empty URLs)...`);

          // Analyze the images with AI (pass signal for cancellation)
          analysis = await analyzeImagesWithAI(imageUrls, questions, signal);

          // Check abort after analysis
          if (signal && signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }

          if (analysis) {
            console.log('✓ Analysis complete, will use enhanced prompt');
          }
        } else {
          console.log(`⚠ All ${matches.length} entries for skill ${skillCode} have null/empty image URLs`);
        }
      } else {
        console.log(`ℹ No existing entries found for skill ${skillCode}`);
      }
    } catch (error) {
      // Re-throw abort errors
      if (error.name === 'AbortError') {
        throw error;
      }
      console.error('Error during CSV analysis:', error);
      // Continue without analysis if there's an error
    }
  }

  // Placeholder: future use — fetch style refs by skill from Figma
  void figmaClient;

  let svgString = '';
  let metadata = {};

  try {
    // Check abort before generation
    if (signal && signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    // Always use the AI model (Gemini Flash) for contextual illustrations
    // The app automatically identifies contextual nouns and generates appropriate prompts
    const result = await generateWithModel({
      questionText,
      width,
      height,
      style: styleConfig,
      skillCode,
      imageAnalysis: analysis,
      signal: signal
    });
    svgString = result.svgFallback;
    metadata = result.meta || {};

    if (metadata.apiUsed) {
      const analysisNote = analysis ? ' (with CSV analysis)' : '';
      console.log(`✓ Generated using ${metadata.apiUsed} - Model: ${metadata.model || 'default'}${analysisNote}`);
    }
  } catch (e) {
    // Re-throw abort errors
    if (e.name === 'AbortError') {
      throw e;
    }
    console.error('Generation error:', e);

    // Throw the error to be handled by the caller
    throw e;
  }

  // Create image card
  const imageData = {
    svg: svgString,
    initialSvg: svgString, // Store initial SVG for revert
    questionText,
    skillCode,
    prompt: metadata.prompt, // Store the actual prompt used
    id: Date.now() + variationIndex
  };

  generatedImages.push(imageData);
  displayImageCard(imageData);
}

function displayImageCard(imageData) {
  const card = document.createElement('div');
  card.className = 'image-card';
  card.dataset.imageId = imageData.id;

  const placeholder = document.createElement('div');
  placeholder.className = 'image-placeholder';
  placeholder.innerHTML = imageData.svg;

  // Add click handler to open lightbox
  placeholder.onclick = () => openLightbox(imageData);

  const actions = document.createElement('div');
  actions.className = 'image-actions';

  const editBtn = document.createElement('button');
  editBtn.className = 'btn btn-secondary btn-sm edit-btn'; // Added edit-btn class for targeting
  editBtn.textContent = 'Edit';
  editBtn.onclick = () => editImage(imageData.id);

  const revertBtn = document.createElement('button');
  revertBtn.className = 'btn btn-ghost btn-sm revert-btn';
  revertBtn.textContent = 'Undo Edit';
  revertBtn.classList.toggle('hidden', imageData.svg === imageData.initialSvg);
  revertBtn.onclick = () => revertImage(imageData.id);

  const downloadBtn = document.createElement('button');
  downloadBtn.className = 'btn btn-primary btn-sm';
  downloadBtn.textContent = 'Download PNG';
  downloadBtn.onclick = () => downloadImageAsPng(imageData.id);

  actions.appendChild(editBtn);
  actions.appendChild(revertBtn);
  actions.appendChild(downloadBtn);

  card.appendChild(placeholder);
  card.appendChild(actions);

  generatedImagesEl.appendChild(card);
}


function editImage(imageId) {
  currentEditingImageId = imageId;
  editInstructionsEl.value = '';
  submitEditBtn.disabled = true;
  openEditModal();
}

function openEditModal() {
  editModalEl.classList.add('active');
  document.body.style.overflow = 'hidden';
  editInstructionsEl.focus();
}

function closeEditModal() {
  editModalEl.classList.remove('active');
  document.body.style.overflow = '';
  currentEditingImageId = null;
  editInstructionsEl.value = '';
  submitEditBtn.disabled = true;
}

async function submitEdit() {
  console.log('Submit edit called. currentEditingImageId:', currentEditingImageId);

  if (!currentEditingImageId) {
    console.error('No currentEditingImageId');
    return;
  }

  // Capture the ID locally because closeEditModal() will nullify currentEditingImageId
  const targetImageId = currentEditingImageId;

  // Find image data using loose comparison to handle potential type differences
  const imageData = generatedImages.find(img => img.id == targetImageId);
  if (!imageData) {
    console.error('Could not find image data for ID:', targetImageId);
    showToast('Error: Could not find image data. Please try again.', 'error');
    closeEditModal();
    return;
  }

  const editInstructions = editInstructionsEl.value.trim();
  if (!editInstructions) {
    showToast('Please describe the edits you want to make.', 'info');
    return;
  }

  // Close the modal
  closeEditModal();

  // Preserve Edit Studio history for the same question/skillCode.
  // Only reset if the user is editing a DIFFERENT question.
  const newSessionKey = `${imageData.skillCode || ''}||${imageData.questionText || ''}`;
  const existingSessionKey =
    editStudioHistory.length > 0
      ? `${editStudioHistory[0].skillCode || ''}||${editStudioHistory[0].questionText || ''}`
      : null;

  let baseIndex = -1;

  if (!existingSessionKey || existingSessionKey !== newSessionKey) {
    // New question → start a new edit history
    initEditStudioHistory(imageData);
    baseIndex = 0;
  } else {
    // Same question → keep history, but ensure this base image exists in it
    baseIndex = editStudioHistory.findIndex(h => h.id === imageData.id);
    if (baseIndex === -1) {
      editStudioHistory.push({
        id: imageData.id || Date.now(),
        svg: imageData.svg,
        prompt: 'Original',
        timestamp: Date.now(),
        isOriginal: true,
        questionText: imageData.questionText,
        skillCode: imageData.skillCode
      });
      baseIndex = editStudioHistory.length - 1;
      renderEditHistoryTimeline();
    }
  }

  // Select the base image as the current version to edit
  selectHistoryItem(baseIndex);

  // Set the edit prompt (user's instruction) and enable generate accordingly
  editStudioPrompt.value = editInstructions;
  editStudioGenerateBtn.disabled = isEditGenerating || !editStudioImageData || editStudioPrompt.value.trim().length === 0;

  // Enable the Edit Studio tab
  editStudioTabBtn.disabled = false;

  // Switch to Edit Studio tab
  switchToTab('edit-studio');

  // Automatically start generating the edit after opening Edit Studio.
  // Use rAF to ensure the tab UI has updated before generation updates UI state.
  requestAnimationFrame(() => {
    generateFromEditStudio();
  });
}

// Generate edits from Edit Studio
async function generateFromEditStudio() {
  if (!editStudioImageData) {
    showToast('No image selected for editing.', 'error');
    return;
  }

  const editPrompt = editStudioPrompt.value.trim();
  if (!editPrompt) {
    showToast('Please enter an edit prompt.', 'info');
    return;
  }

  // If an edit request is already running, don't cancel it just because the user clicks around.
  // (They can use Stop if they really want to cancel.)
  if (isEditGenerating) {
    return;
  }

  // Snapshot the source image/version at the moment generation starts.
  const sourceImageData = { ...editStudioImageData };
  const selectedIndexAtStart = editStudioCurrentIndex;

  // Extract the reference image from the original SVG for editing
  const referenceImage = extractImageFromSvg(sourceImageData.svg || sourceImageData.originalSvg);
  if (!referenceImage) {
    showToast('Could not extract image data for editing. Generating new image instead.', 'warning', 4000);
  } else {
    console.log('✓ Reference image extracted for editing');
  }

  // Create abort controller just for Edit Studio
  editAbortController = new AbortController();
  isEditGenerating = true

  // Update UI state
  editStudioGenerateBtn.disabled = true;
  editStudioGenerateBtn.textContent = 'Generating...';
  if (editStudioStopBtn) editStudioStopBtn.classList.remove('hidden');

  // Don't overwrite the preview while generating—user may click other versions while the request runs.

  try {
    // Create a single variation using the prompt and reference image
    const aspect = aspectEl.value;
    const { width, height } = sizeForAspect(aspect);

    const result = await generateWithModelAutoRetry(
      {
        questionText: sourceImageData.questionText,
        width,
        height,
        style: styleConfig,
        skillCode: sourceImageData.skillCode,
        customPrompt: editPrompt,
        referenceImage: referenceImage // Pass the original image for editing
      },
      { signal: editAbortController.signal, maxAttempts: 2 }
    );

    // Check if we were aborted before updating UI
    if (!isEditGenerating || editAbortController.signal.aborted) {
      return;
    }

    const editedImageData = {
      svg: result.svgFallback,
      initialSvg: result.svgFallback,
      questionText: sourceImageData.questionText,
      skillCode: sourceImageData.skillCode,
      prompt: result.meta?.prompt || editPrompt,
      id: Date.now() + Math.random()
    };

    // Add to cumulative edit history
    addToEditHistory(editedImageData, editPrompt);

    // Only switch the user's current view if they haven't navigated to another version meanwhile.
    const stillOnSameSelection =
      editStudioCurrentIndex === selectedIndexAtStart &&
      (editStudioImageData?.id == null || editStudioImageData?.id === sourceImageData.id);

    if (stillOnSameSelection) {
      // Select the newest version so the user continues from it.
      selectHistoryItem(editStudioHistory.length - 1);
      editStudioPrompt.value = '';
    }

  } catch (e) {
    if (e.name === 'AbortError') {
      showToast('Generation stopped', 'info', 2000);
    } else {
      console.error('Edit Studio generation error:', e);
      showToast(`Error: ${e.message}`, 'error', 4000);
    }
  } finally {
    isEditGenerating = false;
    editAbortController = null;

    const hasText = editStudioPrompt.value.trim().length > 0;
    editStudioGenerateBtn.disabled = !hasText || !editStudioImageData;
    editStudioGenerateBtn.textContent = 'Generate Edit';
    if (editStudioStopBtn) editStudioStopBtn.classList.add('hidden');
  }
}

// Edit Studio Generate button event listener
editStudioGenerateBtn.addEventListener('click', generateFromEditStudio);

// Enable/disable Edit Studio generate button based on prompt input
editStudioPrompt.addEventListener('input', () => {
  const hasText = editStudioPrompt.value.trim().length > 0;
  editStudioGenerateBtn.disabled = isEditGenerating || !hasText || !editStudioImageData;
});

// Click on current image preview to view larger
editStudioImagePreview.addEventListener('click', () => {
  if (editStudioImageData && editStudioImageData.svg) {
    openLightbox({
      svg: editStudioImageData.svg,
      skillCode: editStudioImageData.skillCode,
      questionText: editStudioImageData.questionText
    });
  }
});
editStudioImagePreview.style.cursor = 'zoom-in';


function revertImage(imageId) {
  const imageData = generatedImages.find(img => img.id == imageId);
  if (!imageData || !imageData.initialSvg) return;

  imageData.svg = imageData.initialSvg;

  const card = document.querySelector(`.image-card[data-image-id="${imageId}"]`);
  if (card) {
    const placeholder = card.querySelector('.image-placeholder');
    placeholder.innerHTML = imageData.svg;

    // Hide revert button
    const revertBtn = card.querySelector('.revert-btn');
    if (revertBtn) {
      revertBtn.classList.add('hidden');
      revertBtn.textContent = 'Undo Edit'; // Reset text
    }

    // Show edit button again
    const editBtn = card.querySelector('.edit-btn');
    if (editBtn) editBtn.classList.remove('hidden');
  }

  showToast('↺ Selection undone', 'info', 3000);
}

function downloadImageAsPng(imageId) {
  const imageData = generatedImages.find(img => img.id === imageId);
  if (!imageData) return;

  const wrapper = document.createElement('div');
  wrapper.innerHTML = imageData.svg;
  const svg = wrapper.firstElementChild;

  if (!svg || svg.tagName.toLowerCase() !== 'svg') {
    console.error('Invalid SVG');
    return;
  }

  const serializer = new XMLSerializer();
  const svgText = serializer.serializeToString(svg);
  const svgBlob = new Blob([svgText], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = svg.viewBox?.baseVal?.width || svg.width?.baseVal?.value || 1200;
    canvas.height = svg.viewBox?.baseVal?.height || svg.height?.baseVal?.value || 675;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    canvas.toBlob((blob) => {
      const skillCode = imageData.skillCode || 'skill';
      const filename = `${skillCode}__image.png`;

      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }, 'image/png');

    URL.revokeObjectURL(url);
  };
  img.src = url;
}

// History Management
function saveToHistory(entry) {
  // Check if this entry already exists (same skillCode and questionText) to avoid duplicates
  const existingIndex = imageHistory.findIndex(
    h => h.skillCode === entry.skillCode && h.questionText === entry.questionText
  );

  if (existingIndex !== -1) {
    // Update existing entry with new images instead of creating duplicate
    const existingEntry = imageHistory[existingIndex];
    const newImages = entry.images.filter(
      img => !existingEntry.images.some(existing => existing.id === img.id)
    );
    existingEntry.images.push(...newImages.map(img => ({
      svg: img.svg,
      initialSvg: img.initialSvg || img.svg,
      prompt: img.prompt,
      id: img.id
    })));
    existingEntry.timestamp = entry.timestamp;
    // Move to front
    imageHistory.splice(existingIndex, 1);
    imageHistory.unshift(existingEntry);
  } else {
    // Store ALL images (increased from 2 - keep as many as we can)
    const imagesToStore = entry.images;

    const historyEntry = {
      questionText: entry.questionText,
      skillCode: entry.skillCode,
      timestamp: entry.timestamp,
      images: imagesToStore.map(img => ({
        svg: img.svg,
        initialSvg: img.initialSvg || img.svg,
        prompt: img.prompt,
        id: img.id
      }))
    };

    imageHistory.unshift(historyEntry);
  }

  // Keep up to 20 history items (increased from 5)
  if (imageHistory.length > 20) {
    imageHistory = imageHistory.slice(0, 20);
  }

  try {
    localStorage.setItem('imageHistory', JSON.stringify(imageHistory));
  } catch (e) {
    console.warn('LocalStorage quota exceeded. Reducing history size...');

    // Try progressively smaller history sizes
    const sizes = [15, 10, 7, 5, 3, 2, 1];
    let saved = false;

    for (const size of sizes) {
      try {
        imageHistory = imageHistory.slice(0, size);
        // Also trim images per entry if still too large
        const trimmedHistory = imageHistory.map(entry => ({
          ...entry,
          images: entry.images.slice(0, 5) // Keep max 5 images per entry when trimming
        }));
        localStorage.setItem('imageHistory', JSON.stringify(trimmedHistory));
        imageHistory = trimmedHistory;
        saved = true;
        console.log(`History reduced to ${size} items`);
        break;
      } catch (e2) {
        console.warn(`Still too large at ${size} items`);
      }
    }

    // If still can't save, clear history
    if (!saved) {
      console.warn('Clearing history due to storage constraints');
      imageHistory = [];
      try {
        localStorage.setItem('imageHistory', JSON.stringify(imageHistory));
      } catch (e3) {
        // Even empty array won't fit - clear localStorage
        localStorage.clear();
      }
    }
  }

  renderHistory();
}

function renderHistory() {
  historyListEl.innerHTML = '';

  if (imageHistory.length === 0) {
    historyListEl.innerHTML = '<div style="color: #5f6368; font-size: 14px; text-align: center; padding: 20px;">No skills yet. Click "New Skill" to start.</div>';
    return;
  }

  // Group history by skill code
  const skillGroups = {};
  imageHistory.forEach((entry, index) => {
    const skillCode = (entry.skillCode || 'Unknown').toUpperCase();
    if (!skillGroups[skillCode]) {
      skillGroups[skillCode] = {
        skillCode: entry.skillCode || 'Unknown',
        entries: [],
        totalImages: 0
      };
    }
    skillGroups[skillCode].entries.push({ ...entry, originalIndex: index });
    skillGroups[skillCode].totalImages += entry.images ? entry.images.length : 0;
  });

  // Filter based on search query
  const query = searchQuery.toLowerCase();
  const filteredSkillCodes = Object.keys(skillGroups).filter(skillCode => {
    if (!searchQuery) return true;
    return skillCode.toLowerCase().includes(query);
  });

  if (filteredSkillCodes.length === 0) {
    historyListEl.innerHTML = '<div style="color: #5f6368; font-size: 14px; text-align: center; padding: 20px;">No skills found matching your search</div>';
    return;
  }

  // Sort skill codes alphabetically
  filteredSkillCodes.sort();

  // Render each skill group
  filteredSkillCodes.forEach(skillCodeKey => {
    const group = skillGroups[skillCodeKey];

    const skillGroupEl = document.createElement('div');
    skillGroupEl.className = 'skill-group';

    // Header
    const header = document.createElement('div');
    header.className = 'skill-group-header';
    header.innerHTML = `
      <span class="skill-group-code">${group.skillCode}</span>
      <div class="flex items-center gap-2">
        <span class="skill-group-count">${group.totalImages} images</span>
        <span class="skill-group-toggle">▼</span>
      </div>
    `;

    header.onclick = () => {
      skillGroupEl.classList.toggle('expanded');
    };

    skillGroupEl.appendChild(header);

    // Content (images within this skill)
    const content = document.createElement('div');
    content.className = 'skill-group-content';

    // Sort entries by timestamp (most recent first)
    const sortedEntries = group.entries.sort((a, b) => b.timestamp - a.timestamp);

    sortedEntries.forEach(entry => {
      if (entry.images && entry.images.length > 0) {
        entry.images.forEach((imageInfo, imgIndex) => {
          const imageItem = document.createElement('div');
          imageItem.className = 'skill-image-item';

          const thumb = document.createElement('div');
          thumb.className = 'skill-image-thumb';
          thumb.innerHTML = imageInfo.svg;

          const info = document.createElement('div');
          info.className = 'skill-image-info';

          const questionDiv = document.createElement('div');
          questionDiv.className = 'skill-image-question';
          const questionText = entry.questionText || 'Untitled';
          questionDiv.textContent = questionText.length > 40 ? questionText.substring(0, 37) + '...' : questionText;
          questionDiv.title = questionText;

          const dateDiv = document.createElement('div');
          dateDiv.className = 'skill-image-date';
          const date = new Date(entry.timestamp);
          dateDiv.textContent = date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

          info.appendChild(questionDiv);
          info.appendChild(dateDiv);

          imageItem.appendChild(thumb);
          imageItem.appendChild(info);

          imageItem.onclick = () => loadImageFromHistory(entry.originalIndex, imgIndex);

          content.appendChild(imageItem);
        });
      }
    });

    // If the skill has no images yet, show a placeholder message
    if (group.totalImages === 0) {
      const emptyItem = document.createElement('div');
      emptyItem.className = 'skill-image-item skill-image-empty';
      emptyItem.innerHTML = `
        <div class="skill-image-info" style="width: 100%; text-align: center; padding: 12px;">
          <div class="skill-image-question" style="color: #5f6368; font-style: italic;">No images yet</div>
        </div>
      `;
      content.appendChild(emptyItem);
    }

    skillGroupEl.appendChild(content);
    historyListEl.appendChild(skillGroupEl);
  });
}

// Load a specific image from history
function loadImageFromHistory(entryIndex, imageIndex) {
  const entry = imageHistory[entryIndex];
  if (!entry || !entry.images || !entry.images[imageIndex]) return;

  // Set the skill
  setCurrentSkill(entry.skillCode);

  // Switch to Generate tab
  switchToTab('generate');

  // Clear current results
  generatedImages = [];
  generatedImagesEl.innerHTML = '';

  // Load all images for this skill
  const skillEntries = imageHistory.filter(e =>
    e.skillCode && e.skillCode.toUpperCase() === entry.skillCode.toUpperCase()
  );

  skillEntries.forEach(historyEntry => {
    if (historyEntry.images && historyEntry.images.length > 0) {
      historyEntry.images.forEach(imageInfo => {
        const imageData = {
          svg: imageInfo.svg,
          initialSvg: imageInfo.initialSvg || imageInfo.svg,
          prompt: imageInfo.prompt,
          questionText: historyEntry.questionText,
          skillCode: historyEntry.skillCode,
          id: imageInfo.id || Date.now() + Math.random()
        };

        generatedImages.push(imageData);
        displayImageCard(imageData);
      });
    }
  });

  // Load the question from the clicked entry
  questionEl.value = entry.questionText || '';

  // Scroll to top of main content
  document.querySelector('.main-content').scrollTop = 0;

  showToast(`Loaded skill ${entry.skillCode}`, 'info', 2000);
}

function loadFromHistory(index) {
  const entry = imageHistory[index];
  if (!entry) return;

  // Set the current skill
  setCurrentSkill(entry.skillCode);

  // Switch to Generate tab
  switchToTab('generate');

  // Clear current results
  clearResults();

  // Load the question data into the form
  questionEl.value = entry.questionText;

  // Load all images for this skill from history
  const skillEntries = imageHistory.filter(e =>
    e.skillCode && e.skillCode.toUpperCase() === entry.skillCode.toUpperCase()
  );

  skillEntries.forEach(historyEntry => {
    if (historyEntry.images && historyEntry.images.length > 0) {
      historyEntry.images.forEach(imageInfo => {
        const imageData = {
          svg: imageInfo.svg,
          initialSvg: imageInfo.initialSvg || imageInfo.svg,
          prompt: imageInfo.prompt,
          questionText: historyEntry.questionText,
          skillCode: historyEntry.skillCode,
          id: imageInfo.id || Date.now() + Math.random()
        };

        generatedImages.push(imageData);
        displayImageCard(imageData);
      });
    }
  });

  // Scroll to top of main content
  document.querySelector('.main-content').scrollTop = 0;
}

// Search functionality
historySearchEl.addEventListener('input', (e) => {
  searchQuery = e.target.value.trim();
  renderHistory();
});

// Lightbox Functions
function openLightbox(imageData) {
  // Clear previous content
  lightboxImageContainer.innerHTML = '';

  // Add the image
  lightboxImageContainer.innerHTML = imageData.svg;

  // Show lightbox
  lightboxEl.classList.add('active');
  document.body.style.overflow = 'hidden'; // Prevent scrolling
}

function closeLightbox() {
  lightboxEl.classList.remove('active');
  document.body.style.overflow = ''; // Restore scrolling
}

// Lightbox Event Listeners
closeLightboxBtn.addEventListener('click', closeLightbox);
lightboxBackdrop.addEventListener('click', closeLightbox);

// Prevent closing when clicking on the image itself
lightboxImageContainer.addEventListener('click', (e) => {
  e.stopPropagation();
});

// Edit Modal Event Listeners
closeEditModalBtn.addEventListener('click', closeEditModal);
editModalBackdrop.addEventListener('click', closeEditModal);

// Enable/disable submit button based on text input
editInstructionsEl.addEventListener('input', () => {
  const hasText = editInstructionsEl.value.trim().length > 0;
  submitEditBtn.disabled = !hasText;
});

// Submit on Enter button click
submitEditBtn.addEventListener('click', submitEdit);

// Submit on Enter key (Ctrl/Cmd + Enter for textarea)
editInstructionsEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    if (!submitEditBtn.disabled) {
      submitEdit();
    }
  }
});

// Close modals on ESC key - handle modals in priority order
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (newSkillModal.classList.contains('active')) {
      closeNewSkillModal();
    } else if (editModalEl.classList.contains('active')) {
      closeEditModal();
    } else if (lightboxEl.classList.contains('active')) {
      closeLightbox();
    }
  }
});

// Handle Enter key in new skill modal
newSkillCodeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!confirmNewSkillBtn.disabled && pendingSkillCode) {
      startNewSkill(pendingSkillCode);
    }
  }
});

// Event Listeners
generatePromptBtn.addEventListener('click', generatePrompt);
regeneratePromptBtn.addEventListener('click', generatePrompt);
generateImagesBtn.addEventListener('click', onGenerate);
newQuestionBtn.addEventListener('click', startNewQuestion);

// Initialize
initToastSystem();
renderHistory();

// Show welcome message and prompt for skill if none is set
setTimeout(() => {
  if (!currentSkill) {
    showToast('Welcome! Click "New Skill" to get started, or enter a question to begin.', 'info', 5000);
  }
}, 500);

// ============================================================================
// API Key Management
// ============================================================================

const apiKeyToggle = document.getElementById('apiKeyToggle');
const apiKeyContent = document.getElementById('apiKeyContent');
const apiKeyInput = document.getElementById('apiKeyInput');
const apiKeyStatus = document.getElementById('apiKeyStatus');

// Load saved API key on startup
function loadApiKey() {
  const savedKey = localStorage.getItem('openrouter_api_key');
  if (savedKey) {
    apiKeyInput.value = savedKey;
    updateApiKeyStatus(true);
  } else {
    updateApiKeyStatus(false);
  }
}

// Update API key status indicator
function updateApiKeyStatus(isConfigured) {
  const statusDot = apiKeyStatus.querySelector('.status-dot');
  const statusText = apiKeyStatus.querySelector('.status-text');

  if (isConfigured) {
    statusDot.classList.add('configured');
    statusText.classList.add('configured');
    statusText.textContent = 'Configured';
  } else {
    statusDot.classList.remove('configured');
    statusText.classList.remove('configured');
    statusText.textContent = 'Not configured';
  }
}

// Toggle API key section
apiKeyToggle.addEventListener('click', () => {
  const isExpanded = apiKeyContent.classList.contains('expanded');

  if (isExpanded) {
    apiKeyContent.classList.remove('expanded');
    apiKeyToggle.classList.remove('expanded');
  } else {
    apiKeyContent.classList.add('expanded');
    apiKeyToggle.classList.add('expanded');
  }
});

// Save API key on input change (with debounce)
let apiKeySaveTimeout;
apiKeyInput.addEventListener('input', (e) => {
  const value = e.target.value.trim();

  clearTimeout(apiKeySaveTimeout);
  apiKeySaveTimeout = setTimeout(() => {
    if (value) {
      localStorage.setItem('openrouter_api_key', value);
      updateApiKeyStatus(true);
      console.log('✓ API key saved');
      showToast('API key saved successfully', 'success', 2000);
    } else {
      localStorage.removeItem('openrouter_api_key');
      updateApiKeyStatus(false);
      console.log('✗ API key removed');
    }
  }, 1000); // Wait 1 second after user stops typing
});

// Initialize API key on load
loadApiKey();


