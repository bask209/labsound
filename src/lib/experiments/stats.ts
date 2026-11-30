function validateCounts(k: number, n: number): void {
  if (!Number.isSafeInteger(k) || !Number.isSafeInteger(n) || n < 0) {
    throw new RangeError('Trial counts must be integers with n >= 0');
  }
}

export function binomialTail(k: number, n: number, p = 0.5): number {
  validateCounts(k, n);
  if (!(p >= 0 && p <= 1)) throw new RangeError('Invalid binomial probability');
  if (k <= 0) return 1;
  if (k > n || p === 0) return 0;
  if (p === 1) return 1;

  const logP = Math.log(p);
  const logQ = Math.log1p(-p);
  let logChoose = 0;
  for (let j = 1; j <= Math.min(k, n - k); j++) {
    logChoose += Math.log((n - j + 1) / j);
  }
  let logMass = logChoose + k * logP + (n - k) * logQ;
  let logTail = logMass;
  for (let j = k; j < n; j++) {
    logMass += Math.log((n - j) / (j + 1)) + logP - logQ;
    const larger = Math.max(logMass, logTail);
    logTail = larger + Math.log1p(Math.exp(-Math.abs(logMass - logTail)));
  }
  return Math.min(1, Math.exp(logTail));
}

// Modified Lentz evaluation of the incomplete beta continued fraction.
function betaFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  const nonzero = (value: number) => Math.abs(value) >= tiny ? value : tiny;
  const sum = a + b;
  let c = 1;
  let d = 1 / nonzero(1 - sum * x / (a + 1));
  let fraction = d;
  for (let m = 1; m <= 200; m++) {
    const twice = 2 * m;
    const even = m * (b - m) * x / ((a + twice - 1) * (a + twice));
    d = 1 / nonzero(1 + even * d);
    c = nonzero(1 + even / c);
    fraction *= c * d;

    const odd = -(a + m) * (sum + m) * x / ((a + twice) * (a + twice + 1));
    d = 1 / nonzero(1 + odd * d);
    c = nonzero(1 + odd / c);
    const change = c * d;
    fraction *= change;
    if (Math.abs(change - 1) <= 8 * Number.EPSILON) return fraction;
  }
  throw new RangeError('Incomplete beta continued fraction did not converge');
}

function inverseBeta(logProbability: number, a: number, b: number): number {
  // Integer shapes give B(a,b) = (a-1)! (b-1)! / (a+b-1)!.
  const larger = Math.max(a, b);
  const smaller = Math.min(a, b);
  let logInverseBeta = Math.log(larger);
  for (let j = 1; j < smaller; j++) logInverseBeta += Math.log((larger + j) / j);
  let lo = 0;
  let hi = 1;
  for (let step = 0; step < 1100; step++) {
    const x = lo + (hi - lo) / 2;
    if (x === lo || x === hi) return x;
    const logFront = logInverseBeta + a * Math.log(x) + b * Math.log1p(-x);
    const logValue = x < (a + 1) / (a + b + 2)
      ? logFront + Math.log(betaFraction(x, a, b) / a)
      : Math.log1p(-Math.exp(logFront + Math.log(betaFraction(1 - x, b, a) / b)));
    if (logValue < logProbability) lo = x;
    else hi = x;
  }
  return lo + (hi - lo) / 2;
}

export function clopperPearson(k: number, n: number, alpha = 0.05): [number, number] {
  validateCounts(k, n);
  if (k < 0 || k > n || !(alpha > 0 && alpha < 1)) throw new RangeError('Invalid confidence interval');
  const logTail = Math.log(alpha) - Math.LN2;
  const lower = k === 0 ? 0 : inverseBeta(logTail, k, n - k + 1);
  const upper = k === n ? 1 : 1 - inverseBeta(logTail, n - k, k + 1);
  return [lower, upper];
}
