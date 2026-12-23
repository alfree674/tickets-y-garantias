import { render } from 'preact';
import { abrirAlmacenLocal } from './datos/almacen-local';
import { recogerVuelta } from './datos/drive/google';
import { Nube } from './datos/drive/nube';
import { App } from './interfaz/App';
import './interfaz/estilos.css';

// Antes que nada: si se vuelve de Google, el permiso viene en la dirección y hay que quitarlo de ahí.
const vuelta = recogerVuelta();
const nube = new Nube(abrirAlmacenLocal());
render(<App nube={nube} />, document.getElementById('app')!);
void nube.empezar(vuelta).catch(() => {});
