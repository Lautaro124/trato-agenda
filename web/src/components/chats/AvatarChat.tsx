import { inicialesDe, type ChatResumen } from "@/lib/chats";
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

/** Las iniciales del cliente. El tamaño lo pone quien lo usa. */
export function AvatarChat({
  chat,
  className,
}: Readonly<{ chat: Pick<ChatResumen, "id" | "nombre">; className: string }>) {
  return (
    <span aria-hidden className={cn("grid flex-none place-items-center rounded-full font-display font-bold", colorDe(chat.id), className)}>
      {inicialesDe(chat)}
    </span>
  );
}
