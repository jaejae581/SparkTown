function randInt(min, max) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

export function generateMathProblem(settings) {
  const ops = Array.isArray(settings?.operations) && settings.operations.length > 0
    ? settings.operations
    : ['add'];
  const op = ops[Math.floor(Math.random() * ops.length)];
  const minNum = Number.isFinite(Number(settings?.minNum)) ? Number(settings.minNum) : 1;
  const maxNum = Number.isFinite(Number(settings?.maxNum)) ? Number(settings.maxNum) : 20;
  const mulMax = Number.isFinite(Number(settings?.mulMax)) ? Number(settings.mulMax) : 9;
  const allowNegative = Boolean(settings?.allowNegative);
  const divExactOnly = settings?.divExactOnly !== false;

  let a = 0;
  let b = 0;
  let symbol = '+';
  let answer = 0;

  if (op === 'add') {
    a = randInt(minNum, maxNum);
    b = randInt(minNum, maxNum);
    symbol = '+';
    answer = a + b;
  } else if (op === 'sub') {
    a = randInt(minNum, maxNum);
    b = randInt(minNum, maxNum);
    if (!allowNegative && a < b) {
      [a, b] = [b, a];
    }
    symbol = '-';
    answer = a - b;
  } else if (op === 'mul') {
    a = randInt(2, Math.max(2, mulMax));
    b = randInt(2, Math.max(2, mulMax));
    symbol = '×';
    answer = a * b;
  } else if (op === 'div') {
    const divisor = randInt(2, Math.max(2, mulMax));
    const quotient = randInt(1, Math.max(2, mulMax));
    if (divExactOnly) {
      a = divisor * quotient;
      b = divisor;
      answer = quotient;
    } else {
      a = randInt(divisor, divisor * Math.max(2, mulMax));
      b = divisor;
      answer = Math.floor(a / b);
    }
    symbol = '÷';
  }

  return {
    a,
    b,
    op,
    symbol,
    answer,
    expression: `${a} ${symbol} ${b} = ?`
  };
}
