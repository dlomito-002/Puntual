import { cargarConfiguracion } from "./configuracion/configuracion.js";
import { crearApp } from "./crear-app.js";

const configuracion = cargarConfiguracion(process.env);
const app = await crearApp(configuracion);
await app.listen({ port: configuracion.puerto, host: "0.0.0.0" });
