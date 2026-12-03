#!/usr/bin/env python3
"""Buscador de ofertas: descarga de fuentes públicas, puntúa contra tu perfil de búsqueda
y escribe docs/data/ofertas.json (lo que lee la app web).

Solo usa la librería estándar. Uso:  python3 agente/buscar.py
"""
from __future__ import annotations

import argparse
import hashlib
import os
import urllib.parse
import html
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def cargar_env():
    """Lee RAIZ/.env (CLAVE=valor) sin pisar variables ya definidas. .env está en .gitignore."""
    f = RAIZ / ".env"
    if f.exists():
        for linea in f.read_text(encoding="utf-8").splitlines():
            if "=" in linea and not linea.lstrip().startswith("#"):
                k, v = linea.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


cargar_env()
def cargar_perfil():
    """Perfil de búsqueda, por orden: secreto/variable PERFIL_JSON, privado/perfil_busqueda.json
    (tu copia local, no se sube a GitHub) y, si no hay nada, la plantilla de ejemplo."""
    crudo = os.environ.get("PERFIL_JSON", "").strip()
    if crudo:
        return json.loads(crudo), "PERFIL_JSON"
    for ruta in (RAIZ / "privado" / "perfil_busqueda.json", RAIZ / "perfil.ejemplo.json"):
        if ruta.exists():
            return json.loads(ruta.read_text(encoding="utf-8")), str(ruta.relative_to(RAIZ))
    sys.exit("No encuentro ningún perfil de búsqueda (ver README).")


PERFIL, ORIGEN_PERFIL = cargar_perfil()
FIN_TXT = f" (tú terminas en {PERFIL['fin_estudios']})" if PERFIL.get("fin_estudios") else ""
SALIDA = RAIZ / "docs" / "data" / "ofertas.json"
UA = "Work_Analyse/1.0 (buscador personal de empleo)"


# ---------------------------------------------------------------- utilidades
def descargar(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def limpiar(texto) -> str:
    texto = html.unescape(re.sub(r"<[^>]+>", " ", str(texto or "")))
    return re.sub(r"\s+", " ", texto).strip()


def fecha_iso(valor) -> str:
    """Normaliza epoch o ISO a AAAA-MM-DD ('' si no se puede)."""
    if not valor:
        return ""
    try:
        if str(valor).isdigit():
            return datetime.fromtimestamp(int(valor), timezone.utc).date().isoformat()
        return datetime.fromisoformat(str(valor).replace("Z", "+00:00")).date().isoformat()
    except (ValueError, OSError, OverflowError):
        return str(valor)[:10]


def contiene(termino: str, texto: str) -> bool:
    """Coincidencia por palabra completa ('intern' no casa con 'internal')."""
    return re.search(r"(?<![\w])" + re.escape(termino) + r"(?![\w])", texto) is not None


def oferta(fuente, titulo, empresa, ubicacion, url, fecha, descripcion, etiquetas=(), remoto=False):
    return {
        "fuente": fuente, "titulo": limpiar(titulo), "empresa": limpiar(empresa),
        "ubicacion": limpiar(ubicacion), "url": url, "fecha": fecha_iso(fecha),
        "descripcion": limpiar(descripcion), "etiquetas": [str(e) for e in etiquetas or []],
        "remoto": bool(remoto),
    }


# ------------------------------------------------------------------- fuentes
def fuente_remotive():
    for categoria in ("software-dev", "data", "devops"):
        datos = descargar(f"https://remotive.com/api/remote-jobs?category={categoria}")
        for j in datos.get("jobs", []):
            yield oferta("Remotive", j["title"], j["company_name"], j.get("candidate_required_location"),
                         j["url"], j.get("publication_date"), j.get("description"), j.get("tags"), True)
        time.sleep(1)


def fuente_jobicy():
    for geo in ("spain", "emea", "europe"):
        datos = descargar(f"https://jobicy.com/api/v2/remote-jobs?count=50&geo={geo}")
        for j in datos.get("jobs", []):
            yield oferta("Jobicy", j["jobTitle"], j["companyName"], j.get("jobGeo"), j["url"],
                         j.get("pubDate"), j.get("jobDescription") or j.get("jobExcerpt"),
                         [j.get("jobLevel", "")], True)
        time.sleep(1)


def fuente_arbeitnow():
    datos = descargar("https://www.arbeitnow.com/api/job-board-api")
    for j in datos.get("data", []):
        if not j.get("remote"):  # presenciales: casi todo Alemania
            continue
        yield oferta("Arbeitnow", j["title"], j["company_name"], f"{j.get('location', '')} (remote)",
                     j["url"], j.get("created_at"), j.get("description"), j.get("tags"), True)


def fuente_himalayas():
    datos = descargar("https://himalayas.app/jobs/api?limit=20")
    for j in datos.get("jobs", []):
        yield oferta("Himalayas", j["title"], j["companyName"],
                     ", ".join(j.get("locationRestrictions") or ["Worldwide"]),
                     j.get("applicationLink") or j.get("guid"), j.get("pubDate"),
                     j.get("description") or j.get("excerpt"), j.get("categories"), True)


def fuente_greenhouse():
    for tablon in PERFIL["tablones_greenhouse"]:
        try:
            datos = descargar(f"https://boards-api.greenhouse.io/v1/boards/{tablon}/jobs")
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            print(f"  ! greenhouse/{tablon}: {e}", file=sys.stderr)
            continue
        for j in datos.get("jobs", []):
            o = oferta("Greenhouse", j["title"], j.get("company_name") or tablon.capitalize(),
                       (j.get("location") or {}).get("name"), j["absolute_url"],
                       j.get("first_published") or j.get("updated_at"), "")
            # El listado no trae descripción: se pide solo para las que pasan título y ubicación
            if puntuar(o, previo=True):
                try:
                    detalle = descargar(f"https://boards-api.greenhouse.io/v1/boards/{tablon}/jobs/{j['id']}")
                    o["descripcion"] = limpiar(html.unescape(detalle.get("content") or ""))
                except (urllib.error.URLError, TimeoutError, ValueError):
                    pass
                time.sleep(0.2)
            yield o
        time.sleep(0.5)


def fuente_adzuna():
    """Ofertas de España (API gratuita de Adzuna). Necesita ADZUNA_APP_ID y ADZUNA_APP_KEY.
    Pide la categoría de informática con varias búsquedas y páginas (≈30 llamadas al día)."""
    app_id, app_key = os.environ.get("ADZUNA_APP_ID"), os.environ.get("ADZUNA_APP_KEY")
    if not (app_id and app_key):
        print("  adzuna: sin claves (ADZUNA_APP_ID / ADZUNA_APP_KEY), se omite")
        return
    TI = "it-jobs"
    consultas = [  # (palabras, categoría, ciudad, páginas)
        ("prácticas", TI, "", 4), ("becario", TI, "", 2), ("junior", TI, "", 4), ("trainee", TI, "", 1),
        ("prácticas remoto", TI, "", 2), ("junior remoto", TI, "", 2), ("junior python", "", "", 2),
        ("prácticas inteligencia artificial", "", "", 1), ("", TI, "León", 2), ("prácticas", "", "León", 2),
        ("junior", "", "León", 1),
    ]
    for que, cat, donde, paginas in consultas:
        for pagina in range(1, paginas + 1):
            params = {"app_id": app_id, "app_key": app_key, "results_per_page": 50, "sort_by": "date",
                      "max_days_old": 21, "content-type": "application/json"}
            if que: params["what"] = que
            if cat: params["category"] = cat
            if donde: params.update(where=donde, distance=60)
            try:
                datos = descargar(f"https://api.adzuna.com/v1/api/jobs/es/search/{pagina}?" + urllib.parse.urlencode(params))
            except (urllib.error.URLError, TimeoutError, ValueError) as e:
                print(f"  ! adzuna '{que or cat}' p{pagina}: {e}", file=sys.stderr)
                break
            resultados = datos.get("results", [])
            for j in resultados:
                lugar = (j.get("location") or {}).get("display_name") or ""
                # El enlace de Adzuna lleva tu app_id en utm_source: se quita para no publicarlo
                partes = urllib.parse.urlsplit(j["redirect_url"])
                consulta = [(k, v) for k, v in urllib.parse.parse_qsl(partes.query) if k != "utm_source"]
                enlace = urllib.parse.urlunsplit(partes._replace(query=urllib.parse.urlencode(consulta)))
                yield oferta("Adzuna", j["title"], (j.get("company") or {}).get("display_name") or "",
                             f"{lugar}, España", enlace, j.get("created"), j.get("description"), [], False)
            time.sleep(2.5)  # el plan gratuito admite ~25 llamadas por minuto
            if len(resultados) < 50:
                break


def fuente_lever():
    for emp in PERFIL.get("tablones_lever", []):
        try:
            datos = descargar(f"https://api.lever.co/v0/postings/{emp}?mode=json")
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            print(f"  ! lever/{emp}: {e}", file=sys.stderr)
            continue
        for j in datos:
            remoto = j.get("workplaceType") == "remote"
            lugar = (j.get("categories") or {}).get("location") or ""
            yield oferta("Lever", j["text"], emp.capitalize(), lugar + (" (remote)" if remoto else ""),
                         j["hostedUrl"], str(int(j.get("createdAt", 0)) // 1000) if j.get("createdAt") else "",
                         j.get("descriptionPlain") or j.get("description"), [], remoto)
        time.sleep(0.5)


FUENTES = [fuente_adzuna, fuente_lever, fuente_remotive, fuente_jobicy, fuente_arbeitnow, fuente_himalayas, fuente_greenhouse]


# ----------------------------------------------------------------- requisitos
IDIOMAS = (r"german|deutsch|french|fran[cç]ais|franc[eé]s|alem[aá]n|dutch|italian|italiano|portuguese|"
           r"swedish|danish|norwegian|finnish|nordic|polish|japanese|hebrew|arabic|mandarin|korean|turkish")
RE_IDIOMA = re.compile(
    rf"(?:fluen\w*|native|proficien\w*|business[- ]level|c1|c2|nativo|fluido)[^.;]{{0,40}}\b({IDIOMAS})\b"
    rf"|\b({IDIOMAS})\b[^.;]{{0,25}}(?:speaker|speaking|fluen\w*|native|proficien\w*|required|is a must|c1|c2|nativo|fluido|imprescindible)")
RE_ANIOS = re.compile(
    r"(\d{1,2})\s*\+?\s*(?:(?:-|–|to|a)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?|años?)[^.;]{0,60}?(?:experience|experiencia)"
    r"|(?:experience|experiencia)[^.;]{0,30}?(\d{1,2})\s*\+?\s*(?:years?|yrs?|años?)")
RE_ESTUDIANTE = re.compile(
    r"currently (?:enrolled|pursuing|studying)|pursuing an? (?:bachelor|degree|master)|enrolled in an? |"
    r"estudiantes?\b|convenio|final[- ]year students?|penultimate|último curso|ultimo curso|"
    r"no (?:prior |previous )?(?:work )?experience (?:is )?(?:needed|required|necessary)|"
    r"sin experiencia|no se requiere experiencia")
RE_TITULO = re.compile(
    r"bachelor|\bb\.?sc?\b|university degree|degree in|college degree|grado en|graduad[oa] en|titulaci[oó]n|"
    r"titulad[oa]|licenciatura|ingenier[oa] (?:t[eé]cnic|superior|inform)")
RE_POSGRADO = re.compile(r"\bph\.?d\b|doctorate|doctorado|master'?s degree|\bm\.?sc\b|máster|master en")
RE_CERT = re.compile(r"certifi(?:ed|cation|cations|cado|cados|caci[oó]n|caciones)|\bcissp\b|\bccna\b|\bitil\b")
RE_YA_TITULADO = re.compile(r"recent graduates?|graduated|have completed (?:a|your)|reci[eé]n (?:titulad|graduad|licenciad)")
RE_REMOTO = re.compile(r"remot|teletrabaj|work from home|trabajo desde casa|home[- ]?office|fully remote")
RE_REMOTO_FUERTE = re.compile(r"100 ?% ?(?:remot|teletrabaj)|totalmente remot|fully remote|full[- ]remote|remote[- ]first|puesto remoto|trabajo remoto|modalidad remota|remote (?:position|role|job)|teletrabajo (?:total|completo)|work from home|trabajo desde casa")
RE_HIBRIDO = re.compile(r"h[ií]brid|hybrid|presencial|on-?site|in[- ]office")
RE_TODO_REMOTO = re.compile(r"100 ?% ?(?:remot|teletrabaj)|fully remote|totalmente remot|full[- ]remote")
RE_PAGADA = re.compile(r"remunerad[ao]s?|bolsa de ayuda|ayuda al estudio|paid intern|stipend|retribu[ií]d[ao]|retribuci[oó]n")
RE_NO_PAGADA = re.compile(r"no remunerad|unpaid|sin remuneraci|non[- ]paid|no retribu")
RE_ALEMAN = re.compile(r"\b(?:und|der|die|das|mit|wir|für|sie|bei|oder)\b")


def requisitos(titulo: str, cuerpo: str, es_practicas: bool, es_adzuna: bool = False):
    """Compara lo que pide la oferta con tu situación (estudiante de 4.º, sin experiencia
    laboral ni certificaciones, español e inglés). Devuelve (bloqueo, avisos, a_favor)."""
    avisos, a_favor = [], []
    texto = titulo + " . " + cuerpo
    if "(m/w/d)" in titulo or len(RE_ALEMAN.findall(cuerpo)) > 12:
        return "oferta en alemán", avisos, a_favor
    m = RE_IDIOMA.search(texto)
    if m:
        return f"exige otro idioma ({m.group(1) or m.group(2)})", avisos, a_favor
    anios = [int(a or b) for a, b in RE_ANIOS.findall(cuerpo)]
    anios = [a for a in anios if a <= 15]
    if anios and min(anios) >= 2:
        return f"pide {min(anios)}+ años de experiencia", avisos, a_favor
    if anios:
        avisos.append("pide 1 año de experiencia")
    if es_adzuna:
        avisos.append("descripción parcial: lee los requisitos completos en la oferta")
    if not cuerpo.strip():
        avisos.append("sin descripción: revisa los requisitos en la oferta")
        return None, avisos, a_favor
    estudiante = RE_ESTUDIANTE.search(cuerpo) is not None
    if estudiante:
        a_favor.append("admite estudiantes o perfiles sin experiencia")
    if RE_NO_PAGADA.search(texto):
        avisos.append("prácticas posiblemente NO remuneradas")
    elif RE_PAGADA.search(texto):
        a_favor.append("indica remuneración")
    if RE_POSGRADO.search(texto):
        avisos.append("menciona máster o doctorado")
    if RE_YA_TITULADO.search(cuerpo) and not es_practicas:
        avisos.append("dirigida a recién titulados" + FIN_TXT)
    elif RE_TITULO.search(cuerpo) and not estudiante and not es_practicas:
        avisos.append("pide titulación terminada" + FIN_TXT)
    if RE_CERT.search(cuerpo):
        avisos.append("menciona certificaciones")
    return None, avisos, a_favor


# ------------------------------------------------------------- tecnologías
TECNOLOGIAS = [
    "python", "java", "javascript", "typescript", "node.js", "c++", "c#", ".net", "php", "ruby", "rust",
    "kotlin", "scala", "matlab", "bash", "powershell", "sql", "mysql", "postgresql", "oracle",
    "mongodb", "redis", "elasticsearch", "react", "angular", "vue", "html", "css", "express.js", "spring boot",
    "django", "flask", "fastapi", "flutter", "android", "ios", "rest api", "graphql", "jwt", "docker",
    "kubernetes", "aws", "azure", "gcp", "terraform", "ansible", "jenkins", "ci/cd", "git", "github actions",
    "linux", "wireshark", "devops", "kafka", "spark", "hadoop", "airflow", "etl", "power bi", "tableau",
    "pandas", "numpy", "scikit-learn", "tensorflow", "pytorch", "keras", "machine learning",
    "deep learning", "nlp", "computer vision", "llm", "rag", "langchain", "openai", "mlops", "openmp",
    "opencl", "cuda", "selenium", "junit", "cypress", "jira", "scrum", "agile", "sap", "salesforce",
]
ALIAS = {"nodejs": "node.js", "postgres": "postgresql", "k8s": "kubernetes", "expressjs": "express.js", "restful": "rest api", "rest apis": "rest api", "spring framework": "spring boot", "amazon web services": "aws", "google cloud": "gcp",
         "sklearn": "scikit-learn", "large language model": "llm", "large language models": "llm",
         "llms": "llm", "genai": "llm", "generative ai": "llm", "natural language processing": "nlp",
         "visión artificial": "computer vision", "vision artificial": "computer vision",
         "aprendizaje automático": "machine learning", "aprendizaje automatico": "machine learning",
         "react.js": "react", "reactjs": "react", "vue.js": "vue", "angularjs": "angular",
         "dotnet": ".net", "csharp": "c#", "ci-cd": "ci/cd", "cicd": "ci/cd"}


def tecnologias_de(texto: str) -> list[str]:
    texto = texto.lower()
    vistas = {t for t in TECNOLOGIAS if contiene(t, texto)}
    vistas |= {canon for alias, canon in ALIAS.items() if contiene(alias, texto)}
    return sorted(vistas)


# --------------------------------------------------------- comprobar enlaces
PORTALES_DE_PAGO = ("jobleads.",)


def clasificar_destino(url_final: str, estado: int) -> str:
    """'pago' si cae en un portal que cobra por solicitar, 'roto' si ya no existe, 'ok' en otro caso."""
    host = urllib.parse.urlsplit(url_final).netloc.lower()
    if any(h in host for h in PORTALES_DE_PAGO):
        return "pago"
    if estado in (404, 410):
        return "roto"
    return "ok"


def comprobar_enlace(url: str):
    """Sigue las redirecciones de un enlace de Adzuna. Devuelve (clase, host_final).
    Si no se puede comprobar (bloqueos, errores de red) devuelve ('desconocido', '') y la oferta se conserva."""
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; Work_Analyse/1.0)"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return clasificar_destino(r.geturl(), r.status), urllib.parse.urlsplit(r.geturl()).netloc.lower()
    except urllib.error.HTTPError as e:
        return clasificar_destino(e.geturl() or url, e.code), urllib.parse.urlsplit(e.geturl() or url).netloc.lower()
    except Exception:
        return "desconocido", ""


# ---------------------------------------------------------------- puntuación
def puntuar(o: dict, previo: bool = False) -> dict | None:
    """Devuelve la oferta con puntuación y motivos, o None si se descarta."""
    titulo = o["titulo"].lower()
    cuerpo = (o["descripcion"] + " " + " ".join(o["etiquetas"])).lower()
    lugar = o["ubicacion"].lower()
    puntos, motivos, sin_region, descarte, zona = 0, [], False, None, "remoto"

    # Nivel: lo decide el título
    niv = PERFIL["nivel"]
    if any(contiene(t, titulo) for t in niv["excluir"]):
        return None
    if any(contiene(t, titulo) for t in niv["practicas"]):
        nivel, puntos = "Prácticas", puntos + 40
        motivos.append("prácticas")
    elif any(contiene(t, titulo) for t in niv["junior"]):
        nivel, puntos = "Junior", puntos + 28
        motivos.append("junior")
    elif any(contiene(t, cuerpo[:1500]) for t in niv["practicas"] + niv["junior"]):
        nivel, puntos = "Posible junior", puntos + 10
    else:
        nivel = "Sin nivel"

    # Ubicación
    ub = PERFIL["ubicacion"]
    en_espana = any(contiene(t, lugar) for t in ub["espana"] + ub["local"])
    if any(contiene(t, lugar) for t in ub["local"]):
        puntos += 40
        zona = "leon"
        motivos.append("León")
    elif en_espana:
        contexto = lugar + " " + titulo + " " + cuerpo[:1500]
        # Remoto solo si lo dice el título o el lugar, o una frase clara: un "(remote)" suelto en
        # una descripción recortada (Adzuna mezcla a veces textos de otros anuncios) no basta.
        dice_remoto = RE_REMOTO.search(lugar + " " + titulo) or RE_REMOTO_FUERTE.search(cuerpo[:1500]) or o["remoto"]
        es_remoto = dice_remoto and (
            not RE_HIBRIDO.search(lugar + " " + titulo + " " + cuerpo[:600]) or RE_TODO_REMOTO.search(contexto))
        if not es_remoto:
            zona = "otra"
        if es_remoto:
            puntos += 30
            motivos.append("remoto desde España")
        elif PERFIL.get("acepta_otras_ciudades", False):
            puntos += 8
            motivos.append("presencial fuera de León")
        else:
            DESCARTES["presencial fuera de León"] = DESCARTES.get("presencial fuera de León", 0) + 1
            descarte = "presencial fuera de León"
            puntos += 8
            motivos.append("presencial fuera de León")
    elif any(contiene(t, lugar) for t in ub["remoto_ok"]) or (o["remoto"] and not lugar):
        puntos += 10
        motivos.append("remoto Europa/global")
    elif lugar.strip() in ("remote", "remoto"):
        puntos += 4
        motivos.append("remoto (región sin indicar)")
        sin_region = True
    else:
        return None  # restringida a otro país

    # Área: la decide el título (el cuerpo menciona "AI" en casi cualquier oferta)
    if any(contiene(t, titulo) for t in PERFIL["excluir_titulo"]):
        return None
    area = next((nombre for nombre, terminos in PERFIL["areas"].items()
                 if any(contiene(t, titulo) for t in terminos)), None)
    if not area and nivel == "Prácticas" and any(contiene(t, titulo + " " + cuerpo[:600]) for t in PERFIL["areas_practicas_amplias"]):
        area = "TI general"  # unas prácticas valen aunque no sean de tu área principal
    if not area:
        return None  # no es un puesto técnico de tus áreas
    puntos += PERFIL["peso_area"].get(area, 5)
    if previo:  # solo se comprobaba título y ubicación
        if descarte and nivel not in ("Prácticas", "Junior"):
            return None  # no merece la pena pedir su descripción
        return o

    # Requisitos que no cumples: descartan o restan
    bloqueo, avisos, a_favor = requisitos(titulo, o["descripcion"].lower(), nivel == "Prácticas", o["fuente"] == "Adzuna")
    if bloqueo:
        clave = re.sub(r" \(.*| \d+\+", "", bloqueo)
        DESCARTES[clave] = DESCARTES.get(clave, 0) + 1
        descarte = descarte or bloqueo
        avisos, a_favor = [], []
    # Sin "prácticas" o "junior" en el título, solo vale si dice expresamente que admite estudiantes
    if nivel not in ("Prácticas", "Junior") and "admite estudiantes o perfiles sin experiencia" not in a_favor:
        DESCARTES["no es junior ni prácticas"] = DESCARTES.get("no es junior ni prácticas", 0) + 1
        descarte = descarte or "no es junior ni prácticas"
    if sin_region:
        avisos.append("remoto sin región: comprueba que admite candidatos desde España")
    if nivel != "Prácticas" and any(a.startswith(("pide titulación terminada", "dirigida a recién titulados")) for a in avisos):
        DESCARTES["pide titulación terminada"] = DESCARTES.get("pide titulación terminada", 0) + 1
        descarte = descarte or "pide titulación terminada"
    puntos += 10 * len(a_favor) - 7 * len(avisos)

    # Habilidades
    extra, vistas = 0, []
    for hab, peso in PERFIL["habilidades"].items():
        if contiene(hab, titulo):
            extra += 4 * peso
            vistas.append(hab)
        elif contiene(hab, cuerpo):
            extra += 2 * peso
            vistas.append(hab)
    puntos += min(extra, 30)
    if vistas:
        motivos.append("encaja: " + ", ".join(vistas[:5]))

    if puntos < PERFIL["puntuacion_minima"]:
        return None
    ident = hashlib.sha1(o["url"].encode()).hexdigest()[:12]
    return {
        "descartada": descarte, "zona": zona,
        "tecnologias": tecnologias_de(o["titulo"] + " " + cuerpo),
        "id": ident, "titulo": o["titulo"], "empresa": o["empresa"], "ubicacion": o["ubicacion"],
        "url": o["url"], "fuente": o["fuente"], "fecha": o["fecha"], "area": area, "nivel": nivel,
        "espana": en_espana, "puntos": min(puntos, 100), "motivos": motivos,
        "avisos": avisos, "a_favor": a_favor,
        "resumen": o["descripcion"][:280],
    }


DESCARTES: dict[str, int] = {}  # por qué se descartaron ofertas por requisitos


# ---------------------------------------------------------------------- main
REQUIERE_CLAVE = {"adzuna": ("ADZUNA_APP_ID", "ADZUNA_APP_KEY")}


def estado_fuentes() -> list[tuple[str, str]]:
    filas = []
    for f in FUENTES:
        n = f.__name__.removeprefix("fuente_")
        falta = [v for v in REQUIERE_CLAVE.get(n, ()) if not os.environ.get(v)]
        if n in PERFIL.get("fuentes_desactivadas", []):
            filas.append((n, "apagada en el perfil"))
        elif falta:
            filas.append((n, "sin claves (opcional): " + ", ".join(falta)))
        else:
            filas.append((n, "activa"))
    return filas


def main() -> int:
    ap = argparse.ArgumentParser(description="Busca ofertas y las puntúa contra tu perfil de búsqueda")
    ap.add_argument("--fuentes", action="store_true", help="muestra las fuentes y su estado, y sale")
    ap.add_argument("--sin", action="append", default=[], metavar="FUENTE", help="no usar esta fuente (repetible), p. ej. --sin adzuna")
    ap.add_argument("--solo", action="append", default=[], metavar="FUENTE", help="usar únicamente estas fuentes")
    ap.add_argument("--salida", default=str(SALIDA), help="archivo de resultados (por defecto docs/data/ofertas.json)")
    args = ap.parse_args()
    print(f"Perfil de búsqueda: {ORIGEN_PERFIL}", file=sys.stderr)
    if args.fuentes:
        for n, e in estado_fuentes():
            print(f"{n:11} {e}")
        return 0
    salida = Path(args.salida)
    hoy = datetime.now(timezone.utc).date().isoformat()
    anteriores = {}
    if salida.exists():
        anteriores = {o["id"]: o for o in json.loads(salida.read_text(encoding="utf-8")).get("ofertas", [])}

    resultado, leidas, estado = {}, 0, {}
    for fuente in FUENTES:
        nombre = fuente.__name__.removeprefix("fuente_")
        if nombre in PERFIL.get("fuentes_desactivadas", []) or nombre in args.sin or (args.solo and nombre not in args.solo):
            continue
        n = 0
        try:
            for bruta in fuente():
                n += 1
                p = puntuar(bruta)
                if p and (p["id"] not in resultado or p["puntos"] > resultado[p["id"]]["puntos"]):
                    resultado[p["id"]] = p
            estado[nombre] = n
        except Exception as e:  # una fuente rota nunca debe tumbar la búsqueda
            estado[nombre] = f"error: {type(e).__name__}"
            print(f"  ! {nombre}: {e}", file=sys.stderr)
        leidas += n
        print(f"  {nombre}: {n} leídas")

    if leidas == 0:
        print("Ninguna fuente respondió; no se sobrescribe el archivo.", file=sys.stderr)
        return 1

    for o in resultado.values():
        o["vista_desde"] = anteriores.get(o["id"], {}).get("vista_desde", hoy)
    # Variantes del mismo puesto (p. ej. una por región) cuentan como una sola
    unicas = {}
    for o in sorted(resultado.values(), key=lambda o: -o["puntos"]):
        clave = (o["empresa"].lower(), re.sub(r"\([^)]*\)|\s+", " ", o["titulo"].lower()).strip())
        unicas.setdefault(clave, o)
    normales = [o for o in unicas.values() if not o["descartada"]]
    casi = [o for o in unicas.values() if o["descartada"]]
    normales.sort(key=lambda o: o["fecha"] or "", reverse=True)
    normales.sort(key=lambda o: -o["puntos"])
    casi.sort(key=lambda o: -o["puntos"])
    normales = normales[: PERFIL["max_ofertas"]]
    verificadas = []
    for o in normales:
        if o["fuente"] == "Adzuna":
            clase, host = comprobar_enlace(o["url"])
            if clase in ("pago", "roto"):
                clave = "enlace a portal de pago (JobLeads)" if clase == "pago" else "enlace roto"
                DESCARTES[clave] = DESCARTES.get(clave, 0) + 1
                continue
            if host and "adzuna" not in host:
                o["destino"] = host
            time.sleep(0.5)
        verificadas.append(o)
    normales = verificadas
    casi = casi[: PERFIL.get("max_casi_validas", 150)]
    for o in casi:
        o.pop("resumen", None)  # ahorra tamaño; son ofertas que solo se muestran si el usuario lo pide
    ofertas = normales + casi
    nuevas = sum(1 for o in normales if o["id"] not in anteriores)

    salida.parent.mkdir(parents=True, exist_ok=True)
    salida.write_text(json.dumps({
        "generado": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "leidas": leidas, "nuevas": nuevas, "fuentes": estado, "descartes": DESCARTES,
        "tecnologias_conocidas": TECNOLOGIAS, "alias": ALIAS, "mis_tecnologias": [],
        "ofertas": ofertas,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print("  descartadas por requisitos:", DESCARTES)
    print(f"{leidas} ofertas leídas -> {len(normales)} seleccionadas ({nuevas} nuevas) + {len(casi)} casi válidas")
    return 0


if __name__ == "__main__":
    sys.exit(main())
