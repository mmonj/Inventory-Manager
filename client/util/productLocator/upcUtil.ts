const UPC_LENGTH = 12;

function calculateCheckDigit(upc: string): number {
  const weightedSum = [...upc.slice(0, UPC_LENGTH - 1)].reduce(
    (sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 3 : 1),
    0
  );

  return (10 - (weightedSum % 10)) % 10;
}

/** Why the server would refuse this UPC, or null when it's valid. */
export function getUpcProblem(upc: string): string | null {
  if (!/^\d+$/.test(upc)) {
    return "UPC number must be numeric";
  }
  if (upc.length !== UPC_LENGTH) {
    return `UPC number must be ${UPC_LENGTH} digits`;
  }

  const checkDigit = calculateCheckDigit(upc);
  return Number(upc.at(-1)) === checkDigit
    ? null
    : `The UPC number is invalid. Expected a check digit of ${checkDigit}`;
}
