const OFFICES = [
  ["Chauri Chaura", "UP", "273201", "Gorakhpur"],
  ["Gorakhpur", "UP", "273001", "Gorakhpur"],
  ["Golghar", "UP", "273001", "Gorakhpur"],
  ["Geeta Press", "UP", "273005", "Gorakhpur"],
  ["Rapti Nagar", "UP", "273003", "Gorakhpur"],
  ["Tarkulaha", "UP", "273202", "Gorakhpur"],
  ["Sahjanwa", "UP", "273209", "Gorakhpur"],
  ["Pipraich", "UP", "273152", "Gorakhpur"],
  ["Futahawa", "UP", "273165", "Gorakhpur"],
  ["Deoria", "UP", "274001", "Deoria"],
  ["Sonbarsa Bazar", "UP", "274406", "Maharajganj"],
  ["Partawal Bazar", "UP", "273301", "Maharajganj"],
  ["Maharajganj", "UP", "273303", "Maharajganj"],
  ["Nichlaul", "UP", "273304", "Maharajganj"],
  ["Kushinagar", "UP", "274403", "Kushinagar"],
  ["Padrauna", "UP", "274304", "Kushinagar"],
  ["Basti", "UP", "272001", "Basti"],
  ["Khalilabad", "UP", "272175", "Sant Kabir Nagar"],
  ["Lucknow", "UP", "226001", "Lucknow"],
  ["Varanasi", "UP", "221001", "Varanasi"],
];

export const POST_OFFICES_SEED = OFFICES.map(([label, state, pin, district]) => ({ value: label, label, state, pin, district }));