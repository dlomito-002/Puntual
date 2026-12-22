import type pg from "pg";
import esperado from "../esquema-esperado.json" with { type: "json" };
import restaurado from "../esquema-restaurado.json" with { type: "json" };

/**
 * Lo que hay en el esquema `public`, por clases: el nombre de cada cosa y su definición en texto.
 * Se lee solo del catálogo de Postgres, que cualquier usuario puede consultar: no hacen falta
 * permisos sobre las tablas ni se mira ningún dato.
 */
export type ClaseCatalogo =
  | "servidor"
  | "extensiones"
  | "tablas"
  | "columnas"
  | "restricciones"
  | "indices"
  | "politicas"
  | "disparadores"
  | "reglas"
  | "funciones"
  | "vistas"
  | "otros"
  | "permisos";
export type Catalogo = Readonly<Record<ClaseCatalogo, Readonly<Record<string, string>>>>;

/** Lo que dejan las migraciones de esta versión del código. Una prueba la mantiene al día. */
export const CATALOGO_ESPERADO: Catalogo = esperado;
/**
 * Lo que Postgres escribe de otra forma si la base de datos viene de una copia restaurada con pg_dump.
 * También sale de una prueba, que restaura una de verdad. Se admite porque tiene el mismo efecto: el correo
 * pasa a compararse como texto y no como citext, pero siempre está en minúsculas (`cuenta_email_normalizado`).
 */
export const VARIANTES_RESTAURADAS: Partial<Catalogo> = restaurado;

/** Los textos del catálogo dependen de estos ajustes, que en cada servidor pueden ser otros (como hace pg_dump). */
const AJUSTES = `
  SET LOCAL search_path = public;
  SET LOCAL timezone = 'UTC';
  SET LOCAL datestyle = 'ISO, YMD';
  SET LOCAL intervalstyle = 'postgres';
  SET LOCAL quote_all_identifiers = off`;

const ESQUEMA = "'public'::regnamespace";
/** Lo que instala una extensión no es nuestro: ya cuenta la propia extensión. */
const propio = (catalogo: string, oid: string): string =>
  `NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = '${catalogo}'::regclass AND d.objid = ${oid} AND d.deptype = 'e')`;
const relaciones = (tipos: string): string => `c.relnamespace = ${ESQUEMA} AND c.relkind IN (${tipos}) AND ${propio("pg_class", "c.oid")}`;
const TABLAS = "'r', 'p', 'f'";
const VISTAS = "'v', 'm'";

/** Permisos de una lista de acceso, sin los de su dueño: ese puede cambiar de nombre en cada servidor. */
const permisos = (acceso: string, duenio: string, objeto: string, columna = "''"): string => `
  SELECT format('%s%s en %s para %s', a.privilege_type, ${columna}, ${objeto},
                CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END) AS nombre,
         CASE WHEN a.is_grantable THEN 'concedido con GRANT OPTION' ELSE 'concedido' END AS definicion
    FROM aclexplode(${acceso}) a WHERE a.grantee <> ${duenio}`;

const CONSULTAS: Readonly<Record<ClaseCatalogo, string>> = {
  // Cada versión mayor escribe algunas definiciones de otra forma, y solo se prueba con una.
  servidor: "SELECT 'Postgres' AS nombre, (current_setting('server_version_num')::int / 10000)::text AS definicion",

  extensiones: "SELECT extname AS nombre, 'instalada' AS definicion FROM pg_extension WHERE extname <> 'plpgsql'",

  tablas: `
    SELECT c.relname AS nombre,
           concat(CASE WHEN NOT c.relrowsecurity THEN 'RLS desactivado'
                       WHEN c.relforcerowsecurity THEN 'RLS forzado'
                       ELSE 'RLS activo sin forzar' END,
                  -- Si el servidor se apaga mal, se vacía.
                  CASE WHEN c.relpersistence = 'u' THEN ' UNLOGGED' END) AS definicion
      FROM pg_class c WHERE ${relaciones(TABLAS)}`,

  columnas: `
    SELECT c.relname || '.' || a.attname AS nombre,
           concat_ws(' ', format_type(a.atttypid, a.atttypmod),
             (SELECT 'COLLATE ' || k.collname FROM pg_collation k JOIN pg_type y ON y.oid = a.atttypid
               WHERE k.oid = a.attcollation AND k.oid <> y.typcollation),
             CASE WHEN a.attnotnull THEN 'NOT NULL' END,
             CASE WHEN a.attidentity <> '' THEN 'IDENTITY' END,
             CASE WHEN a.attgenerated <> '' THEN 'GENERATED' WHEN e.oid IS NOT NULL THEN 'DEFAULT' END,
             pg_get_expr(e.adbin, e.adrelid)) AS definicion
      FROM pg_class c
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef e ON e.adrelid = c.oid AND e.adnum = a.attnum
     WHERE ${relaciones(TABLAS)}`,

  // Las claves foráneas las vigilan triggers internos: si se desactivaron, no se cumplen.
  restricciones: `
    SELECT c.relname || '.' || r.conname AS nombre,
           pg_get_constraintdef(r.oid) || CASE WHEN EXISTS (
             SELECT 1 FROM pg_trigger t WHERE t.tgconstraint = r.oid AND t.tgenabled <> 'O') THEN ' (desactivado)' ELSE '' END AS definicion
      FROM pg_class c JOIN pg_constraint r ON r.conrelid = c.oid AND r.contype <> 't'
     WHERE ${relaciones(TABLAS)}`,

  // Los de las claves y restricciones ya salen con ellas.
  indices: `
    SELECT i.relname AS nombre, pg_get_indexdef(i.oid) || CASE WHEN x.indisvalid THEN '' ELSE ' (sin terminar)' END AS definicion
      FROM pg_class c JOIN pg_index x ON x.indrelid = c.oid JOIN pg_class i ON i.oid = x.indexrelid
     WHERE ${relaciones(`${TABLAS}, 'm'`)} AND NOT EXISTS (SELECT 1 FROM pg_constraint r WHERE r.conindid = i.oid AND r.conrelid = c.oid)`,

  politicas: `
    SELECT tablename || '.' || policyname AS nombre,
           concat_ws(' ', permissive, cmd, 'TO', array_to_string(roles, ', '),
             'USING (' || qual || ')', 'WITH CHECK (' || with_check || ')') AS definicion
      FROM pg_policies WHERE schemaname = 'public'`,

  disparadores: `
    SELECT c.relname || '.' || t.tgname AS nombre,
           pg_get_triggerdef(t.oid)
             || CASE t.tgenabled WHEN 'O' THEN '' WHEN 'D' THEN ' (desactivado)' ELSE ' (con otro modo de activación)' END AS definicion
      FROM pg_class c JOIN pg_trigger t ON t.tgrelid = c.oid AND NOT t.tgisinternal
     WHERE ${relaciones(`${TABLAS}, ${VISTAS}`)}`,

  // Una regla cambia la consulta antes de que lleguen el RLS y los triggers.
  reglas: `
    SELECT c.relname || '.' || r.rulename AS nombre, pg_get_ruledef(r.oid) AS definicion
      FROM pg_class c JOIN pg_rewrite r ON r.ev_class = c.oid AND r.rulename <> '_RETURN'
     WHERE ${relaciones(`${TABLAS}, ${VISTAS}`)}`,

  // La huella es de la función entera. Delante va, legible, lo que decide con qué permisos corre.
  funciones: `
    SELECT p.oid::regprocedure::text AS nombre,
           concat_ws(' ', 'RETURNS', pg_get_function_result(p.oid), l.lanname,
             CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END,
             'SET ' || array_to_string(p.proconfig, '; '), '·', md5(pg_get_functiondef(p.oid))) AS definicion
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = ${ESQUEMA} AND p.prokind <> 'a' AND ${propio("pg_proc", "p.oid")}`,

  vistas: `
    SELECT c.relname AS nombre,
           concat(coalesce(array_to_string(c.reloptions, ', '), 'sin opciones'), ' · ', md5(pg_get_viewdef(c.oid))) AS definicion
      FROM pg_class c WHERE ${relaciones(VISTAS)}`,

  // Lo que no tiene su propia clase (tipos, dominios, operadores, agregados…): basta con saber que está.
  otros: `
    SELECT format('%s %s', o.type, o.identity) AS nombre, 'presente' AS definicion
      FROM pg_depend d, LATERAL pg_identify_object(d.classid, d.objid, d.objsubid) o
     WHERE d.refclassid = 'pg_namespace'::regclass AND d.refobjid = ${ESQUEMA} AND d.deptype = 'n'
       AND d.classid NOT IN ('pg_class'::regclass, 'pg_extension'::regclass)
       AND (d.classid <> 'pg_proc'::regclass OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = d.objid AND p.prokind = 'a'))
       AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = d.classid AND e.objid = d.objid AND e.deptype = 'e')`,

  // Sin lista propia valen los permisos de fábrica: en una función nueva, que la ejecute cualquiera.
  permisos: `
    SELECT p.* FROM pg_namespace n, LATERAL (${permisos("coalesce(n.nspacl, acldefault('n', n.nspowner))", "n.nspowner", "'el esquema public'")}) p
     WHERE n.oid = ${ESQUEMA}
    UNION ALL
    SELECT p.* FROM pg_class c, LATERAL (${permisos("coalesce(c.relacl, acldefault(CASE c.relkind WHEN 'S' THEN 's' ELSE 'r' END::\"char\", c.relowner))", "c.relowner", "c.relname")}) p
     WHERE ${relaciones(`${TABLAS}, ${VISTAS}, 'S'`)}
    UNION ALL
    SELECT p.* FROM pg_class c JOIN pg_attribute t ON t.attrelid = c.oid AND NOT t.attisdropped,
           LATERAL (${permisos("t.attacl", "c.relowner", "c.relname", "format(' (%s)', t.attname)")}) p
     WHERE ${relaciones(`${TABLAS}, ${VISTAS}`)}
    UNION ALL
    SELECT p.* FROM pg_proc f, LATERAL (${permisos("coalesce(f.proacl, acldefault('f', f.proowner))", "f.proowner", "f.oid::regprocedure")}) p
     WHERE f.pronamespace = ${ESQUEMA} AND ${propio("pg_proc", "f.oid")}
    UNION ALL
    SELECT p.* FROM pg_default_acl x, LATERAL (${permisos("x.defaclacl", "x.defaclrole", `format('lo que cree %s (%s)', pg_get_userbyid(x.defaclrole), x.defaclobjtype)`)}) p
     WHERE x.defaclnamespace IN (0, ${ESQUEMA})`,
};

const CLASES = Object.keys(CONSULTAS) as readonly ClaseCatalogo[];

/** Ordenado aquí, y no en SQL, porque el orden de los textos depende del idioma de cada base de datos. */
const ordenar = (filas: readonly { nombre: string; definicion: string }[]): Record<string, string> =>
  Object.fromEntries(filas.map(({ nombre, definicion }) => [nombre, definicion] as const).sort(([a], [b]) => (a < b ? -1 : 1)));

/**
 * Lee el catálogo en una transacción de solo lectura, que deshace. Si algo falla queda abierta:
 * quien llama debe cerrar la conexión.
 */
export async function leerCatalogo(cliente: pg.ClientBase): Promise<Catalogo> {
  await cliente.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await cliente.query(AJUSTES);
  const leidas: [ClaseCatalogo, Record<string, string>][] = [];
  for (const clase of CLASES) {
    const { rows } = await cliente.query<{ nombre: string; definicion: string }>(CONSULTAS[clase]);
    leidas.push([clase, ordenar(rows)]);
  }
  await cliente.query("ROLLBACK");
  return Object.fromEntries(leidas) as Record<ClaseCatalogo, Record<string, string>>;
}
