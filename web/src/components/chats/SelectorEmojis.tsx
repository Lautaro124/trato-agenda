"use client";

import { useId, useState } from "react";

/**
 * Emojis para el campo de texto del chat. Lista corta y propia (sin
 * dependencias): lo que más se usa atendiendo clientes, con palabras en
 * español para buscar. Elegir uno no cierra el panel, así se ponen varios.
 */
type Emoji = { c: string; nombre: string };

const GRUPOS: { titulo: string; emojis: Emoji[] }[] = [
  {
    titulo: "Frecuentes",
    emojis: [
      { c: "😊", nombre: "sonrisa feliz" },
      { c: "👍", nombre: "pulgar arriba ok bien" },
      { c: "🙌", nombre: "manos arriba genial" },
      { c: "❤️", nombre: "corazón amor" },
      { c: "🙏", nombre: "gracias por favor" },
      { c: "😉", nombre: "guiño" },
      { c: "✅", nombre: "listo hecho check" },
      { c: "📦", nombre: "paquete envío caja" },
    ],
  },
  {
    titulo: "Caras y gestos",
    emojis: [
      { c: "😀", nombre: "cara feliz" },
      { c: "😁", nombre: "sonrisa amplia" },
      { c: "😂", nombre: "risa lágrimas" },
      { c: "🙂", nombre: "sonrisa leve" },
      { c: "😍", nombre: "enamorado me encanta" },
      { c: "🤗", nombre: "abrazo" },
      { c: "🤔", nombre: "pensando duda" },
      { c: "😅", nombre: "alivio nervios" },
      { c: "😎", nombre: "canchero lentes" },
      { c: "🥳", nombre: "festejo fiesta" },
      { c: "😮", nombre: "sorpresa" },
      { c: "😢", nombre: "triste" },
      { c: "😔", nombre: "perdón apenado" },
      { c: "🥰", nombre: "cariño" },
      { c: "😇", nombre: "angelito" },
      { c: "🤩", nombre: "estrellas wow" },
      { c: "👋", nombre: "saludo hola chau" },
      { c: "👌", nombre: "perfecto ok" },
      { c: "👏", nombre: "aplausos" },
      { c: "💪", nombre: "fuerza" },
      { c: "🤝", nombre: "trato acuerdo apretón" },
      { c: "✌️", nombre: "paz victoria" },
      { c: "🤞", nombre: "suerte dedos cruzados" },
      { c: "👀", nombre: "ojos mirar" },
    ],
  },
  {
    titulo: "Negocio y objetos",
    emojis: [
      { c: "🛍️", nombre: "compras bolsa" },
      { c: "🛒", nombre: "carrito" },
      { c: "💳", nombre: "tarjeta pago" },
      { c: "💵", nombre: "efectivo plata billete" },
      { c: "💸", nombre: "pago plata" },
      { c: "🧾", nombre: "factura recibo ticket" },
      { c: "🚚", nombre: "envío camión entrega" },
      { c: "🏍️", nombre: "moto envío" },
      { c: "📍", nombre: "ubicación dirección" },
      { c: "🏠", nombre: "casa domicilio" },
      { c: "🏪", nombre: "local tienda" },
      { c: "📅", nombre: "fecha calendario turno" },
      { c: "⏰", nombre: "hora reloj alarma" },
      { c: "📞", nombre: "teléfono llamada" },
      { c: "📸", nombre: "foto cámara" },
      { c: "🎁", nombre: "regalo" },
      { c: "🏷️", nombre: "precio etiqueta oferta" },
      { c: "⭐", nombre: "estrella" },
      { c: "🔥", nombre: "fuego oferta" },
      { c: "✨", nombre: "brillo nuevo" },
      { c: "🎉", nombre: "celebración fiesta" },
      { c: "💯", nombre: "cien" },
      { c: "❗", nombre: "importante exclamación" },
      { c: "❓", nombre: "pregunta" },
    ],
  },
];

function plano(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export function SelectorEmojis({ onElegir }: Readonly<{ onElegir: (emoji: string) => void }>) {
  const [busqueda, setBusqueda] = useState("");
  const idBuscar = useId();
  const termino = plano(busqueda.trim());
  const grupos = termino
    ? [{ titulo: "Resultados", emojis: GRUPOS.flatMap((g) => g.emojis).filter((e) => plano(e.nombre).includes(termino)) }]
    : GRUPOS;
  // Sin repetir: "Resultados" puede traer el mismo emoji de dos grupos.
  const vistos = new Set<string>();

  return (
    <div
      role="dialog"
      aria-label="Emojis"
      className="absolute bottom-[calc(100%+8px)] left-0 z-20 flex max-h-80 w-[min(344px,calc(100vw-24px))] flex-col gap-2 rounded-lg border border-line bg-card p-3 shadow-[var(--ds-shadow-lg)]"
    >
      <label htmlFor={idBuscar} className="sr-only">
        Buscar emoji
      </label>
      <input
        id={idBuscar}
        type="search"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        placeholder="Buscar emoji"
        autoComplete="off"
        className="h-10 w-full rounded-sm border border-line-strong bg-card px-3 text-sm text-ink"
      />
      <div className="min-h-0 overflow-y-auto">
        {grupos.map((grupo) => (
          <section key={grupo.titulo} aria-label={grupo.titulo} className="mb-1">
            <h3 className="mt-1 mb-1 text-xs font-bold text-ink-secondary">{grupo.titulo}</h3>
            {grupo.emojis.length === 0 ? (
              <p className="py-2 text-sm text-ink-secondary">No encontramos ese emoji.</p>
            ) : (
              <div className="grid grid-cols-8 gap-0.5">
                {grupo.emojis.map((emoji) => {
                  if (termino && vistos.has(emoji.c)) return null;
                  vistos.add(emoji.c);
                  return (
                    <button
                      key={emoji.c}
                      type="button"
                      title={emoji.nombre.split(" ")[0]}
                      aria-label={emoji.nombre.split(" ")[0]}
                      onClick={() => onElegir(emoji.c)}
                      className="grid size-9 cursor-pointer place-items-center rounded-sm text-[22px] leading-none hover:bg-sunken"
                    >
                      {emoji.c}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
