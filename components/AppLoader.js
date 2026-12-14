export default function AppLoader({ label = "Please wait", cover = "view" }) {
  return (
    <div className={`app-loader app-loader-${cover}`} role="status" aria-live="polite" aria-busy="true">
      <div className="app-loader-card">
        <span className="app-loader-spin" aria-hidden="true" />
        <strong>{label}</strong>
      </div>
    </div>
  );
}

export function workLabel(action) {
  const key = String(action || "");
  if (key.includes("notify-status")) return "Checking notification";
  if (key.includes("notify")) return "Sending notification";
  if (key.includes("execute-status")) return "Checking execution";
  if (key.includes("execute")) return "Sending execution";
  if (key.includes("revoke")) return "Revoking mandate";
  if (key === "save") return "Saving";
  if (key === "delete") return "Deleting";
  return "Please wait";
}
