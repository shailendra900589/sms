export async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({ ok: false, message: "Unexpected server response" }));
  if (response.status === 401 && !url.includes("/auth/login")) {
    location.href = "/login";
    throw new Error(data.message || "Please sign in");
  }
  if (!response.ok || data.ok === false) throw new Error(data.message || "Request failed");
  return data;
}
