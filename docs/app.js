// HuastecaMarket · funciones comunes de las páginas.
// Las páginas NO se conectan a la base: CONSUMEN la API REST con fetch.

// En GitHub Pages llama a la API de Render; en Codespaces usa el mismo servidor.
const API_BASE = location.hostname.endsWith("github.io")
  ? "https://TU-SERVICIO.onrender.com"
  : "";

// Llama a la API y devuelve el JSON; si hay error, lanza su mensaje
async function api(ruta, metodo = "GET", datos) {
  const opciones = { method: metodo, headers: {} };
  if (datos) {
    opciones.headers["Content-Type"] = "application/json";
    opciones.body = JSON.stringify(datos);
  }
  let r;
  try {
    r = await fetch(API_BASE + "/api" + ruta, opciones);
  } catch (e) {
    throw new Error("Sin conexión con el servidor: revisa que la API esté corriendo.");
  }
  const json = await r.json().catch(() => ({}));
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

// Muestra el SQL que ejecutó la API
function verOperacion(contenedor, lineas) {
  contenedor.textContent = "";
  const d = el("details");
  d.append(el("summary", null, "Operación en PostgreSQL (" + lineas.length + ")"));
  d.append(el("pre", null, lineas.join("\n\n")));
  contenedor.append(d);
}

const dinero = n => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n);

// Llena un <select>; "todos" es el texto de la opción vacía (o null para no ponerla)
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

// Menú superior y estado de la conexión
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