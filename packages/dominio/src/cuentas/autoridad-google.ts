export interface CorreoDeGoogle {
  /** Ya normalizado. */
  email: string;
  /** "email_verified" de Google. */
  verificado: boolean;
  /** "hd": dominio de Google Workspace, si la cuenta es de una organización. */
  dominioOrganizacion: string | undefined;
}

/**
 * ¿Prueba Google que la persona posee hoy ese correo? Según Google, solo si es
 * @gmail.com o de una organización de Workspace. En los demás casos Google lo
 * comprobó alguna vez, pero el buzón pudo cambiar de dueño desde entonces.
 */
export function googleEsAutoridadDelCorreo(correo: CorreoDeGoogle): boolean {
  return correo.verificado && (correo.email.endsWith("@gmail.com") || Boolean(correo.dominioOrganizacion));
}
