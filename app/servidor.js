// HuastecaMarket · servidor web y API REST.
const http = require("http");
const fs = require("fs");
const path = require("path");
const api = require("./api");
const auth = require("./auth");
const { pool, cerrar } = require("./bd");

const PUERTO = process.env.PORT || 3000;
const WEB = path.join(__dirname, "..", "docs");
const ORIGEN_WEB = process.env.ORIGEN_WEB || "";
const SOLO_LECTURA = process.env.SOLO_LECTURA === "true";

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8"
};

// 1) Archivos de la carpeta docs/
function archivoWeb(ruta, res) {
  const nombre = ruta === "/" ? "index.html" : path.normalize(ruta);
  const archivo = path.join(WEB, nombre);
  if (!archivo.startsWith(WEB)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(archivo, (e, contenido) => {
    if (e) {
      res.writeHead(404);
      return res.end("No encontrado");
    }
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(archivo)] || "text/plain" });
    res.end(contenido);
  });
}

// CORS: permite que la página de GitHub Pages llame a esta API
function cors(req, res) {
  if (ORIGEN_WEB && req.headers.origin === ORIGEN_WEB) {
    res.setHeader("Access-Control-Allow-Origin", ORIGEN_WEB);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Vary", "Origin");
  }
}

// Lee el cuerpo JSON de un POST o PATCH (máximo 100 KB)
async function leerJSON(req) {
  req.setEncoding("utf8");
  let cuerpo = "";
  for await (const parte of req) {
    cuerpo += parte;
    if (cuerpo.length > 100000) {
      throw new api.ErrorApi(413, "La petición es demasiado grande");
    }
  }
  let obj;
  try {
    obj = JSON.parse(cuerpo || "{}");
  } catch (e) {
    throw new api.ErrorApi(400, "El cuerpo no es JSON válido");
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw new api.ErrorApi(400, "El cuerpo debe ser un objeto JSON");
  }
  return obj;
}

// 2) Rutas de la API: método HTTP + ruta -> operación
async function rutaApi(req, ruta, q) {
  const m = req.method;
  const id = (ruta.match(/^\/api\/productos\/(\d+)$/) || [])[1];

  // En la API pública solo se permite leer... y entrar con el login
  if (SOLO_LECTURA && m !== "GET" && ruta !== "/api/auth/login") {
    throw new api.ErrorApi(403, "Esta API pública es de solo lectura");
  }

  // Autenticación
  if (m === "POST" && ruta === "/api/auth/login") return auth.login(await leerJSON(req));
  if (m === "GET" && ruta === "/api/auth/perfil") return auth.perfil(req);

  // Productos y reportes
  if (m === "GET" && (ruta === "/api/salud" || ruta === "/api/proyecto")) return api.salud();
  if (m === "GET" && ruta === "/api/categorias") return api.categorias();
  if (m === "GET" && ruta === "/api/vendedores") return api.vendedores();
  if (m === "GET" && ruta === "/api/productos") return api.listarProductos(q);
  if (m === "POST" && ruta === "/api/productos") {
    return [201, await api.crearProducto(await leerJSON(req))];
  }
  if (id && m === "GET") return api.verProducto(id);
  if (id && m === "PATCH") return api.modificarProducto(id, await leerJSON(req));
  if (id && m === "DELETE") return api.eliminarProducto(id);
  if (m === "GET" && ruta === "/api/reportes/ventas-categoria") return api.reporteVentas(q);

  throw new api.ErrorApi(404, "Ruta no encontrada: " + m + " " + ruta);
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const ruta = url.pathname;

  if (!ruta.startsWith("/api/")) return archivoWeb(ruta, res);

  cors(req, res);
  // Las respuestas de la API no se guardan en caché y no se reinterpretan
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method === "OPTIONS") {   // petición previa (preflight) del navegador
    res.writeHead(204);
    return res.end();
  }

  let codigo = 200;
  let respuesta;
  try {
    respuesta = await rutaApi(req, ruta, url.searchParams);
    if (Array.isArray(respuesta)) [codigo, respuesta] = respuesta;
  } catch (e) {
    const err = api.traducir(e);
    if (err instanceof api.ErrorApi) {
      codigo = err.codigo;
      respuesta = { error: err.message };
    } else {
      codigo = 500;
      respuesta = { error: "Error interno del servidor" };
      console.error("Error:", e.message);
    }
  }
  res.writeHead(codigo, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(respuesta));
});

// Conecta con la base ANTES de aceptar peticiones
pool.query("SELECT 1")
  .then(() => {
    servidor.listen(PUERTO, () => {
      console.log("HuastecaMarket en el puerto " + PUERTO
        + (SOLO_LECTURA ? " (solo lectura)" : ""));
    });
  })
  .catch(e => {
    console.error("No se pudo conectar con la base: " + e.message);
    process.exit(1);
  });

for (const senal of ["SIGINT", "SIGTERM"]) {
  process.on(senal, async () => {
    await cerrar();
    process.exit(0);
  });
}