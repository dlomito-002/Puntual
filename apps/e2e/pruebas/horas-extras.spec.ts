import { entrar, expect, fechaDeManana, test } from "./apoyo.js";
import { entorno } from "../arnes/entorno.js";

test("B3, C1, RN-28: pide horas extras, otro admin las aprueba y la persona lo ve sin recargar", async ({
  page,
  crearPersona,
  otroTelefono,
}) => {
  const { parque, centros } = entorno();
  const manana = fechaDeManana();
  const persona = await crearPersona("empleado");
  const admin = await crearPersona("admin");

  await entrar(page, persona);
  await page.getByRole("link", { name: "Extras" }).click();
  await page.getByRole("link", { name: "Solicitar horas extras" }).click();
  await page.getByLabel("Lugar").selectOption({ label: parque.nombre });
  await page.getByLabel("Centro de costo").selectOption({ label: `${centros.rama.nombre} (${centros.rama.codigo})` });
  await page.getByLabel("Inicio").fill(`${manana}T18:00`);
  await page.getByLabel("Fin").fill(`${manana}T20:30`);
  await expect(page.getByText("(2 h 30 min)")).toBeVisible();
  await page.getByLabel("Justificación").fill("Montaje del evento del sábado");
  await page.getByRole("button", { name: "Enviar solicitud" }).click();
  await expect(page.getByText(/Solicitud enviada/)).toBeVisible();
  const mias = page.getByRole("list", { name: "Mis solicitudes" });
  await expect(mias.getByText("Pendiente")).toBeVisible();

  const revisora = await otroTelefono();
  await entrar(revisora, admin);
  await revisora.getByRole("link", { name: /^Equipo/ }).click();
  await revisora.getByRole("link", { name: /^Aprobar horas extras/ }).click();
  await revisora.getByRole("button", { name: new RegExp(`^Aprobar la de ${persona.nombre}`) }).click();
  await revisora.getByLabel("Comentario (opcional)").fill("Gracias por quedarte");
  await revisora.getByRole("button", { name: "Aprobar", exact: true }).click();
  await expect(revisora.getByText(`Aprobaste las horas extras de ${persona.nombre}.`)).toBeVisible();

  // Le llega el aviso en tiempo real (4b): la pantalla cambia sola.
  await expect(mias.getByText("Aprobada")).toBeVisible();
  await expect(mias.getByText(/Gracias por quedarte/)).toBeVisible();
});
