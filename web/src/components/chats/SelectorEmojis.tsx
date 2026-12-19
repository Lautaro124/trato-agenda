"use client";

import { useId, useState } from "react";

/**
 * Emojis para el campo de texto del chat. Lista corta y propia (sin
 * dependencias): lo que más se usa atendiendo clientes, con palabras en
 * español para buscar. Elegir uno no cierra el panel, así se ponen varios.
 */
type Emoji = { c: string; nombre: string };

/** Cada línea: el emoji y las palabras para buscarlo (la primera es su nombre). */
const LISTA: { titulo: string; lineas: string }[] = [
  {
    titulo: "Frecuentes",
    lineas: `
      😊 sonrisa feliz
      👍 pulgar arriba ok bien
      🙌 manos arriba genial
      ❤️ corazón amor
      🙏 gracias por favor
      😉 guiño
      ✅ listo hecho check
      📦 paquete envío caja
    `,
  },
  {
    titulo: "Caras y gestos",
    lineas: `
      😀 cara feliz
      😁 sonrisa amplia
      😂 risa lágrimas
      🙂 sonrisa leve
      😍 enamorado me encanta
      🤗 abrazo
      🤔 pensando duda
      😅 alivio nervios
      😎 canchero lentes
      🥳 festejo fiesta
      😮 sorpresa
      😢 triste
      😔 perdón apenado
      🥰 cariño
      😇 angelito
      🤩 estrellas wow
      👋 saludo hola chau
      👌 perfecto ok
      👏 aplausos
      💪 fuerza
      🤝 trato acuerdo apretón
      ✌️ paz victoria
      🤞 suerte dedos cruzados
      👀 ojos mirar
    `,
  },
  {
    titulo: "Negocio y objetos",
    lineas: `
      🛍️ compras bolsa
      🛒 carrito
      💳 tarjeta pago
      💵 efectivo plata billete
      💸 pago plata
      🧾 factura recibo ticket
      🚚 envío camión entrega
      🏍️ moto envío
      📍 ubicación dirección
      🏠 casa domicilio
      🏪 local tienda
      📅 fecha calendario turno
      ⏰ hora reloj alarma
      📞 teléfono llamada
      📸 foto cámara
      🎁 regalo
      🏷️ precio etiqueta oferta
      ⭐ estrella
      🔥 fuego oferta
      ✨ brillo nuevo
      🎉 celebración fiesta
      💯 cien
      ❗ importante exclamación
      ❓ pregunta
    `,
  },
];

const GRUPOS: { titulo: string; emojis: Emoji[] }[] = LISTA.map(({ titulo, lineas }) => ({
  titulo,
  emojis: lineas
    .trim()
    .split("\n")
    .map((linea) => {
      const [c = "", ...palabras] = linea.trim().split(" ");
      return { c, nombre: palabras.join(" ") };
    }),
}));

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
    <dialog
      open
      aria-label="Emojis"
      className="absolute right-auto bottom-[calc(100%+8px)] left-0 z-20 m-0 flex text-ink max-h-80 w-[min(344px,calc(100vw-24px))] flex-col gap-2 rounded-lg border border-line bg-card p-3 shadow-[var(--ds-shadow-lg)]"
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
    </dialog>
  );
}
