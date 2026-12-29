import { inicialesDe, MOTIVOS, type ChatResumen, type MotivoChat } from "@/lib/chats";
import { cn } from "@/lib/cn";

const COLORES = [
  "bg-primary-subtle text-primary-active",
  "bg-[var(--color-semantic-info-subtle)] text-[var(--color-semantic-info-text)]",
  "bg-success-subtle text-success-text",
  "bg-warning-subtle text-warning-text",
  "bg-line text-ink-secondary",
] as const;

/** Siempre el mismo color para el mismo chat, así se reconoce de un vistazo. */
function colorDe(id: string): string {
  let suma = 0;
  for (const letra of id) suma = (suma * 31 + letra.codePointAt(0)!) % 9973;
  return COLORES[suma % COLORES.length]!;
}

/** El ícono de cada motivo: un más para el nuevo, flechas que vuelven para retener y un globito para soporte. */
function IconoMotivo({ motivo }: Readonly<{ motivo: MotivoChat }>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-[62%]">
      {motivo === "nuevo" && <path d="M12 5v14M5 12h14" />}
      {motivo === "retener" && (
        <>
          <path d="M20 11a8 8 0 0 0-14.3-4.6L4 8" />
          <path d="M4 3v5h5" />
          <path d="M4 13a8 8 0 0 0 14.3 4.6L20 16" />
          <path d="M20 21v-5h-5" />
        </>
      )}
      {motivo === "soporte" && <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />}
    </svg>
  );
}

/**
 * Las iniciales del cliente. El tamaño lo pone quien lo usa. Con `motivo`,
 * un punto con ícono en la esquina dice para qué vino (la palabra va al lado).
 */
export function AvatarChat({
  chat,
  className,
  motivo,
  marca = "size-5",
}: Readonly<{
  chat: Pick<ChatResumen, "id" | "nombre">;
  className: string;
  motivo?: MotivoChat;
  /** El tamaño del punto del motivo. */
  marca?: string;
}>) {
  return (
    <span aria-hidden className={cn("relative grid flex-none place-items-center rounded-full font-display font-bold", colorDe(chat.id), className)}>
      {inicialesDe(chat)}
      {motivo && (
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 grid place-items-center rounded-full text-white ring-2 ring-card",
            MOTIVOS[motivo].fondo,
            marca,
          )}
        >
          <IconoMotivo motivo={motivo} />
        </span>
      )}
    </span>
  );
}
