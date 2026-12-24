import type { Sobre } from './drive/sobre';
import type { Leido } from '../lectura/corregir';
import type { Aprendido } from './aprendido';
import type { Archivo, Compra } from './modelo';

/** Lo que la interfaz necesita del guardado. */
export interface Almacen {
  compras(): Promise<Compra[]>;
  /** El archivo entero. Si ya no está en el dispositivo, se descarga. */
  archivo(id: string): Promise<Archivo | undefined>;
  /** Miniatura guardada en el dispositivo, para lo que ya está en Drive. Los PDF no tienen imagen. */
  mini(id: string): Promise<{ tipo: string; url: string | null } | undefined>;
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
  /** Nombre y contacto para firmar las cartas. Solo están en este dispositivo. */
  remitente(): Promise<Remitente>;
  guardarRemitente(r: Remitente): Promise<void>;
  /** Correcciones que la app recuerda para leer mejor los próximos tickets. */
  aprendido(): Promise<Aprendido>;
  /** Añade correcciones. Si ya había una para lo mismo, queda la más reciente. */
  aprender(nuevo: Aprendido): Promise<void>;
}

export interface Remitente {
  nombre: string;
  contacto: string;
}

/** Compra nueva a medio escribir, por si el móvil cierra la app al abrir la cámara. */
export interface Borrador {
  compra: Compra;
  archivos: Archivo[];
  /** Lo que se leyó del ticket. */
  leido?: Leido;
}

export class CambiadaEnOtroSitio extends Error {
  constructor() {
    super('Esta compra ha cambiado en otra ventana o dispositivo desde que la abriste.');
    this.name = 'CambiadaEnOtroSitio';
  }
}

/** Cómo está cada compra respecto a Drive. Las de prueba no tienen: nunca se suben. */
export interface Sinc {
  id: string;
  /** Id de su JSON en Drive. */
  drive: string | null;
  /** Marca de la última versión que este dispositivo y Drive tienen en común. */
  marca: string | null;
  /** Subida empezada y sin confirmar. Si Drive tiene esta marca, es que llegó. */
  enviando: { marca: string; rev: number } | null;
  pendiente: boolean;
  borrada: string | null;
  /** Cambió aquí y en otro dispositivo. No se sube hasta que el usuario elija. */
  conflicto: { drive: string; marca: string; sobre: Sobre } | null;
}

/** Un archivo que está en Drive o se está subiendo. */
export interface Remoto {
  id: string;
  compra: string;
  drive: string;
  subido: boolean;
  /** Puede estar en la papelera de Drive y hay que sacarlo. */
  revisar?: boolean;
  tipo: string;
  nombre: string;
  creado: string;
  mini: string | null;
}

export type Resultado = 'igual' | 'aplicada' | 'conflicto' | 'recuperada';

/** Lo que necesita la sincronización. Cada método es un solo paso: o entra todo o nada. */
export interface AlmacenLocal extends Almacen {
  sincs(): Promise<Sinc[]>;
  /** Todo lo necesario para subir una compra. Null si ya no hay nada que subir. */
  envio(id: string): Promise<{ sinc: Sinc; compra: Compra | null; remotos: Remoto[] } | null>;
  remoto(id: string): Promise<Remoto | undefined>;
  apuntarRemoto(r: Remoto): Promise<void>;
  /** Se llama antes de subir, para reconocer la subida si se corta. */
  empezarEnvio(id: string, drive: string, marca: string, rev: number): Promise<void>;
  /** Drive ya la tiene: suelta las fotos del dispositivo y manda las sobrantes a la papelera. */
  confirmarEnvio(id: string, marca: string): Promise<void>;
  /** Mete una versión de Drive. Si aquí también había cambios, los conserva y anota el conflicto. */
  aplicarRemota(drive: string, marca: string, sobre: Sobre): Promise<Resultado>;
  /** Su JSON ya no existe en Drive: hay que volver a subirla. */
  perdida(id: string): Promise<void>;
  resolver(id: string, quedarse: 'aqui' | 'drive'): Promise<void>;
  /** Ids de Drive que hay que mandar a la papelera. */
  basura(): Promise<string[]>;
  tirada(drive: string): Promise<void>;
  /** Quita del dispositivo lo que ya está en Drive. Falla si queda algo sin subir. */
  vaciar(): Promise<void>;
  leerVario<T>(clave: string): Promise<T | undefined>;
  guardarVario(clave: string, valor: unknown): Promise<void>;
}
