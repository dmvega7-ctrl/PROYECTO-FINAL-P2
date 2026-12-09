import { createServer } from "node:http";
import { randomBytes, scrypt as scryptCallback, createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, extname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import nodemailer from "nodemailer";

const scrypt = promisify(scryptCallback);
const root = dirname(fileURLToPath(import.meta.url));
const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000;
const resetLifetimeMs = 30 * 60 * 1000;
const passwordMinLength = 12;
const passwordMaxLength = 128;
const bodyLimitBytes = 16 * 1024;
const appName = "DoKa_BaloncestoESPE";
const allowedPublicFiles = new Set([
  "index.html", "reset-password.html",
  "portal.css", "portal.js", "reset-password.js", "styles.css",
  "planilla.css", "app.js", "pizarra.css", "pizarra.js", "mvp.css", "mvp.js"
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function getConfig() {
  const isProduction = process.env.NODE_ENV === "production";
  const appBaseUrl = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
  let base;
  try {
    base = new URL(appBaseUrl);
  } catch {
    throw new Error("APP_BASE_URL debe ser una URL absoluta válida.");
  }

  if (isProduction && base.protocol !== "https:") {
    throw new Error("En producción, APP_BASE_URL debe usar HTTPS.");
  }
  if (isProduction && (base.hostname.includes("_") || !base.hostname.includes("."))) {
    throw new Error("Configura en APP_BASE_URL un dominio público válido, sin guiones bajos y con su extensión.");
  }

  const smtpHost = process.env.SMTP_HOST?.trim() || "";
  const smtpUser = process.env.SMTP_USER?.trim() || "";
  const smtpPassword = process.env.SMTP_PASSWORD || "";
  const hasAnySmtpSetting = Boolean(smtpHost || smtpUser || smtpPassword);
  const hasCompleteSmtpSettings = Boolean(smtpHost && smtpUser && smtpPassword);
  if (hasAnySmtpSetting && !hasCompleteSmtpSettings) {
    throw new Error("Configura SMTP_HOST, SMTP_USER y SMTP_PASSWORD juntos.");
  }
  if (isProduction && !hasCompleteSmtpSettings) {
    throw new Error("Configura SMTP_HOST, SMTP_USER y SMTP_PASSWORD antes de iniciar en producción.");
  }

  const adminEmail = (process.env.ADMIN_EMAIL || "dmvega7@espe.edu.ec").trim().toLowerCase();
  if (!isValidEmail(adminEmail)) throw new Error("ADMIN_EMAIL no es una dirección válida.");

  return {
    appBaseUrl,
    adminEmail,
    databasePath: resolve(root, process.env.DB_PATH || "./data/auth.sqlite"),
    isProduction,
    port: Number(process.env.PORT || 3000),
    smtp: hasCompleteSmtpSettings
      ? {
          host: smtpHost,
          port: Number(process.env.SMTP_PORT || 465),
          secure: process.env.SMTP_SECURE === undefined
            ? Number(process.env.SMTP_PORT || 465) === 465
            : process.env.SMTP_SECURE.toLowerCase() === "true",
          user: smtpUser,
          password: smtpPassword,
          from: process.env.SMTP_FROM?.trim() || smtpUser
        }
      : null
  };
}

function isValidEmail(email) {
  return typeof email === "string"
    && email.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function makePasswordHash(password, salt = randomBytes(16).toString("hex")) {
  return scrypt(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
    .then((hash) => ({ salt, hash: hash.toString("hex") }));
}

async function passwordMatches(password, user) {
  const { hash } = await makePasswordHash(password, user.password_salt);
  const actual = Buffer.from(hash, "hex");
  const expected = Buffer.from(user.password_hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function openDatabase(databasePath) {
  if (!existsSync(dirname(databasePath))) {
    throw new Error(`No existe la carpeta de la base de datos: ${dirname(databasePath)}`);
  }
  const database = new DatabaseSync(databasePath);
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS password_reset_expiry ON password_reset_tokens(expires_at);
    CREATE TABLE IF NOT EXISTS email_outbox (
      id INTEGER PRIMARY KEY,
      to_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      text_body TEXT NOT NULL,
      html_body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      next_attempt_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      sent_at INTEGER,
      last_error TEXT
    );
    CREATE INDEX IF NOT EXISTS email_outbox_pending
      ON email_outbox(sent_at, next_attempt_at, id);
  `);
  return database;
}

function inTransaction(database, callback) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = callback();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function queueEmail(database, message) {
  const now = Date.now();
  database.prepare(`
    INSERT INTO email_outbox (to_email, subject, text_body, html_body, created_at, next_attempt_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(message.to, message.subject, message.text, message.html, now, now);
}

function welcomeEmail(config, user) {
  const loginUrl = `${config.appBaseUrl}/#acceso`;
  const name = escapeHtml(user.name);
  const email = escapeHtml(user.email);
  return {
    to: user.email,
    subject: `Bienvenido/a a ${appName} - Confirmación de suscripción`,
    text: `Hola ${user.name},\n\nTe damos la bienvenida a ${appName}. Tu registro se completó con éxito.\n\nCorreo registrado: ${user.email}\nIngresa para gestionar tus planillas y partidos: ${loginUrl}\n\nPor tu seguridad, no enviamos contraseñas por correo. Si no realizaste este registro, puedes ignorar este mensaje.\n\nAdministración de ${appName}`,
    html: `<p>Hola ${name},</p><p>Te damos la bienvenida a <strong>${appName}</strong>. Tu registro se completó con éxito.</p><p><strong>Correo registrado:</strong> ${email}</p><p><a href="${escapeHtml(loginUrl)}">Iniciar sesión en ${appName}</a></p><p>Por tu seguridad, no enviamos contraseñas por correo. Si no realizaste este registro, puedes ignorar este mensaje.</p><p>Administración de ${appName}</p>`
  };
}

function adminRegistrationEmail(user) {
  const registeredAt = new Date(user.createdAt).toLocaleString("es-EC", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "America/Guayaquil"
  });
  const name = escapeHtml(user.name);
  const email = escapeHtml(user.email);
  return {
    to: null,
    subject: `[${appName}] Nuevo usuario registrado`,
    text: `Hola Administrador,\n\nSe ha registrado una nueva suscripción en ${appName}:\n\nNombre: ${user.name}\nCorreo registrado: ${user.email}\nFecha y hora: ${registeredAt}\n\nSistema Automático – ${appName}`,
    html: `<p>Hola Administrador:</p><p>Se ha registrado una nueva suscripción en <strong>${appName}</strong>.</p><ul><li><strong>Nombre:</strong> ${name}</li><li><strong>Correo registrado:</strong> ${email}</li><li><strong>Fecha y hora:</strong> ${escapeHtml(registeredAt)}</li></ul><p>Sistema Automático – ${appName}</p>`
  };
}

function passwordResetEmail(config, user, token) {
  const resetUrl = `${config.appBaseUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const name = escapeHtml(user.name);
  const email = escapeHtml(user.email);
  const safeUrl = escapeHtml(resetUrl);
  return {
    to: user.email,
    subject: `Restablecimiento de contraseña - ${appName}`,
    text: `Hola ${user.name},\n\nRecibimos una solicitud para restablecer la contraseña de tu cuenta (${user.email}).\n\nCrea una nueva contraseña usando este enlace, válido durante 30 minutos:\n${resetUrl}\n\nSi no solicitaste este cambio, ignora este correo; tu contraseña actual seguirá funcionando.\n\nAdministración de ${appName}`,
    html: `<p>Hola ${name},</p><p>Recibimos una solicitud para restablecer la contraseña de tu cuenta asociada al correo <strong>${email}</strong>.</p><p>El enlace es válido durante 30 minutos:</p><p><a href="${safeUrl}">Restablecer contraseña</a></p><p>Si no solicitaste este cambio, ignora este correo; tu contraseña actual seguirá funcionando.</p><p>Administración de ${appName}</p>`
  };
}

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map((part) => {
    const separator = part.indexOf("=");
    return separator < 0
      ? [part.trim(), ""]
      : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
  }).filter(([name]) => name));
}

function setSessionCookie(response, config, token) {
  const name = config.isProduction ? "__Host-doka_session" : "doka_session";
  const secure = config.isProduction ? "; Secure" : "";
  response.setHeader("Set-Cookie", `${name}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionLifetimeMs / 1000}${secure}`);
}

function clearSessionCookie(response, config) {
  const name = config.isProduction ? "__Host-doka_session" : "doka_session";
  const secure = config.isProduction ? "; Secure" : "";
  response.setHeader("Set-Cookie", `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}

function sessionUser(database, request, config) {
  const name = config.isProduction ? "__Host-doka_session" : "doka_session";
  const token = parseCookies(request.headers.cookie)[name];
  if (!token) return null;
  const now = Date.now();
  const user = database.prepare(`
    SELECT users.id, users.name, users.email
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).get(hashToken(token), now);
  if (!user) database.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  return user || null;
}

function json(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "Se esperaba una solicitud JSON.");
  }
  let body = "";
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > bodyLimitBytes) throw new HttpError(413, "La solicitud es demasiado grande.");
    body += chunk.toString("utf8");
  }
  try {
    const value = JSON.parse(body);
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("JSON inválido");
    return value;
  } catch {
    throw new HttpError(400, "La solicitud no contiene JSON válido.");
  }
}

function createRateLimiter() {
  const attempts = new Map();
  return (key, limit, windowMs) => {
    const now = Date.now();
    const recent = (attempts.get(key) || []).filter((time) => now - time < windowMs);
    if (recent.length >= limit) {
      attempts.set(key, recent);
      return true;
    }
    recent.push(now);
    attempts.set(key, recent);
    if (attempts.size > 2000) {
      for (const [entry, values] of attempts) {
        if (!values.some((time) => now - time < windowMs)) attempts.delete(entry);
      }
    }
    return false;
  };
}

function createMailer(config) {
  if (!config.smtp) return null;
  return nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: { user: config.smtp.user, pass: config.smtp.password }
  });
}

function startOutboxWorker(database, mailer, config) {
  if (!mailer) {
    console.warn("SMTP no configurado: los correos permanecerán en cola. Configura .env para enviarlos.");
    return null;
  }
  let running = false;
  const processQueue = async () => {
    if (running) return;
    running = true;
    try {
      for (let count = 0; count < 5; count++) {
        const message = database.prepare(`
          SELECT id, to_email, subject, text_body, html_body, attempts
          FROM email_outbox
          WHERE sent_at IS NULL AND next_attempt_at <= ?
          ORDER BY id
          LIMIT 1
        `).get(Date.now());
        if (!message) break;
        try {
          await mailer.sendMail({
            from: config.smtp.from,
            to: message.to_email,
            subject: message.subject,
            text: message.text_body,
            html: message.html_body
          });
          database.prepare(`
            UPDATE email_outbox
            SET sent_at = ?, text_body = '', html_body = '', last_error = NULL
            WHERE id = ?
          `).run(Date.now(), message.id);
        } catch (error) {
          const attempts = message.attempts + 1;
          const delay = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 12)));
          database.prepare(`
            UPDATE email_outbox
            SET attempts = ?, next_attempt_at = ?, last_error = ?
            WHERE id = ?
          `).run(attempts, Date.now() + delay, String(error.message).slice(0, 500), message.id);
          console.error(`Falló el envío del correo en cola ${message.id}; se reintentará.`, error.message);
        }
      }
    } finally {
      running = false;
    }
  };
  void processQueue();
  const timer = setInterval(() => { void processQueue(); }, 3000);
  timer.unref();
  return timer;
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  );
}

async function sendStatic(request, response, pathname) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    json(response, 405, { error: "Método no permitido." });
    return;
  }
  let filename = pathname === "/" ? "index.html" : pathname === "/reset-password" ? "reset-password.html" : basename(pathname);
  if (!allowedPublicFiles.has(filename) || (pathname !== "/" && pathname !== "/reset-password" && `/${filename}` !== pathname)) {
    json(response, 404, { error: "Página no encontrada." });
    return;
  }
  const content = await readFile(resolve(root, filename));
  const contentTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8"
  };
  response.writeHead(200, {
    "Content-Type": contentTypes[extname(filename)] || "application/octet-stream",
    "Cache-Control": filename.endsWith(".html") ? "no-cache" : "public, max-age=300"
  });
  response.end(request.method === "HEAD" ? undefined : content);
}

function createApplication(config, database) {
  const mailer = createMailer(config);
  const rateLimited = createRateLimiter();
  const sevenDaysFromNow = () => Date.now() + sessionLifetimeMs;

  const handler = async (request, response) => {
    setSecurityHeaders(response);
    try {
      const requestUrl = new URL(request.url, config.appBaseUrl);
      const pathname = decodeURIComponent(requestUrl.pathname);

      if (request.method === "GET" && pathname === "/api/health") {
        json(response, 200, { ok: true });
        return;
      }
      if (request.method === "GET" && pathname === "/api/session") {
        const user = sessionUser(database, request, config);
        json(response, 200, { user: user ? { name: user.name, email: user.email } : null });
        return;
      }

      if (request.method === "POST") {
        const origin = request.headers.origin;
        if (origin && origin !== new URL(config.appBaseUrl).origin) {
          throw new HttpError(403, "Origen de solicitud no permitido.");
        }
        const limitedRoutes = {
          "/api/register": [5, 15 * 60 * 1000],
          "/api/login": [10, 15 * 60 * 1000],
          "/api/password-reset/request": [5, 15 * 60 * 1000],
          "/api/password-reset/confirm": [10, 15 * 60 * 1000]
        };
        const limit = limitedRoutes[pathname];
        if (limit && rateLimited(`${request.socket.remoteAddress}:${pathname}`, ...limit)) {
          throw new HttpError(429, "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.");
        }

        if (pathname === "/api/register") {
          const body = await readJson(request);
          const name = typeof body.name === "string" ? body.name.trim() : "";
          const email = normalizeEmail(body.email);
          const password = typeof body.password === "string" ? body.password : "";
          if (name.length < 2 || name.length > 100) throw new HttpError(400, "Escribe un nombre de 2 a 100 caracteres.");
          if (!isValidEmail(email)) throw new HttpError(400, "Escribe un correo electrónico válido.");
          if (password.length < passwordMinLength || password.length > passwordMaxLength) {
            throw new HttpError(400, `La contraseña debe tener entre ${passwordMinLength} y ${passwordMaxLength} caracteres.`);
          }
          const passwordData = await makePasswordHash(password);
          const createdAt = Date.now();
          const sessionToken = randomBytes(32).toString("base64url");
          const user = inTransaction(database, () => {
            if (database.prepare("SELECT id FROM users WHERE email = ?").get(email)) {
              throw new HttpError(409, "Ya existe una cuenta con ese correo.");
            }
            const result = database.prepare(`
              INSERT INTO users (name, email, password_hash, password_salt, created_at)
              VALUES (?, ?, ?, ?, ?)
            `).run(name, email, passwordData.hash, passwordData.salt, createdAt);
            const createdUser = { id: Number(result.lastInsertRowid), name, email, createdAt };
            const welcome = welcomeEmail(config, createdUser);
            const notification = adminRegistrationEmail(createdUser);
            welcome.to = email;
            notification.to = config.adminEmail;
            queueEmail(database, welcome);
            queueEmail(database, notification);
            database.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
              .run(hashToken(sessionToken), createdUser.id, sevenDaysFromNow());
            return createdUser;
          });
          setSessionCookie(response, config, sessionToken);
          json(response, 201, {
            user: { name: user.name, email: user.email },
            emailStatus: mailer ? "queued" : "smtp_not_configured"
          });
          return;
        }

        if (pathname === "/api/login") {
          const body = await readJson(request);
          const email = normalizeEmail(body.email);
          const password = typeof body.password === "string" ? body.password : "";
          const user = isValidEmail(email)
            ? database.prepare("SELECT id, name, email, password_hash, password_salt FROM users WHERE email = ?").get(email)
            : null;
          const passwordValid = user
            ? await passwordMatches(password, user)
            : await makePasswordHash(password || "invalid-password");
          if (!user || !passwordValid) throw new HttpError(401, "Correo o contraseña incorrectos.");
          const token = randomBytes(32).toString("base64url");
          database.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
            .run(hashToken(token), user.id, sevenDaysFromNow());
          setSessionCookie(response, config, token);
          json(response, 200, { user: { name: user.name, email: user.email } });
          return;
        }

        if (pathname === "/api/logout") {
          const cookieName = config.isProduction ? "__Host-doka_session" : "doka_session";
          const token = parseCookies(request.headers.cookie)[cookieName];
          if (token) database.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
          clearSessionCookie(response, config);
          json(response, 200, { ok: true });
          return;
        }

        if (pathname === "/api/password-reset/request") {
          const body = await readJson(request);
          const email = normalizeEmail(body.email);
          if (isValidEmail(email)) {
            const user = database.prepare("SELECT id, name, email FROM users WHERE email = ?").get(email);
            if (user) {
              const token = randomBytes(32).toString("base64url");
              const now = Date.now();
              inTransaction(database, () => {
                database.prepare("UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL")
                  .run(now, user.id);
                database.prepare(`
                  INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
                  VALUES (?, ?, ?)
                `).run(hashToken(token), user.id, now + resetLifetimeMs);
                queueEmail(database, passwordResetEmail(config, user, token));
              });
            }
          }
          json(response, 202, {
            message: "Si existe una cuenta con ese correo, recibirás instrucciones para restablecer la contraseña.",
            emailStatus: mailer ? "queued" : "smtp_not_configured"
          });
          return;
        }

        if (pathname === "/api/password-reset/confirm") {
          const body = await readJson(request);
          const token = typeof body.token === "string" ? body.token : "";
          const password = typeof body.password === "string" ? body.password : "";
          if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) throw new HttpError(400, "El enlace de recuperación no es válido o expiró.");
          if (password.length < passwordMinLength || password.length > passwordMaxLength) {
            throw new HttpError(400, `La contraseña debe tener entre ${passwordMinLength} y ${passwordMaxLength} caracteres.`);
          }
          const passwordData = await makePasswordHash(password);
          inTransaction(database, () => {
            const reset = database.prepare(`
              SELECT user_id FROM password_reset_tokens
              WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
            `).get(hashToken(token), Date.now());
            if (!reset) throw new HttpError(400, "El enlace de recuperación no es válido o expiró.");
            database.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?")
              .run(passwordData.hash, passwordData.salt, reset.user_id);
            database.prepare("UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ?")
              .run(Date.now(), hashToken(token));
            database.prepare("DELETE FROM sessions WHERE user_id = ?").run(reset.user_id);
          });
          clearSessionCookie(response, config);
          json(response, 200, { message: "Contraseña actualizada. Ya puedes iniciar sesión." });
          return;
        }
      }

      if (pathname.startsWith("/api/")) {
        json(response, 404, { error: "Servicio no encontrado." });
        return;
      }
      await sendStatic(request, response, pathname);
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      if (error instanceof HttpError) {
        json(response, error.status, { error: error.message });
        return;
      }
      console.error("Error procesando solicitud.", error);
      json(response, 500, { error: "Ocurrió un error interno. Inténtalo más tarde." });
    }
  };

  const server = createServer(handler);
  return { server, mailer };
}

async function start() {
  const config = getConfig();
  await mkdir(dirname(config.databasePath), { recursive: true });
  const database = openDatabase(config.databasePath);
  const { server, mailer } = createApplication(config, database);
  startOutboxWorker(database, mailer, config);
  database.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
  database.prepare("DELETE FROM password_reset_tokens WHERE expires_at <= ? OR used_at IS NOT NULL").run(Date.now());

  server.listen(config.port, () => {
    const address = server.address();
    console.log(`${appName} está disponible en http://localhost:${address.port}`);
    console.log(`Notificaciones administrativas: ${config.adminEmail}`);
  });
  const close = () => server.close(() => {
    database.close();
    process.exitCode = 0;
  });
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
}

const currentFile = process.argv[1] ? resolve(process.argv[1]) : "";
if (currentFile === fileURLToPath(import.meta.url)) {
  start().catch((error) => {
    console.error("No se pudo iniciar DoKa_BaloncestoESPE.", error.message);
    process.exitCode = 1;
  });
}
