"use strict";
// Aplica icono y datos de versión SOLO al ejecutable del lanzador (ARTEX.exe).
// signAndEditExecutable está desactivado a propósito: electron-builder no debe
// tocar los .exe de extraResources, porque artex.exe original debe quedar intacto.
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;
  const exe = path.join(context.appOutDir, "ARTEX.exe");
  const icon = path.join(__dirname, "..", "build", "icon.ico");
  const rcedit = path.join(
    os.homedir(), ".cache", "electron-builder", "winCodeSign",
    "winCodeSign-2.6.0", "rcedit-x64.exe"
  );
  const args = [
    exe,
    "--set-version-string", "FileDescription", "ARTEX para Windows - lanzador en espanol con ARTEX original 0.7.2",
    "--set-version-string", "ProductName", "ARTEX",
    "--set-version-string", "CompanyName", "ARTEX para Windows",
    "--set-version-string", "InternalName", "ARTEX",
    "--set-file-version", "1.0.0",
    "--set-product-version", "1.0.0.0",
    "--set-icon", icon,
  ];
  if (process.platform === "win32") {
    execFileSync(rcedit, args, { stdio: "inherit" });
  } else {
    const wine = fs.existsSync("/usr/lib/wine/wine64") ? "/usr/lib/wine/wine64" : "wine64";
    execFileSync(wine, [rcedit, ...args], {
      stdio: "inherit",
      env: {
        ...process.env,
        WINEDEBUG: "-all",
        WINEPREFIX: process.env.WINEPREFIX ||
          path.join(__dirname, "..", ".tmp", "wineprefix"),
      },
    });
  }
  console.log("after-pack: icono y versión aplicados a ARTEX.exe (lanzador)");
};
