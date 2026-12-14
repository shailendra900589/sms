import { DISTRICTS } from "./districts-data.js";
import { STATES } from "./states.js";

export function stateNameForCode(code) {
  const row = STATES.find((item) => item.value === code);
  if (!row) return "";
  const match = row.label.match(/^(.+?)\s*\[/);
  return match ? match[1].trim() : row.label;
}

export function listDistricts(stateCode) {
  if (!stateCode) return [];
  return DISTRICTS.filter((row) => row.state === stateCode);
}

export function findDistrict(stateCode, districtValue) {
  if (!districtValue) return null;
  const exact = DISTRICTS.find((row) => row.value === districtValue && (!stateCode || row.state === stateCode));
  if (exact) return exact;
  const key = String(districtValue).toLowerCase();
  return DISTRICTS.find((row) => row.value.toLowerCase() === key && (!stateCode || row.state === stateCode)) || null;
}

export function namedPlace(code, value) {
  if (!value) return "";
  const district = findDistrict(code, value);
  if (district) return district.label;
  return value;
}