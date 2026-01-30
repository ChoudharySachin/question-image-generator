export function validateSvg({ svg }) {
  // Minimal placeholder validator. Future: parse and check geometrical constraints.
  const errors = [];
  // Ensure transparent background (no non-transparent rect covering canvas)
  const rects = Array.from(svg.querySelectorAll('rect'));
  const bgRect = rects.find(r => Number(r.getAttribute('x')) === 0 && Number(r.getAttribute('y')) === 0);
  if (bgRect && bgRect.getAttribute('fill') && bgRect.getAttribute('fill') !== 'none' && bgRect.getAttribute('fill') !== 'transparent') {
    errors.push('Background must be transparent');
  }

  // Heuristic: ensure graphs have scale labels
  const hasAxes = svg.querySelector('marker#axisArrow') != null;
  if (hasAxes) {
    const textNodes = Array.from(svg.querySelectorAll('text'));
    const numericTickTexts = textNodes.filter(t => /^-?\d+$/u.test(t.textContent?.trim() || ''));
    if (numericTickTexts.length < 4) {
      errors.push('Graph must include visible numeric tick labels');
    }
  }

  // Heuristic for dot plots: require category labels (non-numeric)
  const looksLikeDotPlot = Array.from(svg.querySelectorAll('circle'))
    .some(c => (c.getAttribute('fill') || '').toLowerCase() === '#5ca9ff');
  if (looksLikeDotPlot && !hasAxes) {
    const texts = Array.from(svg.querySelectorAll('text'))
      .map(t => (t.textContent || '').trim())
      .filter(Boolean);
    const hasAnyCategory = texts.some(s => /[a-zA-Z]{3,}/.test(s));
    if (!hasAnyCategory) {
      errors.push('Dot plot must include category labels on the scale');
    }
  }
  return { passed: errors.length === 0, details: errors };
}


