import { render } from 'preact';
import { abrirAlmacenLocal } from './datos/almacen-local';
import { App } from './interfaz/App';
import './interfaz/estilos.css';

render(<App almacen={abrirAlmacenLocal()} />, document.getElementById('app')!);
