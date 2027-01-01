// One pound is exactly 45,359,237 / 100,000,000 kg.
const kgPerLbNumerator = 45359237n;
const kgPerLbDenominator = 100000000n;
const nearest = (n,d) => (2n*n+d)/(2n*d); // nonnegative; half rounds up

export function displayLb(kg) {
  const hundredths = nearest(BigInt(Math.round(kg*100))*kgPerLbDenominator,kgPerLbNumerator);
  return (Number(hundredths)/100).toFixed(2);
}

export function lbTarget(raw, originalKg) {
  const parts = /^(\d+)(?:[.,](\d+))?$/.exec(raw);
  if (!parts || parts[0] !== raw) return null;
  const [,whole,fraction=''] = parts;
  const scale = 10n**BigInt(fraction.length);
  const pounds = BigInt(whole+fraction);
  if (originalKg !== undefined) {
    const displayed = BigInt(displayLb(originalKg).replace('.',''));
    if (pounds*100n === displayed*scale) return {kg:String(originalKg),rounded:false};
  }
  const numerator = pounds*kgPerLbNumerator*100n;
  const denominator = scale*kgPerLbDenominator;
  if (numerator < denominator || numerator > 99999n*denominator) return null;
  return {kg:String(Number(nearest(numerator,denominator))/100),rounded:numerator%denominator !== 0n};
}
