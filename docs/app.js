"use strict";
/* Work Analyse · app personal de búsqueda de prácticas y empleo.
   Todo lo personal (datos de contacto, candidaturas, notas, ajustes) se guarda solo en este dispositivo. */

// ------------------------------------------------------------------ utilidades
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const leer = (k, def) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? def; } catch (e) { return def; } };
const grabar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const hoyISO = () => new Date().toISOString().slice(0, 10);
const diasDesde = iso => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
const fechaCorta = iso => new Date(iso).toLocaleDateString("es-ES", {day: "numeric", month: "short"});
const plural = (n, s, p) => `${n} ${n === 1 ? s : (p || s + "s")}`;

let toastT;
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("ver");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("ver"), 1800);
}
async function copiar(texto, msg = "Copiado") {
  try { await navigator.clipboard.writeText(texto); }
  catch (e) {
    const ta = document.createElement("textarea"); ta.value = texto; ta.setAttribute("readonly", "");
    ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e2) {} ta.remove();
  }
  toast(msg);
}

// ------------------------------------------------------------------ datos
let D = {ofertas: [], tecnologias_conocidas: [], alias: {}, mis_tecnologias: []};
let P = {proyectos: [], linkedin_mejoras: {consejos: []}};   // perfil público
let PR = {publicar: [], nuevos: []};                          // proyectos
let R = {recursos: [], buscar_en: []};                        // recursos
let AG = {items: []};                                         // agenda de convocatorias, cursos y eventos
let OF = new Map();                                           // id -> oferta

const DEF = {zona: {leon: true, remoto: true}, nivel: {"Prácticas": true, "Junior": true, "Otros": true}, area: [], min: 0,
             sinAvisos: false, pagada: false, casi: {titulacion: false, presencial: false, experiencia: false, nojunior: false, idioma: false},
             orden: "encaje", tec: null, objetivo: 5};
let A = (() => {
  const g = leer("ajustes", {}), a = {};
  for (const k in DEF) a[k] = (DEF[k] && typeof DEF[k] === "object" && !Array.isArray(DEF[k])) ? Object.assign({}, DEF[k], g[k]) : (g[k] ?? DEF[k]);
  return a;
})();
const guardarAjustes = () => grabar("ajustes", A);
let C = leer("cands", {});        // candidaturas: id -> {estado, historial:[{e,f}], notas, o:{...}}
let Y = leer("datos", {email: "", telefono: ""});
let MP = leer("miperfil", null);   // tu perfil real: solo en este dispositivo, nunca en GitHub
let PE = leer("proyectos", {});   // id -> {estado, f}
let CARTAS = leer("cartas", {});  // id -> texto editado
let AGE = leer("agenda", {});     // agenda: id -> "interesa" | "apuntado" | "descartado"
const vistasPrevias = leer("vistas", null);
let vista = leer("vista", "hoy");

const ESTADOS = [["guardada", "Guardada"], ["solicitada", "Solicitada"], ["entrevista", "Entrevista"],
                 ["oferta", "Oferta recibida"], ["rechazada", "Rechazada"], ["descartada", "Descartada"]];
const EST_TXT = Object.fromEntries(ESTADOS);
const ZONAS = [["leon", "León"], ["remoto", "Remoto"]];
const NIVELES = [["Prácticas", "Prácticas"], ["Junior", "Junior"], ["Otros", "Otros"]];
const AREAS = ["IA", "Ciberseguridad", "Datos", "Desarrollo", "Sistemas", "TI general"];
const CASI = [["titulacion", "Piden titulación"], ["presencial", "Presencial fuera de León"], ["experiencia", "Piden experiencia"], ["nojunior", "Sin nivel junior"], ["idioma", "Otro idioma"]];
const ZONA_TXT = {leon: "León", remoto: "Remoto", otra: "Otra ciudad"};

const misTec = () => new Set(A.tec ?? MP?.mis_tecnologias ?? D.mis_tecnologias);
const casiKey = o => !o.descartada ? null : /^presencial/.test(o.descartada) ? "presencial" : /^pide titulación|^dirigida a recién/.test(o.descartada) ? "titulacion" : /^pide/.test(o.descartada) ? "experiencia" : /^no es junior/.test(o.descartada) ? "nojunior" : "idioma";
const nivelKey = o => (o.nivel === "Prácticas" || o.nivel === "Junior") ? o.nivel : "Otros";
const estadoDe = id => C[id]?.estado || null;
const esNueva = o => !o.descartada && (vistasPrevias ? !vistasPrevias.includes(o.id) : o.vista_desde === (D.generado || "").slice(0, 10));
function tecDe(o) {
  const mine = misTec(), todas = o.tecnologias || [];
  return {have: todas.filter(t => mine.has(t)), falta: todas.filter(t => !mine.has(t)), n: todas.length};
}

// ------------------------------------------------------------------ candidaturas
const snapshot = o => ({titulo: o.titulo, empresa: o.empresa, url: o.url, ubicacion: o.ubicacion, fuente: o.fuente,
                        tecnologias: o.tecnologias || [], nivel: o.nivel, area: o.area, resumen: o.resumen || ""});
function ofertaDe(id) { return OF.get(id) || (C[id] && Object.assign({id}, C[id].o)) || null; }
function setEstado(id, estado, {alternar = false} = {}) {
  const o = ofertaDe(id); if (!o) return;
  if (alternar && C[id]?.estado === estado) { delete C[id]; grabar("cands", C); return; }
  if (!C[id]) C[id] = {estado, historial: [], notas: "", o: snapshot(o)};
  C[id].estado = estado;
  C[id].historial.push({e: estado, f: new Date().toISOString()});
  grabar("cands", C);
}
const ultimoCambio = c => c.historial.length ? c.historial[c.historial.length - 1].f : new Date().toISOString();
const fechaSolicitud = c => (c.historial.find(h => h.e === "solicitada") || {}).f;
function solicitudesSemana() {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Object.values(C).filter(c => c.historial.some(h => h.e === "solicitada" && new Date(h.f) >= d)).length;
}
const pendientesSeguimiento = () => Object.entries(C).filter(([, c]) => c.estado === "solicitada" && diasDesde(ultimoCambio(c)) >= 7);

// ------------------------------------------------------------------ textos generados
const esIngles = o => !/[áéíóúñ¿]|\b(de|para|con|en|prácticas|practicas|becario|desarrollador|programador|analista|ingenier)\b/i.test(o.titulo + " " + (o.resumen || ""));
const AREA_PROY = {IA: {"asesor-deportivo": 3, "ml-desde-cero": 3, "work-analyse": 1}, Ciberseguridad: {"contenedores": 3, "voluntariado": 2, "work-analyse": 1},
                   Datos: {"bd-tienda": 3, "ml-desde-cero": 2, "work-analyse": 1},
                   Desarrollo: {"voluntariado": 3, "work-analyse": 2, "gestion-dinero": 1}, Sistemas: {"contenedores": 3, "paralelo": 2, "work-analyse": 1},
                   "TI general": {"work-analyse": 2, "voluntariado": 2, "contenedores": 1}};
function proyectosPara(o, n = 2) {
  const t = new Set(o.tecnologias || []), bonus = AREA_PROY[o.area] || {};
  return [...P.proyectos].map(p => ({p, s: p.tecnologias.filter(x => t.has(x)).length * 2 + (bonus[p.id] || 0)}))
    .sort((a, b) => b.s - a.s).slice(0, n).map(x => x.p);
}
function firma(en) {
  const contacto = [Y.email, Y.telefono].filter(Boolean).join(" · ");
  return `${P.nombre}${contacto ? "\n" + contacto : ""}\n${P.linkedin}\n${P.github}`;
}
function carta(o, en) {
  const t = tecDe(o), ps = proyectosPara(o), practicas = o.nivel === "Prácticas";
  if (en) return `Dear ${o.empresa} hiring team,

I am applying for the ${o.titulo} position. I am ${P.nombre}, currently studying for a ${P.titulacion_en} at ${P.universidad_en || P.universidad}, and I am particularly interested in this role because [WRITE ONE SPECIFIC REASON ABOUT THE COMPANY OR THE ROLE].
${t.have.length ? `\nI already work with several of the technologies you mention: ${t.have.slice(0, 5).join(", ")}.` : ""}
Some of my projects:
${ps.map(p => `- ${p.nombre_en}: ${p.descripcion_en}`).join("\n")}

${P.disponibilidad_en}${practicas ? "" : ""}

You can see my work at ${P.github}. I would be glad to discuss how I can contribute to your team in an interview.

Kind regards,
${firma(true)}`;
  return `Estimado equipo de selección de ${o.empresa}:

Me dirijo a ustedes para presentar mi candidatura a ${o.titulo}. Soy ${P.nombre}, estudiante ${P.curso ? `de ${P.curso} ` : ""}del ${P.titulacion} en la ${P.universidad}, y me interesa especialmente este puesto porque [ESCRIBE AQUÍ UNA RAZÓN CONCRETA SOBRE LA EMPRESA O EL PUESTO].
${t.have.length ? `\nYa trabajo con varias de las tecnologías que mencionan: ${t.have.slice(0, 5).join(", ")}.` : ""}
Entre mis proyectos destacaría:
${ps.map(p => `- ${p.nombre}: ${p.descripcion}`).join("\n")}

${P.disponibilidad}

Pueden ver mi trabajo en ${P.github}. Quedo a su disposición para ampliar cualquier información en una entrevista.

Un saludo,
${firma(false)}`;
}
function respuestas(o, en) {
  const t = tecDe(o), ps = proyectosPara(o, 1), practicas = o.nivel === "Prácticas";
  if (en) return [
    ["Tell us about yourself", P.resumen_en],
    ["Why are you interested in this role?", `It matches what I want to grow into: ${o.area === "IA" ? "applied AI" : o.area === "Datos" ? "data" : o.area === "Ciberseguridad" ? "cybersecurity" : o.area === "Sistemas" ? "systems and infrastructure" : "software development"}. ${t.have.length ? `I already use ${t.have.slice(0, 3).join(", ")}, ` : ""}and ${ps[0] ? `in my project "${ps[0].nombre_en}" I ${ps[0].descripcion_en.charAt(0).toLowerCase() + ps[0].descripcion_en.slice(1)}` : "I learn fast through hands-on projects."} [ADD ONE SENTENCE ABOUT THE COMPANY]`],
    ["Availability", P.disponibilidad_en],
    ["Salary expectations", practicas ? "For an internship, the standard stipend set in the internship agreement or your usual internship policy." : "Open to a salary in line with a junior position in Spain. [CHECK SALARY REFERENCES AND ADD A RANGE]"],
    ["Languages", P.idiomas_en],
    ["How did you hear about us?", `Through ${o.fuente || "a job board"}.`]
  ];
  return [
    ["Háblanos de ti", P.resumen],
    ["¿Por qué te interesa este puesto?", `Encaja con lo que quiero desarrollar: ${o.area === "IA" ? "la IA aplicada" : o.area === "Datos" ? "el trabajo con datos" : o.area === "Ciberseguridad" ? "la ciberseguridad" : o.area === "Sistemas" ? "los sistemas y la infraestructura" : "el desarrollo de software"}. ${t.have.length ? `Ya uso ${t.have.slice(0, 3).join(", ")}, ` : ""}y ${ps[0] ? `en mi proyecto «${ps[0].nombre}» ${ps[0].descripcion.charAt(0).toLowerCase() + ps[0].descripcion.slice(1)}` : "aprendo rápido con proyectos prácticos."} [AÑADE UNA FRASE SOBRE LA EMPRESA]`],
    ["Disponibilidad", P.disponibilidad],
    ["Pretensión económica", practicas ? "Para unas prácticas, la remuneración o bolsa de ayuda que establezca el convenio o la política habitual de la empresa." : "Abierto a una retribución acorde a un puesto junior. [CONSULTA REFERENCIAS SALARIALES Y PON UNA BANDA]"],
    ["Idiomas", P.idiomas],
    ["¿Cómo nos conociste?", `A través de ${o.fuente || "un portal de empleo"}.`]
  ];
}
function perfilParaIA() {
  return `MI PERFIL
${P.nombre}. ${P.titular}. ${P.ciudad}.
${P.resumen}
Tecnologías que domino: ${[...misTec()].sort().join(", ")}.
Proyectos:
${P.proyectos.map(p => `- ${p.nombre}: ${p.descripcion}`).join("\n")}
Idiomas: ${P.idiomas}.
Disponibilidad: ${P.disponibilidad}
Objetivo: ${P.objetivo}`;
}
function ofertaParaIA(o) {
  return `OFERTA
Puesto: ${o.titulo}
Empresa: ${o.empresa}
Ubicación: ${o.ubicacion || "remoto"}
Tecnologías detectadas: ${(o.tecnologias || []).join(", ") || "no detectadas"}
Extracto: ${o.resumen || "(sin extracto; ábrela en el enlace)"}
Enlace: ${o.url}`;
}
const REGLA = "Usa solo la información de mi perfil: no inventes experiencia, títulos ni certificados que no aparezcan. Si falta un dato, márcalo entre corchetes.";
function promptsOferta(o, en) {
  const idioma = en ? "en inglés" : "en español";
  return [
    ["Carta de presentación a medida", `Eres un experto en selección de perfiles tecnológicos junior. Escribe una carta de presentación ${idioma} de unas 220 palabras para esta oferta, conectando mis proyectos con lo que pide. ${REGLA}\n\n${perfilParaIA()}\n\n${ofertaParaIA(o)}`],
    ["Adaptar mi CV a esta oferta", `Revisa mi perfil frente a esta oferta. Dime: 1) qué 5 cambios concretos haría en mi CV para esta candidatura (orden, palabras clave, proyectos a destacar), 2) qué requisitos cumplo y cuáles no, 3) cómo compensar lo que me falta. ${REGLA}\n\n${perfilParaIA()}\n\n${ofertaParaIA(o)}`],
    ["Preparar la entrevista", `Prepárame para la entrevista de esta oferta. Hazme una a una 8 preguntas probables (técnicas y de comportamiento), espera mi respuesta a cada una y dame feedback concreto antes de pasar a la siguiente. Empieza con la primera pregunta. ${REGLA}\n\n${perfilParaIA()}\n\n${ofertaParaIA(o)}`]
  ];
}
function urlIA(prompt, cual) {
  const q = encodeURIComponent(prompt.slice(0, 6000));
  return cual === "chatgpt" ? `https://chatgpt.com/?q=${q}` : `https://claude.ai/new?q=${q}`;
}
const botonesIA = (idx, grupo) => `<div class="acciones">
  <button class="btn pri peq" data-accion="ia" data-cual="claude" data-grupo="${grupo}" data-i="${idx}">Abrir en Claude</button>
  <button class="btn peq" data-accion="ia" data-cual="chatgpt" data-grupo="${grupo}" data-i="${idx}">ChatGPT</button>
  <button class="btn peq" data-accion="ia" data-cual="copiar" data-grupo="${grupo}" data-i="${idx}">Copiar</button></div>`;
let PROMPTS = {};   // grupo -> [[titulo, texto]]

// ------------------------------------------------------------------ vistas: navegación
function irA(v) {
  vista = v; grabar("vista", v);
  document.querySelectorAll(".vista").forEach(s => s.hidden = s.id !== "v-" + v);
  document.querySelectorAll("nav.tabs button").forEach(b => b.setAttribute("aria-current", b.dataset.vista === v ? "page" : "false"));
  if (v === "ofertas" && "clearAppBadge" in navigator) navigator.clearAppBadge().catch(() => {});
  pintar(); scrollTo(0, 0);
}
function pintar() {
  ({hoy: pintaHoy, ofertas: pintaOfertas, candidaturas: pintaCandidaturas, crecer: pintaCrecer, yo: pintaYo})[vista]();
  const nuevas = D.ofertas.filter(esNueva).length, seg = pendientesSeguimiento().length;
  $("badge-ofertas").hidden = !nuevas; $("badge-ofertas").textContent = nuevas;
  $("badge-cand").hidden = !seg; $("badge-cand").textContent = seg;
  const ag = agendaUrgentes(7).length + agendaNuevos().length;
  $("badge-crecer").hidden = !ag; $("badge-crecer").textContent = ag;
}

// ------------------------------------------------------------------ HOY
function mejoresOfertas(n) {
  return D.ofertas.filter(o => !o.descartada && !estadoDe(o.id)).sort((a, b) => b.puntos - a.puntos).slice(0, n);
}
function proyectoSiguiente() {
  const enCurso = [...PR.publicar, ...PR.nuevos].find(p => PE[p.id]?.estado === "curso");
  if (enCurso) return {p: enCurso, txt: "Sigue con tu proyecto en curso"};
  const pub = PR.publicar.find(p => PE[p.id]?.estado !== "hecho");
  if (pub) return {p: pub, txt: "Publica en GitHub algo que ya tienes hecho"};
  const n = nuevosOrdenados().find(x => PE[x.p.id]?.estado !== "hecho");
  return n ? {p: n.p, txt: "Empieza un proyecto nuevo recomendado"} : null;
}
function pintaHoy() {
  const sem = solicitudesSemana(), obj = Math.max(1, +A.objetivo || 5);
  const nuevas = D.ofertas.filter(esNueva).length;
  const activas = Object.values(C).filter(c => ["solicitada", "entrevista"].includes(c.estado)).length;
  const objetivo = new Date(P.fecha_objetivo || "2026-12-15"), faltan = Math.ceil((objetivo - Date.now()) / 86400000);
  const tareas = [];
  if (!MP) tareas.push(["Carga tu perfil", "Ahora ves un perfil de ejemplo: las cartas y respuestas no hablan de ti hasta que cargues el tuyo.", `<button class="btn pri peq" data-ir="yo">Cargar mi perfil</button>`]);
  if (!Y.email || !Y.telefono) tareas.push(["Completa tus datos de contacto", "Así el kit de candidatura te deja copiarlos en cada formulario en un toque.", `<button class="btn pri peq" data-ir="yo">Ir a Mis datos</button>`]);
  tareas.push(...agendaTareas());
  const top = mejoresOfertas(1)[0];
  if (top) tareas.push([`Prepara la candidatura a «${top.titulo}»`, `${top.empresa} · encaje ${top.puntos}. El kit te da la carta, las respuestas y tus datos listos para copiar.`, `<button class="btn pri peq" data-accion="kit" data-id="${top.id}">Preparar solicitud</button>`]);
  if (nuevas) tareas.push([`Revisa ${plural(nuevas, "oferta nueva", "ofertas nuevas")}`, "Han aparecido desde tu última visita.", `<button class="btn peq" data-ir="ofertas">Ver ofertas</button>`]);
  pendientesSeguimiento().slice(0, 2).forEach(([id, c]) => tareas.push([`Haz seguimiento con ${c.o.empresa}`, `Solicitaste «${c.o.titulo}» hace ${plural(diasDesde(ultimoCambio(c)), "día")} sin respuesta.`, `<button class="btn peq" data-accion="seguimiento" data-id="${id}">Copiar mensaje de seguimiento</button>`]));
  const ps = proyectoSiguiente();
  if (ps) tareas.push([ps.txt + ": " + ps.p.titulo, ps.p.por_que || ps.p.resumen, `<button class="btn peq" data-ir="crecer">Ver en Crecer</button>`]);
  $("v-hoy").innerHTML = `
    <h2 class="sec" style="margin-top:4px">Hola, ${esc(P.nombre_corto || "")}</h2>
    <p class="ayuda">${faltan > 0 ? `Faltan ${plural(faltan, "día")} para tu objetivo de empezar a mediados de diciembre. ` : ""}Constancia: unas pocas candidaturas buenas cada semana valen más que muchas genéricas.</p>
    <div class="kpis">
      <div class="kpi"><b>${sem}/${obj}</b><span>solicitudes esta semana</span><div class="barra"><i style="width:${Math.min(100, sem / obj * 100)}%"></i></div></div>
      <div class="kpi"><b>${nuevas}</b><span>ofertas nuevas</span></div>
      <div class="kpi"><b>${activas}</b><span>candidaturas en marcha</span></div>
    </div>
    <h2 class="sec">Qué hacer hoy</h2>
    ${tareas.length ? tareas.slice(0, 5).map((t, i) => `<div class="card tarea"><span class="n">${i + 1}</span><div><h4>${esc(t[0])}</h4><p>${esc(t[1])}</p>${t[2]}</div></div>`).join("")
      : '<p class="vacio">Todo al día. Buen momento para avanzar en un proyecto.</p>'}
    <h2 class="sec">Mejores ofertas para ti</h2>
    ${mejoresOfertas(3).map(tarjetaOferta).join("") || '<p class="vacio">No hay ofertas pendientes de revisar.</p>'}`;
}

// ------------------------------------------------------------------ OFERTAS
function visibles() {
  const q = $("q").value.trim().toLowerCase();
  const out = D.ofertas.filter(o => {
    if (estadoDe(o.id) === "descartada") return false;
    const ck = casiKey(o);
    if (ck && !A.casi[ck]) return false;
    if ((o.zona === "leon" || o.zona === "remoto") && !A.zona[o.zona]) return false;
    if (!A.nivel[nivelKey(o)]) return false;
    if (A.area.length && !A.area.includes(o.area)) return false;
    if (o.puntos < A.min) return false;
    if (A.sinAvisos && (o.avisos || []).length) return false;
    if (A.pagada && !(o.a_favor || []).includes("indica remuneración")) return false;
    if (q && !(o.titulo + " " + o.empresa + " " + (o.tecnologias || []).join(" ")).toLowerCase().includes(q)) return false;
    return true;
  });
  const ratio = o => { const t = tecDe(o); return t.n ? t.have.length / t.n : -1; };
  if (A.orden === "tec") out.sort((a, b) => ratio(b) - ratio(a) || b.puntos - a.puntos);
  else if (A.orden === "fecha") out.sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));
  else out.sort((a, b) => b.puntos - a.puntos);
  return out;
}
const chip = (attr, val, texto, on, extra = "") => `<button class="chip ${extra}" ${attr}="${esc(val)}" aria-pressed="${on}">${esc(texto)}</button>`;
function tarjetaOferta(o) {
  const t = tecDe(o), e = estadoDe(o.id);
  return `<article class="card ${o.descartada ? "casi" : ""}">
    <span class="puntos" title="Encaje con tu búsqueda (0-100)">${o.puntos}</span>
    <h4>${esc(o.titulo)}</h4>
    <div class="sub">${esc(o.empresa)} · ${esc(o.ubicacion || "Remoto")}</div>
    <div class="fila">
      ${e ? `<span class="tag estado">${esc(EST_TXT[e])}</span>` : ""}${esNueva(o) ? '<span class="tag nueva">Nueva</span>' : ""}
      <span class="tag">${esc(ZONA_TXT[o.zona] || "")}</span><span class="tag">${esc(o.area)}</span><span class="tag">${esc(o.nivel)}</span>
      <span class="tag">${esc(o.fuente)}</span>${o.fecha ? `<span class="tag">${esc(o.fecha)}</span>` : ""}
    </div>
    ${o.descartada ? `<div class="casi-aviso">No cumple tu filtro estricto: ${esc(o.descartada)}</div>` : ""}
    <div class="motivos">${esc((o.motivos || []).join(" · "))}</div>
    <ul class="req">${(o.a_favor || []).map(x => `<li class="ok">${esc(x)}</li>`).join("")}${(o.avisos || []).map(x => `<li class="ojo">${esc(x)}</li>`).join("")}</ul>
    ${t.n ? `<div class="tec">Pide ${plural(t.n, "tecnología")} · ya dominas ${t.have.length}
      <div class="fila">${t.have.map(x => `<span class="tag ok">${esc(x)}</span>`).join("")}${t.falta.map(x => `<span class="tag falta">${esc(x)}</span>`).join("")}</div></div>` : ""}
    ${o.fuente === "Adzuna" ? `<div class="casi-aviso">Esta oferta viene de Adzuna, que a veces redirige a portales que cobran por solicitar. <b>Nunca pagues por solicitar</b>: si te lo piden, busca el puesto en la web de la empresa.${o.destino ? ` Destino: ${esc(o.destino)}.` : ""}</div>` : ""}
    <div class="acciones">
      <button class="btn pri" data-accion="kit" data-id="${o.id}">Preparar solicitud</button>
      <a class="btn" href="${esc(o.url)}" target="_blank" rel="noopener">Ver oferta</a>
      ${o.fuente === "Adzuna" ? `<a class="btn" href="https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(o.titulo + " " + o.empresa)}&location=Espa%C3%B1a" target="_blank" rel="noopener">Buscar en LinkedIn</a>` : ""}
      <button class="btn" data-accion="estado" data-e="guardada" data-id="${o.id}" aria-pressed="${e === "guardada"}">Guardar</button>
      <button class="btn" data-accion="estado" data-e="descartada" data-id="${o.id}">Descartar</button>
    </div>
  </article>`;
}
function pintaOfertas() {
  $("f-zona").innerHTML = ZONAS.map(([k, t]) => chip("data-zona", k, t, A.zona[k])).join("");
  $("f-nivel").innerHTML = NIVELES.map(([k, t]) => chip("data-nivel", k, t, A.nivel[k])).join("");
  $("f-area").innerHTML = AREAS.map(k => chip("data-area", k, k, A.area.includes(k))).join("");
  $("f-extra").innerHTML = chip("data-extra", "sinAvisos", "Sin avisos", A.sinAvisos) + chip("data-extra", "pagada", "Indica remuneración", A.pagada);
  $("f-casi").innerHTML = CASI.map(([k, t]) => chip("data-casi", k, t, A.casi[k])).join("");
  $("min").value = A.min; $("min-v").textContent = A.min; $("orden").value = A.orden;
  pintaLista();
}
function pintaLista() {
  const vis = visibles();
  const disponibles = D.ofertas.filter(o => estadoDe(o.id) !== "descartada");
  const casiOcultas = disponibles.filter(o => o.descartada && !A.casi[casiKey(o)]).length;
  const otras = disponibles.length - casiOcultas - vis.length;
  $("cuenta").textContent = `${plural(vis.length, "oferta mostrada", "ofertas mostradas")}` + (otras > 0 ? ` · ${otras} ocultas por tus filtros` : "") +
    (casiOcultas ? ` · ${casiOcultas} más casi encajan (actívalas en Filtros)` : "");
  $("lista").innerHTML = vis.map(tarjetaOferta).join("") || '<p class="vacio">No hay ofertas con estos filtros. Prueba a quitar alguno o a mostrar las que casi encajan.</p>';
}

// ------------------------------------------------------------------ KIT DE CANDIDATURA
let kit = {id: null, en: false};
function campoCopiable(etq, valor, faltaTxt) {
  return `<div class="copiable"><div><small>${esc(etq)}</small>${valor ? `<span>${esc(valor)}</span>` : `<span class="vacio-campo">${esc(faltaTxt || "Sin rellenar")}</span>`}</div>
    ${valor ? `<button class="btn peq" data-accion="copiar" data-texto="${esc(valor)}">Copiar</button>` : `<button class="btn peq" data-ir="yo">Rellenar</button>`}</div>`;
}
function abrirKit(id, en) {
  const o = ofertaDe(id); if (!o) return;
  kit = {id, en: en ?? esIngles(o)};
  const k = kit.en, texto = CARTAS[id + (k ? ":en" : ":es")] ?? carta(o, k);
  PROMPTS.kit = promptsOferta(o, k);
  const resp = respuestas(o, k);
  PROMPTS.resp = resp;
  const apply = o.fuente === "Lever" ? o.url.replace(/\/$/, "") + "/apply" : null;
  $("dlg-titulo").textContent = `${o.titulo} · ${o.empresa}`;
  $("dlg-cuerpo").innerHTML = `
    <div class="acciones">
      <a class="btn pri" href="${esc(apply || o.url)}" target="_blank" rel="noopener">${apply ? "Ir al formulario" : "Abrir la oferta"}</a>
      <div class="seg" role="group" aria-label="Idioma"><button data-accion="kit-idioma" data-en="0" aria-pressed="${!k}">Español</button><button data-accion="kit-idioma" data-en="1" aria-pressed="${k}">English</button></div>
    </div>
    <p class="ayuda">Abre la oferta en otra pestaña y vuelve aquí para copiar cada dato en el formulario.</p>
    <h3>1 · Tus datos</h3>
    <div class="card">
      ${campoCopiable(k ? "Full name" : "Nombre completo", P.nombre)}
      ${campoCopiable("Email", Y.email, "Añádelo en Yo → Mis datos")}
      ${campoCopiable(k ? "Phone" : "Teléfono", Y.telefono, "Añádelo en Yo → Mis datos")}
      ${campoCopiable("LinkedIn", P.linkedin)}
      ${campoCopiable("GitHub", P.github)}
      ${campoCopiable(k ? "University" : "Universidad", k ? (P.universidad_en || P.universidad) : P.universidad)}
      ${campoCopiable(k ? "Degree" : "Titulación", k ? P.titulacion_en : P.titulacion)}
      ${campoCopiable(k ? "Expected graduation" : "Fin de estudios", P.fin_estudios)}
      ${campoCopiable(k ? "City" : "Ciudad", k ? (P.ciudad_en || P.ciudad) : P.ciudad)}
    </div>
    <p class="ayuda">Adjunta tu CV: ${k ? `la versión en inglés, <b>${esc(nombreCV())}_EN.pdf</b>` : `<b>${esc(nombreCV())}.pdf</b>`}.</p>
    <h3>2 · Carta de presentación</h3>
    <p class="ayuda">Generada con tus proyectos más relevantes para esta oferta. <b>Completa lo que está entre corchetes</b>: es lo que la hace personal. Tus cambios se guardan.</p>
    <textarea id="kit-carta" rows="14" aria-label="Carta de presentación">${esc(texto)}</textarea>
    <div class="acciones">
      <button class="btn pri peq" data-accion="copiar-carta">Copiar carta</button>
      <button class="btn peq" data-accion="regenerar-carta">Volver a generar</button>
    </div>
    <h3>3 · Respuestas a preguntas típicas</h3>
    ${resp.map(([q, a], i) => `<div class="card"><b>${esc(q)}</b><pre class="bloque">${esc(a)}</pre><button class="btn peq" data-accion="copiar-resp" data-i="${i}">Copiar</button></div>`).join("")}
    <h3>4 · Mejorarlo con IA</h3>
    <p class="ayuda">Instrucciones ya rellenas con tu perfil y esta oferta. «Abrir en Claude» las copia y las abre; si no aparecen escritas, pégalas.</p>
    ${PROMPTS.kit.map(([t], i) => `<div class="card"><b>${esc(t)}</b>${botonesIA(i, "kit")}</div>`).join("")}
    <h3>5 · Antes de enviar</h3>
    <ul class="req"><li class="ok">CV en PDF adjunto</li><li class="ok">Corchetes de la carta completados</li><li class="ok">Perfil de LinkedIn y GitHub al día</li></ul>
    <div class="acciones"><button class="btn pri" data-accion="estado" data-e="solicitada" data-id="${id}" data-cerrar="1">Ya la he enviado: marcar como solicitada</button></div>`;
  const dlg = $("dlg"); if (!dlg.open) dlg.showModal();
  $("dlg-cuerpo").scrollTop = 0;
}

// ------------------------------------------------------------------ CANDIDATURAS
let filtroCand = "activas";
function textoSeguimiento(c) {
  return `Hola, equipo de ${c.o.empresa}:\n\nEl ${fechaCorta(fechaSolicitud(c) || ultimoCambio(c))} envié mi candidatura a ${c.o.titulo} y quería confirmar que la recibieron y si hay novedades sobre el proceso. Sigo muy interesado en el puesto y tengo disponibilidad inmediata.\n\nGracias por su tiempo.\n${firma(false)}`;
}
function pintaCandidaturas() {
  const todas = Object.entries(C).sort((a, b) => ultimoCambio(b[1]).localeCompare(ultimoCambio(a[1])));
  const grupos = [["activas", "En marcha", c => ["guardada", "solicitada", "entrevista", "oferta"].includes(c.estado)], ...ESTADOS.map(([k, t]) => [k, t, c => c.estado === k])];
  const f = grupos.find(g => g[0] === filtroCand) || grupos[0];
  const lista = todas.filter(([, c]) => f[2](c));
  $("v-candidaturas").innerHTML = `
    <h2 class="sec" style="margin-top:4px">Tus candidaturas</h2>
    <p class="ayuda">Guarda aquí todas, también las que envíes por LinkedIn o InfoJobs, para no perder el hilo.</p>
    <div class="scroll" role="group" aria-label="Filtrar candidaturas">${grupos.map(([k, t, fn]) => chip("data-fcand", k, `${t} · ${todas.filter(([, c]) => fn(c)).length}`, filtroCand === k)).join("")}</div>
    <div class="acciones" style="margin:0 0 12px"><button class="btn pri" data-accion="nueva-cand">Añadir candidatura de otra web</button></div>
    ${lista.length ? lista.map(([id, c]) => {
      const dias = diasDesde(ultimoCambio(c)), seguir = c.estado === "solicitada" && dias >= 7;
      return `<article class="card">
        <h4>${esc(c.o.titulo)}</h4><div class="sub">${esc(c.o.empresa)}${c.o.ubicacion ? " · " + esc(c.o.ubicacion) : ""}</div>
        <div class="fila"><span class="tag estado">${esc(EST_TXT[c.estado])}</span><span class="tag">hace ${plural(dias, "día")}</span>${c.o.fuente ? `<span class="tag">${esc(c.o.fuente)}</span>` : ""}</div>
        ${seguir ? `<div class="casi-aviso">Sin respuesta en ${dias} días: buen momento para un mensaje de seguimiento.</div>` : ""}
        <label class="campo"><span>Estado</span><select data-cambia-estado="${id}">${ESTADOS.map(([k, t]) => `<option value="${k}" ${k === c.estado ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="campo"><span>Notas (contactos, fechas de entrevista, impresiones)</span><textarea rows="3" data-notas="${id}">${esc(c.notas)}</textarea></label>
        <details class="mini"><summary>Historial</summary><ol>${c.historial.map(h => `<li>${esc(EST_TXT[h.e] || h.e)} · ${fechaCorta(h.f)}</li>`).join("")}</ol></details>
        <div class="acciones">
          <button class="btn pri peq" data-accion="kit" data-id="${id}">Kit de candidatura</button>
          ${c.o.url ? `<a class="btn peq" href="${esc(c.o.url)}" target="_blank" rel="noopener">Ver oferta</a>` : ""}
          ${c.estado === "solicitada" ? `<button class="btn peq" data-accion="seguimiento" data-id="${id}">Mensaje de seguimiento</button>` : ""}
          ${c.estado === "entrevista" ? `<button class="btn peq" data-accion="entrevista" data-id="${id}">Preparar entrevista con IA</button>` : ""}
          <button class="btn peq peligro" data-accion="borrar-cand" data-id="${id}">Eliminar</button>
        </div></article>`;
    }).join("") : '<p class="vacio">Nada por aquí todavía. Desde Ofertas, «Preparar solicitud» o «Guardar» las añade.</p>'}`;
}
function dialogoNuevaCand() {
  $("dlg-titulo").textContent = "Añadir candidatura de otra web";
  $("dlg-cuerpo").innerHTML = `
    <p class="ayuda">Para las que solicitas fuera de la app (LinkedIn, InfoJobs, la web de una empresa, la universidad).</p>
    <label class="campo"><span>Puesto *</span><input type="text" id="nc-titulo" autocomplete="off"></label>
    <label class="campo"><span>Empresa *</span><input type="text" id="nc-empresa" autocomplete="off"></label>
    <label class="campo"><span>Enlace a la oferta</span><input type="url" id="nc-url" placeholder="https://" autocomplete="off"></label>
    <label class="campo"><span>Dónde la viste</span><input type="text" id="nc-fuente" placeholder="LinkedIn, InfoJobs…" autocomplete="off"></label>
    <label class="campo"><span>Estado</span><select id="nc-estado">${ESTADOS.slice(0, 5).map(([k, t]) => `<option value="${k}" ${k === "solicitada" ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    <div class="acciones"><button class="btn pri" data-accion="guardar-nueva-cand">Guardar</button></div>`;
  $("dlg").showModal();
}

// ------------------------------------------------------------------ CRECER
function faltasGlobal() {
  const cuenta = {};
  D.ofertas.forEach(o => { if (estadoDe(o.id) !== "descartada") tecDe(o).falta.forEach(t => cuenta[t] = (cuenta[t] || 0) + (o.descartada ? 1 : 2)); });
  return cuenta;   // las ofertas válidas pesan el doble que las que casi encajan
}
function nuevosOrdenados() {
  const f = faltasGlobal();
  return PR.nuevos.map(p => {
    const pedidas = p.aprendes.filter(t => f[t]);
    const s = p.aprendes.reduce((acc, t) => acc + (f[t] || 0), 0) + (p.area === "IA" ? 4 : 0) + (PE[p.id]?.estado === "curso" ? 100 : 0);
    return {p, s, pedidas};
  }).sort((a, b) => b.s - a.s);
}
const segEstadoProy = id => `<div class="seg" role="group" aria-label="Estado del proyecto">${[["pendiente", "Pendiente"], ["curso", "En curso"], ["hecho", "Hecho"]].map(([k, t]) =>
  `<button data-accion="proy-estado" data-id="${id}" data-e="${k}" aria-pressed="${(PE[id]?.estado || "pendiente") === k}">${t}</button>`).join("")}</div>`;
function promptPublicar(p) {
  const base = P.proyectos.find(x => x.id === p.perfil);
  return `Quiero publicar en GitHub un proyecto que ya tengo hecho y que quede profesional para mostrarlo a empresas. Guíame paso a paso, empezando por revisar que no haya datos sensibles en el código. Uso Claude Code en mi terminal.\n\nProyecto: ${base ? base.nombre + " — " + base.descripcion + "\nNombre de repositorio sugerido: " + base.repo_sugerido : p.titulo}\nPasos previstos:\n${p.pasos.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nAl final, escríbeme el README.md completo (qué es, tecnologías, cómo ejecutarlo, capturas sugeridas, qué aprendí) y una línea para añadirlo a mi CV.\n\n${perfilParaIA()}`;
}
function promptNuevo(p) {
  return `Quiero hacer este proyecto para mi portfolio de GitHub y conseguir prácticas. Hazme un plan por sesiones de 2 horas, la estructura de carpetas, y empecemos por la primera sesión. Uso Claude Code en mi terminal; dime qué pedirle en cada paso. Explícame los conceptos nuevos para que aprenda, no solo el código.\n\nProyecto: ${p.titulo}\n${p.resumen}\nTecnologías: ${p.tecnologias.join(", ")}\nPasos:\n${p.pasos.map((s, i) => `${i + 1}. ${s}`).join("\n")}\nQué debe demostrar: ${p.demuestra}\n\n${perfilParaIA()}`;
}
function promptDifundir(p) {
  return `Acabo de terminar este proyecto y lo he publicado en GitHub. Escríbeme: 1) una publicación de LinkedIn de 120-150 palabras, cercana y sin exagerar, contando qué hace, qué aprendí y con el enlace [ENLACE]; 2) la línea para la sección de proyectos de mi CV; 3) cómo contarlo en 30 segundos en una entrevista.\n\nProyecto: ${p.titulo}\n${p.resumen || p.por_que}\n\n${perfilParaIA()}`;
}
function pintaCrecer() {
  grabar("agendaVista", hoyISO());
  const f = faltasGlobal(), top = Object.entries(f).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const nuevos = nuevosOrdenados();
  PROMPTS.pub = PR.publicar.map(p => ["", promptPublicar(p)]);
  PROMPTS.nuevo = nuevos.map(x => ["", promptNuevo(x.p)]);
  PROMPTS.difundir = [...PR.publicar, ...nuevos.map(x => x.p)].map(p => ["", promptDifundir(p)]);
  const idxDif = id => [...PR.publicar, ...nuevos.map(x => x.p)].findIndex(p => p.id === id);
  const recursos = R.recursos.map(r => ({r, s: r.siempre ? 0.5 : r.tecnologias.reduce((a, t) => a + (f[t] || 0), 0)})).sort((a, b) => b.s - a.s);
  const hechos = [...PR.publicar, ...PR.nuevos].filter(p => PE[p.id]?.estado === "hecho").length;
  const tarjetaPub = (p, i) => `<article class="card">
      <h4>${esc(p.titulo)}</h4><div class="sub">≈ ${p.horas} h</div>
      <p class="ayuda" style="margin-top:6px">${esc(p.por_que)}</p>
      ${segEstadoProy(p.id)}
      <details class="mini"><summary>Pasos</summary><ol>${p.pasos.map(s => `<li>${esc(s)}</li>`).join("")}</ol></details>
      ${p.id === "pub-perfil" ? `<div class="acciones"><button class="btn peq" data-accion="copiar" data-texto="${esc(P.github_readme_perfil)}">Copiar README de perfil</button></div>` : ""}
      <b style="font-size:14px">Hazlo con ayuda de IA</b>${botonesIA(i, "pub")}
      ${PE[p.id]?.estado === "hecho" ? `<b style="font-size:14px">Ya está: dalo a conocer</b>${botonesIA(idxDif(p.id), "difundir")}` : ""}
    </article>`;
  const tarjetaNuevo = (x, i) => { const p = x.p, mine = misTec();
    return `<article class="card">
      <h4>${esc(p.titulo)}</h4><div class="sub">${esc(p.area)} · ${esc(p.nivel)} · ≈ ${p.horas} h</div>
      <p style="font-size:14.5px;margin:6px 0">${esc(p.resumen)}</p>
      ${x.pedidas.length ? `<div class="casi-aviso" style="color:var(--good)">Por qué ahora: tus ofertas piden ${esc(x.pedidas.join(", "))}, y con este proyecto lo aprendes.</div>` : ""}
      <div class="fila">${p.tecnologias.map(t => `<span class="tag ${mine.has(t) ? "ok" : "falta"}">${esc(t)}</span>`).join("")}</div>
      ${segEstadoProy(p.id)}
      <details class="mini"><summary>Pasos y qué demuestra</summary><ol>${p.pasos.map(s => `<li>${esc(s)}</li>`).join("")}</ol><p class="ayuda">${esc(p.demuestra)}</p></details>
      <b style="font-size:14px">Empieza con ayuda de IA</b>${botonesIA(i, "nuevo")}
      ${PE[p.id]?.estado === "hecho" ? `<b style="font-size:14px">Ya está: dalo a conocer</b>${botonesIA(idxDif(p.id), "difundir")}` : ""}
    </article>`; };
  $("v-crecer").innerHTML = `
    <h2 class="sec" style="margin-top:4px">Crecer</h2>
    <p class="ayuda">Proyectos y cursos elegidos según lo que piden tus ofertas y lo que aún no tienes. ${hechos ? `Llevas ${plural(hechos, "proyecto terminado", "proyectos terminados")}.` : ""}</p>
    <div class="card"><b>Lo más pedido que aún no tienes</b>
      <div class="fila">${top.length ? top.map(([t, n]) => `<span class="tag falta">${esc(t)}</span>`).join("") : '<span class="ayuda">Nada destacable con las ofertas actuales.</span>'}</div>
      <p class="ayuda" style="margin:0">Calculado sobre todas las ofertas de la búsqueda (las válidas cuentan el doble).</p></div>
    ${seccionAgenda()}
    <h2 class="sec">1 · Publica lo que ya tienes</h2>
    <p class="ayuda">Tu GitHub es tu escaparate y ahora está casi vacío. Esto es lo que más rápido mejora tus candidaturas.</p>
    ${PR.publicar.map(tarjetaPub).join("")}
    <h2 class="sec">2 · Proyectos nuevos recomendados</h2>
    <p class="ayuda">Ordenados por lo que más te ayuda para las ofertas actuales, con prioridad a la IA.</p>
    ${nuevos.map(tarjetaNuevo).join("")}
    <h2 class="sec">3 · Cursos y recursos gratuitos</h2>
    ${recursos.slice(0, 8).map(({r}) => tarjetaRecurso(r)).join("")}
    ${recursos.length > 8 ? `<details class="panel"><summary>Ver ${recursos.length - 8} más</summary><div>${recursos.slice(8).map(({r}) => tarjetaRecurso(r)).join("")}</div></details>` : ""}
    <h2 class="sec">4 · Busca también en</h2>
    <p class="ayuda">Portales que la app no lee automáticamente. Las búsquedas ya van preparadas para ti.</p>
    <div class="card">${R.buscar_en.map(b => `<div class="copiable"><div><span>${esc(b.titulo)}</span></div><a class="btn peq" href="${esc(b.url)}" target="_blank" rel="noopener">Abrir</a></div>`).join("")}</div>`;
}
// ------------------------------------------------------------------ AGENDA
const AG_TIPO = {curso: "Curso", certificacion: "Certificación", beca: "Beca", practicas: "Prácticas", programa: "Programa", evento: "Evento"};
const AG_EST = [["interesa", "Me interesa"], ["apuntado", "Ya me apunté"], ["descartado", "No me interesa"]];
const diasA = iso => Math.round((new Date(iso + "T00:00:00") - new Date(hoyISO() + "T00:00:00")) / 86400000);
const fechaLarga = iso => new Date(iso + "T00:00:00").toLocaleDateString("es-ES", {day: "numeric", month: "long"});
// Fase de una entrada: abierto (con cierre confirmado), pronto (abre más adelante), previsto (fecha estimada), siempre, cerrado
function faseAg(it) {
  if (it.cierra) {
    const c = diasA(it.cierra);
    if (c < 0) return {f: "cerrado", n: c, txt: "Plazo cerrado"};
    if (it.abre && diasA(it.abre) > 0) return {f: "pronto", n: diasA(it.abre), txt: `Abre el ${fechaLarga(it.abre)}`};
    return {f: "abierto", n: c, txt: c === 0 ? "Cierra hoy" : `Cierra en ${plural(c, "día")} (${fechaLarga(it.cierra)})`};
  }
  if (it.fecha) {
    const n = diasA(it.fecha);
    return n < -60 ? {f: "cerrado", n, txt: "Fecha prevista ya pasada"} : {f: "previsto", n, txt: it.fecha_txt || "Fecha prevista"};
  }
  return {f: "siempre", n: 1e4, txt: it.fecha_txt || "Siempre abierto"};
}
const RANGO_AG = {abierto: 0, pronto: 1, previsto: 1, siempre: 2, cerrado: 3};
const agendaOrdenada = () => (AG.items || []).map(it => ({it, fa: faseAg(it)}))
  .sort((a, b) => RANGO_AG[a.fa.f] - RANGO_AG[b.fa.f] || a.fa.n - b.fa.n);
const agendaNuevos = () => { const v = leer("agendaVista", ""); return (AG.items || []).filter(it => (it.anadido || "") > v && !AGE[it.id]); };
const agendaUrgentes = dias => agendaOrdenada().filter(x => x.fa.f === "abierto" && x.fa.n <= dias && !["apuntado", "descartado"].includes(AGE[x.it.id]));
function agendaTareas() {
  const t = [], abrir = it => `<a class="btn pri peq" href="${esc(it.url)}" target="_blank" rel="noopener">Abrir</a> <button class="btn peq" data-ir="crecer">Ver agenda</button>`;
  agendaUrgentes(21).slice(0, 2).forEach(({it, fa}) => t.push([`${fa.txt}: ${it.titulo}`, it.que, abrir(it)]));
  const prox = agendaOrdenada().find(x => x.fa.f === "previsto" && x.fa.n >= 0 && x.fa.n <= 30 && !["apuntado", "descartado"].includes(AGE[x.it.id]));
  if (prox) t.push([`Se acerca: ${prox.it.titulo}`, `${prox.fa.txt}. ${prox.it.que}`, abrir(prox.it)]);
  const nuevos = agendaNuevos().length;
  if (nuevos) t.push([`Nuevo en la agenda: ${plural(nuevos, "oportunidad", "oportunidades")}`, "Cursos gratis, becas, programas y eventos con fecha. Márcalos y la app te recordará los plazos.", `<button class="btn pri peq" data-ir="crecer">Ver agenda</button>`]);
  return t;
}
function tarjetaAgenda({it, fa}) {
  const e = AGE[it.id], urg = fa.f === "abierto" && fa.n <= 21;
  return `<div class="card">
    <h4>${esc(it.titulo)}</h4>
    <div class="sub">${esc(AG_TIPO[it.tipo] || it.tipo)}${it.gratis ? " · gratis" : ""}${it.remoto ? " · remoto" : ""}${it.lugar ? " · " + esc(it.lugar) : ""}</div>
    <div class="fila"><span class="tag ${urg ? "falta" : fa.f === "cerrado" ? "" : "ok"}">${esc(fa.txt)}</span>${it.confirmado === false ? '<span class="tag">sin confirmar</span>' : ""}</div>
    <p class="ayuda" style="margin:6px 0">${esc(it.que)}</p>
    ${it.para ? `<p class="ayuda" style="margin:0 0 6px"><b>Para quién:</b> ${esc(it.para)}</p>` : ""}
    <div class="fila"><a class="btn pri peq" href="${esc(it.url)}" target="_blank" rel="noopener">Abrir</a>
      ${AG_EST.map(([k, txt]) => `<button class="chip peq" aria-pressed="${e === k}" data-accion="agenda" data-id="${esc(it.id)}" data-e="${k}">${txt}</button>`).join("")}</div>
  </div>`;
}
function seccionAgenda() {
  const todo = agendaOrdenada(); if (!todo.length) return "";
  const activos = todo.filter(x => x.fa.f !== "cerrado" && AGE[x.it.id] !== "descartado"), resto = todo.filter(x => !activos.includes(x));
  return `<h2 class="sec">Agenda: plazos, cursos y eventos</h2>
    <p class="ayuda">Ordenada por urgencia. «Sin confirmar» es una fecha prevista a partir de ediciones anteriores: compruébala en la fuente.${AG.revisado ? ` Revisada el ${fechaCorta(AG.revisado)}.` : ""}</p>
    ${activos.slice(0, 6).map(tarjetaAgenda).join("")}
    ${activos.length > 6 ? `<details class="panel"><summary>Ver ${activos.length - 6} más</summary><div>${activos.slice(6).map(tarjetaAgenda).join("")}</div></details>` : ""}
    ${resto.length ? `<details class="panel"><summary>Cerradas o descartadas (${resto.length})</summary><div>${resto.map(tarjetaAgenda).join("")}</div></details>` : ""}`;
}
const tarjetaRecurso = r => { const mine = misTec();
  return `<div class="card"><h4>${esc(r.titulo)}</h4><div class="sub">${esc(r.tipo)}${r.gratis ? " · gratis" : ""}</div>
    <p class="ayuda" style="margin:6px 0">${esc(r.por_que)}</p>
    ${r.tecnologias.length ? `<div class="fila">${r.tecnologias.map(t => `<span class="tag ${mine.has(t) ? "ok" : "falta"}">${esc(t)}</span>`).join("")}</div>` : ""}
    <a class="btn peq" href="${esc(r.url)}" target="_blank" rel="noopener">Abrir</a></div>`; };

// ------------------------------------------------------------------ YO
function promptsGenerales() {
  const falta = Object.entries(faltasGlobal()).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  return [
    ["Revisar mi LinkedIn", `Revisa mi perfil de LinkedIn como lo haría un reclutador técnico. Propón un titular, un «Acerca de» y las aptitudes clave para conseguir prácticas en IA, datos o desarrollo en León o remoto. ${REGLA}\n\n${perfilParaIA()}`],
    ["Simular una entrevista técnica", `Simula una entrevista técnica para unas prácticas de desarrollo/IA. Hazme una pregunta cada vez (Python, SQL, algoritmos, un poco de ML y de mis proyectos), espera mi respuesta y corrígeme con detalle antes de seguir. Empieza.\n\n${perfilParaIA()}`],
    ["Aprender lo que me falta", `Quiero aprender ${falta.slice(0, 3).join(", ") || "Docker y FastAPI"}, que es lo que más piden las ofertas que me interesan. Hazme un plan de 4 semanas con 5 horas por semana, con un mini proyecto práctico al final de cada semana que pueda subir a GitHub.\n\n${perfilParaIA()}`],
    ["Contestar a un rechazo", "Me han rechazado en un proceso de prácticas. Escríbeme un mensaje breve y educado para agradecerlo, pedir feedback concreto y dejar la puerta abierta para futuras oportunidades. [Empresa: …] [Puesto: …]"],
    ["Mensaje a un reclutador o a alguien de una empresa", `Escríbeme un mensaje corto de LinkedIn (máximo 300 caracteres) para alguien de [EMPRESA] preguntando por prácticas en su equipo, mencionando un proyecto mío relevante. ${REGLA}\n\n${perfilParaIA()}`],
    ["Revisar mi código antes de publicarlo", "Revisa este código como lo haría un desarrollador senior antes de que lo publique en GitHub: errores, legibilidad, seguridad (claves o datos sensibles), estructura y tests que faltan. Explícame cada cambio.\n\n[PEGA AQUÍ EL CÓDIGO]"]
  ];
}
function pintaYo() {
  PROMPTS.gen = promptsGenerales();
  const mine = [...misTec()].sort(), L = P.linkedin_mejoras || {};
  const tarjetaPerfil = MP
    ? `<p class="ayuda">Perfil cargado: <b>${esc(MP.perfil?.nombre || "sin nombre")}</b>${MP.cargado ? " · " + esc(fechaCorta(MP.cargado)) : ""}. Vive solo en este dispositivo.</p>
       <div class="acciones"><button class="btn peligro" data-accion="perfil-quitar">Quitar mi perfil</button></div>`
    : `<p class="ayuda">Ahora ves un <b>perfil de ejemplo</b>. Carga tu archivo <code>mi_perfil.json</code> (lo tienes en tu carpeta privada). Se guarda solo en este dispositivo y no se sube a internet.</p>
       <div class="acciones"><label class="btn pri" for="perfil-archivo">Elegir archivo</label><input type="file" id="perfil-archivo" accept="application/json,.json" hidden></div>
       <details class="mini"><summary>O pegar su contenido</summary>
         <textarea id="perfil-texto" aria-label="Contenido de mi_perfil.json" placeholder="Pega aquí el contenido de mi_perfil.json"></textarea>
         <div class="acciones"><button class="btn peq" data-accion="perfil-pegar">Cargar</button></div></details>`;
  $("v-yo").innerHTML = `
    <h2 class="sec" style="margin-top:4px">Mi perfil</h2>
    <div class="card">${tarjetaPerfil}</div>
    <h2 class="sec">Mis datos</h2>
    <p class="ayuda">Se guardan solo en este móvil y se usan para rellenar cartas y formularios. Nunca se suben a internet.</p>
    <div class="card">
      <label class="campo"><span>Email</span><input type="email" id="y-email" value="${esc(Y.email)}" autocomplete="email" inputmode="email"></label>
      <label class="campo"><span>Teléfono</span><input type="tel" id="y-telefono" value="${esc(Y.telefono)}" autocomplete="tel"></label>
      <label class="campo"><span>Objetivo de solicitudes por semana</span><input type="number" id="y-objetivo" min="1" max="50" value="${esc(A.objetivo)}"></label>
    </div>
    <h2 class="sec">Tecnologías que domino</h2>
    <p class="ayuda">La app las usa para decirte qué te falta en cada oferta y recomendarte proyectos. Toca una para quitarla.</p>
    <div class="card">
      <div class="chips">${mine.length ? mine.map(t => chip("data-quitar", t, t + " ×", true, "peq")).join("") : '<span class="ayuda">Aún no hay ninguna.</span>'}</div>
      <div style="display:flex;gap:8px"><input type="text" id="tec-nueva" list="tec-sugeridas" placeholder="Añadir tecnología" aria-label="Añadir tecnología" autocomplete="off" style="flex:1"><button class="btn" data-accion="tec-add">Añadir</button></div>
      <datalist id="tec-sugeridas">${D.tecnologias_conocidas.map(t => `<option value="${esc(t)}">`).join("")}</datalist>
      <details class="mini"><summary>Detectarlas pegando el texto de mi CV</summary>
        <p class="ayuda">Se analiza solo en tu navegador: no se envía ni se guarda.</p>
        <textarea id="cv-texto" aria-label="Texto del CV" placeholder="Pega aquí el texto de tu CV"></textarea>
        <div class="acciones"><button class="btn pri peq" data-accion="cv-detectar">Detectar tecnologías</button><button class="btn peq" data-accion="tec-reset">Volver a mi perfil original</button></div>
        <p class="ayuda" id="cv-res" aria-live="polite"></p>
      </details>
    </div>
    <h2 class="sec">Asistente con IA</h2>
    <p class="ayuda">Instrucciones listas con tu perfil. «Abrir en Claude» las copia y abre Claude; si no aparecen escritas, pégalas.</p>
    ${PROMPTS.gen.map(([t], i) => `<div class="card"><b>${esc(t)}</b>${botonesIA(i, "gen")}</div>`).join("")}
    <h2 class="sec">Mejora tu LinkedIn</h2>
    <div class="card">
      <b>Titular</b><pre class="bloque">${esc(L.titular)}</pre><button class="btn peq" data-accion="copiar" data-texto="${esc(L.titular)}">Copiar titular</button>
      <h3>Acerca de</h3><pre class="bloque">${esc(L.acerca_de)}</pre><button class="btn peq" data-accion="copiar" data-texto="${esc(L.acerca_de)}">Copiar «Acerca de»</button>
      <h3>Consejos</h3><ul class="req">${(L.consejos || []).map(c => `<li class="ok">${esc(c)}</li>`).join("")}</ul>
    </div>
    <h2 class="sec">README de tu perfil de GitHub</h2>
    <div class="card"><p class="ayuda">Crea un repositorio público llamado <b>${esc(P.github_usuario)}</b> y pega esto como README.md.</p>
      <pre class="bloque">${esc(P.github_readme_perfil)}</pre><button class="btn peq" data-accion="copiar" data-texto="${esc(P.github_readme_perfil)}">Copiar README</button></div>
    <h2 class="sec">Copia de seguridad</h2>
    <div class="card"><p class="ayuda">Tus candidaturas, notas y ajustes viven solo en este dispositivo. Exporta una copia de vez en cuando o para pasarlos a otro dispositivo.</p>
      <div class="acciones"><button class="btn" data-accion="exportar">Exportar copia</button>
      <label class="btn" for="importar">Importar copia</label><input type="file" id="importar" accept="application/json" hidden></div></div>
    <h2 class="sec">Sobre los datos</h2>
    <div class="card"><p class="ayuda" style="margin:0">Fuentes revisadas en la última búsqueda: ${esc(Object.entries(D.fuentes || {}).map(([k, v]) => `${k} (${v})`).join(", "))}. La búsqueda se ejecuta sola cada mañana.</p></div>`;
}

// ------------------------------------------------------------------ detección de tecnologías
function detecta(texto) {
  const t = texto.toLowerCase(), found = new Set();
  const esta = term => new RegExp("(?<![\\w])" + term.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&") + "(?![\\w])").test(t);
  D.tecnologias_conocidas.forEach(k => { if (esta(k)) found.add(k); });
  Object.entries(D.alias || {}).forEach(([a, c]) => { if (esta(a)) found.add(c); });
  return [...found];
}

// ------------------------------------------------------------------ eventos
document.addEventListener("click", e => {
  const b = e.target.closest("button, [data-ir]"); if (!b) return;
  const d = b.dataset;
  if (d.vista) return irA(d.vista);
  if (d.ir) { if ($("dlg").open) $("dlg").close(); return irA(d.ir); }
  if (d.zona) A.zona[d.zona] = !A.zona[d.zona];
  else if (d.nivel) A.nivel[d.nivel] = !A.nivel[d.nivel];
  else if (d.area) A.area = A.area.includes(d.area) ? A.area.filter(x => x !== d.area) : [...A.area, d.area];
  else if (d.extra) A[d.extra] = !A[d.extra];
  else if (d.casi) A.casi[d.casi] = !A.casi[d.casi];
  else if (d.quitar) A.tec = [...misTec()].filter(x => x !== d.quitar);
  else if (d.fcand) { filtroCand = d.fcand; return pintar(); }
  else if (d.accion) return accion(d.accion, d, b);
  else return;
  guardarAjustes(); pintar();
});
function accion(a, d, b) {
  switch (a) {
    case "reset-filtros": { const t = A.tec, ob = A.objetivo; A = Object.assign(JSON.parse(JSON.stringify(DEF)), {tec: t, objetivo: ob}); $("q").value = ""; guardarAjustes(); return pintar(); }
    case "kit": return abrirKit(d.id);
    case "agenda": { AGE[d.id] === d.e ? delete AGE[d.id] : (AGE[d.id] = d.e); grabar("agenda", AGE); return pintar(); }
    case "kit-idioma": return abrirKit(kit.id, d.en === "1");
    case "cerrar-dlg": return $("dlg").close();
    case "estado": {
      setEstado(d.id, d.e, {alternar: d.e !== "solicitada"});
      toast(estadoDe(d.id) ? `Marcada como ${EST_TXT[estadoDe(d.id)].toLowerCase()}` : "Quitada de tus candidaturas");
      if (d.cerrar) $("dlg").close();
      return pintar();
    }
    case "copiar": return copiar(d.texto);
    case "copiar-carta": return copiar($("kit-carta").value, "Carta copiada");
    case "regenerar-carta": { delete CARTAS[kit.id + (kit.en ? ":en" : ":es")]; grabar("cartas", CARTAS); return abrirKit(kit.id, kit.en); }
    case "copiar-resp": return copiar(PROMPTS.resp[+d.i][1]);
    case "ia": {
      const texto = PROMPTS[d.grupo][+d.i][1];
      copiar(texto, d.cual === "copiar" ? "Instrucciones copiadas" : "Copiado: si no aparece escrito, pégalo");
      if (d.cual !== "copiar") window.open(urlIA(texto, d.cual), "_blank", "noopener");
      return;
    }
    case "seguimiento": return copiar(textoSeguimiento(C[d.id]), "Mensaje de seguimiento copiado");
    case "entrevista": { const o = ofertaDe(d.id); const t = promptsOferta(o, esIngles(o))[2][1]; copiar(t, "Copiado: si no aparece escrito, pégalo"); window.open(urlIA(t, "claude"), "_blank", "noopener"); return; }
    case "borrar-cand": if (confirm("¿Eliminar esta candidatura y sus notas?")) { delete C[d.id]; grabar("cands", C); pintar(); } return;
    case "nueva-cand": return dialogoNuevaCand();
    case "guardar-nueva-cand": {
      const titulo = $("nc-titulo").value.trim(), empresa = $("nc-empresa").value.trim();
      if (!titulo || !empresa) { toast("Pon al menos el puesto y la empresa"); return; }
      const id = "m" + Date.now().toString(36), est = $("nc-estado").value;
      C[id] = {estado: est, historial: [{e: est, f: new Date().toISOString()}], notas: "",
               o: {titulo, empresa, url: $("nc-url").value.trim(), fuente: $("nc-fuente").value.trim() || "manual", ubicacion: "", tecnologias: [], nivel: "", area: ""}};
      grabar("cands", C); $("dlg").close(); filtroCand = "activas"; toast("Candidatura añadida"); return irA("candidaturas");
    }
    case "proy-estado": { PE[d.id] = {estado: d.e, f: new Date().toISOString()}; grabar("proyectos", PE); if (d.e === "hecho") toast("¡Hecho! Añádelo a tu CV y a LinkedIn"); return pintar(); }
    case "perfil-pegar": return cargaPerfil($("perfil-texto").value);
    case "perfil-quitar": if (!confirm("¿Quitar tu perfil de este dispositivo? Volverás a ver el perfil de ejemplo.")) return; MP = null; try { localStorage.removeItem("miperfil"); } catch (e) {} toast("Perfil quitado"); return location.reload();
    case "tec-add": return anadeTec();
    case "tec-reset": A.tec = null; guardarAjustes(); pintar(); toast("Perfil original restaurado"); return;
    case "cv-detectar": {
      const f = detecta($("cv-texto").value);
      A.tec = [...new Set([...misTec(), ...f])]; guardarAjustes(); pintar();
      $("cv-res").textContent = f.length ? `Detecté ${f.length}: ${f.join(", ")}.` : "No encontré tecnologías conocidas en ese texto.";
      return;
    }
    case "exportar": {
      const datos = {version: 1, exportado: new Date().toISOString(), ajustes: A, cands: C, datos: Y, proyectos: PE, cartas: CARTAS, agenda: AGE, miperfil: MP};
      const url = URL.createObjectURL(new Blob([JSON.stringify(datos, null, 1)], {type: "application/json"}));
      const a = document.createElement("a"); a.href = url; a.download = `work-analyse-copia-${hoyISO()}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000); toast("Copia exportada"); return;
    }
  }
}
// Nombre de archivo del CV a partir del nombre del perfil: «CV_Nombre_Apellido»
const nombreCV = () => "CV_" + String(P.nombre || "Tu_Nombre").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, "_");
function cargaPerfil(txt) {
  try {
    const d = JSON.parse(txt);
    if (!d || typeof d !== "object" || !d.perfil || typeof d.perfil.nombre !== "string") throw new Error("formato");
    MP = {perfil: d.perfil, publicar: Array.isArray(d.publicar) ? d.publicar : [], mis_tecnologias: Array.isArray(d.mis_tecnologias) ? d.mis_tecnologias : [], cargado: new Date().toISOString()};
    grabar("miperfil", MP); toast("Perfil cargado"); location.reload();
  } catch (e) { toast("Ese archivo no es un perfil válido"); }
}
function anadeTec() {
  const v = $("tec-nueva").value.trim().toLowerCase(); if (!v) return;
  A.tec = [...new Set([...misTec(), (D.alias || {})[v] || v])]; guardarAjustes(); pintar();
}
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.id === "tec-nueva") { e.preventDefault(); anadeTec(); } });
document.addEventListener("input", e => {
  const t = e.target;
  if (t.id === "q") return pintaLista();
  if (t.id === "min") { A.min = +t.value; $("min-v").textContent = A.min; guardarAjustes(); return pintaLista(); }
  if (t.id === "kit-carta") { CARTAS[kit.id + (kit.en ? ":en" : ":es")] = t.value; return grabar("cartas", CARTAS); }
  if (t.id === "y-email" || t.id === "y-telefono") { Y[t.id.slice(2)] = t.value.trim(); return grabar("datos", Y); }
  if (t.id === "y-objetivo") { A.objetivo = Math.max(1, +t.value || 5); return guardarAjustes(); }
  if (t.dataset.notas) { C[t.dataset.notas].notas = t.value; return grabar("cands", C); }
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "orden") { A.orden = t.value; guardarAjustes(); return pintaLista(); }
  if (t.dataset.cambiaEstado) { setEstado(t.dataset.cambiaEstado, t.value); toast(`Ahora: ${EST_TXT[t.value].toLowerCase()}`); return pintar(); }
  if (t.id === "perfil-archivo" && t.files[0]) return t.files[0].text().then(cargaPerfil).catch(() => toast("No pude leer el archivo"));
  if (t.id === "importar" && t.files[0]) {
    t.files[0].text().then(txt => {
      const d = JSON.parse(txt);
      if (!d || d.version !== 1) throw new Error("formato");
      if (!confirm("Esto sustituirá tus candidaturas, notas y ajustes de este dispositivo por los de la copia. ¿Continuar?")) return;
      A = Object.assign(JSON.parse(JSON.stringify(DEF)), d.ajustes); C = d.cands || {}; Y = d.datos || {}; PE = d.proyectos || {}; CARTAS = d.cartas || {}; AGE = d.agenda || {}; if (d.miperfil) { MP = d.miperfil; grabar("miperfil", MP); }
      guardarAjustes(); grabar("cands", C); grabar("datos", Y); grabar("proyectos", PE); grabar("cartas", CARTAS); grabar("agenda", AGE);
      toast("Copia importada"); d.miperfil ? location.reload() : pintar();
    }).catch(() => toast("Ese archivo no es una copia válida"));
  }
});

// ------------------------------------------------------------------ arranque
const cargar = (url, def) => fetch(url, {cache: "no-store"}).then(r => r.ok ? r.json() : def).catch(() => def);
Promise.all([cargar("data/ofertas.json", null), cargar("data/perfil.json", P), cargar("data/proyectos.json", PR), cargar("data/recursos.json", R), cargar("data/agenda.json", AG)])
  .then(([of, perfil, proy, rec, ag]) => {
    AG = ag && Array.isArray(ag.items) ? ag : {items: []};
    P = MP?.perfil ?? perfil; PR = {publicar: MP?.publicar ?? proy.publicar ?? [], nuevos: proy.nuevos ?? []}; R = rec;
    if (of) {
      D = Object.assign({tecnologias_conocidas: [], alias: {}, mis_tecnologias: []}, of);
      D.ofertas = (D.ofertas || []).map(o => Object.assign({tecnologias: [], avisos: [], a_favor: [], motivos: [], zona: "remoto", descartada: null}, o));
      OF = new Map(D.ofertas.map(o => [o.id, o]));
      const f = new Date(D.generado), desc = Object.values(D.descartes || {}).reduce((a, b) => a + b, 0);
      $("meta").textContent = `${D.leidas} ofertas revisadas · ${desc} descartadas por requisitos · actualizado ${f.toLocaleDateString("es-ES", {day: "numeric", month: "short"})} ${f.toLocaleTimeString("es-ES", {hour: "2-digit", minute: "2-digit"})}`;
    } else $("meta").textContent = "No se pudieron cargar las ofertas. Revisa tu conexión.";
    // Migra el seguimiento de la versión anterior (clave «estado»)
    const viejo = leer("estado", null);
    if (viejo) {
      Object.entries(viejo).forEach(([id, e]) => { const o = OF.get(id); if (e !== "pendiente" && o && !C[id]) C[id] = {estado: e, historial: [{e, f: new Date().toISOString()}], notas: "", o: snapshot(o)}; });
      grabar("cands", C); try { localStorage.removeItem("estado"); } catch (e) {}
    }
    const nuevas = D.ofertas.filter(esNueva).length;
    if (nuevas && "setAppBadge" in navigator) navigator.setAppBadge(nuevas).catch(() => {});
    grabar("vistas", D.ofertas.map(o => o.id));
    irA(["hoy", "ofertas", "candidaturas", "crecer", "yo"].includes(location.hash.slice(1)) ? location.hash.slice(1) : vista);
  });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
