/** Decide cuándo se sincroniza y cuenta a la interfaz cómo va. */
import type { Almacen, AlmacenLocal } from '../almacen';
import { hacerMini } from '../imagenes';
import type { Archivo } from '../modelo';
import { abrirDrive, ErrorDrive, SesionCaducada, SinConexion } from './api';
import { configurado, entrar, olvidarPermiso, permiso, renovarAlAbrir, type Vuelta } from './google';
import { sincronizar } from './sincronizar';

interface Cuenta { id: string; correo: string }

export interface EstadoNube {
  configurado: boolean;
  /** Null: este dispositivo no está conectado a Drive. */
  cuenta: Cuenta | null;
  fase: 'quieta' | 'trabajando' | 'sin-conexion' | 'sin-permiso' | 'error';
  mensaje: string;
  pendientes: number;
  /** Ids de compras cambiadas aquí y en otro dispositivo. */
  conflictos: string[];
  /** Última vez que todo quedó al día. */
  ultima: string | null;
  /** Sube cuando cambian las compras del dispositivo. */
  version: number;
}

function explicar(e: unknown): Pick<EstadoNube, 'fase' | 'mensaje'> {
  if (e instanceof SinConexion) return { fase: 'sin-conexion', mensaje: '' };
  if (e instanceof SesionCaducada) return { fase: 'sin-permiso', mensaje: '' };
  let mensaje = 'No se ha podido sincronizar. Lo que falta sigue guardado en este dispositivo.';
  if (e instanceof ErrorDrive) {
    if (e.motivo === 'storageQuotaExceeded') mensaje = 'No queda espacio en tu Google Drive. Lo que falta sigue guardado en este dispositivo.';
    else if (e.motivo === 'accessNotConfigured' || e.motivo === 'SERVICE_DISABLED') mensaje = 'Falta activar Google Drive API en tu proyecto de Google Cloud.';
    else mensaje += ` (${e.message})`;
  } else if (e instanceof DOMException && e.name === 'QuotaExceededError') mensaje = 'No queda espacio en este dispositivo.';
  return { fase: 'error', mensaje };
}

export class Nube {
  estado: EstadoNube = { configurado, cuenta: null, fase: 'quieta', mensaje: '', pendientes: 0, conflictos: [], ultima: null, version: 0 };
  private oyentes = new Set<() => void>();
  private reloj = 0;
  private enMarcha: Promise<void> | null = null;
  private repetir = false;
  private bajados = new Map<string, Archivo>();
  private drive = abrirDrive(permiso);
  /** El guardado que usa la interfaz: el del dispositivo, y Drive para lo que ya no está en él. */
  readonly almacen: Almacen;

  constructor(private local: AlmacenLocal) {
    const luego = async <T>(p: Promise<T>): Promise<T> => {
      const r = await p;
      await this.contar();
      this.pedir();
      return r;
    };
    this.almacen = {
      compras: () => local.compras(),
      mini: (id) => local.mini(id),
      borrador: () => local.borrador(),
      guardarBorrador: (b) => local.guardarBorrador(b),
      remitente: () => local.remitente(),
      guardarRemitente: (r) => local.guardarRemitente(r),
      aprendido: () => local.aprendido(),
      aprender: (n) => luego(local.aprender(n)),
      borrarPrueba: () => local.borrarPrueba(),
      guardar: (c, n) => luego(local.guardar(c, n)),
      borrar: (id) => luego(local.borrar(id)),
      archivo: async (id) => (await local.archivo(id)) ?? this.bajar(id),
    };
  }

  oir(f: () => void): () => void {
    this.oyentes.add(f);
    return () => this.oyentes.delete(f);
  }
  private poner(x: Partial<EstadoNube>) {
    this.estado = { ...this.estado, ...x };
    for (const f of this.oyentes) f();
  }
  private async contar() {
    const s = await this.local.sincs();
    this.poner({ pendientes: s.filter((x) => x.pendiente && !x.conflicto).length, conflictos: s.filter((x) => x.conflicto).map((x) => x.id) });
  }

  /** Se llama una vez, al abrir la app. `vuelta` es la respuesta de Google, si se viene de allí. */
  async empezar(vuelta: Vuelta | null) {
    const cuenta = (await this.local.leerVario<Cuenta>('cuenta')) ?? null;
    this.poner({ cuenta, ultima: (await this.local.leerVario<string>('ultima')) ?? null });
    await this.contar();
    if (!configurado) return;
    addEventListener('online', () => this.pedir(0));
    addEventListener('offline', () => this.estado.cuenta && this.poner({ fase: 'sin-conexion' }));
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && this.pedir());
    if (vuelta && !vuelta.bien && vuelta.motivo) return this.poner({ fase: 'error', mensaje: vuelta.motivo });
    if (vuelta?.bien && !cuenta) return this.vincular();
    if (!cuenta) return;
    if (!permiso() && navigator.onLine && (await renovarAlAbrir(cuenta.correo))) return;
    await this.sincronizar();
  }

  /** Lleva a la página de Google. La app se vuelve a abrir al terminar. */
  conectar() {
    entrar(this.estado.cuenta?.correo ?? null);
  }

  private async vincular() {
    this.poner({ fase: 'trabajando', mensaje: '' });
    try {
      const cuenta = await this.drive.usuario();
      await this.local.guardarVario('cuenta', cuenta);
      this.poner({ cuenta });
    } catch (e) {
      return this.poner(explicar(e));
    }
    await this.sincronizar();
  }

  /** Quita las compras de este dispositivo. En Drive no se toca nada. */
  async desconectar(): Promise<boolean> {
    await this.sincronizar();
    if (this.estado.fase !== 'quieta' || this.estado.pendientes || this.estado.conflictos.length) return false;
    await this.local.vaciar();
    olvidarPermiso();
    this.bajados.clear();
    this.poner({ cuenta: null, ultima: null, pendientes: 0, version: this.estado.version + 1 });
    return true;
  }

  async conflicto(id: string) {
    return (await this.local.sincs()).find((s) => s.id === id)?.conflicto ?? null;
  }
  async resolver(id: string, quedarse: 'aqui' | 'drive') {
    await this.local.resolver(id, quedarse);
    await this.contar();
    this.poner({ version: this.estado.version + 1 });
    this.pedir(0);
  }

  /** Sincroniza dentro de un momento, para juntar varios cambios seguidos. */
  pedir(espera = 800) {
    if (!this.estado.cuenta) return;
    clearTimeout(this.reloj);
    this.reloj = window.setTimeout(() => void this.sincronizar(), espera);
  }

  async sincronizar(): Promise<void> {
    if (!this.estado.cuenta) return;
    if (this.enMarcha) {
      this.repetir = true;
      return this.enMarcha;
    }
    this.enMarcha = this.conTurno().finally(() => {
      this.enMarcha = null;
    });
    await this.enMarcha;
    if (this.repetir) {
      this.repetir = false;
      await this.sincronizar();
    }
  }

  /** Dos ventanas abiertas no deben sincronizar a la vez. */
  private conTurno(): Promise<void> {
    return navigator.locks ? navigator.locks.request('archivo-sinc', () => this.pasada()) : this.pasada();
  }

  private async pasada() {
    if (!permiso()) return this.poner({ fase: navigator.onLine ? 'sin-permiso' : 'sin-conexion', mensaje: '' });
    this.poner({ fase: 'trabajando', mensaje: '' });
    const cambio = () => {
      this.poner({ version: this.estado.version + 1 });
      void this.contar();
    };
    try {
      const u = await this.drive.usuario();
      if (u.id !== this.estado.cuenta!.id) {
        olvidarPermiso();
        this.poner({ fase: 'error', mensaje: `Has entrado con otra cuenta de Google. Este dispositivo usa ${this.estado.cuenta!.correo}. Entra con esa o desconéctalo en Ajustes.` });
        return;
      }
      const r = await sincronizar(this.local, this.drive, hacerMini, cambio);
      const avisos = [
        r.versionNueva ? 'Hay compras guardadas con una versión más nueva. Actualiza la app para verlas.' : r.ilegibles && 'Hay archivos en la carpeta de Drive que no se pueden leer. No se han tocado.',
        r.sinSubir && 'Falta algún archivo por subir. Se volverá a intentar.',
        r.recuperadas && 'Se conserva una compra que borraste aquí, porque la habías cambiado en otro dispositivo.',
      ].filter(Boolean);
      const ultima = new Date().toISOString();
      await this.local.guardarVario('ultima', ultima);
      this.poner({ fase: 'quieta', mensaje: avisos.join(' '), ultima });
    } catch (e) {
      if (e instanceof SesionCaducada) olvidarPermiso();
      this.poner(explicar(e));
    } finally {
      await this.contar();
    }
  }

  private async bajar(id: string): Promise<Archivo | undefined> {
    const ya = this.bajados.get(id);
    if (ya) return ya;
    const r = await this.local.remoto(id);
    if (!r?.subido) return undefined;
    let bytes: ArrayBuffer;
    try {
      bytes = await this.drive.bajar(r.drive);
    } catch (e) {
      if (e instanceof ErrorDrive && e.estado === 404) return undefined;
      if (e instanceof SesionCaducada) {
        olvidarPermiso();
        this.poner({ fase: 'sin-permiso', mensaje: '' });
      }
      throw e;
    }
    const a: Archivo = { id, tipo: r.tipo, nombre: r.nombre, creado: r.creado, bytes };
    // En memoria, solo las últimas: al cerrar la app desaparecen.
    this.bajados.set(id, a);
    if (this.bajados.size > 8) this.bajados.delete(this.bajados.keys().next().value!);
    return a;
  }
}
