import { AsistenteChat } from './AsistenteChat';
import { PantallaCompletaButton } from './PantallaCompletaButton';

export default function AsistentePage() {
  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Asistente IA</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Entrophy</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Tu copiloto en Gravity Labs: consulta licencias, clientes, cotizaciones y cobranza,
          y ejecuta acciones del panel. Las acciones críticas te pedirán tu código TOTP.
        </p>
      </header>
      <div className="mx-auto max-w-3xl">
        <AsistenteChat headerExtra={<PantallaCompletaButton />} />
      </div>
    </div>
  );
}
