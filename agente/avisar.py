#!/usr/bin/env python3
"""Envía avisos al móvil con ntfy (https://ntfy.sh): ofertas nuevas del día y plazos de la agenda.

Opcional: solo actúa si existe la variable NTFY_TOPIC (secreto del repositorio).
Para recibirlo, instala la app ntfy en el móvil y suscríbete al mismo tema.
"""
import json
import os
import sys
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
APP_URL = os.environ.get("APP_URL", "https://juanpags.github.io/Work_Analyse/")


def enviar(tema: str, titulo: str, cuerpo: str, etiqueta: str) -> None:
    req = urllib.request.Request(f"https://ntfy.sh/{tema}", data=cuerpo.encode("utf-8"), method="POST",
                                 headers={"Title": titulo.encode("utf-8"), "Click": APP_URL, "Tags": etiqueta})
    try:
        urllib.request.urlopen(req, timeout=20)
        print(f"Avisos: enviado «{titulo}».")
    except Exception as e:  # un aviso fallido no debe romper la ejecución diaria
        print(f"Avisos: no se pudo enviar ({type(e).__name__}).", file=sys.stderr)


def recordatorios_agenda(hoy: date) -> list[str]:
    """Plazos de la agenda que conviene recordar hoy: cierres a 7, 3 y 1 días, y fechas previstas a 14 días."""
    ruta = RAIZ / "docs" / "data" / "agenda.json"
    if not ruta.exists():
        return []
    lineas = []
    for it in json.loads(ruta.read_text(encoding="utf-8")).get("items", []):
        if it.get("cierra"):
            n = (date.fromisoformat(it["cierra"]) - hoy).days
            if n in (7, 3, 1):
                lineas.append(f"• Cierra en {n} día{'s' if n != 1 else ''}: {it['titulo']}")
        elif it.get("fecha") and (date.fromisoformat(it["fecha"]) - hoy).days == 14:
            lineas.append(f"• Se acerca: {it['titulo']} ({it.get('fecha_txt', 'fecha prevista')})")
    return lineas


def main() -> int:
    tema = os.environ.get("NTFY_TOPIC", "").strip()
    if not tema:
        print("Avisos: sin NTFY_TOPIC, no se envía nada.")
        return 0
    agenda = recordatorios_agenda(datetime.now(timezone.utc).date())
    if agenda:
        enviar(tema, "Plazos de tu agenda", "\n".join(agenda), "calendar")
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
    enviar(tema, titulo, cuerpo, "briefcase")
    return 0


if __name__ == "__main__":
    sys.exit(main())
