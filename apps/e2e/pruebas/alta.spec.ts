import { enlaceDelCorreo, entrar, expect, sufijo, test } from "./apoyo.js";
import { entorno } from "../arnes/entorno.js";

test("A2, 2f, A4, C2: crea su cuenta, confirma el correo, pide el alta y entra sola cuando la aprueban", async ({
  page,
  crearPersona,
  otroTelefono,
}) => {
  const { contrasena, empresa, centros } = entorno();
  const nueva = { nombre: `Nueva ${sufijo()}`, email: `e2e-alta-${sufijo()}@carrousel.test` };
  const admin = await crearPersona("admin");

  await page.goto("/");
  await page.getByRole("link", { name: "Crear una cuenta" }).click();
  await page.getByLabel("Nombre completo").fill(nueva.nombre);
  await page.getByLabel("Correo").fill(nueva.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(contrasena);
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByText(/confirma tu correo/)).toBeVisible();

  // El enlace solo vale con la sesión de la misma cuenta, y confirma con un clic.
  await page.goto(await enlaceDelCorreo(nueva.email, "/confirmar-correo"));
  await expect(page.getByText(nueva.email)).toBeVisible();
  await page.getByRole("button", { name: "Confirmar correo" }).click();

  await page.getByLabel("Código de empresa").fill(empresa.codigo);
  await page.getByLabel("Nombre completo").fill(nueva.nombre);
  await page.getByRole("button", { name: "Enviar solicitud" }).click();
  await expect(page.getByText(/Tu solicitud está pendiente/)).toBeVisible();

  const revisora = await otroTelefono();
  await entrar(revisora, admin);
  await revisora.getByRole("link", { name: /^Equipo/ }).click();
  await revisora.getByRole("link", { name: /^Altas/ }).click();
  await revisora.getByRole("button", { name: `Aprobar a ${nueva.nombre}` }).click();
  await revisora.getByLabel("Centro de costo").selectOption({ label: `${centros.rama.nombre} (${centros.rama.codigo})` });
  await revisora.getByRole("button", { name: "Aprobar", exact: true }).click();
  await expect(revisora.getByText(`${nueva.nombre} ya puede entrar como empleado.`)).toBeVisible();

  // Sin volver a iniciar sesión: el aviso en tiempo real la lleva al inicio.
  await expect(page.getByText(`Hola, ${nueva.nombre}.`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Marcar entrada" })).toBeVisible();
});
