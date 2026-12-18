#!/usr/bin/env python3
"""Recorta PostgreSQL portable oficial (EDB) a lo necesario para ARTEX.
Entrada: vendor/pgsql-full/pgsql  Salida: vendor/pgsql
Fuera: pgAdmin, StackBuilder, doc, include, simbolos, .lib/.a, locales salvo es/en.
"""
import shutil, pathlib, sys
root = pathlib.Path(__file__).resolve().parent.parent
src = root / "vendor/pgsql-full/pgsql"
dst = root / "vendor/pgsql"
if not src.exists():
    sys.exit(f"No existe {src}; extrae primero el zip oficial de EDB")
if dst.exists():
    shutil.rmtree(dst)
KEEP_EXE = {"postgres.exe", "initdb.exe", "pg_ctl.exe", "psql.exe", "createdb.exe",
            "pg_isready.exe", "pg_dump.exe", "pg_restore.exe"}
KEEP_DLL = {"icudt67.dll", "icuin67.dll", "icuuc67.dll", "libcrypto-3-x64.dll",
            "libiconv-2.dll", "libintl-9.dll", "liblz4.dll", "libpq.dll",
            "libssl-3-x64.dll", "libxml2.dll", "libxslt.dll", "libzstd.dll", "zlib1.dll"}
(dst / "bin").mkdir(parents=True)
for f in (src / "bin").iterdir():
    if f.name in KEEP_EXE or f.name in KEEP_DLL:
        shutil.copy2(f, dst / "bin" / f.name)
# Runtime VC++ oficial de Microsoft (extraido de vc_redist.x64.exe de aka.ms)
crt = root / "vendor/downloads/vc-crt"
for name in ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll"]:
    shutil.copy2(crt / (name + "_amd64"), dst / "bin" / name)
(dst / "lib").mkdir()
for f in (src / "lib").glob("*.dll"):
    shutil.copy2(f, dst / "lib" / f.name)
shutil.copytree(src / "share", dst / "share",
                ignore=shutil.ignore_patterns("locale", "doc"))
loc = src / "share/locale"
if loc.exists():
    for lang in ["es", "en_GB"]:
        if (loc / lang).exists():
            shutil.copytree(loc / lang, dst / "share/locale" / lang)
for lic in ["server_license.txt", "commandlinetools_3rd_party_licenses.txt"]:
    if (src / lic).exists():
        shutil.copy2(src / lic, dst / lic)
total = sum(f.stat().st_size for f in dst.rglob("*") if f.is_file())
print(f"pgsql recortado: {total/1048576:.1f} MB en {dst}")
