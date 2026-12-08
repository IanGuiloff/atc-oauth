"use strict";

const project = "https://vhoggftpmkgqgkgkjpqr.supabase.co";
const callbacks = new Set(["https://chatgpt.com", "https://chat.openai.com"]);
const query = new URLSearchParams(location.search);
const authorization = query.get("authorization_id");
const byId = (id) => document.getElementById(id);
const notice = byId("notice");
const login = byId("login");
const consent = byId("consent");
let publishableKey;
let sessionToken;
let callback;

function trustedRedirect(raw, original) {
  const url = new URL(raw);
  if (
    !callbacks.has(url.origin) ||
    url.username || url.password || url.hash ||
    (original && (url.origin !== original.origin || url.pathname !== original.pathname))
  ) {
    throw new Error("redirect");
  }
  return url;
}

class RequestError extends Error {
  constructor(status) {
    super("ATC request failed");
    this.status = status;
  }
}

async function api(path, body, authenticated = true) {
  const headers = { apikey: publishableKey };
  if (authenticated) headers.Authorization = `Bearer ${sessionToken}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${project}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new RequestError(response.status);
  return await response.json();
}

const authPath = `/auth/v1/oauth/authorizations/${encodeURIComponent(authorization ?? "")}`;

async function start() {
  if (!authorization || !/^[a-zA-Z0-9_-]{8,160}$/.test(authorization)) {
    notice.textContent = "Abre esta página desde la conexión OAuth en ChatGPT.";
    return;
  }
  try {
    const response = await fetch(`${project}/functions/v1/atc-mcp/consent-config`, {
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new Error("configuration");
    const config = await response.json();
    if (config.projectUrl !== project || typeof config.publishableKey !== "string") {
      throw new Error("configuration");
    }
    publishableKey = config.publishableKey;
    login.hidden = false;
    notice.textContent = "Ingresa con el usuario previamente autorizado para ATC.";
  } catch {
    notice.textContent = "La configuración de ATC no está disponible.";
  }
}

login.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = login.querySelector("button");
  submit.disabled = true;
  const input = byId("password");
  let step = "sign_in";
  try {
    const session = await api("/auth/v1/token?grant_type=password", {
      email: byId("email").value.trim(),
      password: input.value,
    }, false);
    input.value = "";
    if (typeof session.access_token !== "string" || !session.access_token) {
      throw new Error("invalid_session");
    }
    sessionToken = session.access_token;
    step = "authorization";
    const details = await api(authPath);
    if (!details.authorization_id && details.redirect_url) {
      // Supabase has already recorded consent for this client.
      location.replace(trustedRedirect(details.redirect_url).href);
      return;
    }
    if (details.authorization_id !== authorization || !details.client?.id) {
      throw new Error("authorization");
    }
    callback = trustedRedirect(details.redirect_uri);
    step = "verify_access";
    const access = await api("/rest/v1/rpc/atc_access_v1", {
      p_consent_client: details.client.id,
    });
    if (access === false) {
      sessionToken = undefined;
      notice.textContent = "Este usuario o cliente de ChatGPT no está autorizado para ATC.";
      return;
    }
    if (access !== true) throw new Error("invalid_access_response");
    byId("client").textContent = details.client.name;
    byId("redirect").textContent = callback.href;
    byId("scope").textContent = details.scope || "Sin ámbitos adicionales";
    notice.textContent = "Revisa la solicitud de acceso.";
    login.hidden = true;
    consent.hidden = false;
  } catch (error) {
    sessionToken = undefined;
    const status = error instanceof RequestError ? error.status : undefined;
    if (step === "sign_in") {
      notice.textContent = [400, 401, 403].includes(status)
        ? "Supabase rechazó el inicio de sesión. Revisa tu correo y contraseña."
        : "El inicio de sesión no está disponible en este momento. Inténtalo de nuevo.";
    } else if (status === 401) {
      notice.textContent = "Tu sesión de Supabase ya no es válida. Inicia sesión de nuevo.";
    } else if (step === "authorization") {
      notice.textContent = "No se pudo verificar la solicitud OAuth. Vuelve a iniciar la conexión desde ChatGPT.";
    } else {
      notice.textContent = "ATC no pudo verificar el acceso por un problema interno. Inténtalo de nuevo o consulta con quien administra ATC.";
    }
  } finally {
    input.value = "";
    submit.disabled = false;
  }
});

async function decide(action) {
  const buttons = [...consent.querySelectorAll("button")];
  buttons.forEach((button) => button.disabled = true);
  try {
    const result = await api(`${authPath}/consent`, { action });
    const redirect = trustedRedirect(result.redirect_url, callback);
    sessionToken = undefined;
    location.replace(redirect.href);
  } catch {
    notice.textContent = "No se pudo completar el consentimiento. Vuelve a iniciar la conexión desde ChatGPT.";
  } finally {
    buttons.forEach((button) => button.disabled = false);
  }
}

byId("approve").addEventListener("click", () => decide("approve"));
byId("deny").addEventListener("click", () => decide("deny"));
start();
