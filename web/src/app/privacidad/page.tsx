import Link from "next/link";
import { FooterLegal } from "@/components/FooterLegal";
import { CUIT, EMAIL_SOPORTE, RESPONSABLE } from "@/lib/contacto";

export const metadata = {
  title: "Privacidad — Trato",
  description:
    "Qué datos trata Trato, cómo los protege, cuánto los conserva y cómo cumple la Google API Services User Data Policy, incluido el requisito de Limited Use.",
};

function Seccion({ titulo, id, children }: { titulo: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-6 scroll-mt-6">
      <h2 className="mb-2 font-display text-[16px] font-semibold text-ink">{titulo}</h2>
      <div className="space-y-2.5 text-[13.5px] leading-[1.65] text-ink-secondary">{children}</div>
    </section>
  );
}

function Punto({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary" />
      <span>{children}</span>
    </li>
  );
}

function Lista({ children }: { children: React.ReactNode }) {
  return <ul className="flex flex-col gap-2">{children}</ul>;
}

function Fuerte({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-ink">{children}</strong>;
}

function Scope({ children }: { children: React.ReactNode }) {
  return (
    <code className="break-all rounded-[4px] bg-sunken px-1 py-0.5 text-[12px] text-ink">
      {children}
    </code>
  );
}

export default function PrivacidadPage() {
  return (
    <main className="min-h-dvh bg-page p-5 md:p-10">
      <div className="mx-auto w-full max-w-[680px] rounded-md border border-line bg-card p-6 shadow-md md:p-8">
        <Link href="/" className="text-[13px] text-link">
          ← Trato
        </Link>

        <h1 className="mt-4 mb-1 font-display text-[24px] font-bold tracking-[-0.02em] text-ink">
          Política de privacidad
        </h1>
        <p className="text-[12.5px] text-muted">Última actualización: 30 de diciembre de 2026</p>

        <Seccion titulo="Quiénes somos y cómo contactarnos">
          <p>
            Trato es un asistente de WhatsApp que coordina turnos con tus clientes, sobre una
            agenda que guardamos nosotros o, si lo elegís, sobre tu Google Calendar; o que, si tenés un
            comercio, les vende tus productos. Se opera desde la República Argentina y
            está disponible en{" "}
            <a href="https://tratoagenda.com" className="text-link">
              tratoagenda.com
            </a>
            .
          </p>
          <p>
            El responsable del tratamiento de los datos que se describen acá es{" "}
            <Fuerte>
              {RESPONSABLE}, CUIT {CUIT}
            </Fuerte>
            , con domicilio en la República Argentina. Para cualquier consulta, pedido de acceso o
            baja, escribinos a{" "}
            <a href={`mailto:${EMAIL_SOPORTE}`} className="text-link">
              {EMAIL_SOPORTE}
            </a>
            .
          </p>
        </Seccion>

        <Seccion titulo="Qué datos recopilamos">
          <p>
            <Fuerte>Si creás la cuenta con WhatsApp.</Fuerte> Tu número de WhatsApp es tu cuenta: lo
            usamos para reconocerte y, si olvidás tu contraseña, para mandarte a tu propio chat un
            código para recuperarla (guardamos sólo una huella del código, que vence a los 10
            minutos). Si sumás un <Fuerte>email de recuperación</Fuerte>, el mismo código también te
            llega ahí, aunque WhatsApp esté desconectado: lo guardamos recién después de que
            escribas el código que te mandamos para confirmarlo, y lo usamos sólo para la
            recuperación, para avisarte si cambian tu contraseña o ese email y, si vendés con Trato y
            no entrás con Google, para los avisos por email que elijas (ver más abajo). Nunca para
            publicidad. <Fuerte>Tu contraseña nunca se guarda en claro</Fuerte>: sólo una huella
            (scrypt) que sirve para comprobarla y no para recuperarla. Tu agenda —los
            turnos y los horarios que bloqueás— queda guardada en nuestra base: título, inicio y fin
            de cada evento. Si más adelante querés pagar la suscripción, te pedimos un email para
            Mercado Pago.
          </p>
          <p>
            <Fuerte>Si sumás a tu equipo.</Fuerte> De cada persona que sumás guardamos su nombre, su
            email, su rol y la huella (scrypt) de la contraseña que elige. El email lo usamos para que
            entre, para mandarle el link de acceso si lo pedís y, una vez que eligió su contraseña,
            para mandarle las novedades de Trato (ver más abajo), con su propio link de baja; nunca
            para publicidad. Del link de acceso guardamos sólo una huella: vence a los 7 días y sirve
            una sola vez. Cada persona ve sólo las secciones de tu cuenta que le abre su rol.
          </p>
          <p>
            <Fuerte>De tu cuenta de Google, si la conectás.</Fuerte> Google es opcional. Al entrar con
            Google, o al conectarlo después, te pedimos estos permisos, y ninguno más:
          </p>
          <Lista>
            <Punto>
              <Scope>openid</Scope>, <Scope>email</Scope> y <Scope>profile</Scope>: tu identificador de
              Google, tu email, tu nombre y tu foto de perfil. Sirven para crear tu cuenta,
              reconocerte cuando volvés y mostrarte quién está conectado.
            </Punto>
            <Punto>
              <Scope>https://www.googleapis.com/auth/calendar</Scope>: crear, mover y cancelar
              los turnos que el asistente acuerda con tus clientes, listarte tus eventos en tu propio
              panel y leer el horario de tus eventos (sólo inicio, fin y si te ocupan) para saber
              cuándo podés atender. Google describe este permiso como acceso a todos tus calendarios,
              pero sólo lo usamos sobre los eventos de tu calendario principal: no tocamos otros
              calendarios, ni con quién los compartís, ni su configuración.
            </Punto>
          </Lista>
          <p>
            <Fuerte>De WhatsApp.</Fuerte> El número que vinculás, y de cada persona que le escribe a tu
            asistente: su número, el texto de los mensajes que intercambia con el asistente (incluida la
            transcripción de sus audios), el nombre que da para agendar y un resumen breve de lo que
            pidió. Es lo que le permite coordinar los
            turnos y lo que ves en el historial de tu panel. Cuando conectás WhatsApp Business desde
            Meta, guardamos además los identificadores de tu cuenta de WhatsApp Business y de tu número,
            y el permiso que nos das para atenderlo, cifrado. Podés quitarlo cuando quieras desde Trato o
            desde la configuración de tu cuenta de Meta. También guardamos cuándo te escribió por última
            vez cada cliente, para saber si Meta permite mandarle un mensaje libre, y el resultado de
            cada aviso de pago, sin su nombre, su número ni el texto. Guardamos las plantillas que
            escribís y los valores y ejemplos de sus variables: no pongas ahí datos de tus clientes. De
            cada plantilla que mandás desde un chat guardamos el resultado, sin esos datos; el mensaje
            queda en la conversación. Si activás el seguimiento de compras postergadas y un cliente
            dice que va a comprar más adelante, el asistente programa un mensaje: guardamos cuándo sale
            y la frase con la que retoma la charla hasta que se manda o se cancela; después queda sólo
            el resultado, y el mensaje, en la conversación.
          </p>
          <p>
            <Fuerte>Si atendés un chat vos.</Fuerte> En la pantalla Chats de tu panel ves el texto de
            esas conversaciones y podés tomar el control de un chat: mientras lo atendés, guardamos lo
            que el cliente te escribe y lo que le contestás, desde el panel o desde tu teléfono, para
            mostrártelo y para que tu asistente sepa qué se habló cuando se lo devolvés. Lo que mandás
            desde el panel sale por tu WhatsApp vinculado. Si al devolverlo le dejás una nota a tu
            asistente, la guardamos con esa conversación y se le pasa al modelo como contexto.
          </p>
          <p>
            <Fuerte>De pagos.</Fuerte> Si activás la suscripción, el cobro lo procesa Mercado Pago.
            Guardamos el identificador de la suscripción, su estado y el email de la cuenta de
            Mercado Pago con la que pagás (Mercado Pago lo exige, y puede no ser el de tu cuenta de
            Trato). <Fuerte>Ningún dato de tarjeta
            pasa por nuestros sistemas</Fuerte>: no lo recibimos ni lo almacenamos.
          </p>
          <p>
            <Fuerte>Si usás el asistente de ventas.</Fuerte> Tu catálogo: nombre, descripción,
            categoría, código, precio y stock de cada producto, y la foto de los productos
            a los que les subas una (la guardamos achicada y sin los datos que trae el archivo, como
            el lugar donde se sacó; el asistente sólo se la manda a un cliente que la pide). De cada pedido: el nombre
            que da el cliente, su número de WhatsApp, los productos, el total, el estado y las fechas,
            y, si pagó con Mercado Pago, el número de operación. Si un cliente contrata una suscripción, el
            asistente le pide el email de su cuenta de Mercado Pago, que hace falta para armar el link, y
            guardamos ese email con su nombre, su número, qué contrató, a qué precio, el estado y cada cobro. Si configurás que el asistente pida
            datos para el envío o para el pedido (código postal, dirección, provincia, país, email
            u otros que definas vos), también guardamos lo que el cliente conteste, sólo los datos que
            vos elegiste pedir. El asistente no pide el DNI ni otros documentos de identidad, y no
            te deja configurarlo; si algún pedido anterior lo tiene guardado, se borra con los demás
            datos del cliente a los 12 meses. Si configurás preguntas para el pedido, guardamos esas preguntas, sus
            opciones y las imágenes que les subas (achicadas y sin metadatos, como las fotos), y lo que
            el cliente conteste: la opción que elige y, si responde con sus palabras o pide algo que no
            está entre las opciones, ese texto como nota del pedido. También el historial de cada pedido, si lo atiende una persona y por
            qué, y lo que el cliente y vos se escriban mientras el asistente está callado en ese chat.
            Si cargás zonas de envío, guardamos sus tarifas y lugares; cuando el asistente no puede
            responder el costo de un envío, anotamos sólo la provincia, localidad o código postal
            consultado y el motivo (sin el chat, la dirección ni el número del cliente), para mostrarte
            qué te falta configurar.
            Los avisos que te mostramos en el
            panel (ventas, pedidos, stock, consultas) repiten algunos de esos datos. Para mostrarte
            cómo rinden tus productos, de cada chat anotamos hasta qué paso llegó (consultó, vio
            productos, pidió, pagó), si se pasó a una persona, qué productos de tu catálogo vio o
            pidió y su provincia: la que dio en un pedido o, si no la dio, la que corresponde a la
            característica de su número (la calculamos nosotros, sin mandar el número a nadie). No
            anotamos lo que escribió, ni su número ni su dirección.
          </p>
          <p>
            <Fuerte>De tu cuenta de Mercado Pago, si la conectás</Fuerte> para cobrar tus ventas: tu
            identificador de Mercado Pago y los tokens que nos da. Los usamos sólo para crear links de
            pago y suscripciones a tu nombre, consultar si se pagaron y cancelar una suscripción cuando lo piden vos o
            tu cliente: nunca para devolver, mover ni consultar tu
            dinero. Los datos de pago de tus clientes los maneja Mercado Pago; nosotros no los vemos.
          </p>
          <p>
            <Fuerte>Si conectás ChatGPT, Claude u otra app de IA</Fuerte> a tu cuenta: el nombre
            que da la app, la dirección a la que vuelve, la fecha en que la conectaste y la última vez
            que la usó. Guardamos sólo una huella de las claves que le damos, nunca la clave en sí. La
            app ve y cambia tu perfil comercial (el nombre del negocio y del asistente, la dirección y
            los horarios del local, y la web, el Instagram, el teléfono y el email que les das a tus
            clientes), el saludo del asistente, tu catálogo (productos, fotos, promociones, descuentos y cuotas), tus
            envíos, las preguntas, las recomendaciones, los anuncios (con cuántos chats trajo cada uno)
            y la configuración de Soporte (si está prendido y sus tipos de ticket). También ve qué
            asistentes tenés y el nombre y la descripción de tus etiquetas de chats, y nada más: no ve
            tus chats, tus clientes, los tickets que abrieron, tus pedidos ni tus cobros. Si le pedís que suba una
            foto desde un link, Trato la baja de ese sitio y la guarda como las que subís vos. Lo que
            le pidas a esa app y lo que te conteste lo maneja ella con sus propias reglas de
            privacidad; nosotros sólo recibimos los cambios que hace en tu cuenta.
          </p>
          <p>
            <Fuerte>Si configurás el cobro sin link</Fuerte>: el alias o CBU/CVU y el nombre del titular
            para que te transfieran, o el mensaje que escribiste para cobrar por otro canal. Se los pasa
            el asistente a tus clientes cuando anotan un pedido. No vemos ni verificamos las
            transferencias: el pago lo confirmás vos.
          </p>
          <p>
            <Fuerte>Si nos mandás una sugerencia</Fuerte> desde el panel: el tipo que elegiste, el
            texto que escribiste y la fecha. Sólo se acepta texto: nada de archivos ni links.
          </p>
        </Seccion>

        <Seccion titulo="Para qué usamos cada dato">
          <p>
            Usamos tus datos únicamente para hacer funcionar el servicio que contrataste: coordinar
            turnos por WhatsApp y reflejarlos en tu agenda o, en un comercio, vender tus productos,
            registrar los pedidos y avisarte. No hacemos publicidad, no vendemos datos a nadie y no
            usamos tus datos ni los de tus clientes para ningún otro fin. Lo único parecido a un
            perfilado es el análisis de cada chat de ventas que ves en tu panel, y lo describimos
            completo en «Datos de la venta» (más abajo): es una estimación para ayudarte a atender
            mejor a ese cliente, no se usa para publicidad ni se comparte, y no decide nada sobre
            él.
          </p>
          <p>
            <Fuerte>Avisos por email.</Fuerte> Si vendés con Trato, te mandamos por email los avisos
            de tus ventas, de los clientes que esperan que les respondas y, si lo prendés, de tu stock
            y tu cuenta. Van a la cuenta de Google con la que entrás o, si no usás Google, a tu email
            de recuperación. Elegís cuáles recibir en Configuración, y guardamos esa elección hasta
            que borres tu cuenta. Llevan los productos, los montos, la forma de pago y de entrega y un
            link a Trato; nunca el nombre, el teléfono, la dirección ni los mensajes de tu cliente.
          </p>
          <p>
            <Fuerte>Novedades de Trato.</Fuerte> Cuando sumamos o cambiamos algo importante, te
            podemos mandar un email contándolo al email de la cuenta de Google con la que entrás; si
            sos parte del equipo de una cuenta, al email con el que entrás, desde que elegiste tu
            contraseña. Son sólo novedades del propio servicio, nunca publicidad de terceros, y no
            usamos para esto tu email de recuperación. Cada uno trae un link para darte de baja con
            un clic (o escribinos y lo hacemos nosotros); la baja no afecta los emails de tu cuenta,
            como los códigos de acceso o los avisos de seguridad. Guardamos la fecha en que te diste
            de baja y, por cada email de novedades, si ya te lo mandamos, para no repetirlo; se borra
            junto con tu cuenta o cuando te sacan del equipo.
          </p>
          <p>
            <Fuerte>De tu calendario leemos lo mínimo.</Fuerte> Para calcular tu disponibilidad
            leemos los eventos de tu calendario principal pidiéndole a Google sólo algunos campos: el
            horario, si el evento está cancelado o marcado como disponible, su tipo y tu propia
            respuesta si es una invitación. <Fuerte>No leemos los títulos, las descripciones, los invitados, los
            correos de los invitados ni las ubicaciones de tus eventos</Fuerte>, con una sola
            excepción: cuando vos, desde tu panel ya autenticado, pedís ver tu agenda, listamos tus
            eventos con su título y horario para mostrártelos.
          </p>
          <p>
            Los eventos que el asistente crea en tu calendario llevan como título el tipo de turno y el
            nombre de la persona, para que puedas reconocerlos de un vistazo.
          </p>
        </Seccion>

        <Seccion titulo="Uso de inteligencia artificial">
          <p>
            El asistente que responde por WhatsApp funciona con un modelo de lenguaje al que accedemos
            a través de <Fuerte>OpenRouter</Fuerte> (endpoint{" "}
            <Scope>https://us.openrouter.ai/api/v1</Scope>). Queremos ser precisos sobre qué llega a
            ese modelo y qué no.
          </p>
          <p>
            <Fuerte>Dónde se procesa.</Fuerte> Usamos el ruteo regional de OpenRouter y nuestra cuenta
            sólo acepta su dirección de Estados Unidos: lo que mandamos a los modelos y lo que
            responden se procesa en ese país. Si ahí no hay un proveedor habilitado para un modelo, la
            llamada falla: no se manda a otra región. Este límite no abarca los datos de nuestra
            cuenta en OpenRouter ni los registros técnicos de cada llamada (como el modelo usado, la
            cantidad de texto procesado y la demora), que no incluyen el contenido de los mensajes.
          </p>
          <p>
            <Fuerte>Qué se le manda:</Fuerte> la configuración de tu negocio que cargaste en el alta
            (nombre, tipos de turno, franja horaria, nombre del asistente), los rangos de horario libre
            derivados de tu calendario —sólo horarios, sin contenido de eventos—, y la conversación de
            WhatsApp con tu cliente.
          </p>
          <p>
            <Fuerte>En el asistente de ventas</Fuerte> también se le mandan los productos que encuentra
            cada búsqueda (nombre, descripción, precio y disponibilidad), los pedidos de esa
            conversación y, si lo configuraste, cómo se cobra un pedido sin link (tu alias y titular o
            tu mensaje). Para que la búsqueda entienda lo que el cliente quiso decir aunque no use las
            mismas palabras, el texto de tus productos y el de cada búsqueda se convierten en
            representaciones numéricas (embeddings) con el modelo{" "}
            <Scope>qwen/qwen3-embedding-8b</Scope>, también a través de OpenRouter y con la misma
            configuración de no retención que se describe abajo. Los tokens de Mercado Pago nunca
            llegan a ningún modelo.
          </p>
          <p>
            <Fuerte>Audios.</Fuerte> Cuando un cliente manda una nota de voz o un audio por WhatsApp, lo
            mandamos al modelo <Scope>openai/whisper-large-v3-turbo</Scope>, a través de OpenRouter y
            con la misma configuración de no retención, para pasarlo a texto. También puede pasar
            mientras atendés ese chat vos o el asistente está en pausa, para que puedas leerlo en tu
            panel. Nosotros no guardamos el audio: está en la memoria del servidor sólo mientras se
            transcribe. La transcripción se usa y se conserva como cualquier otro mensaje del chat.
          </p>
          <p>
            <Fuerte>Imágenes y anuncios.</Fuerte> Cuando un cliente manda una imagen por WhatsApp (por
            ejemplo, la captura de una publicidad), la mandamos al modelo de visión{" "}
            <Scope>google/gemma-4-31b-it</Scope>, a través de OpenRouter y con la misma configuración
            de no retención, para que describa qué producto se ve y su texto visible. La imagen no se
            guarda: sólo esa descripción queda en el historial del chat, como cualquier mensaje. Si el
            cliente escribe desde un anuncio de Facebook o Instagram, WhatsApp nos manda los datos del
            anuncio: guardamos su identificador, su título, su texto, su enlace y su miniatura (no el
            identificador de seguimiento de Meta), y la miniatura puede pasar una vez por el mismo
            modelo de visión para reconocer el producto. Si el cliente responde un estado de tu
            WhatsApp, guardamos de la misma forma el texto y la imagen de ese estado. Con eso el
            asistente sabe de qué producto le habla el cliente. Los estados que publican tus
            contactos no se leen ni se guardan.
          </p>
          <p>
            Para mostrarte qué preguntan tus clientes, cuando un chat de ventas queda quieto dos días
            o termina en un pago, o uno que atendió Soporte queda quieto dos días, mandamos una sola vez al mismo modelo los últimos mensajes de texto
            de ese chat, con la misma configuración de no retención, para que agrupe las preguntas por
            tema. Antes de mandarlos les sacamos los emails, los links y los números largos (teléfonos,
            DNI), y no mandamos el número de WhatsApp ni el nombre con que lo tenemos guardado. Ese
            filtro es automático: si el cliente escribió su nombre o su dirección en el chat, eso puede
            viajar en los mensajes y quedar en la pregunta guardada. Guardamos cada pregunta reescrita
            en una frase corta, su tema, el producto si era sobre uno y si quedó contestada.
          </p>
          <p>
            Para sugerirte recomendaciones, cuando un chat de ventas termina en un pedido, o queda
            quieto dos días después de que el cliente vio productos, mandamos una sola vez al mismo
            modelo, con el mismo filtro y la misma configuración de no retención, los últimos mensajes
            de texto de ese chat y los nombres de los productos que pidió. El modelo escribe en una
            frase general qué necesitaba el cliente (por ejemplo, «busca un sillón que resista
            mascotas») y cómo lo dijo, reescrito sin datos personales. Cuando varios chats de tu
            cuenta cuentan lo mismo, te mostramos esa necesidad con cuántos chats la contaron,
            cuántos compraron y qué productos pidieron, para que decidas si la convertís en una
            recomendación. Nada se activa sin que lo aceptes, salvo que prendas el autopiloto: en ese
            caso se activan solas las que contaron al menos 10 clientes y en las que 6 compraron
            (hasta 2 por día), y te avisamos. Una recomendación aceptada sigue sumando ejemplos y
            productos de los chats nuevos hasta que la edites. Lo que sale de tus chats sólo se usa
            para configurar tu propio asistente: no se mezcla con el de otras cuentas ni se usa para
            entrenar o mejorar ningún modelo.
          </p>
          <p>
            <Fuerte>Datos de la venta (análisis de cada chat).</Fuerte> Además de las recomendaciones
            de productos y de saber si el cliente ya terminó de elegir (que describimos más abajo),
            este es el análisis que infiere cómo viene la venta con cada cliente tuyo. Para qué: que
            veas qué chats conviene atender o cerrar primero. Para quién: sólo para vos, en tu panel;
            no se le muestra al cliente, no se comparte con otros comercios ni con terceros, y no se
            usa para publicidad ni para entrenar modelos. Lo procesan únicamente los proveedores de
            IA que describimos en esta sección, con la configuración de no retención.
          </p>
          <Lista>
            <Punto>
              <Fuerte>Lo que dijo el cliente (dato declarado):</Fuerte> el presupuesto que mencionó,
              tal como lo escribió, si lo dijo.
            </Punto>
            <Punto>
              <Fuerte>Lo que estiman los modelos (inferencia):</Fuerte> qué tan probable es la venta
              (de 0 a 100), el ánimo del cliente y su tendencia, qué le importa más, qué señales de
              compra u objeciones mostró (de una lista fija), un resumen del cliente, un próximo paso
              para vos y un mensaje sugerido que copiás y mandás vos si querés.
            </Punto>
          </Lista>
          <p>
            <Fuerte>Con qué datos y quién lo calcula.</Fuerte> En cada mensaje del cliente, el modelo
            de decisiones que se describe abajo lee los últimos mensajes de la charla, con el filtro
            que también se explica ahí, y estima probabilidad, ánimo, tema y señales; no escribe texto.
            Si no responde y el chat todavía no tiene un análisis, lo estima el modelo de chat. Cada pocos mensajes, mandamos al mismo modelo de chat,
            con la misma configuración de no retención y el mismo filtro, los últimos mensajes de
            texto para actualizar el resumen, el presupuesto, el próximo paso y el mensaje sugerido.
            Es la misma llamada que ya actualiza el resumen, no una extra.
          </p>
          <p>
            <Fuerte>Límites.</Fuerte> Son estimaciones y pueden estar equivocadas: no son un hecho
            sobre el cliente ni una garantía de que compre. Ni el modelo ni este análisis deciden si
            se le vende ni qué se le cobra: los precios, cuotas y plazos salen de tu catálogo, y el
            análisis lo ves vos, no lo usa el asistente para contestarle. Conservamos el análisis con esa
            conversación y se borra junto con el nombre y el resumen del cliente a los 12 meses sin
            actividad (o antes, si borrás tu cuenta). Si un cliente tuyo quiere que se lo borremos,
            escribinos.
          </p>
          <p>
            Si tenés más de un asistente prendido, en cada mensaje del cliente el modelo de decisiones
            que se describe abajo lee los últimos mensajes de la charla, con el mismo filtro y la misma
            configuración de no retención, para elegir cuál lo atiende según las respuestas que
            configuraste en Preguntas. Guardamos en el chat qué asistente lo sigue y qué respuesta lo eligió.
          </p>
          <p>
            Cuando un cliente pregunta qué vendés y tu catálogo es grande, el asistente le sugiere las
            categorías (o los productos) que más le pueden interesar. Para elegirlas usa{" "}
            <Scope>morph/reflex</Scope>, un modelo de decisiones (no genera texto) al que también
            accedemos a través de OpenRouter, con la misma configuración de no retención. También lo
            usa para saber si el cliente ya terminó de elegir antes de pedirle sus datos de envío o de
            contacto, para los datos de la venta de tu panel y para reconocer de qué producto habla un
            anuncio o un estado. Según el caso, le mandamos:
          </p>
          <Lista>
            <Punto>
              <Fuerte>Para las sugerencias:</Fuerte> los últimos mensajes del cliente, los nombres de
              tus categorías o productos y parte de la descripción de los productos.
            </Punto>
            <Punto>
              <Fuerte>Para saber si terminó de elegir y para los datos de la venta:</Fuerte> los
              últimos mensajes del cliente y del negocio.
            </Punto>
            <Punto>
              <Fuerte>Para los anuncios y estados:</Fuerte> su texto, la descripción de su imagen y
              los nombres y parte de las descripciones de tus productos.
            </Punto>
          </Lista>
          <p>
            <Fuerte>Qué tapamos antes.</Fuerte> En los mensajes que recibe el modelo de decisiones no
            agregamos el número de WhatsApp, y un filtro automático tapa el nombre que tenemos
            guardado del cliente, los emails y los números largos (como un teléfono o un DNI), salvo
            los precios. Puede no reconocer otros datos que haya escrito, como una dirección o un
            nombre que todavía no guardamos: en ese caso, también se mandan.
          </p>
          <p>
            <Fuerte>Qué no se le manda:</Fuerte> el contenido de los eventos de tu Google Calendar. En
            el flujo con tus clientes el modelo nunca recibe títulos, descripciones, invitados ni
            ubicaciones. Tampoco recibe tu email, tu nombre de Google, tu foto de perfil ni tus
            credenciales de acceso. Cuando vos mismo pedís ver tu agenda desde tu panel, el título y el
            horario de tus eventos sí pasan por el modelo para poder resumírtelos; eso ocurre sólo en
            tu propia sesión autenticada y sobre tu propio calendario.
          </p>
          <p>
            <Fuerte>No entrenamos modelos con tus datos.</Fuerte> No usamos datos de usuario —ni de
            Google ni de WhatsApp— para crear, entrenar, ajustar ni mejorar ningún modelo de
            inteligencia artificial, y no transferimos datos crudos, agregados, anonimizados ni
            derivados a terceros para que entrenen los suyos.
          </p>
          <p>
            <Fuerte>Configuración de no retención.</Fuerte> Cada llamada al modelo viaja con{" "}
            <Scope>data_collection: &quot;deny&quot;</Scope> y <Scope>zdr: true</Scope>. Con esas
            opciones, OpenRouter sólo usa proveedores que, según las políticas que tiene registradas,
            no guardan de forma habitual lo que reciben ni lo que responden y no entrenan con eso
            (Zero Data Retention). También lo exigimos a nivel de cuenta, sin permitir los proveedores
            que guardan datos para prevenir abusos («Safety Retention»), y tenemos apagados el
            registro del contenido de los mensajes en OpenRouter y la opción que le permite usarlo
            para mejorar su producto. El cumplimiento también depende de OpenRouter y de cada
            proveedor. No usamos modelos autohospedados.
          </p>
          <p>
            <Fuerte>Excepciones.</Fuerte> OpenRouter anunció el 27 de octubre de 2026 que va a revisar
            todos los pedidos, incluso con Zero Data Retention, para detectar material de abuso sexual
            infantil. Puede conservar lo que su sistema marque como posible material de ese tipo para
            que lo revise una persona y, cuando la ley lo exija, denunciarlo y preservarlo. Los
            proveedores de modelos pueden tener sus propios controles. OpenRouter también informa que
            clasifica una muestra pequeña de los pedidos con un modelo sin retención para sus
            estadísticas: guarda la categoría de forma anónima, sin asociarla a nuestra cuenta. Podés
            leer{" "}
            <a
              href="https://openrouter.ai/blog/announcements/csam-screening"
              className="text-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              el anuncio sobre esa revisión
            </a>{" "}
            y{" "}
            <a
              href="https://openrouter.ai/docs/guides/privacy/data-collection"
              className="text-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              cómo trata los datos OpenRouter
            </a>
            .
          </p>
        </Seccion>

        <Seccion titulo="Cómo protegemos tus datos">
          <Lista>
            <Punto>
              El token que nos da acceso a tu calendario se guarda{" "}
              <Fuerte>cifrado con AES-256-GCM</Fuerte>, con un vector de inicialización distinto por
              registro y etiqueta de autenticación, así que cualquier manipulación se detecta. La clave
              de 256 bits vive en una variable de entorno del servidor y nunca está en el código.
            </Punto>
            <Punto>
              Ese token <Fuerte>nunca sale de nuestro backend</Fuerte>: no se expone al navegador, no
              viaja en ninguna respuesta de la API y no queda guardado en el estado de las
              conversaciones.
            </Punto>
            <Punto>
              Las credenciales de tu sesión de WhatsApp y los tokens de tu cuenta de Mercado Pago se
              guardan con el mismo cifrado AES-256-GCM, y tampoco salen de nuestro backend.
            </Punto>
            <Punto>
              Todo el tráfico va cifrado en tránsito con HTTPS/TLS, tanto entre tu navegador y
              nosotros como entre nosotros y cada proveedor.
            </Punto>
            <Punto>
              Tu sesión vive en una cookie <Scope>httpOnly</Scope> + <Scope>secure</Scope> que
              JavaScript no puede leer, con un token firmado que sólo contiene tu identificador y tu
              email. Vence a los 7 días.
            </Punto>
            <Punto>
              La API sólo acepta pedidos del sitio de Trato (CORS restringido a un único origen)
              y rechaza cualquier operación que cambie datos si no viene de ahí, como defensa contra
              CSRF.
            </Punto>
            <Punto>
              Las notificaciones de pago se verifican con firma HMAC antes de tocar nada, y se
              reconsulta el estado real a Mercado Pago en lugar de confiar en el contenido recibido. Un
              pedido se da por pagado sólo si el pago está aprobado y coincide con ese pedido, su monto
              y su moneda.
            </Punto>
            <Punto>
              Pedimos a Google un único permiso sobre tu calendario y lo usamos sólo sobre los eventos
              de tu calendario principal. Si un permiso deja de ser necesario, lo sacamos.
            </Punto>
            <Punto>
              No registramos en nuestros logs el texto de los mensajes, el contenido de tus eventos ni
              tus credenciales.
            </Punto>
          </Lista>
        </Seccion>

        <Seccion titulo="Con quién compartimos datos">
          <p>
            Sólo con los proveedores necesarios para prestar el servicio, y sólo con lo que cada uno
            necesita. Ninguno puede usar tus datos para fines propios ajenos a procesar nuestra
            solicitud.
          </p>
          <Lista>
            <Punto>
              <Fuerte>Google</Fuerte> (Calendar): la lectura de disponibilidad y la creación, edición y
              borrado de los eventos de tus turnos.
            </Punto>
            <Punto>
              <Fuerte>OpenRouter, Inc.</Fuerte> y el proveedor del modelo que rutea: lo descrito en la
              sección de inteligencia artificial, incluidos los audios y las imágenes. Al 1 de
              diciembre de 2026, los proveedores disponibles para nuestros modelos con esa
              configuración son DeepInfra y Microsoft Azure y, para el modelo de decisiones, Morph;
              OpenRouter puede cambiarlos. El contenido se procesa en Estados Unidos, con la
              configuración de no retención y las excepciones que se explican en esa sección.
            </Punto>
            <Punto>
              <Fuerte>WhatsApp (Meta)</Fuerte>: los mensajes entre tus clientes y tu asistente viajan
              por la API oficial de WhatsApp Business (Cloud API), con el permiso que le das a Trato
              desde tu cuenta de Meta. Cuando mandás una plantilla a revisión, Meta recibe el texto y
              los ejemplos de sus variables. Cuando se envía (desde un chat, o con un pago aprobado si lo
              activás, o para retomar una compra postergada si lo activás), recibe el número del
              cliente y los datos que use la plantilla: su primer nombre (si lo tenemos), el nombre de
              tu negocio, el total y el detalle del pedido, la frase del seguimiento y los valores que
              escribiste.
            </Punto>
            <Punto>
              <Fuerte>Mercado Pago</Fuerte>: el cobro de la suscripción y, si lo conectás, el de tus
              ventas, en tu propia cuenta. Le mandamos el detalle y el total de cada pedido para armar
              el link de pago y, si un cliente contrata una suscripción, también su email. Es quien maneja los datos de pago; nosotros no los vemos.
            </Punto>
            <Punto>
              <Fuerte>Georef (Secretaría de Innovación Pública, Argentina)</Fuerte>: si tu cuenta de
              servicios cargó su cobertura y un cliente le dice a tu asistente una calle y altura (o una
              esquina), se la mandamos para saber en qué barrio o localidad queda; también las
              direcciones que escribís vos para ubicar tu base. Va sólo la dirección, con la provincia y
              la localidad si se saben: nunca el teléfono, el nombre ni la conversación, y no la
              guardamos.
            </Punto>
            <Punto>
              <Fuerte>Google Workspace (Gmail)</Fuerte>: el envío de los emails de tu cuenta, sólo si
              sumás un email de recuperación, de los avisos por email que elijas y de los emails de novedades, sólo al email de tu
              cuenta de Google y al de las personas de tu equipo que ya entraron. Le llegan esa dirección y el texto del email (el código de acceso, el
              aviso de un cambio en tu cuenta, un aviso de tu negocio con sus productos y montos, o las
              novedades); nunca tus conversaciones, tu agenda ni los datos de tus clientes.
            </Punto>
            <Punto>
              <Fuerte>Railway Corporation</Fuerte>: la infraestructura donde corren la aplicación y la
              base de datos, alojadas en Estados Unidos.
            </Punto>
            <Punto>
              <Fuerte>Linear</Fuerte>: la herramienta donde organizamos nuestro trabajo. Si nos mandás
              una sugerencia, copiamos ahí el texto y el tipo junto con un identificador interno de tu
              cuenta; nunca tu teléfono, tu email ni nada de tus clientes.
            </Punto>
            <Punto>
              <Fuerte>Sentry</Fuerte>: el registro de errores técnicos y una muestra de mediciones de
              rendimiento, con servidores en Estados Unidos. Le llega qué falló y dónde en el código,
              nunca el contenido de tus conversaciones, tu agenda ni lo que le mandamos al modelo; los
              teléfonos y emails se borran antes de enviar cada reporte.
            </Punto>
          </Lista>
          <p>
            Por eso, tus datos y los de tus clientes también se procesan fuera de la Argentina. Los
            países indicados son donde se aloja o procesa el contenido; el personal y los
            subproveedores de cada empresa pueden estar en otros. Podés ver las listas públicas de
            subproveedores de{" "}
            <a
              href="https://trust.openrouter.ai/"
              className="text-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              OpenRouter
            </a>{" "}
            y{" "}
            <a
              href="https://trust.railway.com/item/subprocessors"
              className="text-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              Railway
            </a>
            .
          </p>
          <p>
            También podríamos tener que compartir datos si nos lo exige una autoridad competente por
            una vía legal válida.
          </p>
        </Seccion>

        <Seccion titulo="Cuánto tiempo conservamos tus datos">
          <Lista>
            <Punto>
              <Fuerte>Mensajes de WhatsApp</Fuerte> (incluidas las transcripciones de audios y las
              descripciones de imágenes): se borran a los 90 días de que la conversación quedó
              inactiva, junto con el estado interno de esa conversación. No guardamos los audios ni las
              imágenes que mandan los clientes.
            </Punto>
            <Punto>
              <Fuerte>Identificadores de mensajes recibidos:</Fuerte> guardamos el código interno
              que WhatsApp le asigna a cada mensaje de tus clientes, sin teléfono ni contenido, para
              no contestar dos veces el mismo mensaje. Se borran a los 30 días.
            </Punto>
            <Punto>
              <Fuerte>Resultado de los avisos de pago y hora del último mensaje:</Fuerte> el resultado
              se conserva con el pedido, y la hora, con la conversación.
            </Punto>
            <Punto>
              <Fuerte>Plantillas de WhatsApp:</Fuerte> las plantillas y sus variables se conservan hasta
              que las borrás o eliminás tu cuenta. Las que mandaste a revisión siguen en tu cuenta de
              Meta. El resultado de cada envío se conserva con la conversación.
            </Punto>
            <Punto>
              <Fuerte>Seguimientos de compras postergadas:</Fuerte> la frase se borra apenas el mensaje
              sale o se cancela; el registro de cuándo salió y cómo le fue se borra a los 90 días.
            </Punto>
            <Punto>
              <Fuerte>Anuncios:</Fuerte> los datos de cada anuncio desde el que te escribieron se
              conservan mientras tu cuenta exista; no tienen datos de tus clientes, sólo cuántas
              consultas llegaron desde cada uno.
            </Punto>
            <Punto>
              <Fuerte>Nombre, resumen y datos de la venta de un cliente:</Fuerte> se borran a los 12
              meses de inactividad de esa conversación.
            </Punto>
            <Punto>
              <Fuerte>Turnos y eventos de tu agenda:</Fuerte> se conservan mientras tu cuenta exista,
              porque son el registro de tu agenda. Si conectás Google Calendar, copiamos ahí los
              eventos que todavía no pasaron y borramos nuestra copia; los que ya pasaron se borran.
            </Punto>
            <Punto>
              <Fuerte>Ventas:</Fuerte> se conservan mientras tu cuenta exista, porque son tu histórico.
              A los 12 meses de cada pedido se borran el nombre, el número de WhatsApp y los demás datos
              que dio el cliente (dirección, email y los que hayas pedido), las notas del pedido
              con lo que escribió en las preguntas, el motivo escrito de
              la derivación y tus notas. Los productos, los montos y las fechas quedan.
            </Punto>
            <Punto>
              <Fuerte>Suscripciones de tus clientes:</Fuerte> el nombre, el número de WhatsApp y el email de
              quien la contrató se borran a los 12 meses de que terminó o se canceló; si nunca la autorizó, a los
              12 meses de que la pidió. Qué contrató, el precio y las fechas quedan. Los datos de cada cobro se
              borran como los de cualquier venta.
            </Punto>
            <Punto>
              <Fuerte>Tickets de soporte:</Fuerte> si prendés Soporte, guardamos qué problema tuvo el
              cliente, con qué producto y los datos que vos elegiste pedirle. De la foto del problema guardamos sólo una
              descripción, no la imagen. Se borran a los 12 meses, o antes si se borra el chat.
            </Punto>
            <Punto>
              <Fuerte>Rendimiento de tus productos:</Fuerte> el paso al que llegó cada chat, los
              productos que vio o pidió y su provincia quedan atados a ese chat por 12 meses; después
              quedan sólo como números de tu cuenta, sin forma de saber de qué cliente eran. Lo mismo vale para
              el registro de los chats que atendió Soporte. El texto
              de las preguntas de los clientes se borra a los 90 días (antes, si el chat se desliga);
              el tema y si quedó contestada quedan como números.
            </Punto>
            <Punto>
              <Fuerte>Necesidades de los clientes (recomendaciones sugeridas):</Fuerte> la frase de
              cada chat y cómo lo dijo el cliente se borran a los 90 días (antes, si el chat se
              desliga). Una sugerencia que no respondiste y que no sumó chats en 90 días se borra.
              Si la aceptaste, la editaste o la descartaste, a los 90 días sin chats nuevos se borran los ejemplos y
              queda sólo la frase general, para no volver a proponértela.
            </Punto>
            <Punto>
              <Fuerte>Consultas de envío sin responder:</Fuerte> la ubicación consultada y el motivo
              se borran a los 90 días.
            </Punto>
            <Punto>
              <Fuerte>Avisos del panel:</Fuerte> los leídos se borran a los 90 días; los que nunca
              leíste, a los 12 meses.
            </Punto>
            <Punto>
              <Fuerte>Tu catálogo:</Fuerte> mientras tu cuenta exista. Un producto que borrás deja de
              ofrecerse en el momento, y su foto se borra.
            </Punto>
            <Punto>
              <Fuerte>Un email de recuperación que no confirmaste:</Fuerte> la dirección y la huella
              del código se borran dentro de las 24 horas de vencido el código. Uno confirmado queda
              mientras tu cuenta exista o hasta que lo cambies.
            </Punto>
            <Punto>
              <Fuerte>Sugerencias que nos mandás:</Fuerte> nuestra copia se borra a los 90 días de
              pasarla a Linear, donde queda como parte de nuestra lista de mejoras.
            </Punto>
            <Punto>
              <Fuerte>Tu equipo:</Fuerte> los datos de cada persona quedan hasta que la sacás del
              equipo o borrás tu cuenta. La huella de un link de acceso se borra cuando se usa, cuando
              generás otro o cuando sacás a la persona.
            </Punto>
            <Punto>
              <Fuerte>Apps de IA conectadas:</Fuerte> la conexión queda hasta que la desconectás desde
              Configuración, y se borra 30 días después. Las claves de acceso vencen a la hora y las de
              renovación a los 30 días sin uso; un pedido de conexión que no aprobaste se borra a los
              10 minutos.
            </Punto>
            <Punto>
              <Fuerte>Tu cuenta:</Fuerte> mientras la tengas abierta.
            </Punto>
          </Lista>
        </Seccion>

        <Seccion titulo="Cómo borrar tu cuenta y tus datos" id="eliminar-datos">
          <p>
            Podés borrar todo vos mismo, sin escribirnos: en la aplicación, en{" "}
            <Fuerte>Configuración → Eliminar mi cuenta</Fuerte>. Cuando lo hacés, en el mismo momento:
          </p>
          <Lista>
            <Punto>
              Si habías conectado Google, <Fuerte>revocamos en Google</Fuerte> el acceso que nos habías
              dado, así que dejamos de poder ver o tocar tu calendario.
            </Punto>
            <Punto>
              Cerramos tu sesión de WhatsApp y borramos sus credenciales.
            </Punto>
            <Punto>
              Borramos tu usuario, tu asistente, tus conversaciones, los mensajes, los turnos, tu
              agenda, la huella de tu contraseña, los códigos de acceso, el estado interno de las conversaciones y tu suscripción. Si había un cobro activo, lo
              cancelamos.
            </Punto>
            <Punto>
              Si vendías con el asistente: borramos tu catálogo, tus ventas (con su historial), tus
              avisos, los tokens de tu cuenta de Mercado Pago y las apps de IA que habías conectado. Los links de pago que ya se habían
              mandado vencen solos en menos de una hora.
            </Punto>
            <Punto>
              Si tus clientes tenían suscripciones, las cancelamos en Mercado Pago para que no les cobre más. Si
              desconectaste antes esa cuenta de Mercado Pago, no podemos: cancelalas desde ahí.
            </Punto>
            <Punto>
              Lo único que conservamos es una huella irreversible (un hash con clave secreta, no tu
              mail ni tu número) de tu cuenta de Google, tu mail y tu número de WhatsApp, junto con
              la fecha en que te diste de alta. Sirve solo para que borrar la cuenta y volver a
              crearla no reinicie el mes de prueba gratis. No se puede revertir para saber quién sos.
            </Punto>
            <Punto>
              Borramos las sugerencias que nos mandaste. Las que ya pasamos a Linear quedan ahí sin
              ningún dato tuyo más que el texto que escribiste.
            </Punto>
          </Lista>
          <p>
            Se borra de inmediato de nuestra base de datos. Si algo quedara en una copia de seguridad
            del proveedor de infraestructura, desaparece con la rotación normal de esas copias, dentro
            de 30 días.
          </p>
          <p>
            <Fuerte>Los eventos que ya están en tu Google Calendar no los borramos</Fuerte>: son
            eventos de tu calendario y quedan ahí, bajo tu control. Si querés que se vayan, borralos
            desde Google antes o después de darte de baja. Lo mismo con tu cuenta de Mercado Pago: los
            cobros que ya recibiste son tuyos, y la autorización que le diste a Trato la podés
            quitar también desde las aplicaciones conectadas de tu cuenta de Mercado Pago.
          </p>
        </Seccion>

        <Seccion titulo="Tus derechos">
          <p>
            Podés pedirnos acceder a tus datos, corregirlos o eliminarlos, y podés revocar el acceso a
            tu Google Calendar en cualquier momento desde{" "}
            <a
              href="https://myaccount.google.com/permissions"
              className="text-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              la configuración de tu cuenta de Google
            </a>
            . Si lo revocás sin darte de baja, el asistente deja de poder operar tu agenda y te vamos a
            pedir que vuelvas a conectarla.
          </p>
          <p>
            Para cualquier pedido, escribinos a{" "}
            <a href={`mailto:${EMAIL_SOPORTE}`} className="text-link">
              {EMAIL_SOPORTE}
            </a>
            . Si sos cliente de alguien que usa Trato y querés que borremos tus mensajes,
            escribinos igual y lo resolvemos.
          </p>
        </Seccion>

        <Seccion titulo="Cumplimiento de la política de datos de Google">
          <p>
            El uso que hacemos de los datos obtenidos de las APIs de Google se rige por la{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              className="text-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              Google API Services User Data Policy
            </a>
            , incluidos sus requisitos de Limited Use. En los términos exactos de Google:
          </p>
          <blockquote className="border-l-2 border-line pl-3.5 text-[13px] italic">
            Trato&apos;s use of information received from Google APIs will adhere to the{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              className="text-link not-italic"
              target="_blank"
              rel="noopener noreferrer"
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements. The use of raw or derived user data received from
            Workspace APIs will adhere to the Google User Data Policy, including the Limited Use
            requirements.
          </blockquote>
          <p>
            En concreto: usamos los datos de tu Google Calendar sólo para darte las funciones que ves
            en la aplicación, no los transferimos a nadie más allá de los proveedores listados arriba,
            no los usamos para publicidad, no los usamos para entrenar modelos de inteligencia
            artificial y ninguna persona los lee, salvo que vos nos lo pidas para resolver un problema,
            que lo exija la ley, o que sea necesario por seguridad.
          </p>
        </Seccion>

        <Seccion titulo="Menores de edad">
          <p>
            El servicio está pensado para personas que atienden clientes y no está dirigido a menores
            de 18 años. No recopilamos datos de menores a sabiendas; si nos enteramos de que pasó, los
            borramos.
          </p>
        </Seccion>

        <Seccion titulo="Ley aplicable">
          <p>
            Esta política y el tratamiento de los datos se rigen por las leyes de la República
            Argentina, incluida la Ley 25.326 de Protección de los Datos Personales.
          </p>
        </Seccion>

        <Seccion titulo="Cambios a esta política">
          <p>
            Si cambiamos algo relevante, lo vamos a publicar en esta misma página con la fecha
            actualizada. Si el cambio afecta a qué datos tratamos o para qué, te lo vamos a avisar en
            la aplicación.
          </p>
        </Seccion>

        <FooterLegal className="mt-9" />
      </div>
    </main>
  );
}
