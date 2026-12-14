import { POST_OFFICES_SEED } from "./offices-seed.js";
import { stateNameForCode } from "./lookup.js";

const CACHE_MS = 60 * 60 * 1000;
const cache = new Map();

/** District label -> India Post search keyword */
const POSTAL_QUERY = {
  Prayagraj: "Allahabad",
  Siddharthnagar: "Siddharth Nagar",
  "Lakhimpur Kheri": "Lakhimpur",
  "Gautam Buddha Nagar": "Noida",
  "Kanpur Nagar": "Kanpur",
  Kasganj: "Kasganj",
  Sambhal: "Sambhal",
  Shamli: "Shamli",
  Kushinagar: "Kushinagar",
  Ayodhya: "Ayodhya",
  Amethi: "Amethi",
  Hapur: "Hapur",
  "Sant Kabir Nagar": "Khalilabad",
};

function norm(text) {
  return String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function seedFor(district, stateCode) {
  const districtKey = norm(district);
  return POST_OFFICES_SEED.filter((row) => row.state === stateCode && norm(row.district) === districtKey);
}

function mergeRows(seed, remote) {
  const seen = new Set();
  const rows = [];
  for (const row of [...seed, ...remote]) {
    const key = norm(row.value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push(row);
  }
  rows.sort((a, b) => a.label.localeCompare(b.label));
  return rows;
}

async function fetchRemote(district, stateCode) {
  const stateName = stateNameForCode(stateCode);
  if (!stateName || !district) return [];
  const query = POSTAL_QUERY[district] || district;
  const url = `https://api.postalpincode.in/postoffice/${encodeURIComponent(query)}`;
  let payload;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    payload = await response.json();
  } catch {
    return [];
  }
  const block = Array.isArray(payload) ? payload[0] : payload;
  if (!block || block.Status !== "Success" || !Array.isArray(block.PostOffice)) return [];
  const stateKey = norm(stateName);
  return block.PostOffice
    .filter((row) => norm(row.State).includes(stateKey) || stateKey.includes(norm(row.State)))
    .map((row) => ({
      value: row.Name,
      label: row.Name,
      pin: row.Pincode,
      district: row.District,
      state: stateCode,
    }));
}

export async function listPostOffices(district, stateCode) {
  if (!district || !stateCode) return [];
  const key = `${stateCode}|${district}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.rows;

  const seed = seedFor(district, stateCode);
  const remote = await fetchRemote(district, stateCode);
  const rows = mergeRows(seed, remote);
  cache.set(key, { at: Date.now(), rows });
  return rows;
}