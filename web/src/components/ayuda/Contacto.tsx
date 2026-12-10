import { EMAIL_SOPORTE } from "@/lib/contacto";

/** El cierre de las pantallas de ayuda: cómo escribirnos si la guía no alcanzó. */
export function Contacto() {
  return (
    <section
      aria-labelledby="titulo-contacto"
      className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-sunken p-5"
    >
      <div className="flex min-w-[260px] flex-1 flex-col gap-1">
        <h2 id="titulo-contacto" className="font-display text-[17px] font-bold text-ink">
          ¿No encontraste lo que buscabas?
        </h2>
        <p className="text-sm leading-[1.5] text-ink-secondary">Escribinos y te respondemos.</p>
      </div>
      <a
        href={`mailto:${EMAIL_SOPORTE}`}
        className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-5 text-[15px] font-semibold text-primary-on shadow-sm hover:bg-primary-hover"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m3 7 9 6 9-6" />
        </svg>
        Mandar un email
      </a>
    </section>
  );
}
