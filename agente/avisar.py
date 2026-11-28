#!/usr/bin/env python3
"""Envía un aviso al móvil con las ofertas nuevas del día, usando ntfy (https://ntfy.sh).

Opcional: solo actúa si existe la variable NTFY_TOPIC (secreto del repositorio).
Para recibirlo, instala la app ntfy en el móvil y suscríbete al mismo tema.
"""
import json
import os
import sys
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
APP_URL = os.environ.get("APP_URL", "https://juanpags.github.io/Work_Analyse/")


def main() -> int:
    tema = os.environ.get("NTFY_TOPIC", "").strip()
    if not tema:
        print("Avisos: sin NTFY_TOPIC, no se envía nada.")
        return 0
    datos = json.loads((RAIZ / "docs" / "data" / "ofertas.json").read_text(encoding="utf-8"))
    hoy = datos["generado"][:10]
    nuevas = [o for o in datos["ofertas"] if not o.get("descartada") and o.get("vista_desde") == hoy]
    if not nuevas:
        print("Avisos: no hay ofertas nuevas hoy.")
        return 0
    nuevas.sort(key=lambda o: -o["puntos"])
    cuerpo = "\n".join(f"• {o['titulo']} · {o['empresa']} ({o['puntos']})" for o in nuevas[:4])
    if len(nuevas) > 4:
        cuerpo += f"\n… y {len(nuevas) - 4} más"
    titulo = f"{len(nuevas)} oferta{'s' if len(nuevas) != 1 else ''} nueva{'s' if len(nuevas) != 1 else ''} para ti"
    req = urllib.request.Request(f"https://ntfy.sh/{tema}", data=cuerpo.encode("utf-8"), method="POST",
                                 headers={"Title": titulo.encode("utf-8"), "Click": APP_URL, "Tags": "briefcase"})
    try:
        urllib.request.urlopen(req, timeout=20)
        print(f"Avisos: enviado ({len(nuevas)} nuevas).")
    except Exception as e:  # un aviso fallido no debe romper la ejecución diaria
        print(f"Avisos: no se pudo enviar ({type(e).__name__}).", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
