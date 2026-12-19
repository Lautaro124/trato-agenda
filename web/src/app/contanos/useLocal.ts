"use client";

import { useCallback, useMemo, useState } from "react";
import {
  problemaDeLaDireccion,
  problemasDeContacto,
  type CamposContacto,
  problemaDelEnlace,
  semanaDesde,
  semanaInicial,
  type LocalPresencial,
  type OpcionLugar,
  type TipoLugar,
} from "@/lib/local";
import { useSemana } from "./useSemana";

const RESUMEN_LUGAR: Record<OpcionLugar, string> = {
  local: "En un local",
  casa: "En tu casa",
  ninguno: "Sin lugar fijo",
};

/**
 * El lugar donde se atiende. Lo usan el paso "Tu local" (ventas) o "Dónde
 * atendés" (turnos, `paraAgenda`) de /contanos y la sección de /cuenta, que
 * muestran los mismos controles sobre el mismo estado (igual que
 * useTiposEvento con /reuniones). En turnos no hay horarios ni retiro: cuándo
 * atiende ya lo dicen la franja y las clases; sí la dirección, obligatoria.
 */
export function useLocal(inicial: LocalPresencial | null = null, { paraAgenda = false }: { paraAgenda?: boolean } = {}) {
  // Turnos arranca en "local": es la respuesta más común y el paso queda listo con sólo escribir la dirección.
  const [tieneLocal, setTieneLocal] = useState(inicial?.tieneLocal ?? paraAgenda);
  const [lugar, setLugar] = useState<TipoLugar>(inicial?.lugar ?? "local");
  const [direccion, setDireccion] = useState(inicial?.direccion ?? "");
  const [enlaceUbicacion, setEnlaceUbicacion] = useState(inicial?.enlaceUbicacion ?? "");
  const [retiroEnLocal, setRetiroEnLocal] = useState(inicial?.retiroEnLocal ?? false);
  const [comoLlegar, setComoLlegar] = useState(inicial?.comoLlegar ?? "");
  const [contacto, setContacto] = useState<CamposContacto>(() => ({
    web: inicial?.contacto?.web ?? "",
    instagram: inicial?.contacto?.instagram ? `@${inicial.contacto.instagram}` : "",
    telefono: inicial?.contacto?.telefono ?? "",
    email: inicial?.contacto?.email ?? "",
  }));
  const cambiarContacto = useCallback(
    (cambio: Partial<CamposContacto>) => setContacto((previo) => ({ ...previo, ...cambio })),
    [],
  );
  const horarios = useSemana(() => (inicial?.tieneLocal ? semanaDesde(inicial.horarios) : semanaInicial()));

  const opcionLugar: OpcionLugar = tieneLocal ? lugar : "ninguno";
  const elegirOpcionLugar = useCallback((opcion: OpcionLugar) => {
    setTieneLocal(opcion !== "ninguno");
    if (opcion !== "ninguno") setLugar(opcion);
  }, []);

  const problemas = useMemo(
    () => ({
      direccion: problemaDeLaDireccion(direccion, paraAgenda),
      enlace: problemaDelEnlace(enlaceUbicacion),
      contacto: problemasDeContacto(contacto),
    }),
    [direccion, enlaceUbicacion, paraAgenda, contacto],
  );

  // El contacto es de ventas y vale tenga o no local.
  const contactoValido = paraAgenda || Object.values(problemas.contacto).every((problema) => problema === null);
  const valido =
    contactoValido &&
    (!tieneLocal ||
    (!problemas.direccion &&
      !problemas.enlace &&
      (paraAgenda || horarios.valida)));

  /**
   * Body de `local` en POST /agents/generate, POST /agents/generate-ventas y
   * PUT /agents/me/local. Lo vacío no viaja.
   */
  const payload = useCallback((): LocalPresencial => {
    const datosDeContacto = {
      web: contacto.web.trim(),
      instagram: contacto.instagram.trim().replace(/^@/, ""),
      telefono: contacto.telefono.replace(/\s+/g, " ").trim(),
      email: contacto.email.trim(),
    };
    const conContacto = Object.values(datosDeContacto).some(Boolean)
      ? {
          contacto: Object.fromEntries(Object.entries(datosDeContacto).filter(([, valor]) => valor)),
        }
      : {};
    if (!tieneLocal) {
      return { tieneLocal: false, horarios: [], retiroEnLocal: false, ...(paraAgenda ? {} : conContacto) };
    }
    const direccionLimpia = direccion.trim();
    const enlaceLimpio = enlaceUbicacion.trim();
    if (paraAgenda) {
      return {
        tieneLocal: true,
        lugar,
        direccion: direccionLimpia,
        ...(enlaceLimpio ? { enlaceUbicacion: enlaceLimpio } : {}),
        horarios: [],
        retiroEnLocal: false,
      };
    }
    return {
      tieneLocal: true,
      ...(direccionLimpia ? { direccion: direccionLimpia } : {}),
      ...(enlaceLimpio ? { enlaceUbicacion: enlaceLimpio } : {}),
      horarios: horarios.franjas(),
      retiroEnLocal,
      ...(comoLlegar.trim() ? { comoLlegar: comoLlegar.trim() } : {}),
      ...conContacto,
    };
  }, [tieneLocal, direccion, enlaceUbicacion, horarios, retiroEnLocal, paraAgenda, lugar, comoLlegar, contacto]);

  const resumenVentas = tieneLocal ? direccion.trim() || "Con local" : "Sólo online";
  const resumen = paraAgenda ? RESUMEN_LUGAR[opcionLugar] : resumenVentas;

  return {
    tieneLocal,
    setTieneLocal,
    opcionLugar,
    elegirOpcionLugar,
    direccion,
    setDireccion,
    enlaceUbicacion,
    setEnlaceUbicacion,
    retiroEnLocal,
    setRetiroEnLocal,
    /** Sólo ventas: referencias para llegar al local. */
    comoLlegar,
    setComoLlegar,
    /** Sólo ventas: web, Instagram, teléfono y email del negocio. */
    contacto,
    cambiarContacto,
    /** Los horarios del local (sólo ventas), para EditorSemana. */
    horarios,
    semana: horarios.semana,
    problemas,
    valido,
    payload,
    /** Para el riel del wizard. */
    resumen,
  };
}

export type LocalState = ReturnType<typeof useLocal>;
