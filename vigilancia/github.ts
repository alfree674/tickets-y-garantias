/** Lo justo de la API de GitHub para abrir y cerrar la incidencia. */
export const ETIQUETA = 'cambio-legal';
export const ETIQUETA_FALLO = 'fallo-vigilancia';

interface Incidencia { number: number; html_url: string; body: string | null }

export class GitHub {
  private repo: string;
  private permiso: string;
  private pedirWeb: typeof fetch;

  constructor(repo: string, permiso: string, pedirWeb: typeof fetch = fetch) {
    this.repo = repo;
    this.permiso = permiso;
    this.pedirWeb = pedirWeb;
  }

  private async pedir<T>(metodo: string, ruta: string, cuerpo?: object, vale: number[] = []): Promise<T> {
    const r = await this.pedirWeb(`https://api.github.com/repos/${this.repo}${ruta}`, {
      method: metodo,
      headers: { authorization: `Bearer ${this.permiso}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'vigilar-ley' },
      body: cuerpo && JSON.stringify(cuerpo),
    });
    if (!r.ok && !vale.includes(r.status)) throw new Error(`GitHub ha respondido ${r.status} a ${metodo} ${ruta}: ${await r.text()}`);
    return (await r.json()) as T;
  }

  // Se busca por etiqueta porque solo el dueño y este flujo pueden ponerla:
  // cualquiera puede abrir una incidencia con el mismo título.
  private abiertas(etiqueta: string) {
    return this.pedir<Incidencia[]>('GET', `/issues?state=open&labels=${etiqueta}&per_page=100`);
  }

  /** Abre la incidencia, o la pone al día si ya había una. Devuelve su dirección. */
  async avisar(titulo: string, cuerpo: string, marca: string): Promise<string> {
    const [ya] = await this.abiertas(ETIQUETA);
    if (ya) {
      if (!ya.body?.includes(marca)) {
        await this.pedir('PATCH', `/issues/${ya.number}`, { title: titulo, body: cuerpo });
        // Cambiar el texto no manda correo; un comentario, sí.
        await this.pedir('POST', `/issues/${ya.number}/comments`, { body: 'El texto oficial ha vuelto a cambiar. He actualizado la descripción y el código.' });
      }
      return ya.html_url;
    }
    // 422: la etiqueta ya existe.
    await this.pedir('POST', '/labels', { name: ETIQUETA, color: 'ec5b24', description: 'Ha cambiado el texto oficial' }, [422]);
    const nueva = await this.pedir<Incidencia>('POST', '/issues', { title: titulo, body: cuerpo, labels: [ETIQUETA], assignees: [this.repo.split('/')[0]] });
    return nueva.html_url;
  }

  async cerrar(etiqueta: string, porque: string): Promise<void> {
    for (const i of await this.abiertas(etiqueta)) {
      await this.pedir('POST', `/issues/${i.number}/comments`, { body: porque });
      await this.pedir('PATCH', `/issues/${i.number}`, { state: 'closed' });
    }
  }
}
