import { Controller, Get } from "@nestjs/common";
import { Publica } from "../autenticacion/decoradores.js";

@Controller("salud")
export class SaludController {
  @Publica()
  @Get()
  comprobar(): { estado: "ok" } {
    return { estado: "ok" };
  }
}
