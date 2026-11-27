// HuastecaMarket · login y perfil.
// Estas rutas NO devuelven el campo "operacion": no se expone SQL ni datos internos.
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { pool } = require("./bd");
const { ErrorApi } = require("./api");

// La llave que firma los tokens viene de un secreto, nunca del código
const SECRETO = process.env.JWT_SECRET;
if (!SECRETO || SECRETO.length < 32) {
  console.error("Falta JWT_SECRET (mínimo 32 caracteres): revisa tus secretos.");
  process.exit(1);
}

// ---- Bloqueo por intentos fallidos: 5 fallos por correo en 15 minutos
const MAX_INTENTOS = 5;
const VENTANA_MS = 15 * 60 * 1000;
const fallos = new Map();   // correo -> { n, desde }

function minutosDeBloqueo(clave) {
  const f = fallos.get(clave);
  if (!f) return 0;
  const resta = VENTANA_MS - (Date.now() - f.desde);
  if (resta <= 0) {
    fallos.delete(clave);
    return 0;
  }
  return f.n >= MAX_INTENTOS ? Math.ceil(resta / 60000) : 0;
}

function registrarFallo(clave) {
  if (fallos.size > 10000) fallos.clear();   // evita que el mapa crezca sin límite
  const f = fallos.get(clave);
  if (!f || Date.now() - f.desde > VENTANA_MS) {
    fallos.set(clave, { n: 1, desde: Date.now() });
  } else {
    f.n++;
  }
}

// Limpieza periódica de registros vencidos
setInterval(() => {
  const ahora = Date.now();
  for (const [k, f] of fallos) if (ahora - f.desde > VENTANA_MS) fallos.delete(k);
}, 10 * 60 * 1000).unref();

// Hash de relleno: si el correo no existe, se compara contra este para que la
// respuesta tarde lo mismo y no se pueda saber qué correos están registrados.
const HASH_FALSO = bcrypt.hashSync("clave-que-no-existe", 10);

// ------------------------------------------------------- POST /api/auth/login
async function login(datos) {
  if (typeof datos.email !== "string" || typeof datos.password !== "string") {
    throw new ErrorApi(400, "El correo y la contraseña deben ser texto");
  }
  const email = datos.email.trim().toLowerCase();
  const clave = datos.password;
  if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ErrorApi(400, "El correo no tiene un formato válido");
  }
  // bcrypt solo usa los primeros 72 bytes: se rechaza lo que exceda
  if (!clave || Buffer.byteLength(clave) > 72) {
    throw new ErrorApi(400, "La contraseña no es válida");
  }

  const espera = minutosDeBloqueo(email);
  if (espera > 0) {
    throw new ErrorApi(429, "Demasiados intentos fallidos. Intenta de nuevo en "
      + espera + " minuto(s).");
  }

  // Consulta con parámetro ($1): el correo nunca se pega al texto del SQL
  const r = await pool.query(
    "SELECT id, nombre, contrasena_hash, rol FROM public.usuarios WHERE lower(email) = $1",
    [email]);
  const u = r.rows[0];

  const correcta = await bcrypt.compare(clave, u ? u.contrasena_hash : HASH_FALSO);
  if (!u || !correcta) {
    registrarFallo(email);
    console.warn("[auth] intento de acceso fallido");
    // Mismo mensaje exista o no el correo
    throw new ErrorApi(401, "Correo o contraseña incorrectos");
  }

  fallos.delete(email);
  const token = jwt.sign({ sub: u.id, rol: u.rol }, SECRETO,
    { algorithm: "HS256", expiresIn: "1h" });
  return { token, usuario: { id: u.id, nombre: u.nombre, rol: u.rol }, expiraEnMin: 60 };
}

// ------------------------------------------------ valida el token de la petición
function autenticar(req) {
  const m = (req.headers.authorization || "").match(/^Bearer (\S+)$/);
  if (!m) throw new ErrorApi(401, "Inicia sesión para continuar");
  try {
    // Solo se acepta HS256: evita tokens sin firma o con otro algoritmo
    return jwt.verify(m[1], SECRETO, { algorithms: ["HS256"] });
  } catch (e) {
    throw new ErrorApi(401, "La sesión no es válida o expiró");
  }
}

// -------------------------------------------------------- GET /api/auth/perfil
async function perfil(req) {
  const sesion = autenticar(req);
  const r = await pool.query(
    `SELECT id, nombre, email, telefono, rol, fecha_registro
     FROM public.usuarios WHERE id = $1`, [sesion.sub]);
  if (!r.rowCount) throw new ErrorApi(401, "La sesión no es válida o expiró");
  const u = r.rows[0];

  // Resumen según el rol (nunca se envía el hash de la contraseña)
  let extra = null;
  if (u.rol === "vendedor") {
    const v = await pool.query(
      `SELECT v.nombre_negocio, v.localidad, v.estado_republica,
              (SELECT COUNT(*)::int FROM public.productos p
               WHERE p.vendedor_id = v.id AND p.activo) AS productos_activos
       FROM public.perfiles_vendedor v WHERE v.usuario_id = $1`, [u.id]);
    extra = { tipo: "vendedor", ...(v.rows[0] || {}) };
  } else if (u.rol === "comprador") {
    const p = await pool.query(
      `SELECT COUNT(*)::int AS pedidos, COALESCE(SUM(total), 0)::float8 AS gastado
       FROM public.pedidos WHERE comprador_id = $1 AND estado <> 'cancelado'`, [u.id]);
    extra = { tipo: "comprador", ...p.rows[0] };
  } else {
    const a = await pool.query(
      `SELECT (SELECT COUNT(*)::int FROM public.usuarios) AS usuarios,
              (SELECT COUNT(*)::int FROM public.productos) AS productos`);
    extra = { tipo: "admin", ...a.rows[0] };
  }
  return { usuario: u, extra };
}

module.exports = { login, perfil };