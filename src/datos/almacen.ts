import type { Archivo, Compra } from './modelo';

/**
 * Lo que la interfaz necesita del guardado. Hoy lo cumple `almacen-local.ts`
 * (en el dispositivo). La fase 3 añade Google Drive detrás de esta misma forma.
 */
export interface Almacen {
  compras(): Promise<Compra[]>;
  archivo(id: string): Promise<Archivo | undefined>;
  /**
   * Guarda la compra y sus archivos nuevos en un solo paso: o entra todo o nada.
   * Lanza `CambiadaEnOtroSitio` si alguien la guardó después de que tú la leyeras.
   */
  guardar(compra: Compra, nuevos?: Archivo[]): Promise<Compra>;
  borrar(id: string): Promise<void>;
  /** Borra solo las compras marcadas como datos de prueba. */
  borrarPrueba(): Promise<number>;
  borrador(): Promise<Borrador | undefined>;
  guardarBorrador(b: Borrador | null): Promise<void>;
}

/** Compra nueva a medio escribir, por si el móvil cierra la app al abrir la cámara. */
export interface Borrador {
  compra: Compra;
  archivos: Archivo[];
}

export class CambiadaEnOtroSitio extends Error {
  constructor() {
    super('Esta compra ha cambiado en otra ventana desde que la abriste.');
    this.name = 'CambiadaEnOtroSitio';
  }
}
