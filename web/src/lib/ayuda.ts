import { puedeVer, type SeccionEquipo } from "./equipo";
import type { Usuario } from "./session";

/**
 * Contenido del centro de ayuda. Las guías describen lo que muestran las
 * pantallas: si cambia un flujo, un texto o una regla que se cita acá,
 * actualizar la guía en el mismo cambio.
 */

export type ClaveTema =
  | "primeros-pasos"
  | "whatsapp"
  | "chats"
  | "asistente"
  | "agenda"
  | "productos"
  | "resultados"
  | "cuenta";

export type Tema = { clave: ClaveTema; nombre: string; detalle: string };

export type Bloque =
  | { tipo: "parrafo"; texto: string }
  | { tipo: "subtitulo"; texto: string }
  | { tipo: "pasos"; items: string[] }
  | { tipo: "lista"; items: string[] }
  | { tipo: "dato"; texto: string };

/**
 * Quién ve una guía: "todos", sólo el dueño (plan, WhatsApp, cuenta y equipo
 * no se le abren al equipo) o quien tenga esa sección en su rol.
 */
type Acceso = "todos" | "duenio" | SeccionEquipo;

export type Guia = {
  slug: string;
  tema: ClaveTema;
  titulo: string;
  resumen: string;
  minutos: number;
  acceso: Acceso;
  /** Sólo para cuentas de ese tipo de asistente. */
  para?: "agenda" | "ventas";
  /** Sólo para cuentas que vinculan así su WhatsApp. */
  vinculacion?: "oficial" | "qr";
  bloques: Bloque[];
};

const TEMAS: Array<Tema & { para?: "agenda" | "ventas" }> = [
  { clave: "primeros-pasos", nombre: "Primeros pasos", detalle: "Dónde está cada cosa y cómo saber si tu asistente atiende." },
  { clave: "whatsapp", nombre: "WhatsApp", detalle: "Conectar tu número y elegir en qué horario atiende el asistente." },
  { clave: "chats", nombre: "Chats", detalle: "Quién contesta cada chat, cómo tomarlo y tus etiquetas." },
  { clave: "asistente", nombre: "Tu asistente", detalle: "Qué dice, cómo lo dice y los mensajes para retomar." },
  { clave: "agenda", nombre: "Agenda", detalle: "Tu calendario y los tipos de reunión que ofrece el asistente.", para: "agenda" },
  {
    clave: "productos",
    nombre: "Productos",
    detalle: "Catálogo, cuotas, preguntas, recomendaciones, envíos y anuncios.",
    para: "ventas",
  },
  { clave: "resultados", nombre: "Resultados", detalle: "Tus tratos y cómo les va a tus productos en los chats.", para: "ventas" },
  { clave: "cuenta", nombre: "Plan, cuenta y equipo", detalle: "Tu plan, los pagos y las personas que trabajan con vos." },
];

const GUIAS: Guia[] = [
  // Primeros pasos
  {
    slug: "tutoriales",
    tema: "primeros-pasos",
    titulo: "Volver a ver el recorrido de una pantalla",
    resumen: "Cada pantalla te muestra un recorrido corto la primera vez. Lo podés repetir cuando quieras.",
    minutos: 1,
    acceso: "todos",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "La primera vez que abrís una pantalla, Trato te muestra un recorrido de pocos pasos con lo que podés hacer ahí. Si lo salteaste o querés repasarlo, lo volvés a abrir desde tu menú.",
      },
      {
        tipo: "pasos",
        items: [
          "Andá a la pantalla que querés repasar.",
          "Abajo de todo en el menú lateral, tocá tu nombre para abrir el menú de tu cuenta.",
          "Elegí «Ver tutorial».",
        ],
      },
      { tipo: "dato", texto: "«Ver tutorial» aparece sólo en las pantallas que tienen recorrido guiado." },
    ],
  },
  {
    slug: "estado-del-asistente",
    tema: "primeros-pasos",
    titulo: "Saber si tu asistente está atendiendo",
    resumen: "Arriba a la derecha ves si responde ahora y, si no, por qué.",
    minutos: 1,
    acceso: "todos",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En el encabezado de cada pantalla hay un indicador con el estado de tu asistente. Si no está respondiendo, te dice el motivo.",
      },
      {
        tipo: "lista",
        items: [
          "Fuera de horario: no empieza conversaciones nuevas hasta que vuelva tu horario de atención.",
          "Plan vencido: el asistente deja de responder hasta que se renueve el plan. Vos seguís entrando a todas las pantallas.",
          "WhatsApp sin vincular: falta conectar el número que atiende a tus clientes.",
        ],
      },
      { tipo: "parrafo", texto: "Al lado está la campana de avisos: te avisamos ahí cuando pasa algo que necesita tu atención." },
    ],
  },

  // WhatsApp
  {
    slug: "conectar-whatsapp-business",
    tema: "whatsapp",
    titulo: "Conectar tu WhatsApp Business",
    resumen: "Autorizás a Trato desde Meta y elegís tu negocio y tu número.",
    minutos: 3,
    acceso: "duenio",
    vinculacion: "oficial",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "Trato atiende a tus clientes con la API oficial de WhatsApp. Para conectarla, autorizás a Trato desde Meta en una ventana de Facebook.",
      },
      {
        tipo: "pasos",
        items: [
          "Abrí el menú de tu cuenta, abajo en el menú lateral, y elegí «Vinculación».",
          "Elegí cómo usás hoy ese número: con la app WhatsApp Business o un número sin la app.",
          "Escribí el PIN de 6 dígitos de la verificación en dos pasos de ese número.",
          "En la ventana de Facebook, elegí tu negocio y tu número.",
        ],
      },
      { tipo: "subtitulo", texto: "¿Con la app o sin la app?" },
      {
        tipo: "lista",
        items: [
          "Con la app WhatsApp Business: seguís usando la app en tu celular y Trato atiende al mismo tiempo. Necesitás la versión 2.24.17 o más nueva, y los grupos no se sincronizan.",
          "Un número sin la app: el número deja de funcionar en la app del celular y se atiende sólo desde Trato.",
        ],
      },
    ],
  },
  {
    slug: "vincular-whatsapp-qr",
    tema: "whatsapp",
    titulo: "Vincular tu WhatsApp con QR o código",
    resumen: "Como cuando abrís WhatsApp en la compu: escaneás un QR o pegás un código.",
    minutos: 2,
    acceso: "duenio",
    vinculacion: "qr",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "Tu cuenta se conecta a WhatsApp como un dispositivo vinculado. Trato sólo lee los mensajes que le mandan al asistente: no accede al resto de tus chats.",
      },
      { tipo: "subtitulo", texto: "Con el QR, desde la compu" },
      {
        tipo: "pasos",
        items: [
          "Abrí el menú de tu cuenta, abajo en el menú lateral, y elegí «Vinculación».",
          "Abrí WhatsApp en tu teléfono.",
          "Entrá a «Dispositivos vinculados» y tocá «Vincular un dispositivo».",
          "Apuntá la cámara al código que ves en Trato.",
        ],
      },
      { tipo: "subtitulo", texto: "Con un código, desde el mismo celular" },
      {
        tipo: "pasos",
        items: [
          "En «Vinculación», elegí vincular con código y escribí tu número.",
          "Copiá el código que te muestra Trato.",
          "Tocá la notificación de WhatsApp que te llega. Si no aparece, entrá a «Dispositivos vinculados» › «Vincular un dispositivo» › «Vincular con el número de teléfono».",
          "Pegá el código y volvé a Trato: se conecta sola.",
        ],
      },
    ],
  },
  {
    slug: "horario-de-atencion",
    tema: "whatsapp",
    titulo: "Elegir el horario de atención",
    resumen: "Los días y horas en que el asistente contesta los chats nuevos.",
    minutos: 2,
    acceso: "duenio",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En tu horario de atención, el asistente contesta los chats nuevos. Fuera de él no empieza ninguna conversación y los mensajes te quedan a vos. Si un chat ya venía en curso, lo termina de atender.",
      },
      {
        tipo: "pasos",
        items: [
          "Abrí el menú de tu cuenta y elegí «Cuenta».",
          "En «Horario de atención», marcá los días y el horario de cada uno.",
          "Guardá. El asistente usa el horario nuevo desde ese momento.",
        ],
      },
      { tipo: "dato", texto: "Tiene que quedar marcado al menos un día con un horario válido." },
    ],
  },

  // Chats
  {
    slug: "quien-contesta",
    tema: "chats",
    titulo: "Tomar un chat y devolvérselo al asistente",
    resumen: "Un botón decide si contesta el bot o contestás vos.",
    minutos: 2,
    acceso: "chats",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "Cada chat dice quién contesta. «Bot»: responde tu asistente. «Vos»: el bot no escribe y te toca a vos.",
      },
      {
        tipo: "lista",
        items: [
          "«Tomar el control y escribir» frena al bot en ese chat al instante.",
          "«Devolver al bot» le pasa la posta de nuevo. El bot nunca vuelve solo.",
        ],
      },
      {
        tipo: "dato",
        texto:
          "Lo que escribís en un chat tuyo sale por tu WhatsApp. Si le contestás a un cliente desde tu teléfono, ese chat pasa a «Vos» solo.",
      },
    ],
  },
  {
    slug: "filtros-y-etiquetas",
    tema: "chats",
    titulo: "Filtrar tus chats y usar etiquetas",
    resumen: "Encontrá rápido a quien te espera y ordená tus chats como en WhatsApp.",
    minutos: 2,
    acceso: "chats",
    bloques: [
      {
        tipo: "lista",
        items: [
          "«Bot» y «Vos» filtran los chats según quién contesta.",
          "«Te espera» marca a quien nadie le contestó.",
          "Con «+» creás tus etiquetas y después las ponés desde cada chat.",
        ],
      },
      {
        tipo: "parrafo",
        texto: "Los indicadores de arriba muestran cómo vino la última semana. Tocá uno para filtrar la lista con ese dato.",
      },
    ],
  },

  // Tu asistente
  {
    slug: "como-responde",
    tema: "asistente",
    titulo: "Elegir qué dice tu asistente",
    resumen: "Dejá que redacte él o escribí vos un texto fijo para cada mensaje.",
    minutos: 2,
    acceso: "asistente",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En «Tu asistente» › «Cómo responde» están los mensajes que manda tu asistente. Los que dejes en automático los redacta él según cada charla.",
      },
      {
        tipo: "pasos",
        items: [
          "Elegí un mensaje de la lista para ver cómo lo dice.",
          "Si querés un texto fijo, escribilo en el editor.",
          "Mirá la vista previa, que se actualiza mientras escribís, y guardá los cambios.",
        ],
      },
      {
        tipo: "dato",
        texto: "Aunque escribas un texto fijo, las reglas de tu negocio (horarios, stock, precios) se respetan igual.",
      },
    ],
  },
  {
    slug: "mensajes-para-retomar",
    tema: "asistente",
    titulo: "Escribirle a un cliente después de 24 horas",
    resumen: "Los mensajes para retomar son plantillas que aprueba Meta.",
    minutos: 2,
    acceso: "asistente",
    para: "ventas",
    vinculacion: "oficial",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "Cuando pasaron más de 24 horas desde que tu cliente te escribió, WhatsApp sólo deja mandar mensajes aprobados por Meta. Los armás en «Tu asistente» › «Mensajes para retomar».",
      },
      {
        tipo: "lista",
        items: [
          "Cada mensaje se manda a revisión de Meta antes de poder usarlo.",
          "Sólo se puede mandar una plantilla aprobada.",
          "Meta puede cobrarle cada mensaje entregado a tu cuenta de WhatsApp Business, según sus tarifas.",
        ],
      },
    ],
  },

  // Agenda
  {
    slug: "tu-agenda",
    tema: "agenda",
    titulo: "Leer y usar tu agenda",
    resumen: "Lo que agendó tu asistente y lo que cargaste vos, en un mismo calendario.",
    minutos: 2,
    acceso: "agenda",
    para: "agenda",
    bloques: [
      {
        tipo: "lista",
        items: [
          "En coral, lo que agendó tu asistente; en gris, lo que cargaste vos.",
          "Tocá un evento para ver el detalle.",
          "Cambiá de semana con las flechas, volvé a hoy y sumá un evento a mano.",
        ],
      },
      {
        tipo: "dato",
        texto: "Tu agenda puede vivir en Trato o en Google Calendar. Lo ves y lo cambiás en «Cuenta», desde el menú de tu cuenta.",
      },
    ],
  },
  {
    slug: "tipos-de-reunion",
    tema: "agenda",
    titulo: "Armar los tipos de reunión",
    resumen: "Lo que ofrece tu asistente: duración, precio y clases grupales.",
    minutos: 2,
    acceso: "agenda",
    para: "agenda",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En «Reuniones» cargás cada tipo de reunión con su duración y, si querés, su precio. Las grupales tienen cupo y horarios fijos.",
      },
      {
        tipo: "dato",
        texto: "Tu asistente usa los cambios desde el próximo mensaje. Los turnos que ya están agendados no cambian.",
      },
    ],
  },

  // Productos
  {
    slug: "cargar-catalogo",
    tema: "productos",
    titulo: "Cargar tu catálogo",
    resumen: "De a uno, desde una planilla o desde un enlace a tu tienda.",
    minutos: 3,
    acceso: "catalogo",
    para: "ventas",
    bloques: [
      {
        tipo: "parrafo",
        texto: "Tu asistente vende sólo lo que está en «Productos» › «Catálogo». Podés cargarlo de a uno o todo junto.",
      },
      {
        tipo: "lista",
        items: [
          "De a uno: con nombre, precio, fotos y stock.",
          "Todo junto: desde una planilla o desde un enlace a tu tienda.",
        ],
      },
      { tipo: "subtitulo", texto: "Con stock o a demanda" },
      {
        tipo: "lista",
        items: [
          "Con stock: cargás las unidades que tenés y el asistente no vende más que esas.",
          "A demanda: lo preparás cuando te lo piden; cargás el plazo de entrega y el asistente se lo informa al cliente.",
        ],
      },
      {
        tipo: "parrafo",
        texto:
          "Desde el catálogo también podés probar qué encuentra tu asistente cuando un cliente pregunta algo, y armar promociones por producto o categoría.",
      },
    ],
  },
  {
    slug: "cuotas",
    tema: "productos",
    titulo: "Ofrecer cuotas en un producto",
    resumen: "Elegí las cantidades y si las cobrás con recargo o con precio por cuota.",
    minutos: 2,
    acceso: "catalogo",
    para: "ventas",
    bloques: [
      {
        tipo: "pasos",
        items: [
          "Abrí el producto y, en «Cuotas», prendé el interruptor. Apagado, el cliente paga en un solo pago.",
          "Elegí cómo las cobrás: con recargo ponés un solo porcentaje para todas; con precio por cuota escribís vos el total de cada plan.",
          "Tocá las cantidades que ofrecés. Si necesitás otra, de 2 a 24, agregala en «Otra cantidad».",
          "Revisá lo que ve tu cliente: cuánto paga por mes y el total, sobre el precio con descuento.",
        ],
      },
      { tipo: "dato", texto: "En un pedido con varios productos sólo valen las cuotas que tienen todos." },
    ],
  },
  {
    slug: "preguntas",
    tema: "productos",
    titulo: "Preguntas al armar el pedido",
    resumen: "Lo que el asistente le pregunta al cliente mientras arma el pedido.",
    minutos: 2,
    acceso: "catalogo",
    para: "ventas",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En «Productos» › «Preguntas» armás lo que el asistente le pregunta al cliente mientras arma el pedido. Las opciones pueden cambiar según una respuesta anterior. Las preguntas no cambian el precio.",
      },
      {
        tipo: "lista",
        items: [
          "Por ejemplo: «¿Qué tela querés?» para tus sillones, con colores distintos según la tela.",
          "O «¿Querés agregar algo más al pedido?» en todos los pedidos.",
        ],
      },
    ],
  },
  {
    slug: "recomendaciones",
    tema: "productos",
    titulo: "Recomendaciones del asistente",
    resumen: "Lo que sugiere o responde cuando un cliente cuenta lo que necesita.",
    minutos: 2,
    acceso: "catalogo",
    para: "ventas",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "Una recomendación es lo que el asistente sugiere o responde cuando un cliente cuenta lo que necesita, o después de un paso del pedido. La armás una vez y la vinculás con los productos, preguntas u opciones donde aplica.",
      },
      {
        tipo: "lista",
        items: [
          "Por ejemplo: cuando alguien dice «me cuesta despegar los soportes», recomendar tu filamento soluble y explicar por qué.",
          "O, en tus sillones, sugerir la tela antimanchas a quien tiene mascotas.",
        ],
      },
    ],
  },
  {
    slug: "envios",
    tema: "productos",
    titulo: "Configurar tus envíos",
    resumen: "A dónde llegás y cuánto cuesta.",
    minutos: 2,
    acceso: "catalogo",
    para: "ventas",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En «Productos» › «Envíos» definís a dónde llegás y cuánto cuesta. Tu asistente responde con estas reglas y, si le falta un dato, se lo pide al cliente.",
      },
    ],
  },
  {
    slug: "anuncios",
    tema: "productos",
    titulo: "Vincular tus anuncios con productos",
    resumen: "Para que el asistente sepa de qué producto le hablan.",
    minutos: 1,
    acceso: "catalogo",
    para: "ventas",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En «Productos» › «Anuncios» ves los anuncios de Facebook o Instagram desde los que te escriben. Cuando un cliente llega desde uno, el asistente ya sabe de qué producto te habla y no le pregunta qué busca.",
      },
      { tipo: "dato", texto: "Revisá que cada anuncio tenga el producto correcto." },
    ],
  },

  // Resultados
  {
    slug: "tratos",
    tema: "resultados",
    titulo: "Seguir y cerrar tus tratos",
    resumen: "Los pedidos del período, quién te espera y cómo marcar un trato.",
    minutos: 2,
    acceso: "ventas",
    para: "ventas",
    bloques: [
      {
        tipo: "lista",
        items: [
          "Arriba ves los clientes que te esperan: chats que atendés vos, donde el asistente no contesta hasta que se los devuelvas.",
          "Elegí el período: los totales, el gráfico y los pedidos se calculan con esas fechas.",
          "Descargá los pedidos del período en una planilla CSV.",
        ],
      },
      {
        tipo: "dato",
        texto: "Desde cada chat en Inicio podés marcar el trato como hecho, pagado o cancelado cuando lo cierres vos.",
      },
    ],
  },
  {
    slug: "rendimiento",
    tema: "resultados",
    titulo: "Entender el rendimiento de tus productos",
    resumen: "Cuántos chats llegan a pedir y a pagar, y dónde se quedan los que no compran.",
    minutos: 2,
    acceso: "rendimiento",
    para: "ventas",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En «Resultados» › «Rendimiento» ves cuántos chats llegan a pedir y a pagar, y en qué etapa se quedan los que no compran.",
      },
      {
        tipo: "dato",
        texto: "Podés cambiar el período, la zona y la moneda. Cada período se compara solo con el anterior.",
      },
    ],
  },

  // Plan, cuenta y equipo
  {
    slug: "plan",
    tema: "cuenta",
    titulo: "Tu plan y qué pasa si se vence",
    resumen: "La prueba, la renovación y los pagos por Mercado Pago.",
    minutos: 2,
    acceso: "duenio",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En «Plan y pago» ves cuánto te queda de prueba o cuándo se renueva tu plan, y lo cambiás o cancelás. Los pagos van por Mercado Pago: Trato no ve los datos de tu tarjeta.",
      },
      {
        tipo: "dato",
        texto:
          "Si el plan se vence sin pago, el asistente deja de responder hasta que lo renueves. Vos seguís entrando a todas las pantallas.",
      },
    ],
  },
  {
    slug: "equipo",
    tema: "cuenta",
    titulo: "Sumar a las personas de tu equipo",
    resumen: "Cada una entra con su email y ve sólo las secciones de su rol.",
    minutos: 2,
    acceso: "duenio",
    bloques: [
      {
        tipo: "parrafo",
        texto:
          "En «Equipo», desde el menú de tu cuenta, sumás a las personas que trabajan con vos. Cada una entra con su email y su contraseña, y ve sólo las secciones de su rol.",
      },
      { tipo: "dato", texto: "El plan, los pagos, WhatsApp y tu cuenta quedan sólo para vos." },
    ],
  },
];

function aplica(user: Usuario, g: Guia): boolean {
  if (g.para && user.tipoAsistente && g.para !== user.tipoAsistente) return false;
  if (g.vinculacion && g.vinculacion !== (user.vinculaConBaileys ? "qr" : "oficial")) return false;
  if (g.acceso === "todos") return true;
  if (g.acceso === "duenio") return !user.miembro;
  return puedeVer(user, g.acceso);
}

/** Las guías que le sirven a esta persona: su tipo de asistente, su WhatsApp y lo que su rol puede abrir. */
export function guiasPara(user: Usuario): Guia[] {
  return GUIAS.filter((g) => aplica(user, g));
}

/** Los temas que tienen al menos una guía para esta persona, con cuántas. */
export function temasPara(user: Usuario, guias: Guia[]): Array<Tema & { cantidad: number }> {
  return TEMAS.filter((t) => !t.para || !user.tipoAsistente || t.para === user.tipoAsistente)
    .map(({ clave, nombre, detalle }) => ({ clave, nombre, detalle, cantidad: guias.filter((g) => g.tema === clave).length }))
    .filter((t) => t.cantidad > 0);
}

export function nombreDeTema(clave: ClaveTema): string {
  return TEMAS.find((t) => t.clave === clave)?.nombre ?? "";
}

/** Para buscar sin que importen mayúsculas ni tildes: «envio» encuentra «Envíos». */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function textoDe(g: Guia): string {
  const partes = g.bloques.flatMap((b) => ("texto" in b ? [b.texto] : b.items));
  return normalizar([g.titulo, g.resumen, ...partes].join(" "));
}
