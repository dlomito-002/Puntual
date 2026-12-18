import { z } from "zod";

/**
 * Zod compila validadores con `new Function`, que la política de contenido
 * prohíbe. Lo decide al crear cada esquema: este módulo se importa el primero.
 */
z.config({ jitless: true });
