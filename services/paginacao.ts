const TAMANHO_PAGINA = 1000; // limite de linhas por resposta do PostgREST/Supabase

/** Busca todas as linhas de uma consulta, paginando com range() — evita o truncamento em 1.000 linhas. */
export const buscarTodos = async <T = any>(montar: () => any): Promise<T[]> => {
  const linhas: T[] = [];
  for (let inicio = 0; ; inicio += TAMANHO_PAGINA) {
    const { data, error } = await montar().range(inicio, inicio + TAMANHO_PAGINA - 1);
    if (error) throw error;
    linhas.push(...((data || []) as T[]));
    if (!data || data.length < TAMANHO_PAGINA) return linhas;
  }
};
