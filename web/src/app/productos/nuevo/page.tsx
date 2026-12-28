"use client";

import { useRouter } from "next/navigation";
import { EditorProducto } from "@/components/productos/EditorProducto";
import { MarcoDeProducto } from "@/components/productos/MarcoDeProducto";
import { vendeServicios } from "@/lib/rubro";
import { useSession } from "@/lib/session";

/** Alta de un producto (precio, stock y descuento) o de un servicio, si la cuenta vende servicios. */
export default function NuevoProductoPage() {
  return (
    <MarcoDeProducto>
      <Alta />
    </MarcoDeProducto>
  );
}

/** Dentro del marco, que ya esperó la sesión. */
function Alta() {
  const router = useRouter();
  const { user } = useSession();
  return (
      <EditorProducto
        producto={null}
        servicios={vendeServicios(user)}
        onCerrar={() => router.push("/productos")}
        onGuardado={() => router.push("/productos")}
      />
  );
}
