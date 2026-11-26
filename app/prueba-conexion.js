// Prueba rápida: conecta, mide la latencia y lista lo que ve el usuario de la API.
const { pool, cerrar } = require("./bd");

async function probar() {
  const inicio = Date.now();
  await pool.query("SELECT 1");
  const ms = Date.now() - inicio;
  const r = await pool.query("SELECT current_database() AS bd, current_user AS usuario");
  console.log("Conectado a " + r.rows[0].bd + " como " + r.rows[0].usuario + " en " + ms + " ms");

  const t = await pool.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1");
  console.log("Tablas visibles: " + t.rows.map(x => x.table_name).join(", "));

  const n = await pool.query("SELECT COUNT(*)::int AS total FROM public.productos");
  console.log("Productos: " + n.rows[0].total);
}

probar()
  .catch(e => console.error("No se pudo conectar: " + e.message))
  .finally(cerrar);