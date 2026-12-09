const form = document.querySelector("#reset-form");
const status = document.querySelector("#reset-status");
const token = new URLSearchParams(window.location.search).get("token") || "";

function showStatus(message, isError = false) {
  status.textContent = message;
  status.dataset.error = String(isError);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const password = form.elements.password.value;
  const confirmation = form.elements.confirmation.value;
  if (password !== confirmation) {
    showStatus("Las contraseñas no coinciden.", true);
    return;
  }
  if (!token) {
    showStatus("El enlace de recuperación no es válido o expiró.", true);
    return;
  }
  try {
    const response = await fetch("/api/password-reset/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ token, password })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "No se pudo actualizar la contraseña.");
    form.reset();
    form.hidden = true;
    showStatus(result.message);
  } catch (error) {
    showStatus(error.message, true);
  }
});
