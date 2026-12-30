"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { listarProductos } from "@/lib/productos";
import { vendeServicios } from "@/lib/rubro";
import { useSession } from "@/lib/session";

type WhatsappStatus = { linked: boolean };

type Paso = { hecho: boolean; titulo: string; detalle: string; href: string; accion: string };

/**
 * Lo que falta para que el asistente de una cuenta de ventas venda de verdad.
 * Inicio lo muestra mientras la cuenta todavía no tiene chats.
 */
export function ColumnaVentas() {
  const { user } = useSession();
  // Una cuenta de servicios no tiene tienda ni productos: los textos hablan de sus servicios.
  const servicios = vendeServicios(user);
  const uno = servicios ? "servicio" : "producto";
  const varios = servicios ? "servicios" : "productos";
  const [productos, setProductos] = useState<number | null>(null);
  const [whatsapp, setWhatsapp] = useState<boolean | null>(null);
  const [mercadoPago, setMercadoPago] = useState<boolean | null>(null);

  useEffect(() => {
    // Las suscripciones también son catálogo cargado.
    listarProductos({})
      .then((listado) => setProductos(listado.total))
      .catch(() => setProductos(null));
    apiFetch("/whatsapp/status")
      .then((res) => (res.ok ? (res.json() as Promise<WhatsappStatus>) : null))
      .then((estado) => setWhatsapp(estado?.linked ?? false))
      .catch(() => setWhatsapp(null));
    apiFetch("/mercadopago/estado")
      .then((res) => (res.ok ? (res.json() as Promise<{ conectada: boolean }>) : null))
      .then((estado) => setMercadoPago(estado?.conectada ?? false))
      .catch(() => setMercadoPago(null));
  }, []);

  const pasos: Paso[] = [
    {
      hecho: (productos ?? 0) > 0,
      titulo: servicios ? "Cargá tus servicios" : "Cargá tu catálogo",
      detalle:
        productos && productos > 0
          ? `${productos.toLocaleString("es-AR")} ${productos === 1 ? `${uno} cargado` : `${varios} cargados`}.`
          : `Subí tu lista de ${varios} en una planilla o cargalos de a uno.`,
      href: "/productos",
      accion: productos && productos > 0 ? `Ver ${varios}` : `Cargar ${varios}`,
    },
    {
      hecho: mercadoPago === true,
      titulo: "Conectá Mercado Pago",
      detalle: mercadoPago
        ? "Tu asistente manda links de pago a tu nombre."
        : servicios
          ? "Para que el asistente cobre con link y puedas vender suscripciones. Sin esto, las contrataciones quedan anotadas y cobrás vos."
          : "Para que el asistente cobre con link. Sin esto, los pedidos quedan anotados y cobrás vos.",
      href: "/cuenta",
      accion: mercadoPago ? "Ver cuenta" : "Conectar",
    },
  ];
  // El admin no necesita WhatsApp: el paso sólo aparece si ya lo conectó.
  if (!user?.esAdmin || whatsapp === true) {
    pasos.push({
      hecho: whatsapp === true,
      titulo: "Vinculá tu WhatsApp",
      detalle: whatsapp ? "Tu asistente ya responde en tu número." : "Conectá tu WhatsApp para que el asistente atienda.",
      href: "/vincular",
      accion: whatsapp ? "Ver vinculación" : "Vincular",
    });
  }

  return (
    <section data-tutorial="resumen" aria-label={servicios ? "Tu negocio" : "Tu tienda"} className="px-4 pt-4 pb-6">
      <h2 className="font-display text-[19px] font-bold text-ink">{servicios ? "Tu negocio" : "Tu tienda"}</h2>
      <p className="mt-0.5 mb-4 text-sm leading-[1.5] text-ink-secondary">
        Todavía no hay chats. Cuando un cliente le escriba a tu WhatsApp, lo vas a ver acá.
      </p>
      <ol className="border-t border-line">
        {pasos.map((paso) => (
          <li key={paso.titulo} className="flex items-start gap-3 border-b border-line py-3">
            <span
              aria-hidden="true"
              className={`grid size-7 flex-none place-items-center rounded-full text-[13px] font-bold ${
                paso.hecho ? "bg-success-text text-white" : "border-2 border-line-strong"
              }`}
            >
              {paso.hecho ? "✓" : ""}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-bold text-ink">
                {paso.titulo}
                <span className="sr-only">{paso.hecho ? " (hecho)" : " (pendiente)"}</span>
              </p>
              <p className="text-[13px] text-ink-secondary">{paso.detalle}</p>
            </div>
            <Link href={paso.href} className="flex-none py-1 text-[13.5px] font-bold text-link">
              {paso.accion}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
