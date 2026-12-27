import { AsistenteChat } from './AsistenteChat';

export default function AsistentePage() {
  return (
    <div className="flex h-[calc(100dvh-12rem)] min-h-[26rem] flex-col lg:h-[calc(100dvh-9.5rem)]">
      <header className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="overline">Asistente IA</p>
        <h1 className="font-display text-xl font-bold text-bone">Entrophy</h1>
        <p className="text-xs text-muted">
          Consulta el panel y ejecuta acciones — las críticas piden tu TOTP.
        </p>
      </header>
      <div className="min-h-0 flex-1">
        <AsistenteChat />
      </div>
    </div>
  );
}
