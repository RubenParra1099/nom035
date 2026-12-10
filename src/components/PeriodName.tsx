"use client";
import { useEffect, useState } from "react";

/** Evento con el nombre de la evaluación para el periodo filtrado en el tablero. */
export const PERIOD_EVENT = "nom035:period";

/** Nombre de la evaluación que sigue al filtro de aplicación del tablero (mes filtrado). */
export default function PeriodName({ name }: { name: string }) {
  const [shown, setShown] = useState(name);
  useEffect(() => {
    const on = (e: Event) => setShown((e as CustomEvent<string>).detail || name);
    window.addEventListener(PERIOD_EVENT, on);
    return () => window.removeEventListener(PERIOD_EVENT, on);
  }, [name]);
  return <>{shown}</>;
}
