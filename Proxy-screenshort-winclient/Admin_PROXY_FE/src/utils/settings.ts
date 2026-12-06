export const isValidInterval = (value: number): boolean =>
  Number.isFinite(value) && Number.isInteger(value) && value >= 1 && value <= 86400;
