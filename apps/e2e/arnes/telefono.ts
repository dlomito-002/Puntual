import { devices, type BrowserContextOptions } from "@playwright/test";

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];

/**
 * Como la abre la gente: en el móvil. La zona del teléfono es otra que la de la empresa
 * (America/Guatemala), para que se note si la app usa la del teléfono por error (RN-33).
 */
export const TELEFONO: BrowserContextOptions = {
  viewport,
  userAgent,
  deviceScaleFactor,
  isMobile,
  hasTouch,
  locale: "es-ES",
  timezoneId: "Europe/Madrid",
};
