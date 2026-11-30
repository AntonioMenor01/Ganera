import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { AuthProvider } from "@/shared/auth/AuthContext";
import { apiUrl } from "@/test/apiBaseUrl";
import { server } from "@/test/server";
import { EquipoPanel } from "./EquipoPanel";

function conSesion() {
  sessionStorage.setItem("ganera.token", "tok");
  server.use(
    http.get(apiUrl("/auth/me"), () =>
      HttpResponse.json({ id: 1, email: "ana@gestoria.es", nombre: "Ana López", gestoriaId: 1, activo: true }),
    ),
  );
}

function pagina(content: unknown[]) {
  return { content, totalElements: content.length, totalPages: 1, number: 0, size: 100 };
}

function montar() {
  render(
    <AuthProvider>
      <EquipoPanel />
    </AuthProvider>,
  );
}

describe("EquipoPanel (multiusuario)", () => {
  it("lista el equipo, marca al usuario actual como «tú» y no le ofrece quitarse el acceso", async () => {
    conSesion();
    server.use(
      http.get(apiUrl("/usuarios"), () =>
        HttpResponse.json(
          pagina([
            { id: 1, nombre: "Ana López", email: "ana@gestoria.es", activo: true },
            { id: 2, nombre: "Luis Gil", email: "luis@gestoria.es", activo: true },
          ]),
        ),
      ),
    );
    montar();

    expect(await screen.findByText("Luis Gil")).toBeInTheDocument();
    // «tú» junto a Ana (el usuario actual) y sin botón de quitarle el acceso.
    const filaAna = screen.getByText("Ana López").closest("li")!;
    expect(within(filaAna).getByText("(tú)")).toBeInTheDocument();
    expect(within(filaAna).queryByRole("button", { name: "Quitar acceso" })).not.toBeInTheDocument();
    // Luis sí se puede desactivar.
    const filaLuis = screen.getByText("Luis Gil").closest("li")!;
    expect(within(filaLuis).getByRole("button", { name: "Quitar acceso" })).toBeInTheDocument();
  });

  it("invita a un compañero y muestra su contraseña temporal una vez", async () => {
    conSesion();
    let creados = 0;
    server.use(
      http.get(apiUrl("/usuarios"), () =>
        HttpResponse.json(pagina([{ id: 1, nombre: "Ana López", email: "ana@gestoria.es", activo: true }])),
      ),
      http.post(apiUrl("/usuarios"), async ({ request }) => {
        creados += 1;
        const body = (await request.json()) as { nombre: string; email: string };
        return HttpResponse.json(
          { id: 9, nombre: body.nombre, email: body.email, activo: true, passwordTemporal: "Xy7-tempPass" },
          { status: 201 },
        );
      }),
    );
    montar();

    await screen.findByText("Ana López");
    await userEvent.type(screen.getByLabelText("Nombre"), "María Ruiz");
    await userEvent.type(screen.getByLabelText("Email"), "maria@gestoria.es");
    await userEvent.click(screen.getByRole("button", { name: "Invitar" }));

    expect(creados).toBe(1);
    // La contraseña temporal se muestra para comunicarla.
    expect(await screen.findByText("Xy7-tempPass")).toBeInTheDocument();
    expect(screen.getByText(/Contraseña temporal de María Ruiz/)).toBeInTheDocument();
  });

  it("muestra el motivo del backend si el email ya existe (409)", async () => {
    conSesion();
    server.use(
      http.get(apiUrl("/usuarios"), () =>
        HttpResponse.json(pagina([{ id: 1, nombre: "Ana López", email: "ana@gestoria.es", activo: true }])),
      ),
      http.post(apiUrl("/usuarios"), () =>
        HttpResponse.json({ motivo: "Ya hay un usuario con ese email." }, { status: 409 }),
      ),
    );
    montar();

    await screen.findByText("Ana López");
    await userEvent.type(screen.getByLabelText("Nombre"), "Otra");
    await userEvent.type(screen.getByLabelText("Email"), "ana@gestoria.es");
    await userEvent.click(screen.getByRole("button", { name: "Invitar" }));

    expect(await screen.findByText("Ya hay un usuario con ese email.")).toBeInTheDocument();
  });

  it("quita y da acceso recargando la lista", async () => {
    conSesion();
    let activo = true;
    server.use(
      http.get(apiUrl("/usuarios"), () =>
        HttpResponse.json(
          pagina([
            { id: 1, nombre: "Ana López", email: "ana@gestoria.es", activo: true },
            { id: 2, nombre: "Luis Gil", email: "luis@gestoria.es", activo },
          ]),
        ),
      ),
      http.delete(apiUrl("/usuarios/2"), () => {
        activo = false;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    montar();

    await userEvent.click(await screen.findByRole("button", { name: "Quitar acceso" }));
    expect(await screen.findByRole("button", { name: "Dar acceso" })).toBeInTheDocument();
  });
});
