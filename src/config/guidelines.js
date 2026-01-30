// Official Tutero Brand Guidelines for Image Generation
// Based on "Overall Image Template Guidelines.txt"

export const styleConfig = {
  palette: {
    // Primary brand colors
    primaryBlue: '#478CFF',      // Blue 400 - main shapes, graphs, plots
    secondaryOrange: '#FFAA00',  // Orange 500 - secondary series, points
    secondaryPink: '#F391B6',    // Pink 400 - graphs secondary/contrast
    
    // Fill colors (lighter tints)
    fillBlue: '#D6E9FF',         // Blue 100 - shape fills
    fillOrange: '#FFE799',       // Orange 200 - shape fills
    
    // Axes and grids
    axisColor: '#1D233A',        // Grey - 100% opacity
    axisColorAlt: '#000000',     // Black - alternative
    gridColor: '#000000',        // Black at 50% opacity for gridlines
    
    // Annotations
    annotationColor: '#000000'   // Black for small helper marks
  },
  
  strokes: {
    // Line thickness (base for 800×800, scale with export size)
    baseThickness: 7,            // 6-8 for general shapes
    base2D: 5,                   // 4-6 for 2D diagrams
    gridWidth: 1,                // Grid lines always 1
    axisWidth: 6                 // Axes thicker for clarity
  },
  
  typography: {
    family: 'Poppins, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif',
    mathFont: 'LaTeX',           // Use LaTeX for all math symbols and expressions
    size: 16,
    small: 12
  },
  
  composition: {
    maxWidth: 1080,              // Do not exceed HD
    maxHeight: 720,              // Prefer under 1080:720
    background: 'white',         // White or transparent only
    padding: 'minimal',          // Minimize padding, crop tight
    maintainWhiteSpace: true,    // Keep white space while cropping tight
    aspectVariants: ['vertical', 'horizontal', 'square']
  },
  
  elements: {
    // Axes and number lines
    useArrowheads: true,         // Clear arrowheads on axes and number lines
    arrowStyle: 'stealth',       // >= stealth arrowheads
    
    // Grids
    gridOpacity: 0.5,            // 50% opacity for gridlines
    majorGrid: true,             // Show major grid lines
    minorGrid: true,             // Show minor grid lines when appropriate
    
    // Shapes
    fillsUseLighterTints: true,  // Use tints 100-300 for fills
    consistentStroke: true       // Maintain consistent stroke across overlaps
  }
};


