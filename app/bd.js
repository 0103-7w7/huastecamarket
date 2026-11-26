// HuastecaMarket · conexión con PostgreSQL (Supabase).
// La cadena de conexión NO va en el código: se lee de DATABASE_URL.
const { Pool } = require("pg");

const URL_BD = process.env.DATABASE_URL;
if (!URL_BD) {
  console.error("Falta la variable DATABASE_URL: revisa tus secretos.");
  process.exit(1);
}

// UN solo pool para toda la aplicación: reutiliza las conexiones abiertas.
const pool = new Pool({
  connectionString: URL_BD,
  max: 10,                        // máximo de conexiones simultáneas
  connectionTimeoutMillis: 5000,  // si en 5 s no conecta, marca error
  idleTimeoutMillis: 30000,       // cierra conexiones ociosas
  // Supabase exige SSL. rejectUnauthorized:false cifra pero no verifica el
  // certificado; para verificarlo, descarga el certificado CA en Supabase.
  ssl: { rejectUnauthorized: false }
});

// Un error en una conexión ociosa no debe tumbar el servidor
pool.on("error", e => console.error("Error en el pool:", e.message));

async function cerrar() {
  await pool.end();
}

module.exports = { pool, cerrar };