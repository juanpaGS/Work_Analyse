# Work_Analyse

Asistente personal de búsqueda de prácticas y empleo junior.

## Qué hay

| Ruta | Qué hace |
|---|---|
| `perfil.ejemplo.json` | Plantilla del perfil de búsqueda: habilidades, áreas, niveles y ubicaciones con sus pesos. Tu versión real no está en el repositorio (ver «Tu perfil es privado»). |
| `agente/buscar.py` | Descarga ofertas de fuentes públicas (Adzuna con clave opcional; sin clave: Remotive, Jobicy, Arbeitnow, Himalayas y tablones Greenhouse y Lever de empresas), las puntúa contra el perfil y escribe `docs/data/ofertas.json`. Solo librería estándar de Python. |
| `docs/` | App web instalable (PWA) que muestra las ofertas, con filtros y seguimiento (guardada / solicitada / descartada, guardado en el propio dispositivo). |
| `.github/workflows/buscar.yml` | Ejecuta el buscador cada día y guarda los resultados. Solo se activa en la rama `main` y si existe el secreto `PERFIL_JSON`. |
| `privado/` | Ignorado por git: CV, claves y notas personales. Solo existe en tu ordenador. |

## La app

Instalable en el móvil (Safari → Compartir → «Añadir a pantalla de inicio»). Cinco secciones:

| Sección | Qué hace |
|---|---|
| **Hoy** | Plan del día: la mejor oferta para preparar, ofertas nuevas, seguimientos pendientes, siguiente proyecto y progreso semanal de solicitudes. |
| **Ofertas** | Ofertas puntuadas con filtros (dónde, tipo, área, encaje, avisos, remuneración), las que casi encajan con su motivo, y qué tecnologías dominas o te faltan en cada una. |
| **Kit de candidatura** | Por oferta: tus datos listos para copiar campo a campo, carta de presentación generada con tus proyectos más relevantes (español o inglés, editable), respuestas a preguntas típicas e instrucciones para Claude o ChatGPT ya rellenas. |
| **Candidaturas** | Seguimiento por fases (guardada, solicitada, entrevista, oferta, rechazada), notas, historial, mensaje de seguimiento a los 7 días y candidaturas añadidas a mano desde otras webs. |
| **Crecer** | Lo más pedido que aún no tienes; guía para publicar en GitHub los proyectos que ya hiciste; proyectos nuevos ordenados según tus ofertas; cursos gratuitos y búsquedas preparadas en otros portales. |
| **Yo** | Datos de contacto (solo en el dispositivo), tecnologías que dominas (o detectadas pegando el CV), asistente con IA, mejoras para LinkedIn, README de perfil de GitHub y copia de seguridad. |

Privacidad: el teléfono, el correo, las candidaturas y las notas se guardan solo en el dispositivo (`localStorage`) y nunca se suben al repositorio. Exporta una copia desde «Yo» de vez en cuando.

Datos públicos en `docs/data/`: `perfil.json` (solo un perfil de ejemplo), `proyectos.json` (ideas de proyectos nuevos) y `recursos.json`.

## Tu perfil es privado

El repositorio y la web son públicos, así que tu perfil no va en ellos. Hay dos archivos, que viven en tu carpeta `privado/` (ignorada por git):

| Archivo | Para qué | Dónde se usa |
|---|---|---|
| `privado/mi_perfil.json` | Tus datos para cartas, respuestas, proyectos a publicar y tecnologías | Se carga **una vez** en el móvil: pestaña Yo → Mi perfil. Se guarda solo en el dispositivo. |
| `privado/perfil_busqueda.json` | Qué ofertas buscar y cómo puntuarlas | Copia todo su contenido en el secreto `PERFIL_JSON` (Settings → Secrets and variables → Actions). |

Sin el secreto `PERFIL_JSON`, el workflow diario **no busca** (lo avisa en el registro) para no mezclar resultados con la plantilla. En local, el buscador usa `privado/perfil_busqueda.json` si existe, y si no la plantilla.

La copia de seguridad de «Yo» incluye tu perfil cargado. Ojo: lo que ya se subió antes sigue en el historial de git; solo desaparece de la versión actual.

## Avisos en el móvil (opcional)

1. Instala la app **ntfy** en el móvil y suscríbete a un tema con un nombre difícil de adivinar (por ejemplo `work-analyse-` seguido de letras al azar).
2. En GitHub: Settings → Secrets and variables → Actions → New repository secret, nombre `NTFY_TOPIC`, valor ese tema.

Cada mañana, si hay ofertas nuevas, llega un aviso con las mejores. Sin el secreto, no se envía nada.

## Prueba rápida en tu PC

Necesitas Python 3.10 o superior (en Windows: python.org, marcando "Add to PATH"; en WSL/Linux ya suele venir) y Git.

```bash
git clone https://github.com/juanpaGS/Work_Analyse.git
cd Work_Analyse
python3 agente/buscar.py --fuentes          # qué fuentes hay y cuáles están activas
python3 agente/buscar.py --sin adzuna       # búsqueda solo con fuentes sin clave
python3 agente/buscar.py                    # búsqueda con todas las fuentes activas
python3 -m http.server -d docs 8000         # abre http://localhost:8000 en el navegador
```

En Windows sin WSL usa `python` o `py` en lugar de `python3`. La búsqueda tarda 1-2 minutos y escribe `docs/data/ofertas.json`.

Opciones: `--sin FUENTE` (repetible), `--solo FUENTE`, `--salida ARCHIVO` (no toca los datos de la app).

### Activar Adzuna (opcional)

1. Copia `.env.ejemplo` como `.env` y rellena `ADZUNA_APP_ID` y `ADZUNA_APP_KEY`. El archivo `.env` está en `.gitignore` y nunca se sube.
2. Comprueba con `python3 agente/buscar.py --fuentes`: `adzuna` debe salir como `activa`.

## Fuentes e independencia

Ninguna fuente es imprescindible: cada una es opcional y, si falla o no hay clave, el buscador sigue con las demás.

- **Sin clave** (siempre activas): Remotive, Jobicy, Arbeitnow, Himalayas y tablones de empresas en Greenhouse y Lever. Para añadir empresas, edita `tablones_greenhouse` / `tablones_lever` en tu perfil de búsqueda.
- **Con clave** (opcional, recomendada): Adzuna, con los secretos `ADZUNA_APP_ID` y `ADZUNA_APP_KEY` del repositorio. Sin ellos se omite. Se puede apagar a mano con `"fuentes_desactivadas": ["adzuna"]`.

## Ubicación

Solo León o remoto. Las ofertas presenciales en otras ciudades se descartan; para verlas, pon `"acepta_otras_ciudades": true` en tu perfil de búsqueda.

## Límites actuales

- No se consultan LinkedIn, InfoJobs, Indeed ni Tecnoempleo: sus condiciones o su `robots.txt` no permiten el acceso automático.
- La puntuación y la revisión de requisitos (años de experiencia, titulación, idiomas, certificaciones) son por palabras clave, no por IA: pueden fallar, así que la app muestra los avisos para que los compruebes.
- Solo pasan ofertas de prácticas o junior, o las que dicen expresamente que admiten estudiantes.
- Aún no hay notificaciones push.
