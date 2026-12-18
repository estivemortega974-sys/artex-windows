"use strict";
// Lógica pura del lanzador ARTEX para Windows (sin Electron, testeable).
const net = require("net");
const path = require("path");

const LLM_PRESETS = [
  { id: "groq", nombre: "Groq (gratis con clave)", provider: "openai",
    baseUrl: "https://api.groq.com/openai/v1", modelo: "llama-3.3-70b-versatile",
    necesitaClave: true, ayuda: "Clave gratuita en console.groq.com. La URL debe terminar en /v1." },
  { id: "openrouter", nombre: "OpenRouter", provider: "openai",
    baseUrl: "https://openrouter.ai/api/v1", modelo: "",
    necesitaClave: true, ayuda: "Escribe el modelo exacto de OpenRouter (los que terminan en :free son gratis). La URL debe terminar en /v1." },
  { id: "openai", nombre: "OpenAI", provider: "openai",
    baseUrl: "https://api.openai.com/v1", modelo: "gpt-4o-mini",
    necesitaClave: true, ayuda: "La URL debe terminar en /v1." },
  { id: "anthropic", nombre: "Anthropic (Claude)", provider: "anthropic",
    baseUrl: "https://api.anthropic.com", modelo: "",
    necesitaClave: true, ayuda: "Ojo: con Anthropic la URL va SIN /v1 al final. Escribe el modelo exacto de tu cuenta." },
  { id: "ollama", nombre: "Ollama en este PC (sin clave)", provider: "ollama",
    baseUrl: "http://127.0.0.1:11434/v1", modelo: "",
    necesitaClave: false, ayuda: "Requiere Ollama instalado y el modelo descargado. En un PC con poca RAM usa un modelo pequeño. Sin clave." },
  { id: "personalizado", nombre: "Personalizado (compatible con OpenAI)", provider: "openai",
    baseUrl: "", modelo: "",
    necesitaClave: true, ayuda: "Cualquier proveedor compatible con OpenAI. Normalmente la URL termina en /v1." },
];

function presetPorId(id) {
  return LLM_PRESETS.find((p) => p.id === id) || LLM_PRESETS[LLM_PRESETS.length - 1];
}

// Normaliza y valida la configuración LLM. Devuelve {ok, errores[], valor}
function validarLlm(entrada) {
  const errores = [];
  const preset = presetPorId(entrada && entrada.presetId);
  let baseUrl = String((entrada && entrada.baseUrl) || "").trim().replace(/\/+$/, "");
  const modelo = String((entrada && entrada.modelo) || "").trim();
  const clave = String((entrada && entrada.clave) || "").trim();
  if (preset.provider === "anthropic") {
    baseUrl = baseUrl.replace(/\/v1$/, "");
  }
  if (!baseUrl) errores.push("Falta la URL base del proveedor.");
  else {
    let u = null;
    try { u = new URL(baseUrl); } catch { errores.push("La URL base no es válida."); }
    if (u && u.protocol !== "https:" && u.protocol !== "http:")
      errores.push("La URL base debe empezar por https:// (o http:// solo para Ollama local).");
    if (u && u.protocol === "http:" && !["127.0.0.1", "localhost"].includes(u.hostname))
      errores.push("Por seguridad, http:// solo se permite para un servidor local (Ollama). Usa https://.");
  }
  if (!modelo) errores.push("Falta el nombre del modelo.");
  if (preset.necesitaClave && !clave && !(entrada && entrada.claveGuardada))
    errores.push("Falta la clave API del proveedor.");
  return {
    ok: errores.length === 0,
    errores,
    valor: { presetId: preset.id, provider: preset.provider, baseUrl, modelo },
  };
}

// Variables de entorno LLM para el proceso artex (la clave solo vive aquí y cifrada en disco).
function envLlm(llm, clave) {
  if (!llm || !llm.provider || !llm.modelo) return {};
  const env = {
    ARTEX_LLM_PROVIDER: llm.provider,
    ARTEX_LLM_MODEL: llm.modelo,
    ARTEX_LLM_BASE_URL: llm.baseUrl || "",
  };
  if (clave) env.ARTEX_LLM_API_KEY = clave;
  if (llm.provider === "ollama") {
    try {
      const u = new URL(llm.baseUrl);
      env.ARTEX_LLM_PRIVATE_ENDPOINTS = u.host;
    } catch { /* sin endpoint privado */ }
  }
  return env;
}

// Entorno completo de ARTEX: base de datos local, skills incluidos y modo ligero sin Docker.
function envArtex(op) {
  return {
    ARTEX_PG_HOST: "127.0.0.1",
    ARTEX_PG_PORT: String(op.pgPort),
    ARTEX_PG_USER: "artex",
    ARTEX_PG_PASSWORD: op.pgPassword,
    ARTEX_PG_DBNAME: "artex",
    ARTEX_PG_SSLMODE: "disable",
    ARTEX_SKILL_DIR: op.skillDir,
    ARTEX_CONFIG: op.configPath,
    ARTEX_JWT_KEY_DIR: op.keysDir,
    // Opción ligera elegida por el usuario: sin Docker ni sandbox de contenedores.
    ARTEX_SANDBOX: "off",
    ARTEX_ALLOW_UNISOLATED: "1",
    // Ritmo suave por defecto hacia los objetivos autorizados.
    ARTEX_NOISE_PROFILE: "quiet",
    ...envLlm(op.llm, op.llmClave),
  };
}

// config.json de ARTEX: solo la carpeta de skills. La contraseña de la base de
// datos NO se escribe en este archivo; viaja por entorno al proceso.
function contenidoConfig(skillDir) {
  return JSON.stringify({ skill_dir: skillDir }, null, 2) + "\n";
}

// El token de primer inicio que ARTEX imprime en consola:
// "[auth] no admin password is set. Setup token for the /setup page:<token>"
function parsearSetupToken(texto) {
  if (!texto) return null;
  const m = String(texto).match(/Setup token for the \/setup page:\s*([A-Za-z0-9._\-+/=]{8,})/);
  return m ? m[1] : null;
}

// Quita secretos de un texto antes de guardarlo en logs o compartirlo como diagnóstico.
function redactar(texto, secretos = []) {
  let s = String(texto == null ? "" : texto);
  for (const sec of secretos) {
    if (sec && sec.length >= 6) s = s.split(sec).join("[oculto]");
  }
  s = s.replace(/(Setup token for the \/setup page:)\s*\S+/g, "$1 [oculto]");
  s = s.replace(/\b(sk-[A-Za-z0-9_\-]{8,}|gsk_[A-Za-z0-9_\-]{8,}|sk-ant-[A-Za-z0-9_\-]{8,})\b/g, "[clave oculta]");
  s = s.replace(/(ARTEX_PG_PASSWORD|ARTEX_LLM_API_KEY|PGPASSWORD)\s*[=:]\s*\S+/g, "$1=[oculto]");
  return s;
}

function puertoLibre(preferido) {
  return new Promise((resolve) => {
    const probar = (puerto, ultimo) => {
      const srv = net.createServer();
      srv.once("error", () => {
        if (ultimo) probar(0, false);
        else resolve(null);
      });
      srv.listen(puerto, "127.0.0.1", () => {
        const real = srv.address().port;
        srv.close(() => resolve(real));
      });
    };
    probar(preferido || 0, true);
  });
}

// Rutas de datos del usuario (con espacios o no, siempre absolutas).
function rutasDatos(userData) {
  return {
    base: userData,
    pgData: path.join(userData, "pgdata"),
    runtime: path.join(userData, "artex-runtime"),
    keys: path.join(userData, "artex-runtime", "keys"),
    logs: path.join(userData, "logs"),
    config: path.join(userData, "config.json"),
    settings: path.join(userData, "ajustes.json"),
    secrets: path.join(userData, "secretos.json"),
  };
}

// Argumentos de arranque de PostgreSQL, ligeros para un PC con poca RAM.
function argsPostgres(pgPort) {
  return [
    "-p", String(pgPort),
    "-h", "127.0.0.1",
    "-c", "shared_buffers=32MB",
    "-c", "max_connections=20",
    "-c", "work_mem=4MB",
    "-c", "maintenance_work_mem=32MB",
    "-c", "effective_cache_size=256MB",
    "-c", "wal_buffers=4MB",
    "-c", "autovacuum=on",
  ].join(" ");
}

module.exports = {
  LLM_PRESETS, presetPorId, validarLlm, envLlm, envArtex, contenidoConfig,
  parsearSetupToken, redactar, puertoLibre, rutasDatos, argsPostgres,
};
