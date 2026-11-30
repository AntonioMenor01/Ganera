/**
 * Normaliza texto para búsquedas locales (en cliente) insensibles a tildes: minúsculas y sin
 * diacríticos. Descompone con NFD y quita los combinantes, así `á→a`, `ü→u`, `ñ→n`, `ç→c` — el mismo
 * criterio que la búsqueda del backend (`NormalizadorBusqueda`), para que escribir «pena» encuentre
 * «Peña» y «lucia» encuentre «Lucía». No es para enviar al servidor (eso ya lo normaliza él): solo
 * para filtrar listas que ya están en memoria.
 */
export function normalizarBusqueda(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("es");
}
