/** Doc 03. El super admin gestiona toda su empresa; el admin, el subárbol de su centro. */
export const ROLES = ["empleado", "admin", "superadmin"] as const;

export type Rol = (typeof ROLES)[number];

/** Lo que puede un admin lo puede también el super admin. */
export const esAdmin = (rol: Rol): boolean => rol === "admin" || rol === "superadmin";
