"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("artex", {
  estado: () => ipcRenderer.invoke("estado"),
  abrirPanel: () => ipcRenderer.invoke("abrir-panel"),
  copiarToken: () => ipcRenderer.invoke("copiar-token"),
  copiarDiagnostico: () => ipcRenderer.invoke("copiar-diagnostico"),
  abrirDatos: () => ipcRenderer.invoke("abrir-datos"),
  reiniciar: () => ipcRenderer.invoke("reiniciar"),
  detenerSalir: () => ipcRenderer.invoke("detener-salir"),
  guardarLlm: (entrada) => ipcRenderer.invoke("guardar-llm", entrada),
  saltarLlm: () => ipcRenderer.invoke("saltar-llm"),
  presetsLlm: () => ipcRenderer.invoke("presets-llm"),
  alCambiarEstado: (fn) => ipcRenderer.on("estado", (_e, estado) => fn(estado)),
});
