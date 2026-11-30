import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { variablesUsadas } from "@/lib/mensajes";
import { INPUT_FORM } from "@/lib/password";
import { LARGO_MAX_VALOR, VARIABLES_TRATO, type Plantilla, type VariablePropia } from "@/lib/plantillas";

const TARJETA = "flex min-w-0 flex-col gap-4 rounded-lg border border-line bg-card p-5 shadow-sm md:p-6";

function uso(cantidad: number): string {
  if (cantidad === 0) return "Sin usar";
  return cantidad === 1 ? "En 1 plantilla" : `En ${cantidad} plantillas`;
}

/** Las variables propias, con su valor para cambiar, y las que completa Trato. */
export function VariablesPlantillas({
  variables,
  plantillas,
  negocio,
  ocupado,
  onCambiar,
  onCrear,
  onEliminar,
}: Readonly<{
  variables: VariablePropia[];
  plantillas: Plantilla[];
  negocio: string;
  ocupado: boolean;
  onCambiar: (clave: string, valor: string) => void;
  onCrear: () => void;
  onEliminar: (variable: VariablePropia) => void;
}>) {
  const id = useId();
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <section aria-labelledby={`${id}-propias`} className={TARJETA}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-1 basis-64 flex-col gap-1">
            <h2 id={`${id}-propias`} className="font-display text-[22px] font-bold text-ink">
              Tus variables
            </h2>
            <p className="text-sm text-ink-secondary">
              Podés usarlas en todas tus plantillas. Cambiar un valor no requiere otra revisión de Meta.
            </p>
          </div>
          <Button className="min-h-11" onClick={onCrear}>
            Crear variable
          </Button>
        </div>
        {variables.length === 0 && (
          <p className="border-t border-line pt-4 text-sm text-ink-secondary">
            Todavía no creaste ninguna. Por ejemplo: la dirección de tu local, o un día de entrega para escribir en cada
            envío.
          </p>
        )}
        <ul className="flex flex-col">
          {variables.map((variable) => {
            const cantidad = plantillas.filter(({ texto }) => variablesUsadas(texto).includes(variable.clave)).length;
            const campo = `${id}-${variable.clave}`;
            return (
              <li key={variable.clave} className="grid gap-x-5 gap-y-3 border-t border-line py-4.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-[15px] font-bold break-words text-ink">{variable.etiqueta}</span>
                  <span className="font-mono text-[13px] break-all text-primary-active">{`{${variable.clave}}`}</span>
                  <span className="text-[13px] text-ink-secondary">{uso(cantidad)}</span>
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <label htmlFor={campo} className="text-[13px] font-semibold text-ink">
                    {variable.tipo === "fija" ? "Valor fijo" : "Se escribe al enviar. Ejemplo para Meta"}
                  </label>
                  <input
                    id={campo}
                    value={variable.valor}
                    maxLength={LARGO_MAX_VALOR}
                    onChange={(e) => onCambiar(variable.clave, e.target.value)}
                    className={INPUT_FORM}
                  />
                  {cantidad === 0 && (
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => onEliminar(variable)}
                      className="-ml-3 min-h-11 cursor-pointer self-start rounded-md px-3 text-sm font-bold text-danger-text hover:bg-danger-subtle disabled:opacity-50"
                    >
                      Eliminar<span className="sr-only"> {variable.etiqueta}</span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby={`${id}-trato`} className={TARJETA}>
        <div className="flex flex-col gap-1">
          <h2 id={`${id}-trato`} className="font-display text-[22px] font-bold text-ink">
            Variables de Trato
          </h2>
          <p className="text-sm text-ink-secondary">
            Se completan solas con los datos del cliente, del pedido y de tu negocio.
          </p>
        </div>
        <ul className="flex flex-col">
          {VARIABLES_TRATO.map(({ clave, etiqueta, envios, ejemplo }) => (
            <li key={clave} className="flex flex-col gap-0.5 border-t border-line py-3">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-sm font-bold text-ink">{etiqueta}</span>
                <span className="font-mono text-[13px] text-primary-active">{`{${clave}}`}</span>
              </span>
              <span className="text-[13px] text-ink-secondary">
                {envios.includes("manual") ? "En todas las plantillas." : "Sólo en las que salen solas."} Ejemplo:{" "}
                {clave === "negocio" ? negocio : ejemplo}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
