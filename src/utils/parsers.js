export function parseLinearEquation(text) {
  // Supports forms like: y = mx + b, y=2x+1, y = -3x, y = x + 2
  const cleaned = text.replace(/\s+/g, '');
  const match = cleaned.match(/y=([+-]?\d*\.?\d*)x([+-]\d+\.?\d*)?/i);
  if (!match) {
    return { m: 1, b: 0 };
  }
  let mStr = match[1];
  let bStr = match[2] || '+0';
  if (mStr === '' || mStr === '+') mStr = '1';
  if (mStr === '-') mStr = '-1';
  const m = parseFloat(mStr);
  const b = parseFloat(bStr.replace('+', ''));
  return { m: isFinite(m) ? m : 1, b: isFinite(b) ? b : 0 };
}

export function toEnAU(text) {
  // Placeholder for en-AU normalization; extend with localisation rules if needed
  return String(text || '').trim();
}

export function hashStringToInt(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededRandom(seed) {
  let s = seed >>> 0;
  return function rand() {
    // xorshift32
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17; s >>>= 0;
    s ^= s << 5;  s >>>= 0;
    return (s >>> 0) / 0xFFFFFFFF;
  };
}



