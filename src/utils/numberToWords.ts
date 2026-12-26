const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

const SCALES = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];

function chunkToWords(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} Hundred`);
  }
  if (rem >= 20) {
    const t = Math.floor(rem / 10);
    const o = rem % 10;
    parts.push(o > 0 ? `${TENS[t]} ${ONES[o]}` : TENS[t]);
  } else if (rem > 0) {
    parts.push(ONES[rem]);
  }
  return parts.join(' ');
}

function intToWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  let remaining = Math.floor(Math.abs(n));
  let scaleIdx = 0;
  while (remaining > 0 && scaleIdx < SCALES.length) {
    const chunk = remaining % 1000;
    if (chunk > 0) {
      const words = chunkToWords(chunk);
      parts.unshift(SCALES[scaleIdx] ? `${words} ${SCALES[scaleIdx]}` : words);
    }
    remaining = Math.floor(remaining / 1000);
    scaleIdx++;
  }
  return parts.join(' ');
}

/**
 * Converts integer sen (cents) into Malaysian Ringgit receipt wording.
 * Example: 13500 -> "One Hundred Thirty Five Only."
 * Example: 13550 -> "One Hundred Thirty Five And Cents Fifty Only."
 */
export function centsToRinggitWords(cents: number): string {
  const absCents = Math.abs(Math.round(cents));
  const ringgit = Math.floor(absCents / 100);
  const sen = absCents % 100;

  const ringgitWords = intToWords(ringgit);
  if (sen === 0) {
    return `${ringgitWords} Only.`;
  }
  const senWords = intToWords(sen);
  if (ringgit === 0) {
    return `Cents ${senWords} Only.`;
  }
  return `${ringgitWords} And Cents ${senWords} Only.`;
}
