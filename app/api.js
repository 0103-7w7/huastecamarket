// HuastecaMarket · operaciones de la API sobre PostgreSQL (Supabase).
// Cada función valida, ejecuta SQL con PARÁMETROS ($1, $2...) y devuelve un
// objeto. El campo "operacion" muestra el SQL que se ejecutó.
const { pool } = require("./bd");

class ErrorApi extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

// Estados de pedido que cuentan como venta
const VENTA = "('pagado','en_preparacion','enviado','entregado')";
const MAX_INT = 2147483647;

// ------------------------------------------------------------ validación
function texto(valor, campo, { obligatorio = false, max = 255 } = {}) {
  if (valor !== undefined && valor !== null && typeof valor !== "string" && valor !== "") {
    throw new ErrorApi(400, "El campo " + campo + " debe ser texto");
  }
  const t = typeof valor === "string" ? valor.trim() : "";
  if (!t) {
    if (obligatorio) throw new ErrorApi(400, "Falta el campo " + campo);
    return undefined;
  }
  if (t.length > max) {
    throw new ErrorApi(400, "El campo " + campo + " admite máximo " + max + " caracteres");
  }
  return t;
}

function numero(valor, campo, { obligatorio = false, min = 0, max = 9999999, entero = false } = {}) {
  if (valor === undefined || valor === null ||
      (typeof valor === "string" && valor.trim() === "")) {
    if (obligatorio) throw new ErrorApi(400, "Falta el campo " + campo);
    return undefined;
  }
  if (typeof valor !== "number" && typeof valor !== "string") {
    throw new ErrorApi(400, "El campo " + campo + " debe ser un número");
  }
  const n = Number(valor);
  if (!Number.isFinite(n)) throw new ErrorApi(400, "El campo " + campo + " debe ser un número");
  if (entero && !Number.isInteger(n)) {
    throw new ErrorApi(400, "El campo " + campo + " debe ser un entero");
  }
  if (n < min || n > max) {
    throw new ErrorApi(400, "El campo " + campo + " debe estar entre " + min + " y " + max);
  }
  return entero ? n : Math.round(n * 100) / 100;
}

const idRef = (v, campo, obligatorio = false) =>
  numero(v, campo, { obligatorio, min: 1, max: MAX_INT, entero: true });

function entero(valor, defecto, minimo, maximo) {
  const n = parseInt(valor, 10);
  if (Number.isNaN(n)) return defecto;
  return Math.min(Math.max(n, minimo), maximo);
}

// Escapa % _ \ para que la búsqueda sea texto literal dentro de ILIKE
function escapar(t) {
  return t.replace(/[\\%_]/g, "\\$&");
}

// ------------------------------------------------------------ consultas
// Ejecuta una consulta y la anota en "ops" para mostrarla en la página
async function consultar(ops, sql, params = []) {
  ops.push(sql.replace(/\s+/g, " ").trim()
    + (params.length ? "   -- parámetros: " + JSON.stringify(params) : ""));
  return pool.query(sql, params);
}

async function validarReferencia(ops, tabla, id, etiqueta) {
  const r = await consultar(ops, "SELECT 1 FROM public." + tabla + " WHERE id = $1", [id]);
  if (!r.rowCount) throw new ErrorApi(400, "No existe " + etiqueta + " " + id);
}

// Traduce errores de PostgreSQL a códigos HTTP
function traducir(e) {
  if (e instanceof ErrorApi) return e;
  switch (e.code) {
    case "23505": return new ErrorApi(409, "Ya existe un registro con ese valor único");
    case "23503": return new ErrorApi(409, "Operación rechazada: hay datos relacionados");
    case "23514": return new ErrorApi(400, "Un valor no cumple las reglas de la base");
    case "22P02":
    case "22003": return new ErrorApi(400, "Un valor tiene formato inválido o fuera de rango");
    default: return e;
  }
}

// ------------------------------------------------------------ GET /api/salud
async function salud() {
  const ops = [];
  const inicio = Date.now();
  await consultar(ops, "SELECT 1");
  const latenciaMs = Date.now() - inicio;
  const r = await consultar(ops,
    "SELECT current_database() AS bd, (SELECT COUNT(*)::int FROM public.productos) AS productos");
  return { ok: true, baseDatos: r.rows[0].bd, latenciaMs,
           productos: r.rows[0].productos, operacion: ops };
}

// ------------------------------------------------- catálogos para los <select>
async function categorias() {
  const ops = [];
  const r = await consultar(ops, `
    SELECT c.id, c.nombre, COUNT(p.id)::int AS productos
    FROM public.categorias c
    LEFT JOIN public.productos p ON p.categoria_id = c.id
    GROUP BY c.id, c.nombre
    ORDER BY c.nombre`);
  return { categorias: r.rows, operacion: ops };
}

async function vendedores() {
  const ops = [];
  const r = await consultar(ops, `
    SELECT v.id, v.nombre_negocio, v.localidad
    FROM public.perfiles_vendedor v
    ORDER BY v.nombre_negocio`);
  return { vendedores: r.rows, operacion: ops };
}

// ------------------------------------------------------- GET /api/productos
async function listarProductos(q) {
  const ops = [];
  const cond = [];
  const par = [];
  const filtrar = (sql, valor) => {
    par.push(valor);
    cond.push(sql.replaceAll("{n}", "$" + par.length));
  };

  const categoria = idRef(q.get("categoria"), "categoria");
  const vendedor = idRef(q.get("vendedor"), "vendedor");
  const activo = texto(q.get("activo"), "activo", { max: 5 });
  const buscar = texto(q.get("q"), "q", { max: 60 });

  if (categoria !== undefined) filtrar("p.categoria_id = {n}", categoria);
  if (vendedor !== undefined) filtrar("p.vendedor_id = {n}", vendedor);
  if (activo !== undefined) {
    if (!["true", "false"].includes(activo)) {
      throw new ErrorApi(400, "activo debe ser true o false");
    }
    filtrar("p.activo = {n}", activo === "true");
  }
  if (buscar) {
    filtrar("(p.nombre ILIKE {n} OR p.descripcion ILIKE {n})", "%" + escapar(buscar) + "%");
  }

  const donde = cond.length ? "WHERE " + cond.join(" AND ") : "";
  const limite = entero(q.get("limite"), 10, 1, 50);
  const pagina = entero(q.get("pagina"), 1, 1, 10000);
  const salto = (pagina - 1) * limite;

  const desde = `
    FROM public.productos p
    JOIN public.categorias c ON c.id = p.categoria_id
    JOIN public.perfiles_vendedor v ON v.id = p.vendedor_id
    ${donde}`;

  const total = (await consultar(ops, "SELECT COUNT(*)::int AS total " + desde, par))
    .rows[0].total;

  const r = await consultar(ops, `
    SELECT p.id, p.nombre, p.precio::float8 AS precio, p.stock, p.unidad_medida, p.activo,
           c.id AS categoria_id, c.nombre AS categoria,
           v.id AS vendedor_id, v.nombre_negocio AS vendedor
    ${desde}
    ORDER BY p.nombre, p.id
    LIMIT $${par.length + 1} OFFSET $${par.length + 2}`,
    [...par, limite, salto]);

  return { pagina, limite, total, paginas: Math.max(1, Math.ceil(total / limite)),
           productos: r.rows, operacion: ops };
}

// ------------------------------------------------- GET /api/productos/:id
async function verProducto(id) {
  const ops = [];
  const r = await consultar(ops, `
    SELECT p.id, p.nombre, p.descripcion, p.precio::float8 AS precio, p.stock,
           p.unidad_medida, p.activo, p.fecha_creacion,
           p.categoria_id, c.nombre AS categoria,
           p.vendedor_id, v.nombre_negocio AS vendedor, v.localidad, v.estado_republica,
           COALESCE((SELECT SUM(dp.cantidad)
                     FROM public.detalle_pedidos dp
                     JOIN public.pedidos pe ON pe.id = dp.pedido_id
                     WHERE dp.producto_id = p.id AND pe.estado IN ${VENTA}), 0)::int
             AS unidades_vendidas
    FROM public.productos p
    JOIN public.categorias c ON c.id = p.categoria_id
    JOIN public.perfiles_vendedor v ON v.id = p.vendedor_id
    WHERE p.id = $1`, [id]);
  if (!r.rowCount) throw new ErrorApi(404, "No existe el producto " + id);
  return { producto: r.rows[0], operacion: ops };
}

// ------------------------------------------------ POST /api/productos
async function crearProducto(datos) {
  const ops = [];
  const nombre = texto(datos.nombre, "nombre", { obligatorio: true, max: 150 });
  const descripcion = texto(datos.descripcion, "descripcion", { max: 2000 }) || null;
  const precio = numero(datos.precio, "precio", { obligatorio: true });
  const stock = numero(datos.stock, "stock", { max: 1000000, entero: true }) ?? 0;
  const unidad = texto(datos.unidadMedida, "unidadMedida", { max: 30 }) || "pieza";
  const categoriaId = idRef(datos.categoriaId, "categoriaId", true);
  const vendedorId = idRef(datos.vendedorId, "vendedorId", true);

  await validarReferencia(ops, "categorias", categoriaId, "la categoría");
  await validarReferencia(ops, "perfiles_vendedor", vendedorId, "el vendedor");

  const r = await consultar(ops, `
    INSERT INTO public.productos
      (vendedor_id, categoria_id, nombre, descripcion, precio, stock, unidad_medida)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    RETURNING id, nombre, precio::float8 AS precio, stock, unidad_medida, activo`,
    [vendedorId, categoriaId, nombre, descripcion, precio, stock, unidad]);
  return { producto: r.rows[0], operacion: ops };
}

// ------------------------------------------------ PATCH /api/productos/:id
async function modificarProducto(id, datos) {
  const ops = [];
  const sets = [];
  const par = [];
  // Los nombres de columna salen del código, nunca del usuario
  const poner = (col, valor) => { par.push(valor); sets.push(col + " = $" + par.length); };

  const nombre = texto(datos.nombre, "nombre", { max: 150 });
  if (nombre !== undefined) poner("nombre", nombre);
  const descripcion = texto(datos.descripcion, "descripcion", { max: 2000 });
  if (descripcion !== undefined) poner("descripcion", descripcion);
  const precio = numero(datos.precio, "precio");
  if (precio !== undefined) poner("precio", precio);
  const stock = numero(datos.stock, "stock", { max: 1000000, entero: true });
  if (stock !== undefined) poner("stock", stock);
  const unidad = texto(datos.unidadMedida, "unidadMedida", { max: 30 });
  if (unidad !== undefined) poner("unidad_medida", unidad);

  if (datos.activo !== undefined) {
    if (typeof datos.activo !== "boolean") {
      throw new ErrorApi(400, "activo debe ser true o false");
    }
    poner("activo", datos.activo);
  }
  const categoriaId = idRef(datos.categoriaId, "categoriaId");
  if (categoriaId !== undefined) {
    await validarReferencia(ops, "categorias", categoriaId, "la categoría");
    poner("categoria_id", categoriaId);
  }
  const vendedorId = idRef(datos.vendedorId, "vendedorId");
  if (vendedorId !== undefined) {
    await validarReferencia(ops, "perfiles_vendedor", vendedorId, "el vendedor");
    poner("vendedor_id", vendedorId);
  }

  if (!sets.length) throw new ErrorApi(400, "No enviaste ningún campo para modificar");

  par.push(id);
  const r = await consultar(ops,
    "UPDATE public.productos SET " + sets.join(", ") + " WHERE id = $" + par.length
    + " RETURNING id", par);
  if (!r.rowCount) throw new ErrorApi(404, "No existe el producto " + id);
  return { modificados: r.rowCount, operacion: ops };
}

// ------------------------------------------------ DELETE /api/productos/:id
async function eliminarProducto(id) {
  const ops = [];
  const r1 = await consultar(ops,
    "SELECT COUNT(*)::int AS n FROM public.detalle_pedidos WHERE producto_id = $1", [id]);
  const n = r1.rows[0].n;
  if (n > 0) {
    throw new ErrorApi(409, "No se puede eliminar: aparece en " + n
      + " renglones de pedidos. Márcalo como inactivo (activo = false).");
  }
  const r = await consultar(ops, "DELETE FROM public.productos WHERE id = $1", [id]);
  if (!r.rowCount) throw new ErrorApi(404, "No existe el producto " + id);
  return { eliminados: r.rowCount, operacion: ops };
}

// ------------------------------------- GET /api/reportes/ventas-categoria
// Ingresos por categoría: el cálculo (JOIN, SUM, GROUP BY y el porcentaje con
// función de ventana) lo hace PostgreSQL; el navegador solo recibe el resumen.
async function reporteVentas(q) {
  const ops = [];
  const par = [];
  let filtro = "";
  const vendedor = idRef(q.get("vendedor"), "vendedor");
  if (vendedor !== undefined) {
    par.push(vendedor);
    filtro = " AND pr.vendedor_id = $1";
  }
  const r = await consultar(ops, `
    SELECT c.id, c.nombre AS categoria,
           COUNT(DISTINCT pe.id)::int AS pedidos,
           SUM(dp.cantidad)::int AS unidades,
           SUM(dp.cantidad * dp.precio_unitario)::float8 AS ingresos,
           ROUND(100 * SUM(dp.cantidad * dp.precio_unitario)
                 / SUM(SUM(dp.cantidad * dp.precio_unitario)) OVER (), 1)::float8
             AS participacion
    FROM public.categorias c
    JOIN public.productos pr ON pr.categoria_id = c.id
    JOIN public.detalle_pedidos dp ON dp.producto_id = pr.id
    JOIN public.pedidos pe ON pe.id = dp.pedido_id
    WHERE pe.estado IN ${VENTA}${filtro}
    GROUP BY c.id, c.nombre
    ORDER BY ingresos DESC`, par);
  return { vendedor: vendedor ?? null, categorias: r.rows, operacion: ops };
}

module.exports = { ErrorApi, traducir, salud, categorias, vendedores,
  listarProductos, verProducto, crearProducto, modificarProducto,
  eliminarProducto, reporteVentas };