"use strict";
// ARTEX para Windows v1.0 — lanzador propio en español.
// Incluye el artex.exe ORIGINAL 0.7.2 intacto y PostgreSQL portable.
// Opción ligera sin Docker: ARTEX_SANDBOX=off (ver aviso en la ventana).
const { app, BrowserWindow, ipcMain, shell, clipboard, safeStorage, dialog, Menu } = require("electron");
const { spawn, execFile } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const lib = require("./lib");

app.setName("ARTEX");
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

const esEmpaquetado = app.isPackaged;
const recursos = esEmpaquetado
  ? process.resourcesPath
  : path.join(__dirname, "..", "vendor");
const dirArtex = path.join(recursos, "artex");
const dirPgsql = path.join(recursos, "pgsql");
const exeArtex = path.join(dirArtex, "artex.exe");
const binPg = path.join(dirPgsql, "bin");

let ventana = null;
let ventanaPanel = null;
let rutas = null;
let ajustes = {};
let secretos = {}; // { pgPassword: <base64 cifrado>, llmClave: <base64 cifrado> }
let pgPassword = null;
let llmClave = null;
let setupToken = null;
let procArtex = null;
let pgEnMarcha = false;
let estado = "parado"; // parado | arrancando | listo | error
let pasos = [];
let logReciente = [];
let cerrando = false;

function log(msg) {
  const limpio = lib.redactar(msg, [pgPassword, llmClave, setupToken]);
  const linea = `[${new Date().toISOString()}] ${limpio}`;
  logReciente.push(linea);
  if (logReciente.length > 300) logReciente.shift();
  try {
    fs.mkdirSync(rutas.logs, { recursive: true });
    fs.appendFileSync(path.join(rutas.logs, "lanzador.log"), linea + "\n");
  } catch { /* sin log en disco */ }
}

function paso(texto, ok = null) {
  pasos.push({ texto, ok, hora: Date.now() });
  log((ok === false ? "ERROR: " : ok ? "OK: " : "") + texto);
  enviarEstado();
}

function estadoPublico() {
  return {
    estado,
    pasos: pasos.slice(-12),
    puerto: ajustes.artexPort || null,
    panelUrl: ajustes.artexPort ? `http://127.0.0.1:${ajustes.artexPort}/` : null,
    setupToken: setupToken || null,
    llm: ajustes.llm || null,
    llmClaveGuardada: Boolean(secretos.llmClave),
    primerInicio: !ajustes.llm && !ajustes.llmSaltado,
    version: app.getVersion(),
  };
}

function enviarEstado() {
  if (ventana && !ventana.isDestroyed())
    ventana.webContents.send("estado", estadoPublico());
}

function guardarJson(ruta, obj) {
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, JSON.stringify(obj, null, 2) + "\n");
}
function leerJson(ruta, defecto) {
  try { return JSON.parse(fs.readFileSync(ruta, "utf8")); } catch { return defecto; }
}

function cifrar(texto) {
  if (safeStorage.isEncryptionAvailable())
    return "dpapi:" + safeStorage.encryptString(texto).toString("base64");
  // Sin DPAPI (raro en Windows): ofuscación mínima, se avisa en el diagnóstico.
  return "plano:" + Buffer.from(texto, "utf8").toString("base64");
}
function descifrar(valor) {
  if (!valor) return null;
  try {
    if (valor.startsWith("dpapi:"))
      return safeStorage.decryptString(Buffer.from(valor.slice(6), "base64"));
    if (valor.startsWith("plano:"))
      return Buffer.from(valor.slice(6), "base64").toString("utf8");
  } catch { return null; }
  return null;
}

function ejecutar(exe, args, opciones = {}) {
  return new Promise((resolve) => {
    execFile(exe, args, { windowsHide: true, timeout: opciones.timeout || 120000, env: opciones.env || process.env },
      (error, stdout, stderr) => {
        resolve({ ok: !error, codigo: error ? error.code : 0, stdout: String(stdout || ""), stderr: String(stderr || "") });
      });
  });
}

function esperarHttp(puerto, timeoutMs) {
  const inicio = Date.now();
  return new Promise((resolve) => {
    const intento = () => {
      const req = http.get({ host: "127.0.0.1", port: puerto, path: "/", timeout: 3000 }, (res) => {
        res.resume();
        resolve(true);
      });
      req.on("error", () => {
        if (Date.now() - inicio > timeoutMs) resolve(false);
        else setTimeout(intento, 700);
      });
      req.on("timeout", () => req.destroy());
    };
    intento();
  });
}

async function prepararDatos() {
  rutas = lib.rutasDatos(app.getPath("userData"));
  for (const d of [rutas.base, rutas.runtime, rutas.keys, rutas.logs])
    fs.mkdirSync(d, { recursive: true });
  ajustes = leerJson(rutas.settings, {});
  secretos = leerJson(rutas.secrets, {});
  pgPassword = descifrar(secretos.pgPassword);
  llmClave = descifrar(secretos.llmClave);
  if (!pgPassword) {
    pgPassword = crypto.randomBytes(24).toString("hex");
    secretos.pgPassword = cifrar(pgPassword);
    guardarJson(rutas.secrets, secretos);
  }
  fs.writeFileSync(rutas.config, lib.contenidoConfig(path.join(dirArtex, "skills")));
}

async function arrancarPostgres() {
  if (!ajustes.pgPort) ajustes.pgPort = await lib.puertoLibre(55432);
  else {
    const libre = await lib.puertoLibre(ajustes.pgPort);
    if (libre !== ajustes.pgPort) ajustes.pgPort = libre;
  }
  const yaInicializado = fs.existsSync(path.join(rutas.pgData, "PG_VERSION"));
  if (!yaInicializado) {
    paso("Primera vez: creando la base de datos local (puede tardar un minuto)…");
    const pwFile = path.join(rutas.base, ".pw-tmp");
    fs.writeFileSync(pwFile, pgPassword + "\n", { mode: 0o600 });
    const r = await ejecutar(path.join(binPg, "initdb.exe"), [
      "-D", rutas.pgData, "-U", "artex", "-A", "scram-sha-256",
      "--pwfile=" + pwFile, "--encoding=UTF8", "--locale=C",
    ], { timeout: 300000 });
    try { fs.unlinkSync(pwFile); } catch { /* ya borrado */ }
    if (!r.ok) {
      log("initdb falló: " + r.stderr.slice(-800));
      throw new Error("No se pudo crear la base de datos local. Revisa el diagnóstico y que el antivirus no bloquee la carpeta de datos.");
    }
    paso("Base de datos creada", true);
  }
  paso("Arrancando la base de datos local…");
  const logPg = path.join(rutas.logs, "postgresql.log");
  const r = await ejecutar(path.join(binPg, "pg_ctl.exe"), [
    "-D", rutas.pgData, "-l", logPg, "-o", lib.argsPostgres(ajustes.pgPort),
    "-w", "-t", "60", "start",
  ], { timeout: 90000 });
  if (!r.ok) {
    // Puede que ya estuviera en marcha de una sesión anterior.
    const listo = await ejecutar(path.join(binPg, "pg_isready.exe"),
      ["-h", "127.0.0.1", "-p", String(ajustes.pgPort), "-U", "artex"]);
    if (!listo.ok) {
      log("pg_ctl start falló: " + (r.stderr + r.stdout).slice(-800));
      throw new Error("La base de datos local no arrancó. Mira el diagnóstico; a veces es el antivirus o un puerto ocupado.");
    }
  }
  pgEnMarcha = true;
  // Crear la base "artex" si no existe (idempotente).
  const env = { ...process.env, PGPASSWORD: pgPassword };
  const existe = await ejecutar(path.join(binPg, "psql.exe"), [
    "-h", "127.0.0.1", "-p", String(ajustes.pgPort), "-U", "artex", "-d", "postgres",
    "-tAc", "SELECT 1 FROM pg_database WHERE datname='artex'",
  ], { env });
  if (!existe.stdout.includes("1")) {
    const creada = await ejecutar(path.join(binPg, "createdb.exe"), [
      "-h", "127.0.0.1", "-p", String(ajustes.pgPort), "-U", "artex", "artex",
    ], { env });
    if (!creada.ok && !/already exists|ya existe/i.test(creada.stderr))
      log("createdb: " + creada.stderr.slice(-400));
  }
  paso("Base de datos lista en el puerto " + ajustes.pgPort, true);
  guardarJson(rutas.settings, ajustes);
}

async function arrancarArtex() {
  if (!ajustes.artexPort) ajustes.artexPort = await lib.puertoLibre(8787);
  else {
    const libre = await lib.puertoLibre(ajustes.artexPort);
    if (libre !== ajustes.artexPort) ajustes.artexPort = libre;
  }
  if (!ajustes.proxyPort) ajustes.proxyPort = await lib.puertoLibre(8788);
  else {
    const libre = await lib.puertoLibre(ajustes.proxyPort);
    if (libre !== ajustes.proxyPort) ajustes.proxyPort = libre;
  }
  guardarJson(rutas.settings, ajustes);
  paso("Arrancando ARTEX original 0.7.2 (sin Docker, modo ligero)…");
  const env = {
    ...process.env,
    ...lib.envArtex({
      pgPort: ajustes.pgPort, pgPassword,
      skillDir: path.join(dirArtex, "skills"),
      configPath: rutas.config, keysDir: rutas.keys,
      llm: ajustes.llm, llmClave,
    }),
  };
  procArtex = spawn(exeArtex, [
    "-addr", `127.0.0.1:${ajustes.artexPort}`,
    "-proxy", `127.0.0.1:${ajustes.proxyPort}`,
  ], { cwd: rutas.runtime, env, windowsHide: true });
  const alSalir = (codigo) => {
    log(`artex.exe terminó con código ${codigo}`);
    if (estado === "listo" && !cerrando) {
      estado = "error";
      paso("ARTEX se detuvo inesperadamente. Pulsa «Reiniciar servicios».", false);
    }
    procArtex = null;
    enviarEstado();
  };
  procArtex.on("exit", alSalir);
  procArtex.on("error", (e) => log("Error al lanzar artex.exe: " + e.message));
  const alDatos = (buf) => {
    const texto = buf.toString("utf8");
    const token = lib.parsearSetupToken(texto);
    if (token && token !== setupToken) {
      setupToken = token;
      log("Token de primer inicio capturado (oculto en logs).");
      enviarEstado();
    }
    for (const linea of texto.split(/\r?\n/)) if (linea.trim()) log("[artex] " + linea.trim().slice(0, 300));
  };
  procArtex.stdout.on("data", alDatos);
  procArtex.stderr.on("data", alDatos);
  const ok = await esperarHttp(ajustes.artexPort, 180000);
  if (!ok) throw new Error("ARTEX no respondió en 3 minutos. Revisa el diagnóstico (puede ser el antivirus bloqueando artex.exe).");
  paso("Panel de ARTEX listo en http://127.0.0.1:" + ajustes.artexPort, true);
}

async function arrancarTodo() {
  if (estado === "arrancando") return;
  estado = "arrancando";
  pasos = [];
  enviarEstado();
  try {
    if (!fs.existsSync(exeArtex)) throw new Error("No se encuentra artex.exe dentro de la aplicación. Reinstala ARTEX para Windows.");
    if (!fs.existsSync(path.join(binPg, "postgres.exe"))) throw new Error("No se encuentra PostgreSQL dentro de la aplicación. Reinstala ARTEX para Windows.");
    await arrancarPostgres();
    await arrancarArtex();
    estado = "listo";
    paso(setupToken
      ? "Primera vez: abre el panel y pega el token de configuración para crear tu contraseña."
      : "Todo listo. Abre el panel cuando quieras.", true);
  } catch (e) {
    estado = "error";
    paso(e.message, false);
  }
  enviarEstado();
}

function detenerArtex() {
  return new Promise((resolve) => {
    if (!procArtex) return resolve();
    const proc = procArtex;
    procArtex = null;
    let hecho = false;
    const fin = () => { if (!hecho) { hecho = true; resolve(); } };
    proc.once("exit", fin);
    try { proc.kill(); } catch { /* ya muerto */ }
    setTimeout(() => {
      if (process.platform === "win32" && proc.pid)
        execFile("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { windowsHide: true }, fin);
      else { try { proc.kill("SIGKILL"); } catch { /* nada */ } fin(); }
    }, 4000);
    setTimeout(fin, 9000);
  });
}

async function detenerPostgres() {
  if (!pgEnMarcha) return;
  pgEnMarcha = false;
  await ejecutar(path.join(binPg, "pg_ctl.exe"),
    ["-D", rutas.pgData, "-m", "fast", "-w", "-t", "30", "stop"], { timeout: 45000 });
  log("Base de datos detenida.");
}

async function detenerTodo() {
  estado = "parado";
  await detenerArtex();
  await detenerPostgres();
  enviarEstado();
}

function abrirPanel() {
  if (estado !== "listo" || !ajustes.artexPort) return;
  const url = `http://127.0.0.1:${ajustes.artexPort}/`;
  if (ventanaPanel && !ventanaPanel.isDestroyed()) {
    ventanaPanel.focus();
    return;
  }
  ventanaPanel = new BrowserWindow({
    width: 1280, height: 840, minWidth: 900, minHeight: 600,
    title: "ARTEX — Panel",
    icon: path.join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  ventanaPanel.loadURL(url);
  ventanaPanel.webContents.setWindowOpenHandler(({ url: destino }) => {
    if (/^https?:\/\//.test(destino) && !destino.startsWith("http://127.0.0.1"))
      shell.openExternal(destino);
    return { action: "deny" };
  });
  ventanaPanel.on("closed", () => { ventanaPanel = null; });
}

function diagnostico() {
  const lineas = [
    "ARTEX para Windows v" + app.getVersion() + " — diagnóstico (sin secretos)",
    "Windows: " + process.platform + " " + process.arch,
    "Estado: " + estado,
    "Puerto panel: " + (ajustes.artexPort || "-") + " · Puerto base de datos: " + (ajustes.pgPort || "-"),
    "Carpeta de datos: " + rutas.base,
    "LLM: " + (ajustes.llm ? `${ajustes.llm.presetId} / ${ajustes.llm.modelo}` : "sin configurar"),
    "Cifrado DPAPI: " + (safeStorage.isEncryptionAvailable() ? "sí" : "NO disponible"),
    "Modo: ligero sin Docker (ARTEX_SANDBOX=off)",
    "",
    "Últimas líneas del registro:",
    ...logReciente.slice(-60),
  ];
  return lib.redactar(lineas.join("\n"), [pgPassword, llmClave, setupToken]);
}

function crearVentana() {
  ventana = new BrowserWindow({
    width: 880, height: 760, minWidth: 720, minHeight: 600,
    title: "ARTEX para Windows",
    icon: path.join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    backgroundColor: "#12101c",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  ventana.loadFile(path.join(__dirname, "renderer.html"));
  ventana.on("close", async (e) => {
    if (cerrando || estado === "parado") return;
    e.preventDefault();
    const r = await dialog.showMessageBox(ventana, {
      type: "question", buttons: ["Detener todo y salir", "Cancelar"],
      defaultId: 0, cancelId: 1,
      title: "Cerrar ARTEX",
      message: "¿Detener ARTEX y su base de datos local y salir?",
      detail: "Tus datos y tareas quedan guardados en este PC para la próxima vez.",
    });
    if (r.response === 0) {
      cerrando = true;
      await detenerTodo();
      app.quit();
    }
  });
  ventana.on("closed", () => { ventana = null; });
}

ipcMain.handle("estado", () => estadoPublico());
ipcMain.handle("abrir-panel", () => { abrirPanel(); return true; });
ipcMain.handle("copiar-token", () => {
  if (setupToken) clipboard.writeText(setupToken);
  return Boolean(setupToken);
});
ipcMain.handle("copiar-diagnostico", () => { clipboard.writeText(diagnostico()); return true; });
ipcMain.handle("abrir-datos", () => { shell.openPath(rutas.base); return true; });
ipcMain.handle("reiniciar", async () => {
  paso("Reiniciando servicios…");
  await detenerTodo();
  setupToken = null;
  await arrancarTodo();
  return estadoPublico();
});
ipcMain.handle("detener-salir", async () => {
  cerrando = true;
  await detenerTodo();
  app.quit();
  return true;
});
ipcMain.handle("guardar-llm", async (_e, entrada) => {
  const v = lib.validarLlm({ ...entrada, claveGuardada: Boolean(secretos.llmClave) });
  if (!v.ok) return { ok: false, errores: v.errores };
  ajustes.llm = v.valor;
  ajustes.llmSaltado = false;
  const claveNueva = String(entrada.clave || "").trim();
  if (claveNueva) {
    llmClave = claveNueva;
    secretos.llmClave = cifrar(claveNueva);
    guardarJson(rutas.secrets, secretos);
  }
  if (!lib.presetPorId(v.valor.presetId).necesitaClave) {
    llmClave = null;
    delete secretos.llmClave;
    guardarJson(rutas.secrets, secretos);
  }
  guardarJson(rutas.settings, ajustes);
  log(`LLM configurado: ${v.valor.presetId} / ${v.valor.modelo} (clave oculta)`);
  if (estado === "listo" || estado === "error") {
    paso("Reiniciando ARTEX con el nuevo modelo de IA…");
    await detenerArtex();
    estado = "arrancando";
    enviarEstado();
    try {
      await arrancarArtex();
      estado = "listo";
      paso("ARTEX listo con el nuevo modelo.", true);
    } catch (err) {
      estado = "error";
      paso(err.message, false);
    }
    enviarEstado();
  }
  return { ok: true, estado: estadoPublico() };
});
ipcMain.handle("saltar-llm", () => {
  ajustes.llmSaltado = true;
  guardarJson(rutas.settings, ajustes);
  enviarEstado();
  return estadoPublico();
});
ipcMain.handle("presets-llm", () => lib.LLM_PRESETS);

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  await prepararDatos();
  crearVentana();
  ventana.webContents.once("did-finish-load", () => {
    enviarEstado();
    arrancarTodo();
  });
});

app.on("second-instance", () => {
  if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.focus(); }
});
app.on("window-all-closed", async () => {
  if (!cerrando) { cerrando = true; await detenerTodo(); }
  app.quit();
});
app.on("before-quit", () => { cerrando = true; });
