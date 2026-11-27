// HuastecaMarket · funciones comunes de las páginas.
// Las páginas NO se conectan a la base: CONSUMEN la API REST con fetch.

const API_BASE = location.hostname.endsWith("github.io")
  ? "https://TU-SERVICIO.onrender.com"
  : "";

// ---- Sesión: el token vive en sessionStorage (se borra al cerrar la pestaña)
const CLAVE_SESION = "hm_sesion";

function leerSesion() {
  try { return JSON.parse(sessionStorage.getItem(CLAVE_SESION)); } catch (e) { return null; }
}
function guardarSesion(token, usuario) {
  try { sessionStorage.setItem(CLAVE_SESION, JSON.stringify({ token, usuario })); } catch (e) {}
}
function cerrarSesion() {
  try { sessionStorage.removeItem(CLAVE_SESION); } catch (e) {}
}

// Llama a la API y devuelve el JSON; si hay error, lanza su mensaje.
// conToken = true agrega el encabezado Authorization (solo donde hace falta).
async function api(ruta, metodo = "GET", datos, conToken = false) {
  const opciones = { method: metodo, headers: {} };
  if (datos) {
    opciones.headers["Content-Type"] = "application/json";
    opciones.body = JSON.stringify(datos);
  }
  if (conToken) {
    const s = leerSesion();
    if (s && s.token) opciones.headers["Authorization"] = "Bearer " + s.token;
  }
  let r;
  try {
    r = await fetch(API_BASE + "/api" + ruta, opciones);
  } catch (e) {
    throw new Error("Sin conexión con el servidor: revisa que la API esté corriendo.");
  }
  const json = await r.json().catch(() => ({}));
  if (r.status === 401 && conToken) cerrarSesion();   // token vencido o inválido
  if (!r.ok) throw new Error(json.error || "Error HTTP " + r.status);
  return json;
}

// Crea un elemento HTML con clase y texto (textContent: nunca interpreta HTML)
function el(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto !== undefined && texto !== null) e.textContent = texto;
  return e;
}

function aviso(contenedor, texto, tipo = "") {
  contenedor.textContent = "";
  if (texto) contenedor.append(el("div", "aviso " + tipo, texto));
}

// Muestra el SQL que ejecutó la API (las páginas de login y perfil no lo usan)
function verOperacion(contenedor, lineas) {
  contenedor.textContent = "";
  const d = el("details");
  d.append(el("summary", null, "Operación en PostgreSQL (" + lineas.length + ")"));
  d.append(el("pre", null, lineas.join("\n\n")));
  contenedor.append(d);
}

const dinero = n => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n);

function llenar(select, lista, etiqueta, todos) {
  select.textContent = "";
  if (todos) select.append(new Option(todos, ""));
  for (const x of lista) select.append(new Option(etiqueta(x), x.id));
}

async function cargarCatalogos(selCategoria, selVendedor, todasCat, todosVend) {
  const [c, v] = await Promise.all([api("/categorias"), api("/vendedores")]);
  if (selCategoria) llenar(selCategoria, c.categorias, x => x.nombre + " (" + x.productos + ")", todasCat);
  if (selVendedor) llenar(selVendedor, v.vendedores, x => x.nombre_negocio + " · " + x.localidad, todosVend);
}

// Menú superior: enlaces, estado de la conexión y sesión
function menu(actual) {
  const nav = el("nav");
  nav.append(el("b", null, "HuastecaMarket"));
  for (const [pagina, texto] of [["index.html", "Productos"], ["reporte.html", "Reporte"]]) {
    const a = el("a", null, texto);
    a.href = pagina;
    if (pagina === actual) a.setAttribute("aria-current", "page");
    nav.append(a);
  }
  const estado = el("span", null, "Conectando...");
  estado.id = "estado";
  nav.append(estado);

  const sesion = leerSesion();
  if (sesion && sesion.usuario) {
    const a = el("a", null, sesion.usuario.nombre);
    a.href = "perfil.html";
    if (actual === "perfil.html") a.setAttribute("aria-current", "page");
    const salir = el("button", null, "Salir");
    salir.type = "button";
    salir.addEventListener("click", () => { cerrarSesion(); location.href = "login.html"; });
    nav.append(a, salir);
  } else {
    const a = el("a", null, "Iniciar sesión");
    a.href = "login.html";
    if (actual === "login.html") a.setAttribute("aria-current", "page");
    nav.append(a);
  }

  const header = el("header");
  header.append(nav);
  document.body.prepend(header);

  // Render gratis se duerme: si tarda, avisa que está despertando
  const espera = setTimeout(() => {
    estado.textContent = "Despertando el servidor (puede tardar ~1 min)...";
  }, 3000);
  api("/salud")
    .then(s => { estado.textContent = "● " + s.baseDatos + " · " + s.latenciaMs + " ms"; })
    .catch(e => { estado.textContent = "● Sin conexión"; estado.title = e.message; })
    .finally(() => clearTimeout(espera));
}