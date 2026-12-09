"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useState } from "react";
import { attemptChunkErrorRecovery, isChunkLoadError } from "@/lib/ui/chunkRecovery";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isRecoveringChunk, setIsRecoveringChunk] = useState(false);

  useEffect(() => {
    if (isChunkLoadError(error)) {
      const triggered = attemptChunkErrorRecovery(error, process.env.NEXT_PUBLIC_BUILD_ID);
      if (triggered) {
        setIsRecoveringChunk(true);
        return;
      }
    }
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="es">
      <body className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-slate-800">
        <div className="max-w-md w-full bg-white rounded-xl shadow-lg p-6 border border-slate-200 text-center">
          <h2 className="text-xl font-bold text-slate-900 mb-2">
            {isRecoveringChunk ? "Actualizando a la última versión..." : "¡Algo inesperado ocurrió!"}
          </h2>
          <p className="text-sm text-slate-600 mb-4">
            {isRecoveringChunk
              ? "Detectamos una actualización reciente en el sistema. Recargando automáticamente..."
              : "El error ha sido registrado por nuestro sistema de monitoreo en tiempo real."}
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-sm font-semibold transition cursor-pointer"
            >
              Recargar página
            </button>
            {!isRecoveringChunk && (
              <button
                type="button"
                onClick={() => reset()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold transition cursor-pointer"
              >
                Intentar de nuevo
              </button>
            )}
          </div>
        </div>
      </body>
    </html>
  );
}
