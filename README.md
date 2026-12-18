# ARTEX para Windows v1.0

Aplicación de Windows instalable con el **ARTEX original 0.7.2 intacto**
y un lanzador propio en español. Opción **ligera sin Docker**: PostgreSQL
portable incluido, sin instalar nada aparte.

> **Descarga:** instalador `ARTEX-Windows-v1.0.exe` en la
> [release v1.0](https://github.com/estivemortega974-sys/artex-windows/releases/tag/v1.0)
> (NSIS x64 por usuario, accesos directos en Escritorio e Inicio, sin firma
> comercial → SmartScreen puede avisar).
> SHA-256: `e4836e828bddb12a26141859e323f49d4354cef235eeb6ffaea08d19b7e88daa`

> ⚠️ **Solo para sistemas propios o explícitamente autorizados** (tu
> laboratorio, tu organización, o bug bounty dentro de su alcance y reglas).
> Sin Docker no hay sandbox: los comandos del agente corren en tu PC.
> Mantén las aprobaciones activadas y no uses el modo Turbo.

## Qué incluye

- `artex.exe` original 0.7.2 **sin modificar** (SHA-256
  `dc789904ebe4502c902243b0497403124dcdbf3c8395d7c5fcf41cb2fb717962`),
  con sus `skills/`, `wordlists/` y `README.md` completos. El panel que ves es el
  original de ARTEX, no una recreación.
- **PostgreSQL 17.12 portable** oficial de EnterpriseDB
  (`postgresql-17.12-1-windows-x64-binaries.zip`, SHA-256
  `a2cd8a774389347b70be7748ac4a37ef43cb6ee539c5fc3e85ae264b15e4a04c`, verificado
  contra el `.sha256` oficial), recortado de pgAdmin, StackBuilder, documentación,
  símbolos y locales innecesarios (`scripts/recortar-postgresql.py`).
  Incluye `vcruntime140.dll`, `vcruntime140_1.dll` y `msvcp140.dll` del paquete
  oficial Microsoft Visual C++ Redistributable, para que PostgreSQL arranque en un
  Windows sin ese runtime.
- Lanzador Electron en español (`src/`): pantalla de arranque paso a paso, errores
  humanos con diagnóstico copiable sin secretos, asistente de modelo de IA,
  botones de reiniciar, abrir carpeta de datos y detener todo al cerrar.
- Avisos de licencia en `build/AVISOS-LICENCIAS.txt` (también dentro del instalador):
  ARTEX es AGPL-3.0, fuente en https://github.com/BaaRai/ARTEX.

## Cómo arranca

1. El lanzador prepara la carpeta de datos del usuario:
   `%APPDATA%\ARTEX\` (`pgdata\`, `artex-runtime\` con `data\` y `keys\` de ARTEX,
   `logs\`, `ajustes.json`, `secretos.json`, `config.json`).
2. Primera vez: genera una contraseña aleatoria para PostgreSQL, la guarda
   **cifrada con DPAPI** (safeStorage de Electron) y ejecuta `initdb`
   (usuario `artex`, SCRAM, UTF-8). Después arranca PostgreSQL solo en
   `127.0.0.1`, puerto libre (55432 preferido), con memoria ligera
   (`shared_buffers=32MB`, 20 conexiones) para un PC con 3,8 GB de RAM,
   y crea la base `artex` si no existe.
3. Arranca `artex.exe` con `-addr 127.0.0.1:<puerto libre, 8787 preferido>` y
   proxy de tráfico en otro puerto local libre (8788 preferido), con entorno:
   `ARTEX_PG_*` apuntando a ese PostgreSQL, `ARTEX_SKILL_DIR` a los skills
   incluidos, `ARTEX_CONFIG` a un `config.json` que solo lleva `skill_dir`
   (la contraseña nunca se escribe en archivos; viaja por entorno),
   `ARTEX_JWT_KEY_DIR` a la carpeta de datos, `ARTEX_SANDBOX=off`,
   `ARTEX_ALLOW_UNISOLATED=1` y `ARTEX_NOISE_PROFILE=quiet`.
4. Captura de la consola el **token de primer inicio** y lo muestra en el
   lanzador con botón de copiar, para pegarlo en `/setup` y crear la contraseña
   de administrador. El token no se escribe en logs ni en el diagnóstico
   (se redacta).
5. «Abrir el panel de ARTEX» abre el panel original en su propia ventana.
   Al cerrar, pregunta y detiene ARTEX y PostgreSQL limpiamente.

## Modelo de IA (LLM)

Asistente en el primer inicio (opcional, saltable) y botón «Configurar modelo
de IA» después. Presets: Groq, OpenRouter, OpenAI, Anthropic (URL sin `/v1`),
Ollama local (sin clave) y personalizado compatible con OpenAI (URL con `/v1`).
La clave se guarda cifrada con DPAPI y se pasa solo por entorno
(`ARTEX_LLM_PROVIDER/MODEL/BASE_URL/API_KEY`) al proceso `artex.exe`;
al cambiarla, ARTEX se reinicia. Si se salta, el panel abre igual y se puede
configurar en **System → LLM**. Sin modelo configurado, los agentes no trabajan.

## Seguridad y límites honestos

- **Sin Docker no hay sandbox**: los comandos del agente corren directamente en
  este PC (`ARTEX_SANDBOX=off`). El aviso está visible en el lanzador.
  Úsalo solo contra sistemas propios o autorizados, mantén las aprobaciones
  activadas y no uses el modo Turbo (viene apagado por defecto en cada tarea).
- ARTEX no ofrece una variable de entorno para forzar las aprobaciones;
  dependen de la configuración dentro del panel. El lanzador sí fija el ritmo
  suave (`ARTEX_NOISE_PROFILE=quiet`, ~2 peticiones/s por host).
- Algunas herramientas de los skills pensadas para Linux/Kali (nmap, ffuf, nuclei,
  scripts Bash…) pueden no existir en Windows y fallar; las funciones HTTP/API
  del propio ARTEX no dependen de ellas.
- El panel y PostgreSQL escuchan solo en `127.0.0.1`: nadie de la red local entra.
- Sin firma comercial: SmartScreen puede mostrar «Windows protegió tu PC»;
  «Más información» → «Ejecutar de todas formas» solo si confías en el archivo.
- **Aún no probado en un Windows real.** Verificado: tests del lanzador (12/12),
  contenido y hashes del instalador, y `postgres.exe --version` bajo Wine. Wine
  no pudo inicializar PostgreSQL (`initdb` no encuentra su propio binario bajo
  Wine), así que el arranque completo se confirma en el primer PC Windows real.

## Desinstalar

Desinstala «ARTEX para Windows» desde Configuración de Windows. El desinstalador
**conserva** `%APPDATA%\ARTEX\` (base de datos, tareas, hallazgos, claves
cifradas). Para borrar también los datos, elimina esa carpeta a mano después
de desinstalar. Reinstalar o actualizar encima conserva los datos.

## Ruta corta de prueba en tu PC (5 minutos)

1. Instala `ARTEX-Windows-v1.0.exe` (si SmartScreen avisa: «Más información» →
   «Ejecutar de todas formas»).
2. Abre **ARTEX** desde el Escritorio. Debe mostrar los pasos en verde:
   base de datos creada/arrancada y «Panel de ARTEX listo». La primera vez
   puede tardar 1-2 minutos en tu PC.
3. En el asistente de IA: elige Groq (o salta con «Saltar por ahora»),
   pega tu clave si la tienes y guarda.
4. Copia el **token de configuración** que muestra el lanzador, pulsa
   «Abrir el panel de ARTEX», pégalo en `/setup` y crea tu contraseña
   (mínimo 12 caracteres). Debes entrar al panel original de ARTEX.
5. Cierra el lanzador con «Detener todo y salir», vuelve a abrirlo y comprueba
   que arranca sin pedir token y que tu sesión/datos siguen ahí.
6. Si algo falla: pulsa «Copiar diagnóstico (sin secretos)» y pégalo en un
   issue de este repositorio.

## Desarrollo

- `npm install` — Electron y electron-builder.
- `npm test` — tests de la lógica del lanzador (`src/lib.js`).
- `npm run dist` — instalador NSIS x64 en `releases/` (en Linux requiere Wine
  para rcedit).
- `vendor/` no se versiona (binarios grandes). Para compilar, prepáralo así:
  1. `vendor/artex/`: contenido del ZIP oficial de ARTEX 0.7.2 para Windows
     (`artex.exe`, `skills/`, `wordlists/`, `README.md`, `config.example.json`,
     `start.bat`), descargado de https://github.com/BaaRai/ARTEX/releases
  2. `vendor/pgsql/`: PostgreSQL 17.12 Windows x64 oficial de EnterpriseDB
     (`postgresql-17.12-1-windows-x64-binaries.zip`), recortado con
     `scripts/recortar-postgresql.py`, más `vcruntime140.dll`,
     `vcruntime140_1.dll` y `msvcp140.dll` del Visual C++ Redistributable
     oficial de Microsoft, copiadas en `vendor/pgsql/bin/`.

## Licencia

El lanzador de este repositorio se publica bajo **AGPL-3.0**, igual que ARTEX.
ARTEX es de sus autores y su código fuente está en
https://github.com/BaaRai/ARTEX — esta aplicación incluye su ejecutable
original sin modificar. PostgreSQL se incluye bajo su propia licencia
(ver `build/AVISOS-LICENCIAS.txt`).
