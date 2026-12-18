/**
 * Con __Host-, el navegador solo acepta la cookie si la puso este mismo host
 * por https: un subdominio no puede plantar la suya para que alguien entre en
 * una cuenta ajena. Exige Secure y Path=/, así que en desarrollo sin TLS no se usa.
 */
export const nombreCookie = (base: string, segura: boolean): string => (segura ? `__Host-${base}` : base);
