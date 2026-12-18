"use strict";
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const lib = require("../src/lib");

test("presets LLM: Groq y OpenRouter con /v1, Anthropic sin /v1", () => {
  assert.match(lib.presetPorId("groq").baseUrl, /\/v1$/);
  assert.match(lib.presetPorId("openrouter").baseUrl, /\/v1$/);
  assert.doesNotMatch(lib.presetPorId("anthropic").baseUrl, /\/v1$/);
  assert.strictEqual(lib.presetPorId("ollama").necesitaClave, false);
});

test("validarLlm normaliza Anthropic quitando /v1 y exige modelo y clave", () => {
  const ok = lib.validarLlm({ presetId: "anthropic", baseUrl: "https://api.anthropic.com/v1/", modelo: "claude-x", clave: "sk-ant-123456" });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.valor.baseUrl, "https://api.anthropic.com");
  assert.strictEqual(ok.valor.provider, "anthropic");
  const mal = lib.validarLlm({ presetId: "groq", baseUrl: "https://api.groq.com/openai/v1", modelo: "", clave: "" });
  assert.strictEqual(mal.ok, false);
  assert.ok(mal.errores.length >= 2);
});

test("validarLlm rechaza http no local y acepta Ollama local sin clave", () => {
  const mal = lib.validarLlm({ presetId: "personalizado", baseUrl: "http://ejemplo.com/v1", modelo: "m", clave: "k123456" });
  assert.strictEqual(mal.ok, false);
  const ok = lib.validarLlm({ presetId: "ollama", baseUrl: "http://127.0.0.1:11434/v1", modelo: "llama3.2:1b", clave: "" });
  assert.strictEqual(ok.ok, true);
});

test("validarLlm acepta clave ya guardada sin reescribirla", () => {
  const r = lib.validarLlm({ presetId: "openai", baseUrl: "https://api.openai.com/v1", modelo: "gpt-4o-mini", clave: "", claveGuardada: true });
  assert.strictEqual(r.ok, true);
});

test("envArtex: modo ligero sin Docker, PG local y skills", () => {
  const env = lib.envArtex({
    pgPort: 55432, pgPassword: "secreto-pg",
    skillDir: "C:\\Program Files\\ARTEX\\resources\\artex\\skills",
    configPath: "C:\\Users\\Ana María\\AppData\\Roaming\\ARTEX\\config.json",
    keysDir: "C:\\Users\\Ana María\\AppData\\Roaming\\ARTEX\\artex-runtime\\keys",
    llm: { presetId: "groq", provider: "openai", baseUrl: "https://api.groq.com/openai/v1", modelo: "llama-3.3-70b-versatile" },
    llmClave: "gsk_clave123456",
  });
  assert.strictEqual(env.ARTEX_SANDBOX, "off");
  assert.strictEqual(env.ARTEX_ALLOW_UNISOLATED, "1");
  assert.strictEqual(env.ARTEX_NOISE_PROFILE, "quiet");
  assert.strictEqual(env.ARTEX_PG_HOST, "127.0.0.1");
  assert.strictEqual(env.ARTEX_PG_PORT, "55432");
  assert.strictEqual(env.ARTEX_LLM_PROVIDER, "openai");
  assert.strictEqual(env.ARTEX_LLM_API_KEY, "gsk_clave123456");
  assert.match(env.ARTEX_SKILL_DIR, /skills$/);
});

test("envLlm Ollama marca el endpoint local como privado y no lleva clave", () => {
  const env = lib.envLlm({ provider: "ollama", baseUrl: "http://127.0.0.1:11434/v1", modelo: "llama3.2:1b" }, null);
  assert.strictEqual(env.ARTEX_LLM_PRIVATE_ENDPOINTS, "127.0.0.1:11434");
  assert.strictEqual(env.ARTEX_LLM_API_KEY, undefined);
});

test("config.json no contiene contraseñas", () => {
  const c = lib.contenidoConfig("C:\\ARTEX\\skills");
  assert.deepStrictEqual(JSON.parse(c), { skill_dir: "C:\\ARTEX\\skills" });
  assert.doesNotMatch(c, /password|clave|secret/i);
});

test("parsearSetupToken extrae el token del log real de ARTEX", () => {
  const log = "2026/12/18 10:00:00 [auth] no admin password is set. Setup token for the /setup page:AbC123xYz-_.token456\n[server] listening";
  assert.strictEqual(lib.parsearSetupToken(log), "AbC123xYz-_.token456");
  assert.strictEqual(lib.parsearSetupToken("sin token aquí"), null);
  assert.strictEqual(lib.parsearSetupToken(""), null);
});

test("redactar quita token, claves y contraseñas del diagnóstico", () => {
  const texto = [
    "Setup token for the /setup page:TOKENsecreto123",
    "clave gsk_abcdefghijklmnop y sk-ant-abcdefghijklmnop",
    "ARTEX_PG_PASSWORD=miclave123 PGPASSWORD=otra456",
    "la contraseña es miclave123 en claro",
  ].join("\n");
  const limpio = lib.redactar(texto, ["miclave123", "TOKENsecreto123"]);
  assert.doesNotMatch(limpio, /TOKENsecreto123|gsk_|sk-ant-|miclave123|otra456/);
});

test("puertoLibre devuelve el preferido si está libre y otro si está ocupado", async () => {
  const net = require("net");
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const ocupado = srv.address().port;
  const elegido = await lib.puertoLibre(ocupado);
  assert.notStrictEqual(elegido, ocupado);
  assert.ok(elegido > 0);
  await new Promise((r) => srv.close(r));
  const libre = await lib.puertoLibre(ocupado);
  assert.strictEqual(libre, ocupado);
});

test("rutasDatos con espacios y acentos en la ruta del usuario", () => {
  const r = lib.rutasDatos("C:\\Users\\Ana María\\AppData\\Roaming\\ARTEX");
  assert.strictEqual(r.pgData, path.join("C:\\Users\\Ana María\\AppData\\Roaming\\ARTEX", "pgdata"));
  assert.match(r.secrets, /secretos\.json$/);
  assert.match(r.keys, /keys$/);
});

test("argsPostgres es ligero y solo escucha en local", () => {
  const a = lib.argsPostgres(55432);
  assert.match(a, /-p 55432/);
  assert.match(a, /-h 127\.0\.0\.1/);
  assert.match(a, /shared_buffers=32MB/);
});
