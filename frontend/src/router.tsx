import { createBrowserRouter, Navigate, type RouteObject } from "react-router-dom";
import { AppLayout } from "@/shared/layout/AppLayout";
import { RequireAuth } from "@/shared/auth/RequireAuth";
import { LoginPage } from "@/features/auth/LoginPage";
import { CambiarPasswordPage } from "@/features/auth/CambiarPasswordPage";
import { ExplotacionesPage } from "@/features/explotaciones/ExplotacionesPage";
import { ExplotacionDetallePage } from "@/features/explotaciones/ExplotacionDetallePage";
import { TramitesPage } from "@/features/tramites/TramitesPage";
import { FichaOvzPage } from "@/features/tramites/FichaOvzPage";
import { GanaderosPage } from "@/features/ganaderos/GanaderosPage";
import { GanaderoDetallePage } from "@/features/ganaderos/GanaderoDetallePage";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { BandejaPage } from "@/features/bandeja/BandejaPage";
import { CalendarioPage } from "@/features/calendario/CalendarioPage";
import { InformesPage } from "@/features/informes/InformesPage";
import { ConfiguracionPage } from "@/features/configuracion/ConfiguracionPage";

/** Exportadas para que los tests monten las rutas reales en un createMemoryRouter. */
export const routes: RouteObject[] = [
  { path: "/login", element: <LoginPage /> },
  // El alta pública está cerrada (POST /gestorias/registro responde 404 salvo con
  // ganera.registro.abierto) y pasará a la landing en el Prompt C: /registro ya no es una pantalla.
  // Se queda la ruta para que un enlace o marcador antiguo lleve al login y no a un error.
  { path: "/registro", element: <Navigate to="/login" replace /> },
  {
    element: <RequireAuth />,
    children: [
      // Cambio obligatorio de la contraseña temporal del alta, sin la barra de la app (es previo a
      // usarla). RequireAuth manda aquí mientras debeCambiarPassword esté activo.
      { path: "/cambiar-password", element: <CambiarPasswordPage /> },
      // Ficha para OVZ: ventana auxiliar junto a OVZ, sin la barra de la app (fuera de AppLayout).
      // Sin sesión (abierta sin heredarla), RequireAuth manda al login y este vuelve aquí (D3).
      { path: "/tramites/:id/ovz", element: <FichaOvzPage /> },
      {
        path: "/",
        element: <AppLayout />,
        children: [
          // Inicio: panel de resumen. La cola sigue en /tramites.
          { index: true, element: <DashboardPage /> },
          // Compuestas con GET /tramites (origen WHATSAPP / hechoEnOvzEn / conteos): no hay APIs
          // dedicadas de bandeja, calendario ni informes.
          { path: "bandeja", element: <BandejaPage /> },
          // «Control»: la única pantalla de trámites (controla y gestiona todos). La ruta interna
          // es /tramites (estable: enlaces, destino de login, ficha OVZ, estado de navegación);
          // /control y /control-tramites redirigen aquí para marcadores y para quien teclee /control.
          { path: "tramites", element: <TramitesPage /> },
          { path: "control", element: <Navigate to="/tramites" replace /> },
          { path: "control-tramites", element: <Navigate to="/tramites" replace /> },
          { path: "ganaderos", element: <GanaderosPage /> },
          { path: "ganaderos/:id", element: <GanaderoDetallePage /> },
          { path: "explotaciones", element: <ExplotacionesPage /> },
          { path: "explotaciones/:id", element: <ExplotacionDetallePage /> },
          { path: "calendario", element: <CalendarioPage /> },
          { path: "informes", element: <InformesPage /> },
          // Perfil + suscripción + CRUD contactos. Credenciales OVZ aplazadas (escalón 2).
          { path: "configuracion", element: <ConfiguracionPage /> },
          // Comodín: rutas desconocidas con sesión van al inicio. Sin sesión, RequireAuth
          // manda antes a /login. /facturacion ya no existe.
          { path: "*", element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
