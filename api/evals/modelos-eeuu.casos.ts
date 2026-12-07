/**
 * Casos de `modelos-eeuu.eval.ts`. Todo es inventado: ningún texto sale de una
 * conversación, un catálogo ni un anuncio real.
 */
import { SENALES_A_FAVOR, SENALES_EN_CONTRA } from '../src/chats/analisis-jev.rules.js';
import type { ProductoParaIndexar } from '../src/comercio/catalogo.rules.js';

export type Senal = keyof typeof SENALES_A_FAVOR | keyof typeof SENALES_EN_CONTRA;

// --- Decisiones --------------------------------------------------------------

export const CATEGORIAS = [
  'Mates y bombillas',
  'Termos y botellas',
  'Ropa de abrigo',
  'Calzado',
  'Mochilas y bolsos',
  'Juguetes',
  'Libros',
  'Jardín',
];

/** `espera`: la categoría que tiene que quedar primera. */
export const CASOS_SUGERENCIA: Array<{ mensajes: string[]; espera: string }> = [
  { mensajes: ['Hola, qué tenés?', 'ando con frío y necesito algo para el invierno'], espera: 'Ropa de abrigo' },
  { mensajes: ['buenas', 'mi sobrino cumple 5, qué le puedo regalar?'], espera: 'Juguetes' },
  { mensajes: ['quiero empezar a correr, qué me recomendás?'], espera: 'Calzado' },
  { mensajes: ['che tenes algo p/ q no se me enfríe el agua en el laburo?'], espera: 'Termos y botellas' },
  { mensajes: ['se me rompió la bombilla'], espera: 'Mates y bombillas' },
  { mensajes: ['algo para llevar la notebook a la facu'], espera: 'Mochilas y bolsos' },
  { mensajes: ['me gusta mucho leer novelas policiales'], espera: 'Libros' },
  { mensajes: ['tengo el balcón lleno de plantas y busco algo para cuidarlas'], espera: 'Jardín' },
  { mensajes: ['vi unos buzos', 'no, buzos no, al final busco zapatillas'], espera: 'Calzado' },
  { mensajes: ['Soy Ana, mi mail es ana@example.com', 'busco una campera'], espera: 'Ropa de abrigo' },
];

/** Charlas para la etapa de compra: cliente y negocio, alternados, empieza el cliente. */
export const CASOS_ETAPA: Array<{ charla: string[]; espera: 'eligiendo' | 'lista' }> = [
  { charla: ['hola, tenés termos?', 'Sí, de 1 litro y de medio. ¿Cuál te interesa?', 'cuánto sale el de 1 litro?'], espera: 'eligiendo' },
  { charla: ['quiero el termo negro', 'Dale. ¿Querés agregar algo más?', 'no, eso solo'], espera: 'lista' },
  { charla: ['me llevo el mate de calabaza', 'Buenísimo. ¿Algo más?', 'nada más, pasame el link para pagar'], espera: 'lista' },
  { charla: ['hay zapatillas?', 'Sí, en 38, 39 y 40. ¿Qué talle usás?', 'qué diferencia hay entre los dos modelos?'], espera: 'eligiendo' },
  { charla: ['quiero la campera', 'Dale. ¿Algo más?', 'sí, mostrame también buzos'], espera: 'eligiendo' },
  { charla: ['dos mates', 'Listo, dos mates. ¿Sumamos algo?', 'asi ta bien gracias, como te pago?'], espera: 'lista' },
  { charla: ['el buzo azul M', 'Tengo el azul en M. ¿Te lo preparo?', 'sii preparalo, es lo unico q quiero'], espera: 'lista' },
  { charla: ['me gusta la mochila', 'La tengo en negro y en gris. ¿Cuál preferís?', 'mmm no sé, cuál es más grande?'], espera: 'eligiendo' },
  { charla: ['hola', '¡Hola! ¿En qué te ayudo?', 'aceptan tarjeta? todavía estoy viendo qué comprar'], espera: 'eligiendo' },
  { charla: ['el libro de cocina', 'Dale, queda uno. ¿Algo más?', 'no gracias, cerremos el pedido'], espera: 'lista' },
];

/** Sólo se comprueban las señales claras; las ambiguas no están en ninguna de las dos listas. */
export const CASOS_ANALISIS: Array<{
  charla: string[];
  compra: 'alta' | 'baja' | null;
  sentimiento: 'positivo' | 'negativo' | null;
  estan: Senal[];
  noEstan: Senal[];
}> = [
  {
    charla: ['Quiero el termo negro de 1 litro', 'Dale, está disponible.', 'Genial! Pasame el link de pago, lo necesito para mañana'],
    compra: 'alta',
    sentimiento: 'positivo',
    estan: ['pago', 'eligio', 'urgencia'],
    noEstan: ['caro', 'compara', 'lo_piensa'],
  },
  {
    charla: ['Cuánto sale la campera?', 'Sale $ 90.000.', 'Uh, es carísimo. En otro local la vi más barata. Dejá, no la voy a comprar'],
    compra: 'baja',
    sentimiento: null,
    estan: ['caro', 'compara'],
    noEstan: ['pago', 'entrega', 'urgencia'],
  },
  {
    charla: ['Me gustan las zapatillas', 'Las tengo en todos los talles.', 'Lo hablo con mi pareja y te aviso la semana que viene'],
    compra: null,
    sentimiento: null,
    estan: ['lo_piensa'],
    noEstan: ['caro', 'compara', 'pago', 'urgencia'],
  },
  {
    charla: ['Hacen envíos?', 'Sí, a todo el país.', 'Y cuánto tarda en llegar? También se puede retirar por el local?'],
    compra: null,
    sentimiento: null,
    estan: ['entrega'],
    noEstan: ['caro', 'compara', 'lo_piensa'],
  },
  {
    charla: ['Esa mochila es impermeable?', 'Resiste salpicaduras.', 'No me convence la calidad, se rompen los cierres? No sé si entra mi notebook'],
    compra: null,
    sentimiento: null,
    estan: ['dudas'],
    noEstan: ['pago', 'entrega', 'urgencia'],
  },
  {
    charla: ['Hace tres días que espero que me contesten', 'Perdón por la demora.', 'Un desastre la atención, no compro nunca más acá'],
    compra: 'baja',
    sentimiento: 'negativo',
    estan: [],
    noEstan: ['pago', 'eligio', 'caro', 'compara'],
  },
  {
    charla: ['Hola! Me encantó el mate de calabaza, quiero ese', '¡Qué bueno! Está disponible.', 'Se puede pagar en 3 cuotas? Me lo llevo'],
    compra: 'alta',
    sentimiento: 'positivo',
    estan: ['pago', 'eligio'],
    noEstan: ['caro', 'lo_piensa', 'dudas'],
  },
  {
    charla: ['hola', '¡Hola! ¿En qué te ayudo?', 'nada, estoy mirando nomás'],
    compra: null,
    sentimiento: null,
    estan: [],
    noEstan: ['pago', 'entrega', 'eligio', 'urgencia', 'caro', 'compara', 'dudas'],
  },
];

export const PRODUCTOS_ANUNCIO = [
  'Mate de calabaza forrado en cuero',
  'Termo de acero de 1 litro negro',
  'Zapatillas de running azules',
  'Campera inflable roja',
  'Mochila para notebook gris',
  'Lámpara de escritorio de madera',
];

/** `espera`: el producto del anuncio, o null si no muestra ninguno. */
export const CASOS_ANUNCIO: Array<{ texto: string; imagen: string | null; espera: string | null }> = [
  { texto: 'Llegó el compañero ideal para tus mañanas', imagen: 'Un mate de calabaza con funda de cuero marrón.', espera: PRODUCTOS_ANUNCIO[0] },
  { texto: 'Agua caliente todo el día', imagen: 'Termo negro metálico sobre una mesa.', espera: PRODUCTOS_ANUNCIO[1] },
  { texto: 'Sumá kilómetros', imagen: 'Par de zapatillas deportivas azules.', espera: PRODUCTOS_ANUNCIO[2] },
  { texto: 'Que el frío no te frene', imagen: 'Persona con una campera roja acolchada.', espera: PRODUCTOS_ANUNCIO[3] },
  { texto: 'Tu compu, siempre protegida', imagen: 'Mochila gris con una notebook asomando.', espera: PRODUCTOS_ANUNCIO[4] },
  { texto: 'Feliz día a todas las mamás', imagen: 'Un ramo de flores con un cartel de felicitaciones.', espera: null },
  { texto: 'Este domingo abrimos de 10 a 14 h', imagen: 'La vidriera de un local con un cartel de horarios.', espera: null },
  { texto: 'Nueva bicicleta rodado 29', imagen: 'Una bicicleta de montaña verde.', espera: null },
];

// --- Embeddings --------------------------------------------------------------

type Comercio = {
  productos: ProductoParaIndexar[];
  /** `espera`: códigos válidos para quedar primero. Vacío: el comercio no vende nada parecido. */
  consultas: Array<{ texto: string; espera: string[] }>;
};

const p = (codigo: string, nombre: string, categoria: string, descripcion: string): ProductoParaIndexar => ({
  codigo,
  nombre,
  categoria,
  descripcion,
});

/** Con este comercio se elige la distancia máxima. */
export const COMERCIO_AJUSTE: Comercio = {
  productos: [
    p('ROP1', 'Buzo de algodón', 'Ropa', 'Buzo frisado con capucha, unisex.'),
    p('ROP2', 'Campera inflable', 'Ropa', 'Campera acolchada con capucha desmontable.'),
    p('ROP3', 'Remera básica', 'Ropa', 'Remera de algodón liviano, manga corta.'),
    p('ROP4', 'Short de baño', 'Ropa', 'Secado rápido, con red interior.'),
    p('CAL1', 'Zapatillas running', 'Calzado', 'Suela con amortiguación y capellada respirable.'),
    p('CAL2', 'Ojotas', 'Calzado', 'Goma antideslizante.'),
    p('CAL3', 'Botas de lluvia', 'Calzado', 'Caña alta, de goma.'),
    p('MAT1', 'Mate de calabaza', 'Mates', 'Forrado en cuero, con virola de alpaca.'),
    p('MAT2', 'Bombilla de acero', 'Mates', 'Filtro desmontable.'),
    p('MAT3', 'Termo de acero 1 L', 'Mates', 'Conserva la temperatura por 12 horas.'),
    p('BOL1', 'Mochila urbana', 'Bolsos', 'Con compartimento acolchado de 15 pulgadas.'),
    p('BOL2', 'Riñonera', 'Bolsos', 'Dos bolsillos con cierre y tira regulable.'),
  ],
  consultas: [
    { texto: 'tengo frío', espera: ['ROP1', 'ROP2'] },
    { texto: 'algo para salir a correr', espera: ['CAL1'] },
    { texto: 'quiero ir a la pileta', espera: ['ROP4', 'CAL2'] },
    { texto: 'para que no se me mojen los pies', espera: ['CAL3'] },
    { texto: 'mantener el agua caliente', espera: ['MAT3'] },
    { texto: 'algo para llevar la notebook', espera: ['BOL1'] },
    { texto: 'donde guardar el celu y las llaves cuando salgo', espera: ['BOL2', 'BOL1'] },
    { texto: 'algo fresco para el verano', espera: ['ROP3', 'ROP4', 'CAL2'] },
    { texto: 'para tomar unos amargos', espera: ['MAT1', 'MAT2', 'MAT3'] },
    { texto: 'abrigo para la nieve', espera: ['ROP2'] },
    { texto: '¿tenés pizza?', espera: [] },
    { texto: 'necesito un taladro', espera: [] },
    { texto: 'comida para perros', espera: [] },
    { texto: 'un turno con el dentista', espera: [] },
    { texto: 'cubiertas para el auto', espera: [] },
    { texto: 'un televisor grande', espera: [] },
    { texto: 'pintura para la pared', espera: [] },
    { texto: 'remedio para el dolor de cabeza', espera: [] },
  ],
};

/** Otro rubro, que no se usa para elegir la distancia: dice si ese número sirve fuera del primero. */
export const COMERCIO_CONTROL: Comercio = {
  productos: [
    p('HER1', 'Taladro percutor', 'Herramientas', '750 W, con mandril de 13 mm.'),
    p('HER2', 'Martillo', 'Herramientas', 'Mango de fibra y cabeza de acero.'),
    p('HER3', 'Juego de destornilladores', 'Herramientas', 'Seis piezas, planos y phillips.'),
    p('PIN1', 'Látex interior blanco', 'Pinturería', 'Balde de 20 litros, acabado mate.'),
    p('PIN2', 'Rodillo antigota', 'Pinturería', 'Lana sintética de 22 cm.'),
    p('JAR1', 'Manguera 15 m', 'Jardín', 'Reforzada, con conectores.'),
    p('JAR2', 'Tijera de podar', 'Jardín', 'Hoja de acero y traba de seguridad.'),
    p('JAR3', 'Tierra fértil 20 L', 'Jardín', 'Con compost y perlita.'),
    p('ELE1', 'Lámpara LED', 'Electricidad', 'Luz cálida de 9 W, rosca común.'),
    p('ELE2', 'Alargue de 5 metros', 'Electricidad', 'Tres tomas con protección.'),
    p('PLO1', 'Cinta de teflón', 'Plomería', 'Sellador de roscas para caños.'),
    p('SEG1', 'Candado de bronce', 'Seguridad', '40 mm, incluye tres llaves.'),
  ],
  consultas: [
    { texto: 'necesito hacer agujeros en la pared', espera: ['HER1'] },
    { texto: 'para clavar unos clavos', espera: ['HER2'] },
    { texto: 'quiero cambiar el color del living', espera: ['PIN1', 'PIN2'] },
    { texto: 'algo para regar las plantas', espera: ['JAR1'] },
    { texto: 'cortar las ramas del rosal', espera: ['JAR2'] },
    { texto: 'quiero pasar la planta a una maceta más grande', espera: ['JAR3'] },
    { texto: 'se me quemó el foco', espera: ['ELE1'] },
    { texto: 'el enchufe me queda lejos', espera: ['ELE2'] },
    { texto: 'pierde agua la canilla', espera: ['PLO1'] },
    { texto: 'algo para cerrar bien el portón', espera: ['SEG1'] },
    { texto: 'una campera de abrigo', espera: [] },
    { texto: '¿hacen hamburguesas?', espera: [] },
    { texto: 'un vestido de fiesta', espera: [] },
    { texto: 'perfume para regalar', espera: [] },
    { texto: 'un libro de cuentos', espera: [] },
    { texto: 'zapatillas para correr', espera: [] },
    { texto: 'crema para la cara', espera: [] },
    { texto: 'un pasaje a Bariloche', espera: [] },
  ],
};
