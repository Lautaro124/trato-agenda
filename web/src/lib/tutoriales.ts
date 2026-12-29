import { tiene } from "./asistentes";
import { vendeServicios } from "./rubro";
import type { Usuario } from "./session";

/** Copia de TUTORIALES en api/src/auth/tutoriales.ts: mantenerlas sincronizadas. */
export const CLAVES_TUTORIAL = [
  "inicio",
  "calendario",
  "reuniones",
  "chat",
  "chats",
  "productos",
  "ventas",
  "rendimiento",
  "asistente",
  "plan",
] as const;

export type ClaveTutorial = (typeof CLAVES_TUTORIAL)[number];

/**
 * Un paso del recorrido. `objetivo` es el valor de `data-tutorial` del
 * elemento a resaltar (puede estar en más de uno, como la navegación de
 * escritorio y la de celular: se usa el que está a la vista). Sin objetivo, el
 * paso es una tarjeta centrada.
 */
export type Paso = { objetivo?: string; titulo: string; texto: string };

const NAVEGACION: Paso = {
  objetivo: "navegacion",
  titulo: "Tus pantallas",
  texto: "Desde acá pasás de una pantalla a otra. La primera vez que abras cada una te mostramos qué podés hacer ahí.",
};

const CHAT_DE_PRUEBA: Paso = {
  objetivo: "chat-prueba",
  titulo: "Probá a tu asistente",
  texto: "Escribile como si fueras un cliente y fijate cómo responde antes de que le escriba alguien de verdad.",
};

function pasosInicio(user: Usuario): Paso[] {
  const ventas = tiene(user, "ventas");
  const servicios = ventas && vendeServicios(user);
  return [
    {
      titulo: "Te damos la bienvenida a Trato",
      texto:
        "En un minuto te mostramos dónde está cada cosa. Si lo salteás, lo podés volver a ver cuando quieras desde tu menú, en «Ver tutorial».",
    },
    NAVEGACION,
    {
      objetivo: "indicadores",
      titulo: "Cómo vienen tus chats",
      texto: ventas
        ? `Chats nuevos, en cuántos intervenís vos y cuántos terminan ${servicios ? "contratando" : "en una venta"}, de la última semana. Tocá uno para filtrar la lista.`
        : "Chats nuevos, en cuántos intervenís vos y cuántos sacan un turno, de la última semana. Tocá uno para filtrar la lista.",
    },
    {
      objetivo: "lista-chats",
      titulo: "Tus chats de WhatsApp",
      texto: ventas
        ? "Las conversaciones que atiende tu asistente, con la etapa de cada venta. Tocá una para leerla o contestar vos."
        : "Las conversaciones que atiende tu asistente, la más reciente arriba. Tocá una para leerla o contestar vos.",
    },
    ...(ventas
      ? [
          {
            objetivo: "resumen",
            titulo: servicios ? "Tu negocio" : "Tu tienda",
            texto: "Mientras no tengas chats, acá ves los pasos que faltan para que tu asistente quede listo para vender.",
          },
          {
            objetivo: "estado-trato",
            titulo: "Cerrá el trato",
            texto:
              "Lo que le interesa al cliente, sus precios, promos y cuotas. Marcá el trato como hecho, pagado o cancelado cuando lo cierres vos.",
          },
        ]
      : []),
    {
      objetivo: "estado-asistente",
      titulo: "Si está atendiendo",
      texto: "Te muestra si tu asistente responde ahora y, si no, por qué: en pausa, fuera de horario, plan vencido o sin WhatsApp. Con el interruptor lo pausás o lo volvés a prender de un toque.",
    },
    {
      objetivo: "notificaciones",
      titulo: "Avisos",
      texto: "Te avisamos acá cuando pasa algo que necesita tu atención.",
    },
    {
      objetivo: "menu-usuario",
      titulo: "Tu cuenta",
      texto: "La vinculación de WhatsApp, tu equipo y este tutorial, para volver a verlo en cualquier pantalla. Lo de tu cuenta está en Configuración.",
    },
  ];
}

const PASOS: Record<Exclude<ClaveTutorial, "inicio">, Paso[]> = {
  calendario: [
    {
      objetivo: "agenda",
      titulo: "Tu agenda",
      texto: "En coral, lo que agendó tu asistente; en gris, lo que cargaste vos. Tocá un evento para ver el detalle.",
    },
    {
      objetivo: "controles-agenda",
      titulo: "Moverte por la agenda",
      texto: "Cambiá de semana con las flechas, volvé a hoy y sumá un evento a mano.",
    },
  ],
  reuniones: [
    {
      objetivo: "tipos-reunion",
      titulo: "Lo que ofrece tu asistente",
      texto: "Cada tipo de reunión con su duración y, si querés, su precio. Las grupales tienen cupo y horarios fijos.",
    },
    {
      objetivo: "guardar-reuniones",
      titulo: "Guardá los cambios",
      texto: "Tu asistente los usa desde el próximo mensaje. Los turnos que ya están agendados no cambian.",
    },
  ],
  chat: [CHAT_DE_PRUEBA],
  chats: [
    {
      objetivo: "lista-chats",
      titulo: "Tus chats de WhatsApp",
      texto: "Acá están las conversaciones que atiende tu asistente, la más reciente arriba. Tocá una para leerla.",
    },
    {
      objetivo: "filtro-chats",
      titulo: "Bot, Vos y tus etiquetas",
      texto:
        "Cada chat dice quién contesta. Bot: responde tu asistente. Vos: el bot no escribe y te toca a vos. «Te espera» marca a quien nadie le contestó. Con «+» creás tus etiquetas, como en WhatsApp, y las ponés desde el chat.",
    },
    {
      objetivo: "control-chat",
      titulo: "Un botón decide quién contesta",
      texto: "«Tomar el control» frena al bot en este chat al instante. «Devolver al bot» le pasa la posta de nuevo. El bot nunca vuelve solo.",
    },
    {
      titulo: "Contestá desde acá o desde tu teléfono",
      texto:
        "Lo que escribís en un chat tuyo sale por tu WhatsApp. Si le contestás a un cliente desde tu teléfono, ese chat pasa a Vos solo.",
    },
  ],
  productos: [
    {
      objetivo: "cargar-productos",
      titulo: "Cargá tu catálogo",
      texto: "De a uno, o todos juntos desde una planilla o un enlace a tu tienda. Tu asistente vende sólo lo que está acá.",
    },
    {
      objetivo: "buscar-productos",
      titulo: "Buscá y filtrá",
      texto: "Encontrá un producto por nombre, código o categoría, y mirá de un vistazo cuáles tienen stock bajo o se quedaron sin stock.",
    },
  ],
  ventas: [
    {
      objetivo: "te-esperan",
      titulo: "Clientes que te esperan",
      texto: "Chats que atendés vos: tu asistente no contesta ahí hasta que se los devuelvas.",
    },
    {
      objetivo: "filtros-ventas",
      titulo: "Elegí el período",
      texto: "Los totales, el gráfico y los pedidos de abajo se calculan con las fechas que elijas.",
    },
    {
      objetivo: "exportar-ventas",
      titulo: "Llevátelo",
      texto: "Descargá los pedidos del período en una planilla CSV.",
    },
  ],
  rendimiento: [
    {
      titulo: "Cómo le va a tu negocio",
      texto: "Cuántos chats llegan a pedir y a pagar, en qué etapa se quedan los que no compran y qué preguntan. Con Soporte, también qué problemas tienen y cuánto tardás en resolverlos.",
    },
    {
      objetivo: "filtros-rendimiento",
      titulo: "Elegí qué mirar",
      texto: "Cambiá el período, la zona y la moneda, y elegí contra qué comparar: el período anterior o el año pasado. «En vivo» muestra hoy y se actualiza solo.",
    },
    {
      objetivo: "editar-panel",
      titulo: "Armá tu panel",
      texto: "Agregá gráficos con el dato que quieras, cambiá el tipo de gráfico y ordenalos. Podés guardar varias vistas.",
    },
  ],
  asistente: [
    {
      objetivo: "lista-mensajes",
      titulo: "Los mensajes de tu asistente",
      texto: "Elegí uno para ver cómo lo dice. Los que dejes en automático los redacta él según cada charla.",
    },
    {
      objetivo: "editor-mensaje",
      titulo: "Escribilo vos",
      texto: "Si querés un texto fijo, escribilo acá. Las reglas de tu negocio (horarios, stock, precios) se respetan igual.",
    },
    {
      objetivo: "vista-previa-mensaje",
      titulo: "Cómo le llega al cliente",
      texto: "La vista previa se actualiza mientras escribís. Acordate de guardar los cambios.",
    },
  ],
  plan: [
    {
      titulo: "Tu plan",
      texto:
        "Acá ves cuánto te queda de prueba o cuándo se renueva tu plan, y lo cambiás o cancelás. Los pagos van por Mercado Pago.",
    },
  ],
};

export function pasosDe(clave: ClaveTutorial, user: Usuario): Paso[] {
  return clave === "inicio" ? pasosInicio(user) : PASOS[clave];
}

/**
 * Recorrido de la sección Cuotas del producto. No es una pantalla propia: lo
 * abre el botón «Ver tutorial» de la sección, así que no figura en
 * `CLAVES_TUTORIAL` ni se guarda como visto.
 */
export const PASOS_CUOTAS: Paso[] = [
  {
    objetivo: "cuotas-activar",
    titulo: "Ofrecé cuotas",
    texto:
      "Prendé el interruptor para que este producto tenga sus propias cuotas. Apagado, usa las de Promociones y cuotas o se paga en un solo pago.",
  },
  {
    objetivo: "cuotas-modo",
    titulo: "Elegí cómo las cobrás",
    texto:
      "Con recargo ponés un solo porcentaje para todas las cuotas. Con precio por cuota escribís vos el total de cada plan.",
  },
  {
    objetivo: "cuotas-planes",
    titulo: "Marcá las cantidades",
    texto: "Tocá las cuotas que ofrecés. Si necesitás otra cantidad, de 2 a 24, agregala en «Otra cantidad».",
  },
  {
    objetivo: "cuotas-vista",
    titulo: "Revisá lo que ve tu cliente",
    texto:
      "Acá se calcula cuánto paga por mes y el total, sobre el precio con descuento. En un pedido con varios productos sólo valen las cuotas que tienen todos.",
  },
];
