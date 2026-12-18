/** Secretos de un acceso en curso; viajan en una cookie HttpOnly del navegador que lo empezó. */
export interface SecretosOidc {
  estado: string;
  nonce: string;
  verificador: string;
}

/** Datos de la persona que Google autenticó, ya validados. */
export interface IdentidadGoogle {
  sujeto: string;
  email: string;
  nombre: string;
  /** Google prueba que la persona posee hoy el correo. */
  autoritativo: boolean;
}

/** Fallo previsto del acceso con Google. El motivo llega a la app en la redirección. */
export class ErrorGoogle extends Error {
  constructor(readonly motivo: "GOOGLE_CANCELADO" | "GOOGLE_FALLIDO" | "GOOGLE_CORREO_NO_VERIFICADO" | "GOOGLE_NO_VINCULABLE") {
    super(motivo);
    this.name = "ErrorGoogle";
  }
}

/** Protocolo OIDC con Google; las pruebas del controlador lo sustituyen. */
export interface ProveedorGoogle {
  empezar(): Promise<{ url: string; secretos: SecretosOidc }>;
  /** `parametros`: la query con la que Google devolvió a la persona. */
  terminar(parametros: URLSearchParams, secretos: SecretosOidc): Promise<IdentidadGoogle>;
}

export const PROVEEDOR_GOOGLE = Symbol("PROVEEDOR_GOOGLE");
