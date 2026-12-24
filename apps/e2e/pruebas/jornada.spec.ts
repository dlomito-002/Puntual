import { aMetrosDelParque, entrar, expect, test } from "./apoyo.js";
import { entorno } from "../arnes/entorno.js";

test("B2, RN-13: marca la entrada dentro del parque y la salida desde fuera, avisada y señalada por el servidor", async ({
  page,
  context,
  crearPersona,
  baseDatos,
}) => {
  const persona = await crearPersona("empleado");
  const { parque } = entorno();
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(aMetrosDelParque(20));
  await entrar(page, persona);

  await page.getByRole("link", { name: "Marcar entrada" }).click();
  await page.getByLabel("Parque").selectOption({ label: parque.nombre });
  await page.getByRole("button", { name: "Marcar entrada" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Entrada marcada" })).toBeVisible();
  await expect(page.getByText(`en ${parque.nombre}, dentro del parque.`)).toBeVisible();

  // A un kilómetro: la app avisa, pero deja marcar igualmente.
  await context.setGeolocation(aMetrosDelParque(1000));
  await page.getByRole("link", { name: "Ir al inicio" }).click();
  await page.getByRole("link", { name: "Marcar salida" }).click();
  await page.getByRole("button", { name: "Marcar salida" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Parece que estás fuera" })).toBeVisible();
  await page.getByRole("button", { name: "Marcar salida de todas formas" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Salida marcada" })).toBeVisible();
  await expect(page.getByText("Quedó registrada fuera del parque.")).toBeVisible();

  await page.getByRole("link", { name: "Ir al inicio" }).click();
  await expect(page.getByRole("link", { name: "Marcar entrada" })).toBeVisible();

  // La geocerca la decide el servidor, no la pantalla.
  const { rows } = await baseDatos.query<{ entrada: boolean; salida: boolean }>(
    "SELECT entrada_dentro_geocerca AS entrada, salida_dentro_geocerca AS salida FROM jornada WHERE empleado_id = $1",
    [persona.id],
  );
  expect(rows).toEqual([{ entrada: true, salida: false }]);
});
