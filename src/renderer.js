"use strict";
const $ = (id) => document.getElementById(id);
let presets = [];
let ultimoEstado = null;
let modalMostradoPrimeraVez = false;

function pintar(estado) {
  ultimoEstado = estado;
  const punto = $("punto");
  punto.className = "punto " + estado.estado;
  const textos = {
    parado: "Detenido",
    arrancando: "Arrancando servicios…",
    listo: "Listo — ARTEX está en marcha en este PC",
    error: "Algo falló al arrancar (mira el detalle abajo)",
  };
  $("estadoTexto").textContent = textos[estado.estado] || estado.estado;
  const ul = $("pasos");
  ul.innerHTML = "";
  for (const p of estado.pasos || []) {
    const li = document.createElement("li");
    li.textContent = p.texto;
    if (p.ok === true) li.className = "ok";
    if (p.ok === false) li.className = "mal";
    ul.appendChild(li);
  }
  $("btnAbrirPanel").disabled = estado.estado !== "listo";
  $("btnReiniciar").disabled = estado.estado === "arrancando";
  const caja = $("tokenCaja");
  if (estado.setupToken) {
    caja.classList.add("visible");
    $("tokenTexto").textContent = estado.setupToken;
  } else {
    caja.classList.remove("visible");
  }
  $("llmLinea").textContent = estado.llm
    ? `Modelo de IA: ${estado.llm.presetId} · ${estado.llm.modelo}` +
      (estado.llmClaveGuardada ? " · clave guardada cifrada en este PC" : "")
    : "Modelo de IA: sin configurar. El panel abre igual, pero los agentes no trabajarán hasta configurarlo aquí o en System → LLM.";
  if (estado.primerInicio && !modalMostradoPrimeraVez) {
    modalMostradoPrimeraVez = true;
    abrirModalLlm();
  }
}

function aplicarPreset() {
  const p = presets.find((x) => x.id === $("llmPreset").value) || presets[0];
  if (!p) return;
  $("llmBase").value = p.baseUrl;
  if (p.modelo) $("llmModelo").value = p.modelo;
  $("llmAyuda").textContent = p.ayuda;
  $("llmClaveCaja").style.display = p.necesitaClave ? "block" : "none";
}

async function abrirModalLlm() {
  if (!presets.length) {
    presets = await window.artex.presetsLlm();
    const sel = $("llmPreset");
    sel.innerHTML = "";
    for (const p of presets) {
      const op = document.createElement("option");
      op.value = p.id;
      op.textContent = p.nombre;
      sel.appendChild(op);
    }
    sel.addEventListener("change", aplicarPreset);
  }
  const actual = ultimoEstado && ultimoEstado.llm;
  if (actual) {
    $("llmPreset").value = actual.presetId;
    aplicarPreset();
    $("llmBase").value = actual.baseUrl;
    $("llmModelo").value = actual.modelo;
    $("llmClave").value = "";
    $("llmClave").placeholder = ultimoEstado.llmClaveGuardada
      ? "clave ya guardada — déjalo vacío para conservarla"
      : "pega tu clave (no se muestra)";
  } else {
    aplicarPreset();
  }
  $("llmErrores").textContent = "";
  $("modal").classList.add("visible");
}

$("btnAbrirPanel").addEventListener("click", () => window.artex.abrirPanel());
$("btnAbrirPanel2").addEventListener("click", () => window.artex.abrirPanel());
$("btnCopiarToken").addEventListener("click", async (e) => {
  await window.artex.copiarToken();
  e.target.textContent = "¡Token copiado!";
  setTimeout(() => { e.target.textContent = "Copiar token"; }, 2000);
});
$("btnDatos").addEventListener("click", () => window.artex.abrirDatos());
$("btnDiagnostico").addEventListener("click", async (e) => {
  await window.artex.copiarDiagnostico();
  e.target.textContent = "¡Diagnóstico copiado!";
  setTimeout(() => { e.target.textContent = "Copiar diagnóstico (sin secretos)"; }, 2000);
});
$("btnReiniciar").addEventListener("click", () => window.artex.reiniciar());
$("btnSalir").addEventListener("click", () => window.artex.detenerSalir());
$("btnLlm").addEventListener("click", abrirModalLlm);
$("btnSaltarLlm").addEventListener("click", async () => {
  $("modal").classList.remove("visible");
  pintar(await window.artex.saltarLlm());
});
$("btnGuardarLlm").addEventListener("click", async () => {
  const btn = $("btnGuardarLlm");
  btn.disabled = true;
  btn.textContent = "Guardando…";
  const r = await window.artex.guardarLlm({
    presetId: $("llmPreset").value,
    baseUrl: $("llmBase").value,
    modelo: $("llmModelo").value,
    clave: $("llmClave").value,
  });
  btn.disabled = false;
  btn.textContent = "Guardar y usar este modelo";
  if (r.ok) {
    $("llmClave").value = "";
    $("modal").classList.remove("visible");
    if (r.estado) pintar(r.estado);
  } else {
    $("llmErrores").textContent = (r.errores || ["Revisa los datos."]).join("\n");
  }
});

window.artex.alCambiarEstado(pintar);
window.artex.estado().then(pintar);
