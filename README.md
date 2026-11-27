# HuastecaMarket — API y aplicación web

API REST en Node.js que conecta la base de datos del proyecto (PostgreSQL en Supabase) con una aplicación web, siguiendo una arquitectura de tres capas:

```
Página (HTML/CSS/JS) ⇄ fetch/JSON ⇄ API (Node.js) ⇄ pg ⇄ PostgreSQL (Supabase)
```

## Estructura del repositorio

```
huastecamarket/
├── datos/   seed.sql, seguridad.sql  → se ejecutan en Supabase (SQL Editor)
├── app/     bd.js, api.js, servidor.js, package.json  → backend (API)
└── docs/    estilos.css, app.js, index.html, producto.html, reporte.html → frontend
```

## Tabla de rutas de la API

Todas las rutas regresan JSON e incluyen un campo `operacion` con el SQL ejecutado, para mostrar la relación entre la página y la base de datos.

| Método | Ruta | Para qué | Código de éxito |
|---|---|---|---|
| GET | `/api/salud` (alias `/api/proyecto`) | Comprobar la conexión con la base y medir latencia | 200 |
| GET | `/api/categorias` | Listar categorías, con conteo de productos | 200 |
| GET | `/api/vendedores` | Listar vendedores (perfiles de negocio) | 200 |
| GET | `/api/productos?categoria=&vendedor=&activo=&q=&pagina=&limite=` | Lista de productos con filtros, búsqueda y paginación | 200 |
| GET | `/api/productos/:id` | Detalle de un producto (JOIN con categoría y vendedor, unidades vendidas) | 200 |
| POST | `/api/productos` | Registrar un producto nuevo | 201 |
| PATCH | `/api/productos/:id` | Modificar campos de un producto | 200 |
| DELETE | `/api/productos/:id` | Eliminar un producto (rechaza si aparece en pedidos) | 200 |
| GET | `/api/reportes/ventas-categoria?vendedor=` | Reporte de ingresos y participación por categoría (calculado por PostgreSQL) | 200 |

### Códigos de error usados

| Código | Cuándo |
|---|---|
| 400 | Datos inválidos, mal formados o referencia inexistente (p. ej. categoría o vendedor que no existe) |
| 404 | Recurso o ruta inexistente |
| 409 | Conflicto: duplicado o el producto tiene pedidos relacionados |
| 500 | Error interno del servidor |

## Cómo ejecutar el proyecto

### 1. Requisitos

- Node.js 20 o superior
- Una base de datos PostgreSQL en Supabase, con el esquema del proyecto ya creado y los datos de prueba cargados (`datos/seed.sql`)

### 2. Variables de entorno

La API necesita esta variable, guardada como secreto de Codespaces (**nunca** escrita en el código):

| Variable | Qué es |
|---|---|
| `DATABASE_URL` | Cadena de conexión a PostgreSQL (usuario de mínimo privilegio, vía Session pooler de Supabase) |

### 3. Instalación y arranque

Dentro del Codespace del repositorio:

```bash
cd app
npm install
node prueba-conexion.js   # verifica que la conexión a la base funcione
node servidor.js
```

El servidor queda escuchando en `http://localhost:3000`. Mientras corre, también entrega la carpeta `docs/`, así que la aplicación completa (lista de productos, detalle y reporte) es visible abriendo esa misma dirección en el navegador. En la pestaña **Puertos** de Codespaces, el puerto 3000 debe mantenerse en **Private**.

### 4. Pruebas rápidas con curl

```bash
B=http://localhost:3000/api
curl -s $B/salud
curl -s "$B/productos?categoria=1&limite=5"
curl -s $B/reportes/ventas-categoria
```
