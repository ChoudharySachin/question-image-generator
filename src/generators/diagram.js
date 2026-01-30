import { parseLinearEquation, toEnAU, hashStringToInt, seededRandom } from '../utils/parsers.js';

function svgHeader(width, height) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`;
}

function svgFooter() {
  return `</svg>`;
}

function grid({ width, height, margin = 64, domainMin = -4, domainMax = 4, stroke = '#E6E6E6' }) {
  const lines = [];
  const stepX = (width - 2 * margin) / (domainMax - domainMin);
  const stepY = (height - 2 * margin) / (domainMax - domainMin);
  for (let v = domainMin; v <= domainMax; v++) {
    const x = margin + (v - domainMin) * stepX;
    lines.push(`<line x1="${x}" y1="${margin}" x2="${x}" y2="${height - margin}" stroke="${stroke}" stroke-width="1"/>`);
  }
  for (let v = domainMin; v <= domainMax; v++) {
    const y = height - margin - (v - domainMin) * stepY;
    lines.push(`<line x1="${margin}" y1="${y}" x2="${width - margin}" y2="${y}" stroke="${stroke}" stroke-width="1"/>`);
  }
  return lines.join('\n');
}

function axes({ width, height, margin = 64, domainMin = -4, domainMax = 4, stroke = '#111' }) {
  const toPxX = (x) => margin + (x - domainMin) * ((width - 2 * margin) / (domainMax - domainMin));
  const toPxY = (y) => height - margin - (y - domainMin) * ((height - 2 * margin) / (domainMax - domainMin));
  const x0 = toPxX(domainMin);
  const xEnd = toPxX(domainMax);
  const y0 = toPxY(0);
  const xZero = toPxX(0);
  const ticks = [];
  for (let v = domainMin; v <= domainMax; v++) {
    const x = toPxX(v);
    ticks.push(`<line x1="${x}" y1="${y0-8}" x2="${x}" y2="${y0+8}" stroke="${stroke}" stroke-width="2"/>`);
    if (v !== 0 && v !== domainMax) {
      ticks.push(`<text x="${x}" y="${y0+36}" text-anchor="middle" font-size="24" fill="#111" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">${v}</text>`);
    }
  }
  for (let v = domainMin; v <= domainMax; v++) {
    const y = toPxY(v);
    ticks.push(`<line x1="${xZero-8}" y1="${y}" x2="${xZero+8}" y2="${y}" stroke="${stroke}" stroke-width="2"/>`);
    if (v !== 0 && v !== domainMax) {
      ticks.push(`<text x="${xZero-18}" y="${y+10}" text-anchor="end" font-size="24" fill="#111" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">${v}</text>`);
    }
  }
  const yLabelX = xZero - 30;
  const yLabelY = toPxY(domainMax) - 12; // 12px below the arrow tip
  const xLabelX = xEnd - 12;           // 12px left of the arrow tip
  const xLabelY = y0 - 12;             // 12px above axis line to avoid overlap
  return `
    <defs><marker id="axisArrow" markerWidth="10" markerHeight="10" refX="5" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${stroke}"/></marker></defs>
    <line x1="${x0}" y1="${y0}" x2="${xEnd}" y2="${y0}" stroke="${stroke}" stroke-width="2" marker-end="url(#axisArrow)"/>
    <line x1="${xZero}" y1="${toPxY(domainMin)}" x2="${xZero}" y2="${toPxY(domainMax)}" stroke="${stroke}" stroke-width="2" marker-end="url(#axisArrow)"/>
    <text x="${xLabelX}" y="${xLabelY}" font-style="italic" font-size="24" fill="#111" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">x</text>
    <text x="${yLabelX}" y="${yLabelY}" font-style="italic" font-size="22" fill="#111" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">y</text>
    ${ticks.join('\n')}
  `;
}

function plotLine({ width, height, margin = 64, m, b, color = '#0A84FF' }) {
  const domainMin = -4, domainMax = 4;
  const toPxX = (x) => margin + (x - domainMin) * ((width - 2 * margin) / (domainMax - domainMin));
  const toPxY = (y) => height - margin - (y - domainMin) * ((height - 2 * margin) / (domainMax - domainMin));
  const x1 = domainMin, x2 = domainMax;
  const y1 = m * x1 + b;
  const y2 = m * x2 + b;
  const p1 = { px: toPxX(x1), py: toPxY(y1) };
  const p2 = { px: toPxX(x2), py: toPxY(y2) };
  return `<line x1="${p1.px}" y1="${p1.py}" x2="${p2.px}" y2="${p2.py}" stroke="${color}" stroke-width="5"/>`;
}

function triangle({ width, height, margin = 64, a, b, base, color = '#0A84FF' }) {
  const cx = width / 2;
  const basePx = Math.min(width - 2 * margin, 400);
  const scale = basePx / base;
  const x1 = cx - basePx / 2, x2 = cx + basePx / 2;
  const yBase = height - margin;
  // Height via Heron
  const s = (a + b + base) / 2;
  const area = Math.sqrt(Math.max(s * (s - a) * (s - b) * (s - base), 0));
  const h = (2 * area) / base;
  const apexX = cx;
  const apexY = yBase - h * scale;
  return `
    <polygon points="${x1},${yBase} ${x2},${yBase} ${apexX},${apexY}" fill="none" stroke="${color}" stroke-width="3"/>
  `;
}

export function generateDiagram({ questionText, width, height, style }) {
  const q = (questionText || '').toLowerCase();
  const parts = [];
  parts.push(svgHeader(width, height));
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="transparent"/>`);

  if (/plot\s+y\s*=/.test(q) || /graph\s+y\s*=/.test(q) || /represents\s+the\s+linear\s+equation/.test(q) || /\by\s*=/.test(q)) {
    parts.push(grid({ width, height }));
    parts.push(axes({ width, height }));
    const { m, b } = parseLinearEquation(questionText);
    parts.push(plotLine({ width, height, m, b }));
    // Optional y-intercept highlight if mentioned
    const yIntMatch = questionText.match(/y-?axis\s+at\s+(-?\d+(?:\.\d+)?)/i);
    if (yIntMatch) {
      const yInt = parseFloat(yIntMatch[1]);
      // Map using the same centered domain/range as axes and grid
      const margin = 64;
      const domainMin = -4, domainMax = 4;
      const stepX = (width - 2 * margin) / (domainMax - domainMin);
      const stepY = (height - 2 * margin) / (domainMax - domainMin);
      const px = margin + (0 - domainMin) * stepX;
      const py = height - margin - (yInt - domainMin) * stepY;
      parts.push(`<circle cx="${px}" cy="${py}" r="8" fill="#FFA500"/>`);
    }
  } else if (/triangle/.test(q) && /base/.test(q)) {
    // Extract sides from text
    const baseMatch = questionText.match(/base\s*(=|is)?\s*(\d+(?:\.\d+)?)\s*(cm|mm|m)?/i);
    const sideMatch = questionText.match(/(equal\s*sides?|legs?)\s*(=|of|are)?\s*(\d+(?:\.\d+)?)\s*(cm|mm|m)?/i);
    const base = baseMatch ? parseFloat(baseMatch[2]) : 6;
    const side = sideMatch ? parseFloat(sideMatch[3]) : 5;
    parts.push(triangle({ width, height, base, a: side, b: side }));
  } else if (/dot\s*plot/.test(q)) {
    // Dot plot generator. If animals are mentioned, use categorical labels; otherwise 0..6 numeric.
    const seed = hashStringToInt(questionText);
    const rand = seededRandom(seed);
    const hasAnimals = /(dog|cat|fish|bird|rabbit|hamster|guinea pig|lizard|frog|snake)s?/i.test(questionText);
    const animalLabels = ['dogs','cats','fish','birds','rabbits'];
    const categories = hasAnimals ? animalLabels : [0,1,2,3,4,5,6];
    const counts = categories.map((_, i) => 1 + Math.floor(rand() * (hasAnimals ? 6 : (i === 3 ? 5 : 4))));
    const margin = 120;
    const w = width - 2 * margin;
    const xStep = w / (categories.length - 1);
    const dotR = 12;
    // Axis line
    parts.push(`<line x1="${margin}" y1="${height - margin}" x2="${width - margin}" y2="${height - margin}" stroke="#111" stroke-width="2"/>`);
    // Ticks and labels
    categories.forEach((c, idx) => {
      const x = margin + idx * xStep;
      parts.push(`<line x1="${x}" y1="${height - margin}" x2="${x}" y2="${height - margin + 8}" stroke="#111" stroke-width="2"/>`);
      const label = String(c);
      const labelY = height - margin + 44;
      parts.push(`<text x="${x}" y="${labelY}" text-anchor="middle" dominant-baseline="hanging" font-size="26" fill="#111" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">${label}</text>`);
      for (let k = 0; k < counts[idx]; k++) {
        const y = (height - margin) - k * (dotR * 2 + 6) - 24;
        parts.push(`<circle cx="${x}" cy="${y}" r="${dotR}" fill="#5CA9FF" />`);
      }
    });
  } else if (/which\s+of\s+these\s+is\s+a\s+circle/.test(q)) {
    // Shapes choice: A triangle, B circle, C square, D trapezoid
    const cx = width / 8;
    const cy = height / 2;
    const gap = width / 5;
    const color = '#2E86FF';
    const badgeFill = '#7A3CF0';
    const badgeR = 22;
    // A: triangle
    parts.push(`<polygon points="${cx-60},${cy+60} ${cx},${cy-60} ${cx+60},${cy+60}" fill="none" stroke="${color}" stroke-width="8"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy+120}" r="${badgeR}" fill="${badgeFill}"/>`);
    parts.push(`<text x="${cx}" y="${cy+120+8}" text-anchor="middle" font-size="28" fill="#FFFFFF" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">A</text>`);
    // B: circle
    parts.push(`<circle cx="${cx+gap}" cy="${cy}" r="70" fill="none" stroke="${color}" stroke-width="8"/>`);
    parts.push(`<circle cx="${cx+gap}" cy="${cy+120}" r="${badgeR}" fill="${badgeFill}"/>`);
    parts.push(`<text x="${cx+gap}" y="${cy+120+8}" text-anchor="middle" font-size="28" fill="#FFFFFF" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">B</text>`);
    // C: square
    parts.push(`<rect x="${cx+2*gap-70}" y="${cy-70}" width="140" height="140" fill="none" stroke="${color}" stroke-width="8"/>`);
    const cxC = cx+2*gap;
    parts.push(`<circle cx="${cxC}" cy="${cy+120}" r="${badgeR}" fill="${badgeFill}"/>`);
    parts.push(`<text x="${cxC}" y="${cy+120+8}" text-anchor="middle" font-size="28" fill="#FFFFFF" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">C</text>`);
    // D: trapezoid
    const dX = cx + 3*gap;
    parts.push(`<polygon points="${dX-80},${cy+70} ${dX+80},${cy+70} ${dX+60},${cy-70} ${dX-100},${cy-70}" fill="none" stroke="${color}" stroke-width="8"/>`);
    parts.push(`<circle cx="${dX}" cy="${cy+120}" r="${badgeR}" fill="${badgeFill}"/>`);
    parts.push(`<text x="${dX}" y="${cy+120+8}" text-anchor="middle" font-size="28" fill="#FFFFFF" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">D</text>`);
  } else if (/angles?.*less\s+than\s+a\s+right\s+angle/.test(q)) {
    // Show a set of angles with arrowheads; some acute, some obtuse
    const centerY = height * 0.65;
    const startX = 140;
    const gap = 220;
    const lengths = [180, 180, 220, 220];
    const angles = [90, 130, 30, -40];
    for (let i = 0; i < 4; i++) {
      const cx = startX + i * gap;
      // baseline to the right
      parts.push(`<line x1="${cx}" y1="${centerY}" x2="${cx+lengths[i]}" y2="${centerY}" stroke="#2E86FF" stroke-width="8" marker-end="url(#arrow)"/>`);
      // rotated arm
      const rad = angles[i] * Math.PI / 180;
      const x2 = cx + Math.cos(rad) * lengths[i];
      const y2 = centerY - Math.sin(rad) * lengths[i];
      parts.push(`<line x1="${cx}" y1="${centerY}" x2="${x2}" y2="${y2}" stroke="#2E86FF" stroke-width="8" marker-end="url(#arrow)"/>`);
    }
    // marker def
    parts.unshift(`<defs><marker id="arrow" markerWidth="12" markerHeight="12" refX="6" refY="6" orient="auto-start-reverse"><path d="M0,0 L12,6 L0,12 z" fill="#2E86FF"/></marker></defs>`);
  } else if (/bearing/.test(q)) {
    // Bearings diagram; extract degree
    const degMatch = questionText.match(/(\d{1,3})°/);
    const bearing = degMatch ? parseInt(degMatch[1], 10) : 237;
    const cx = width/2, cy = height/2;
    const axisLen = Math.min(width, height) * 0.35;
    // axes
    parts.push(`<line x1="${cx-axisLen}" y1="${cy}" x2="${cx+axisLen}" y2="${cy}" stroke="#111" stroke-width="6" marker-end="url(#blkArrow)" marker-start="url(#blkArrow)"/>`);
    parts.push(`<line x1="${cx}" y1="${cy+axisLen}" x2="${cx}" y2="${cy-axisLen}" stroke="#111" stroke-width="6" marker-end="url(#blkArrow)" marker-start="url(#blkArrow)"/>`);
    // bearing ray from origin, clockwise from north
    const rad = (90 - bearing) * Math.PI / 180; // convert to standard coords
    const x2 = cx + Math.cos(rad) * axisLen;
    const y2 = cy - Math.sin(rad) * axisLen;
    parts.push(`<line x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" stroke="#2E86FF" stroke-width="8"/>`);
    parts.unshift(`<defs><marker id="blkArrow" markerWidth="12" markerHeight="12" refX="6" refY="6" orient="auto-start-reverse"><path d="M0,0 L12,6 L0,12 z" fill="#111"/></marker></defs>`);
  } else if (/cyclic\s+quadrilateral/.test(q)) {
    // Cyclic quadrilateral with one angle 70° and opposite x°
    const r = Math.min(width,height)*0.35;
    const cx = width/2, cy = height/2 + 10;
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#2E86FF" stroke-width="4"/>`);
    // four points around circle
    const pts = [140, 20, -40, -130].map(a=>{
      const rad = a*Math.PI/180;
      return [cx + r*Math.cos(rad), cy + r*Math.sin(rad)];
    });
    // polygon
    parts.push(`<polygon points="${pts.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#2E86FF" stroke-width="4"/>`);
    // angle arcs and labels
    parts.push(`<text x="${pts[0][0]-20}" y="${pts[0][1]+30}" font-size="32" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">70°</text>`);
    parts.push(`<text x="${pts[2][0]}" y="${pts[2][1]-10}" font-size="32" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">x°</text>`);
  } else {
    // Fallback simple frame
    parts.push(`
      <g>
        <rect x="80" y="80" width="${width - 160}" height="${height - 160}" rx="16" ry="16" fill="none" stroke="#999" stroke-dasharray="8 8"/>
        <text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="#666" font-size="20" font-family="-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">No diagram rule matched — try a graph or triangle prompt</text>
      </g>
    `);
  }

  parts.push(svgFooter());
  return parts.join('\n');
}


