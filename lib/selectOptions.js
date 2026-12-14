export function labelText(row) {
  if (row == null) return "";
  if (typeof row === "string") return row;
  return String(row.label ?? row.name ?? row.value ?? "");
}

export function optionValue(row) {
  if (row == null) return "";
  if (typeof row === "string") return row;
  return String(row.value ?? row.id ?? row.label ?? "");
}

export function compareLabels(a, b) {
  return labelText(a).localeCompare(labelText(b), "en", { sensitivity: "base", numeric: true });
}

export function sortOptionsByLabel(rows = []) {
  return [...rows].sort(compareLabels);
}

export function withChoice(rows, current) {
  const list = Array.isArray(rows) ? rows : [];
  const value = current == null ? "" : String(current);
  if (!value || list.some((row) => optionValue(row) === value)) return list;
  return [{ value, label: value }, ...list];
}

export function shapedOptions(rows = [], current) {
  return sortOptionsByLabel(withChoice(rows, current));
}

export function asSelectItems(rows = []) {
  return rows
    .map((row) => {
      if (row == null) return null;
      if (typeof row === "string" || typeof row === "number") {
        const text = String(row);
        return text ? { value: text, label: text } : null;
      }
      const value = row.value ?? row.id;
      if (value == null || value === "") return null;
      const label = row.label ?? row.name ?? value;
      return { value: String(value), label: String(label) };
    })
    .filter(Boolean);
}