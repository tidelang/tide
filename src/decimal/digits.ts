// Working with the digits of whole numbers: the arithmetic you'd do on
// paper, which src/decimal/decimal.ts builds exact decimals from.
//
// Whole numbers here are BigInt, JavaScript's own exact whole numbers of
// any size.

/** 10 × 10 × … `count` times. Moving a decimal point is multiplying by this. */
export function powerOfTen(count: number): bigint {
  return 10n ** BigInt(count);
}

/** How many digits a whole number has, without its sign: 450 has 3, and 0 has 1. */
export function countDigits(value: bigint): number {
  return (value < 0n ? -value : value).toString().length;
}

/** How many zeros it ends with: 4500 has 2. (0 counts as having none.) */
export function countEndingZeros(value: bigint): number {
  const text = value.toString();
  let end = text.length;
  while (end > 1 && text[end - 1] === "0") end--;
  return text.length - end;
}

/**
 * Drops the last `count` digits, rounding to the nearest: 1234 without its
 * last 2 is 12, and 1278 is 13.
 *
 * Exactly halfway goes to the even neighbour (1250 → 12, 1350 → 14).
 * That's "banker's rounding". Always rounding halves up would push a long
 * column of prices a little higher with every sum.
 *
 * With `halves` "away", halfway goes away from zero instead (1250 → 13,
 * -1250 → -13), the way rounding is taught at school.
 */
export function dropDigits(value: bigint, count: number, halves: "even" | "away" = "even"): bigint {
  const unit = powerOfTen(count);
  const kept = value / unit; // BigInt's / drops the remainder
  const rest = value % unit; // …and this is what it dropped, with value's sign
  const twice = 2n * (rest < 0n ? -rest : rest);
  const isOdd = kept % 2n !== 0n;
  if (twice < unit || (twice === unit && halves === "even" && !isOdd)) return kept;
  return value < 0n ? kept - 1n : kept + 1n;
}

/** Division that rounds down, toward minus infinity: -7 by 2 is -4. BigInt's own / rounds toward zero, to -3. */
export function divideDown(a: bigint, b: bigint): bigint {
  const quotient = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? quotient - 1n : quotient;
}

/** The largest whole number whose square is no more than `value`, by Newton's method. */
export function wholeRoot(value: bigint): bigint {
  // Start too high and keep averaging a guess with value / guess: one is
  // above the root and the other below, so the middle is always closer.
  let guess = powerOfTen(Math.ceil(countDigits(value) / 2));
  while (true) {
    const next = (guess + value / guess) / 2n;
    if (next >= guess) return guess;
    guess = next;
  }
}
