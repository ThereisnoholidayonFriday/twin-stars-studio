// Correct earlier /v1 normalization for Krea without widening other providers' key scope.
function credentialEndpoint(value) {
  const text = String(value || "").replace(/\/$/, "");
  try {
    const url = new URL(text);
    if (
      url.origin === "https://api.krea.ai" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
      return url.origin;
  } catch {}
  return text;
}
module.exports = { credentialEndpoint };
