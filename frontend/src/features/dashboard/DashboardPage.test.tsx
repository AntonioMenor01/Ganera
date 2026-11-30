import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { apiUrl } from "@/test/apiBaseUrl";
import { server } from "@/test/server";
import { AuthProvider } from "@/shared/auth/AuthContext";
import type { Alerta } from "@/features/alertas/api";
import type { EstadoTramite, Tramite } from "@/features/tramites/types";
import { DashboardPage } from "./DashboardPage";

const USUARIO = { id: 1, email: "lucia@gestoria.es", nombre: "Lucía Martín", gestoriaId: 1, activo: true };

function tramite(partial: Partial<Tramite> & Pick<Tramite, "id">): Tramite {
  return {
    explotacionId: 10,
    explotacionCodigoRega: "ES100370000124",
    explotacionNombre: "Dehesa Los Llanos",
    ganaderoNombre: "Ganadería Los Llanos SC",
    tipoTramite: "ALTA_NACIMIENTO",
    estado: "PENDIENTE_REVISION",
    motivoError: null,
    crotales: [],
    version: 0,
    origen: "WHATSAPP",
    estadoExtraccion: "COMPLETADA",
    crotalesDescartados: 0,
    hechoEnOvzEn: null,
    hechoEnOvzPorNombre: null,
    motivoRechazo: null,
    descartable: false,
    ...partial,
  };
}

function paginaTramites(content: Tramite[], totalElements = content.length) {
  return { content, totalElements, totalPages: 1, number: 0, size: 5 };
}

/** Detalle mínimo válido para que el modal de revisión (que el Inicio abre en sitio) cargue. */
function detalle(id: number) {
  return {
    id,
    tipoTramite: "ALTA_NACIMIENTO",
    estado: "PENDIENTE_REVISION",
    motivoError: null,
    explotacionId: 10,
    explotacionCodigoRega: "ES100370000124",
    explotacionNombre: "Dehesa Los Llanos",
    ganaderoNombre: "Ana Martínez",
    ganaderoNif: "12345678Z",
    mensajeOriginal: "alta del 1234",
    crotales: [],
    version: 0,
    origen: "WHATSAPP",
    estadoExtraccion: "COMPLETADA",
    crotalesDescartados: 0,
    hechoEnOvzEn: null,
    hechoEnOvzPorNombre: null,
    whatsapp: null,
    motivoRechazo: null,
    descartable: false,
    historialDescarte: [],
    fechaHecho: null,
    fechaNacimiento: null,
    sexo: null,
    crotalMadreIndicado: null,
    crotalMadre: null,
    crotalMadreResolucion: null,
    numeroMer: null,
    destinoRega: null,
    destinoTexto: null,
    consignatario: null,
    aptitudMovimiento: null,
    fechaIdentificacion: null,
    raza: null,
    sePresentaraAutomaticamente: false,
    presentacionOvz: null,
  };
}

function alerta(partial: Partial<Alerta> & Pick<Alerta, "id">): Alerta {
  return {
    tipo: "PLAZO_BAJA",
    titulo: "Baja por confirmar",
    detalle: "Vence mañana",
    venceEl: "2026-12-01",
    tramiteId: null,
    severidad: "warning",
    ...partial,
  };
}

/** Sesión + alertas (novedades). Por defecto sin alertas; se sobreescribe con `conAlertas`. */
function conSesion() {
  sessionStorage.setItem("ganera.token", "tok");
  server.use(
    http.get(apiUrl("/auth/me"), () => HttpResponse.json(USUARIO)),
    http.get(apiUrl("/alertas"), () => HttpResponse.json([])),
  );
}

function conAlertas(list: Alerta[]) {
  server.use(http.get(apiUrl("/alertas"), () => HttpResponse.json(list)));
}

/** /tramites consciente del estado: el Inicio pide una página por estado (PENDIENTE_REVISION con
 * muestra, APROBADO y HECHO_EN_OVZ solo para el conteo). Otros estados → página vacía. */
function tramitesPorEstado(mapa: Partial<Record<EstadoTramite, ReturnType<typeof paginaTramites>>>) {
  server.use(
    http.get(apiUrl("/tramites"), ({ request }) => {
      const estado = new URL(request.url).searchParams.get("estado") as EstadoTramite | null;
      return HttpResponse.json((estado && mapa[estado]) || paginaTramites([], 0));
    }),
  );
}

function montar() {
  const router = createMemoryRouter(
    [
      { path: "/", element: <DashboardPage /> },
      { path: "/tramites", element: <h1>Control (destino)</h1> },
      { path: "/calendario", element: <h1>Calendario (destino)</h1> },
    ],
    { initialEntries: ["/"] },
  );
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

describe("DashboardPage: cabecera", () => {
  it("saluda, muestra la fecha, la frase de estado y los CTAs, sin métricas de vanidad", async () => {
    conSesion();
    tramitesPorEstado({
      PENDIENTE_REVISION: paginaTramites([tramite({ id: 1 })], 2),
      APROBADO: paginaTramites([], 1),
    });
    montar();

    const titulo = await screen.findByRole("heading", { level: 1 });
    expect(titulo.textContent).toMatch(/^Buen[oa]s (días|tardes|noches), Lucía$/);
    expect(screen.getByText(/\bde \d{4}$/)).toBeInTheDocument();
    // Frase de estado con datos reales.
    expect(await screen.findByText(/2 por revisar/)).toBeInTheDocument();
    expect(screen.getByText(/1 por meter en OVZ/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nuevo trámite" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Primeros pasos/ })).toBeInTheDocument();
    // Sin métricas de vanidad.
    expect(screen.queryByText(/Tu actividad en Ganera/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Añadir ganadero" })).not.toBeInTheDocument();
  });

  it("sin nada pendiente, la frase dice que está todo al día", async () => {
    conSesion();
    tramitesPorEstado({});
    montar();
    expect(await screen.findByText(/Todo al día/)).toBeInTheDocument();
  });
});

describe("DashboardPage: estado del día", () => {
  it("muestra el flujo con sus conteos reales y lleva a Control filtrado", async () => {
    conSesion();
    tramitesPorEstado({
      PENDIENTE_REVISION: paginaTramites([tramite({ id: 1 })], 4),
      APROBADO: paginaTramites([], 2),
      HECHO_EN_OVZ: paginaTramites([], 7),
    });
    const router = montar();

    const estado = await screen.findByRole("region", { name: "Estado del día" });
    // Los tres segmentos del flujo con sus etiquetas.
    expect(within(estado).getByText("Por revisar")).toBeInTheDocument();
    expect(within(estado).getByText("Aprobado · falta OVZ")).toBeInTheDocument();
    expect(within(estado).getByText("Hecho en OVZ")).toBeInTheDocument();
    // Conteos reales.
    expect(await within(estado).findByText("4")).toBeInTheDocument();
    expect(within(estado).getByText("2")).toBeInTheDocument();
    expect(within(estado).getByText("7")).toBeInTheDocument();

    await userEvent.click(within(estado).getByRole("button", { name: /Por revisar/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/tramites"));
    expect((router.state.location.state as { filtroEstado?: string }).filtroEstado).toBe("PENDIENTE_REVISION");
  });

  it("cuenta los mismos grupos que las columnas de Control (coherencia #11)", async () => {
    conSesion();
    // Cada tarjeta debe sumar su grupo entero, como Control: Por revisar = extracción + revisión;
    // falta OVZ = aprobado + en proceso + error OVZ; Hecho = hecho + ejecutado.
    tramitesPorEstado({
      PENDIENTE_REVISION: paginaTramites([], 3),
      PENDIENTE_EXTRACCION: paginaTramites([], 2),
      APROBADO: paginaTramites([], 1),
      EN_PROCESO: paginaTramites([], 1),
      ERROR_OVZ: paginaTramites([], 1),
      HECHO_EN_OVZ: paginaTramites([], 4),
      EJECUTADO_OVZ: paginaTramites([], 1),
    });
    montar();

    const estado = await screen.findByRole("region", { name: "Estado del día" });
    // Dos «5»: por revisar (3+2) y hecho (4+1); un «3»: falta OVZ (1+1+1).
    expect(await within(estado).findAllByText("5")).toHaveLength(2);
    expect(within(estado).getByText("3")).toBeInTheDocument();
  });
});

describe("DashboardPage: lo que necesita tu atención", () => {
  it("lista los pendientes con su ganadero y abre la revisión en el Inicio (sin navegar)", async () => {
    conSesion();
    tramitesPorEstado({
      PENDIENTE_REVISION: paginaTramites(
        [tramite({ id: 7, tipoTramite: "BAJA_MUERTE", ganaderoNombre: "José Martín Rosa" })],
        1,
      ),
    });
    server.use(http.get(apiUrl("/tramites/:id"), ({ params }) => HttpResponse.json(detalle(Number(params.id)))));
    const router = montar();

    const panel = await screen.findByRole("region", { name: /Lo que necesita tu atención/ });
    const fila = await within(panel).findByRole("button", { name: "Revisar trámite #7" });
    expect(within(fila).getByText("Baja por muerte")).toBeInTheDocument();
    expect(within(fila).getByText(/José Martín Rosa/)).toBeInTheDocument();

    await userEvent.click(fila);
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Trámite #7")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });

  it("vacío: dice que no hay nada por revisar", async () => {
    conSesion();
    tramitesPorEstado({ PENDIENTE_REVISION: paginaTramites([], 0) });
    montar();

    const panel = await screen.findByRole("region", { name: /Lo que necesita tu atención/ });
    expect(await within(panel).findByText(/No hay nada por revisar ahora mismo/)).toBeInTheDocument();
  });

  it("«Ver en Control» entra en Control ya filtrado por «por revisar»", async () => {
    conSesion();
    tramitesPorEstado({ PENDIENTE_REVISION: paginaTramites([tramite({ id: 1 })], 6) });
    const router = montar();

    const panel = await screen.findByRole("region", { name: /Lo que necesita tu atención/ });
    await userEvent.click(within(panel).getByRole("button", { name: /Ver los 6 en Control/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/tramites"));
    expect((router.state.location.state as { filtroEstado?: string }).filtroEstado).toBe("PENDIENTE_REVISION");
  });

  it("si falla la carga, lo dice y Reintentar vuelve a pedir", async () => {
    conSesion();
    let intentos = 0;
    server.use(
      http.get(apiUrl("/tramites"), ({ request }) => {
        const estado = new URL(request.url).searchParams.get("estado");
        if (estado !== "PENDIENTE_REVISION") return HttpResponse.json(paginaTramites([], 0));
        intentos += 1;
        return intentos === 1
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json(paginaTramites([tramite({ id: 1 })], 1));
      }),
    );
    montar();

    const panel = await screen.findByRole("region", { name: /Lo que necesita tu atención/ });
    expect(await within(panel).findByText("No se ha podido cargar")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: "Reintentar" }));
    expect(await within(panel).findByRole("button", { name: "Revisar trámite #1" })).toBeInTheDocument();
    expect(intentos).toBe(2);
  });
});

describe("DashboardPage: plazos y avisos", () => {
  it("muestra las novedades reales", async () => {
    conSesion();
    conAlertas([
      alerta({ id: "a1", titulo: "Baja por confirmar", detalle: "Vence el 1 de diciembre", severidad: "critical" }),
    ]);
    tramitesPorEstado({});
    montar();

    const panel = await screen.findByRole("region", { name: /Plazos y avisos/ });
    expect(await within(panel).findByText("Baja por confirmar")).toBeInTheDocument();
    expect(within(panel).getByText("Vence el 1 de diciembre")).toBeInTheDocument();
  });

  it("sin novedades, dice que estás al día", async () => {
    conSesion();
    tramitesPorEstado({});
    montar();

    const panel = await screen.findByRole("region", { name: /Plazos y avisos/ });
    expect(await within(panel).findByText(/Estás al día/)).toBeInTheDocument();
  });
});

describe("DashboardPage: actividad reciente", () => {
  it("muestra lo último hecho en OVZ con quién y cuándo", async () => {
    conSesion();
    tramitesPorEstado({
      HECHO_EN_OVZ: paginaTramites(
        [
          tramite({
            id: 42,
            estado: "HECHO_EN_OVZ",
            tipoTramite: "BAJA_MUERTE",
            ganaderoNombre: "José Martín Rosa",
            hechoEnOvzEn: "2026-10-07T10:30:00Z",
            hechoEnOvzPorNombre: "Ana Pérez",
          }),
        ],
        1,
      ),
    });
    montar();

    const panel = await screen.findByRole("region", { name: /Actividad reciente/ });
    const fila = await within(panel).findByRole("button", { name: "Ver trámite #42" });
    expect(within(fila).getByText(/Baja por muerte/)).toBeInTheDocument();
    expect(within(fila).getByText(/Hecho en OVZ por Ana Pérez/)).toBeInTheDocument();
  });

  it("sin nada hecho, lo dice de forma honesta", async () => {
    conSesion();
    tramitesPorEstado({});
    montar();

    const panel = await screen.findByRole("region", { name: /Actividad reciente/ });
    expect(await within(panel).findByText(/Aún no hay actividad reciente/)).toBeInTheDocument();
  });
});

describe("DashboardPage: mensajes de WhatsApp", () => {
  it("muestra el último mensaje con su texto y en qué trámite se convirtió", async () => {
    conSesion();
    // El widget pide /tramites SIN estado (lista general) y filtra origen=WHATSAPP; luego el detalle.
    server.use(
      http.get(apiUrl("/tramites"), ({ request }) => {
        const estado = new URL(request.url).searchParams.get("estado");
        if (estado) return HttpResponse.json(paginaTramites([], 0));
        return HttpResponse.json(
          paginaTramites([
            tramite({ id: 88, origen: "WHATSAPP", tipoTramite: "BAJA_MUERTE", ganaderoNombre: "Juan Prieto" }),
          ], 1),
        );
      }),
      http.get(apiUrl("/tramites/:id"), ({ params }) =>
        HttpResponse.json({
          ...detalle(Number(params.id)),
          mensajeOriginal: "se ha muerto la vaca 4521",
          whatsapp: {
            destinatarioNombre: "Juan Prieto",
            telefonoEnmascarado: "+34 6·· ··· 222",
            contactoActivo: true,
            ventanaAbiertaHasta: null,
            firmaGestoria: "Gestoría",
            motivoNoDisponible: null,
            respuestas: [],
          },
        }),
      ),
    );
    montar();

    const panel = await screen.findByRole("region", { name: /Mensajes de WhatsApp/ });
    expect(await within(panel).findByText("se ha muerto la vaca 4521")).toBeInTheDocument();
    expect(within(panel).getByText("Juan Prieto")).toBeInTheDocument();
    expect(within(panel).getByText(/Baja por muerte/)).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Ver bandeja" })).toBeInTheDocument();
  });

  it("sin mensajes de WhatsApp, lo dice de forma honesta", async () => {
    conSesion();
    tramitesPorEstado({});
    montar();

    const panel = await screen.findByRole("region", { name: /Mensajes de WhatsApp/ });
    expect(await within(panel).findByText(/Aún no has recibido mensajes por WhatsApp/)).toBeInTheDocument();
  });
});
