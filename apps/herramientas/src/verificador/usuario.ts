import type pg from "pg";

interface Rol {
  readonly nombre: string;
  readonly superusuario: boolean;
  /** Lo que podría hacer y la API no necesita. */
  readonly de_mas: readonly string[];
}
interface Conexion {
  readonly usuario: string;
  readonly superusuario: boolean;
  readonly hereda: boolean;
  readonly identidad: boolean;
  /** De qué más es miembro. */
  readonly grupos: readonly string[];
  /** Quién más puede actuar como la aplicación. */
  readonly companeros: readonly string[];
  /** A qué esquemas llega, además de `public` y los de las extensiones. */
  readonly esquemas: readonly string[];
}
interface Duenio {
  readonly nombre: string;
  readonly salta: boolean;
}

/** El de la conexión y el de la aplicación, que le presta los permisos. */
const ROLES = `
  SELECT rolname::text AS nombre, rolsuper AS superusuario,
         array_remove(ARRAY[
           CASE WHEN rolbypassrls THEN 'se salta el RLS (BYPASSRLS)' END,
           CASE WHEN rolcreaterole THEN 'puede crear usuarios (CREATEROLE)' END,
           CASE WHEN rolcreatedb THEN 'puede crear bases de datos (CREATEDB)' END,
           CASE WHEN rolreplication THEN 'puede copiar toda la base de datos (REPLICATION)' END,
           CASE WHEN has_database_privilege(oid, current_database(), 'CREATE') THEN 'puede crear esquemas en la base de datos (CREATE)' END,
           CASE WHEN rolname = 'carrousel_app' AND rolcanlogin THEN 'puede iniciar sesión (LOGIN)' END], NULL) AS de_mas
    FROM pg_roles WHERE rolname IN (current_user, 'carrousel_app')`;

/** Los dueños de las tablas, vistas y funciones de `public` que no son de una extensión. */
const DUENIOS = `
  SELECT oid, rolname::text AS nombre, rolsuper OR rolbypassrls AS salta FROM pg_roles
   WHERE oid IN (
     SELECT relowner FROM pg_class c WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p', 'v', 'm')
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
     UNION
     SELECT proowner FROM pg_proc p WHERE pronamespace = 'public'::regnamespace
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'))
   ORDER BY rolname`;

/** Quien aplica las migraciones es miembro de `carrousel_app` si lo creó sin ser superusuario: no cuenta. */
const CONEXION = `
  WITH duenio AS (${DUENIOS}), app AS (SELECT oid FROM pg_roles WHERE rolname = 'carrousel_app')
  SELECT r.rolname::text AS usuario, r.rolsuper AS superusuario,
         EXISTS (SELECT 1 FROM app WHERE pg_has_role(r.oid, app.oid, 'USAGE')) AS hereda,
         coalesce(current_setting('app.usuario_id', true), '') <> '' AS identidad,
         ARRAY(SELECT o.rolname::text FROM pg_roles o
                WHERE o.oid <> r.oid AND o.rolname <> 'carrousel_app' AND pg_has_role(r.oid, o.oid, 'MEMBER') ORDER BY 1) AS grupos,
         ARRAY(SELECT o.rolname::text FROM pg_roles o, app
                WHERE o.oid NOT IN (r.oid, app.oid) AND NOT o.rolsuper AND pg_has_role(o.oid, app.oid, 'MEMBER')
                  AND o.oid NOT IN (SELECT oid FROM duenio) ORDER BY 1) AS companeros,
         ARRAY(SELECT n.nspname::text FROM pg_namespace n
                WHERE n.nspname !~ '^pg_' AND n.nspname NOT IN ('public', 'information_schema')
                  AND has_schema_privilege(r.oid, n.oid, 'USAGE')
                  AND n.oid NOT IN (SELECT extnamespace FROM pg_extension)
                ORDER BY 1) AS esquemas
    FROM pg_roles r WHERE r.rolname = current_user`;

const si = (condicion: boolean, problema: string): string[] => (condicion ? [problema] : []);

const deRol = ({ nombre, superusuario, de_mas }: Rol): string[] =>
  superusuario
    ? [`${nombre} es superusuario: la API debe conectarse con un usuario normal, miembro de carrousel_app.`]
    : de_mas.map((exceso) => `${nombre} ${exceso}.`);

function deConexion({ usuario, superusuario, hereda, identidad, grupos, companeros, esquemas }: Conexion): string[] {
  const listas = [
    ...si(grupos.length > 0, `${usuario} es también miembro de ${grupos.join(", ")}: solo debe serlo de carrousel_app.`),
    ...si(esquemas.length > 0, `${usuario} llega a otros esquemas (${esquemas.join(", ")}): solo debe usar public.`),
  ];
  return [
    ...si(!hereda, `${usuario} no tiene los permisos de carrousel_app: hazlo miembro con GRANT carrousel_app TO ${usuario}.`),
    ...si(identidad, `${usuario} se conecta con app.usuario_id ya puesto: vería los datos de esa persona sin iniciar sesión.`),
    // Un superusuario es miembro de todos y llega a todo: no añade nada.
    ...(superusuario ? [] : listas),
    ...si(companeros.length > 0, `También pueden actuar como la aplicación: ${companeros.join(", ")}. Solo debe ser miembro de carrousel_app el usuario de la API.`),
  ];
}

/** Las funciones que comprueban permisos corren como su dueño, y el RLS está forzado también para él. */
const deDuenios = (duenios: readonly Duenio[]): string[] => [
  ...duenios
    .filter(({ salta }) => !salta)
    .map(({ nombre }) => `${nombre}, dueño de tablas o funciones, no se salta el RLS: las migraciones deben aplicarse con un usuario SUPERUSER o BYPASSRLS.`),
  ...si(duenios.length > 1, `Las tablas y funciones son de varios usuarios (${duenios.map(({ nombre }) => nombre).join(", ")}): deben ser todas del que aplica las migraciones.`),
];

/** RP-01: que la API se conecte sin más poder que el de la aplicación, y que nadie más lo tenga. */
export async function revisarUsuario(cliente: pg.ClientBase): Promise<string[]> {
  const { rows: roles } = await cliente.query<Rol>(ROLES);
  const { rows: conexiones } = await cliente.query<Conexion>(CONEXION);
  const { rows: duenios } = await cliente.query<Duenio>(DUENIOS);
  return [...roles.flatMap(deRol), ...conexiones.flatMap(deConexion), ...deDuenios(duenios)];
}
