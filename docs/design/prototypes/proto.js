// Shared prototype helper: real band-limited Fourier partial sums (square wave, odd harmonics 4/(πn)).
export function partialSum(t, harmonics, shape = 'square') {
  let y = 0;
  for (let n = 1; n <= harmonics; n++) {
    if (shape === 'square' && n % 2 === 1) y += (4 / (Math.PI * n)) * Math.sin(2 * Math.PI * n * t);
    if (shape === 'saw') y += (2 / (Math.PI * n)) * (n % 2 ? 1 : -1) * Math.sin(2 * Math.PI * n * t);
  }
  return y;
}
export function drawWave(canvas, { harmonics = 7, color = '#fff', width = 2, shape = 'square', cycles = 2, glow = 0, ghost = null } = {}) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  const plot = (H, c, lw) => { g.beginPath(); for (let x = 0; x <= w; x++) { const y = partialSum((x / w) * cycles, H, shape); g.lineTo(x, h / 2 - y * h * 0.34); } g.strokeStyle = c; g.lineWidth = lw; g.shadowBlur = glow; g.shadowColor = c; g.stroke(); };
  if (ghost) for (let k = 1; k < harmonics; k += 2) plot(k, ghost, 1);
  plot(harmonics, color, width);
}
