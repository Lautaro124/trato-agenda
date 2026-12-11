import { redirect } from "next/navigation";

/** WhatsApp se conecta sólo por la API oficial de Meta: /vincular lleva ahí. */
export default function VincularPage() {
  redirect("/vincular/oficial");
}
