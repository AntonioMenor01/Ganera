import { httpClient } from "@/shared/api/httpClient";
import type { Pagina } from "@/shared/api/types";

/** Una persona del equipo de la gestoría (multiusuario). Nunca trae la contraseña. */
export interface Usuario {
  id: number;
  nombre: string;
  email: string;
  activo: boolean;
}

/** Respuesta del alta: el usuario + la contraseña temporal, que se muestra UNA vez. */
export interface UsuarioCreado extends Usuario {
  passwordTemporal: string;
}

export async function listarUsuarios(page = 0, size = 100): Promise<Pagina<Usuario>> {
  const { data } = await httpClient.get<Pagina<Usuario>>("/usuarios", { params: { page, size } });
  return data;
}

export async function crearUsuario(nombre: string, email: string): Promise<UsuarioCreado> {
  const { data } = await httpClient.post<UsuarioCreado>("/usuarios", { nombre, email });
  return data;
}

export async function desactivarUsuario(id: number): Promise<void> {
  await httpClient.delete(`/usuarios/${id}`);
}

export async function reactivarUsuario(id: number): Promise<Usuario> {
  const { data } = await httpClient.post<Usuario>(`/usuarios/${id}/reactivar`);
  return data;
}
