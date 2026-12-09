const loginForm = document.querySelector("#login-form");
const registerForm = document.querySelector("#register-form");
const forgotForm = document.querySelector("#forgot-form");
const status = document.querySelector("#login-status");
const logoutButton = document.querySelector("#logout");
const showRegisterButton = document.querySelector("#show-register");
const showForgotButton = document.querySelector("#show-forgot");
const showLoginButton = document.querySelector("#show-login");
const heading = document.querySelector(".login-heading h3");

async function apiRequest(path, body) {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "No se pudo completar la solicitud.");
  return result;
}

function showStatus(message, isError = false) {
  status.textContent = message;
  status.dataset.error = String(isError);
}

function selectForm(selected) {
  loginForm.hidden = selected !== "login";
  registerForm.hidden = selected !== "register";
  forgotForm.hidden = selected !== "forgot";
  showRegisterButton.hidden = selected !== "login";
  showForgotButton.hidden = selected !== "login";
  showLoginButton.hidden = selected === "login";
  heading.textContent = selected === "register"
    ? "Crear cuenta"
    : selected === "forgot" ? "Recuperar contraseña" : "Iniciar sesión";
  showStatus("");
}

function showSignedIn(user, message) {
  loginForm.hidden = true;
  registerForm.hidden = true;
  forgotForm.hidden = true;
  showRegisterButton.hidden = true;
  showForgotButton.hidden = true;
  showLoginButton.hidden = true;
  heading.textContent = "Sesión iniciada";
  logoutButton.hidden = false;
  showStatus(message || `Sesión iniciada para ${user.email}.`);
}

function formValues(form) {
  return Object.fromEntries(new FormData(form));
}

showRegisterButton.addEventListener("click", () => selectForm("register"));
showForgotButton.addEventListener("click", () => selectForm("forgot"));
showLoginButton.addEventListener("click", () => selectForm("login"));

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!loginForm.reportValidity()) return;
  try {
    const result = await apiRequest("/api/login", formValues(loginForm));
    loginForm.reset();
    showSignedIn(result.user);
  } catch (error) {
    showStatus(error.message, true);
  }
});

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!registerForm.reportValidity()) return;
  try {
    const result = await apiRequest("/api/register", formValues(registerForm));
    registerForm.reset();
    const mailMessage = result.emailStatus === "smtp_not_configured"
      ? " Configura SMTP en el servidor para enviar los correos de bienvenida y administración."
      : " Te enviaremos un correo de bienvenida.";
    showSignedIn(result.user, `Cuenta creada correctamente.${mailMessage}`);
  } catch (error) {
    showStatus(error.message, true);
  }
});

forgotForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!forgotForm.reportValidity()) return;
  try {
    const result = await apiRequest("/api/password-reset/request", formValues(forgotForm));
    const mailMessage = result.emailStatus === "smtp_not_configured"
      ? " El servicio de correo aún no está configurado."
      : "";
    showStatus(`${result.message}${mailMessage}`);
    forgotForm.reset();
  } catch (error) {
    showStatus(error.message, true);
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await apiRequest("/api/logout", {});
    logoutButton.hidden = true;
    selectForm("login");
    showStatus("Sesión cerrada.");
  } catch (error) {
    showStatus(error.message, true);
  }
});

apiRequest("/api/session")
  .then(({ user }) => {
    if (user) showSignedIn(user);
    else selectForm("login");
  })
  .catch((error) => {
    selectForm("login");
    showStatus(`No se pudo conectar con el servidor. Inícialo con npm start. ${error.message}`, true);
  });
