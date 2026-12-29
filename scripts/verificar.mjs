#!/usr/bin/env node
// Verificación local: lo que antes corría en GitHub Actions en cada PR, ahora
// antes de subir el código (los minutos de Actions de un repo privado se pagan).
//
//   node scripts/verificar.mjs rapido      lint de los paquetes tocados (hook pre-commit)
//   node scripts/verificar.mjs completo    todo lo de abajo (hook pre-push)
//
// Opciones: --todo (como si hubieran cambiado todos los paquetes),
// --sin-e2e (saltea Playwright y ZAP, que son lo más lento).
//
// `completo` corre, según qué cambió respecto de lo que ya está en GitHub:
//   - TruffleHog sobre los commits que se suben (siempre).
//   - actionlint, si cambiaron los workflows.
//   - Por paquete: lint, tipos, tests (la API, con un Postgres+pgvector
//     descartable para los *.db.spec.ts) y build.
//   - npm audit con las excepciones de .github/npm-audit-excepciones.json y
//     licencias GPL/AGPL (siempre: aparecen CVEs sin cambiar nada).
//   - Semgrep con las mismas reglas que el CI.
//   - Imágenes de producción: build de la etapa prod, que no corran como root
//     y Grype (sólo lo que tiene arreglo, desde high).
//   - E2E de Playwright y OWASP ZAP baseline contra el stack de docker compose.
//
// En `completo` los pasos van en cuatro carriles en paralelo (ver
// verificacionCompleta): cada carril corta en su primera falla, los otros
// siguen, y al final se listan todas las fallas. La salida de cada paso se
// muestra entera cuando termina, para que no se mezcle con la de los otros.
//
// Las herramientas corren en contenedores con versión fija: no hay que
// instalar nada más que Node y Docker. Se salta todo con `git push --no-verify`.
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';

const RAIZ = resolve(import.meta.dirname, '..');
const SALIDA = join(RAIZ, '.verificar');
const ES_WINDOWS = process.platform === 'win32';
const ES_LINUX = process.platform === 'linux';

// Mismas versiones que los workflows; subirlas a mano junto con ellos.
const IMAGENES = {
  trufflehog: 'trufflesecurity/trufflehog:3.100.1',
  actionlint: 'rhysd/actionlint:1.7.12',
  semgrep: 'semgrep/semgrep:1.188.0@sha256:6b9720fe4840fd9469f9189ce61a8cfa5ff6200c786e7ef5a822c3ec58f880c8',
  grype: 'anchore/grype:v0.124.0',
  zap: 'ghcr.io/zaproxy/zaproxy:stable',
  postgres: 'pgvector/pgvector:pg16',
};

const COMPOSE_E2E = ['compose', '-p', 'trato-e2e', '-f', 'docker-compose.yml', '-f', 'docker-compose.e2e.yml', '-f', 'docker-compose.e2e-puertos.yml'];
const PUERTO_DB = '5439';
const CONTENEDOR_DB = 'trato-verificar-db';
const CERO = /^0+$/;

class FallaDeVerificacion extends Error {}

/** Si la ruta se puede resolver de verdad (existsSync da true en casos en que Node después falla). */
function resuelve(ruta) {
  try {
    realpathSync(ruta);
    return true;
  } catch {
    return false;
  }
}

// Una entrada del PATH sin unidad (`\Users\…\nvm\nodejs`, como deja a veces nvm
// en Windows) se resuelve contra la unidad actual: desde un repo en D: Git Bash
// la pasa como D:\Users\…, que no existe, y npm no arranca. Se corrige con la
// unidad del usuario cuando ahí sí existe.
if (ES_WINDOWS) {
  const clave = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  const unidad = process.env.HOMEDRIVE ?? 'C:';
  process.env[clave] = (process.env[clave] ?? '')
    .split(';')
    .map((entrada) => {
      const sinUnidad = entrada.replace(/^[A-Za-z]:(?=\\)/, '');
      if (!sinUnidad.startsWith('\\') || sinUnidad.startsWith('\\\\') || resuelve(entrada)) return entrada;
      const corregida = `${unidad}${sinUnidad}`;
      return resuelve(corregida) ? corregida : entrada;
    })
    .join(';');
}

// ---------------------------------------------------------------- utilidades

const RUTAS = new Map();

/**
 * Ruta absoluta de un ejecutable, buscada sólo en las entradas absolutas del
 * PATH (nunca en el directorio actual ni en rutas relativas), para no correr
 * un `git` o `docker` plantado en el repo.
 */
function ejecutable(nombre) {
  if (RUTAS.has(nombre)) return RUTAS.get(nombre);
  const clave = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  const extensiones = ES_WINDOWS ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean) : [''];
  for (const carpeta of (process.env[clave] ?? '').split(delimiter)) {
    if (!isAbsolute(carpeta)) continue;
    for (const extension of extensiones) {
      const ruta = join(carpeta, `${nombre}${extension.toLowerCase()}`);
      if (resuelve(ruta)) {
        RUTAS.set(nombre, ruta);
        return ruta;
      }
    }
  }
  throw new FallaDeVerificacion(`No encontré ${nombre} en el PATH.`);
}

/**
 * npm y npx son .cmd en Windows y sólo arrancan por la shell: van como una
 * línea (los argumentos son fijos de este script, sin datos de afuera). El
 * resto corre directo, sin shell.
 */
function comoSeLanza(comando, args) {
  const ruta = ejecutable(comando);
  if (/\.(cmd|bat)$/i.test(ruta)) return { archivo: [`"${ruta}"`, ...args].join(' '), argumentos: [], shell: true };
  return { archivo: ruta, argumentos: args, shell: false };
}

/** Sincrónico, para git antes de arrancar los carriles. Devuelve stdout. */
function leerSync(comando, args, { permitirFalla = false } = {}) {
  const { archivo, argumentos, shell } = comoSeLanza(comando, args);
  const r = spawnSync(archivo, argumentos, { cwd: RAIZ, shell, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new FallaDeVerificacion(`No se pudo correr ${comando}: ${r.error.message}`);
  if (r.status !== 0 && !permitirFalla) throw new FallaDeVerificacion(`Falló: ${comando} ${args.join(' ')}\n${r.stderr}`);
  return { status: r.status, stdout: r.stdout ?? '' };
}

function git(...args) {
  return leerSync('git', args).stdout.trim();
}

function refExiste(ref) {
  return leerSync('git', ['rev-parse', '--verify', '--quiet', ref], { permitirFalla: true }).status === 0;
}

/**
 * Salida del paso que está corriendo: un buffer que se muestra entero cuando
 * el paso termina, o null para escribir en vivo (cuando hay un solo carril).
 */
const salidaDelPaso = new AsyncLocalStorage();
let enVivo = true;
const resumen = [];

function escribir(texto) {
  const buffer = salidaDelPaso.getStore();
  if (buffer) buffer.push(texto);
  else process.stdout.write(texto);
}

function log(texto) {
  escribir(`${texto}\n`);
}

const minutos = (ms) => `${(ms / 60000).toFixed(1)} min`;

/**
 * Un paso con nombre: mide cuánto tarda y, si corre en paralelo con otros,
 * junta su salida y la muestra en un bloque al terminar.
 */
async function paso(nombre, accion) {
  const inicio = Date.now();
  const buffer = enVivo ? null : [];
  if (enVivo) console.log(`\n\x1b[1;36m▶ ${nombre}\x1b[0m`);
  else console.log(`\x1b[2m… ${nombre}\x1b[0m`);
  let error = null;
  try {
    return await salidaDelPaso.run(buffer, accion);
  } catch (e) {
    error = e;
    throw e;
  } finally {
    const ms = Date.now() - inicio;
    resumen.push({ nombre, ms, ok: !error });
    if (buffer) {
      process.stdout.write(`\n\x1b[1;36m▶ ${nombre}\x1b[0m\n${buffer.join('')}`);
      if (error) process.stdout.write(`\x1b[31m${error.message}\x1b[0m\n`);
    }
    console.log(error ? `\x1b[1;31m✖ ${nombre} (${minutos(ms)})\x1b[0m` : `\x1b[32m✔ ${nombre} (${minutos(ms)})\x1b[0m`);
  }
}

/**
 * Corre un comando sin bloquear. salida: 'mostrar' (al paso), 'capturar'
 * (devuelve stdout) o 'ignorar'.
 */
function lanzar(comando, args, { cwd = RAIZ, env, input, salida = 'mostrar' } = {}) {
  const { archivo, argumentos, shell } = comoSeLanza(comando, args);
  return new Promise((listo) => {
    const hijo = spawn(archivo, argumentos, { cwd, env: { ...process.env, ...env }, shell, windowsHide: true });
    let stdout = '';
    let stderr = '';
    hijo.stdout.on('data', (d) => {
      if (salida === 'mostrar') escribir(d.toString());
      else if (salida === 'capturar') stdout += d.toString();
    });
    hijo.stderr.on('data', (d) => {
      if (salida === 'mostrar') escribir(d.toString());
      else if (salida === 'capturar') stderr += d.toString();
    });
    hijo.stdin.on('error', () => {}); // un proceso que no lee stdin lo cierra antes
    hijo.stdin.end(input);
    hijo.on('error', (error) => listo({ status: 1, stdout, stderr, error }));
    hijo.on('close', (status) => listo({ status: status ?? 1, stdout, stderr }));
  });
}

/** Corre un comando mostrando su salida; si falla, corta el carril. */
async function correr(comando, args, { cwd, env, input, permitirFalla = false } = {}) {
  const r = await lanzar(comando, args, { cwd, env, input });
  if (r.error) throw new FallaDeVerificacion(`No se pudo correr ${comando}: ${r.error.message}`);
  if (r.status !== 0 && !permitirFalla) throw new FallaDeVerificacion(`Falló: ${comando} ${args.join(' ')}`);
  return r.status;
}

/** Corre un comando y devuelve su stdout (sin mostrarlo). */
async function leer(comando, args, { cwd, permitirFalla = false } = {}) {
  const r = await lanzar(comando, args, { cwd, salida: 'capturar' });
  if (r.error) throw new FallaDeVerificacion(`No se pudo correr ${comando}: ${r.error.message}`);
  if (r.status !== 0 && !permitirFalla) throw new FallaDeVerificacion(`Falló: ${comando} ${args.join(' ')}\n${r.stderr}`);
  return r.stdout;
}

/** Corre un comando sin mostrar nada y devuelve si terminó bien. */
async function anda(comando, args, opciones = {}) {
  return (await lanzar(comando, args, { ...opciones, salida: 'ignorar' })).status === 0;
}

/** La base contra la que se compara una rama nueva: develop de GitHub, o main si no está. */
function baseDeRama(sha) {
  for (const ref of ['origin/develop', 'origin/main']) {
    if (refExiste(ref)) return git('merge-base', sha, ref);
  }
  throw new FallaDeVerificacion('No encuentro origin/develop ni origin/main: corré git fetch.');
}

// ------------------------------------------------------- qué hay que revisar

/**
 * Los rangos de commits que se suben. En el hook pre-push git los pasa por
 * stdin (`<ref local> <sha local> <ref remota> <sha remoto>`); a mano, la rama
 * actual contra develop.
 */
function rangosASubir(esHook) {
  if (!esHook) {
    const cabeza = git('rev-parse', 'HEAD');
    return [{ desde: baseDeRama(cabeza), hasta: cabeza, rama: git('rev-parse', '--abbrev-ref', 'HEAD') }];
  }
  const entrada = readFileSync(0, 'utf8').trim();
  if (!entrada) return [];
  return entrada
    .split('\n')
    .map((linea) => linea.trim().split(/\s+/))
    .filter(([, shaLocal]) => shaLocal && !CERO.test(shaLocal)) // borrar una rama remota no sube código
    .map(([refLocal, shaLocal, , shaRemoto]) => ({
      desde: shaRemoto && !CERO.test(shaRemoto) && refExiste(shaRemoto) ? shaRemoto : baseDeRama(shaLocal),
      hasta: shaLocal,
      rama: refLocal.replace(/^refs\/heads\//, ''),
    }));
}

function archivosCambiados(modo, rangos, todo) {
  if (todo) return null;
  if (modo === 'rapido') return git('diff', '--cached', '--name-only').split('\n').filter(Boolean);
  const archivos = new Set();
  for (const { desde, hasta } of rangos) {
    for (const a of git('diff', '--name-only', desde, hasta).split('\n')) if (a) archivos.add(a);
  }
  return [...archivos];
}

/** Qué partes tocan los archivos cambiados (null = todo). */
function areas(archivos) {
  const toca = (patron) => archivos === null || archivos.some((a) => patron.test(a));
  const api = toca(/^api\//);
  const web = toca(/^web\//);
  const e2e = toca(/^e2e\//);
  const workflows = toca(/^\.github\//);
  const stack = toca(/^(docker-compose[^/]*\.yml|\.zap\/)/);
  return { api, web, e2e, workflows, codigo: api || web || e2e || workflows, stack: api || web || e2e || stack };
}

// ----------------------------------------------------------------- los pasos

async function lintRapido(a) {
  if (a.api) await paso('API: lint (oxlint)', () => correr('npm', ['run', 'lint'], { cwd: join(RAIZ, 'api') }));
  if (a.web) await paso('Web: lint (eslint)', () => correr('npm', ['run', 'lint'], { cwd: join(RAIZ, 'web') }));
  if (a.e2e) await tiposE2e();
  if (a.workflows) await actionlint();
}

function actionlint() {
  return paso('Workflows: actionlint', () =>
    correr('docker', ['run', '--rm', '-v', `${RAIZ}:/repo`, '-w', '/repo', IMAGENES.actionlint, '-color']),
  );
}

async function secretos(rangos) {
  for (const { desde, hasta, rama } of rangos) {
    await paso(`Secretos: TruffleHog sobre ${rama} (${desde.slice(0, 7)}..${hasta.slice(0, 7)})`, async () => {
      if (desde === hasta) {
        log('Sin commits nuevos.');
        return;
      }
      await correr('docker', [
        'run', '--rm',
        '-v', `${RAIZ}:/repo:ro`,
        // El repo es de otro usuario que el del contenedor: git lo rechaza sin esto.
        '-e', 'GIT_CONFIG_COUNT=1', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', 'GIT_CONFIG_VALUE_0=*',
        IMAGENES.trufflehog,
        'git', 'file:///repo', `--since-commit=${desde}`, `--branch=${hasta}`,
        '--results=verified,unknown', '--exclude-paths=/repo/.trufflehog-ignore', '--fail', '--no-update',
      ]);
    });
  }
}

async function conPostgres(accion) {
  await anda('docker', ['rm', '-f', CONTENEDOR_DB]);
  await correr('docker', [
    'run', '-d', '--rm', '--name', CONTENEDOR_DB, '-p', `127.0.0.1:${PUERTO_DB}:5432`,
    // Base descartable, sólo en 127.0.0.1: sin contraseña, como en el CI.
    '-e', 'POSTGRES_USER=postgres', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'POSTGRES_DB=trato_test',
    IMAGENES.postgres,
  ]);
  try {
    let lista = false;
    for (let i = 0; i < 60 && !lista; i++) {
      // Por TCP: el servidor temporal con el que la imagen se inicializa sólo escucha en el
      // socket, y sin -h se lo toma por listo justo antes de que se reinicie.
      lista = await anda('docker', ['exec', CONTENEDOR_DB, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'trato_test']);
      if (!lista) await esperar(1000);
    }
    if (!lista) throw new FallaDeVerificacion('El Postgres de prueba no arrancó.');
    await accion(`postgresql://postgres@127.0.0.1:${PUERTO_DB}/trato_test`);
  } finally {
    await anda('docker', ['rm', '-f', CONTENEDOR_DB]);
  }
}

/**
 * La API en el host. Escribe api/src/generated y api/dist, que el stack de E2E
 * monta y reescribe (prisma generate y nest start --watch con deleteOutDir):
 * por eso el stack arranca recién cuando esto termina.
 */
async function pasosDeApi() {
  const cwd = join(RAIZ, 'api');
  await paso('API: Prisma (generate y validate)', async () => {
    await correr('npx', ['prisma', 'generate'], { cwd });
    await correr('npx', ['prisma', 'validate'], { cwd });
  });
  await paso('API: lint (oxlint)', () => correr('npm', ['run', 'lint'], { cwd }));
  // tsconfig.build.json: el código que va a producción; los specs los chequea vitest.
  await paso('API: tipos', () => correr('npx', ['tsc', '--noEmit', '-p', 'tsconfig.build.json'], { cwd }));
  await paso('API: tests (con Postgres descartable)', () =>
    conPostgres(async (url) => {
      await correr('npx', ['prisma', 'migrate', 'deploy'], { cwd, env: { DATABASE_URL: url } });
      await correr('npm', ['test'], { cwd, env: { TEST_DATABASE_URL: url } });
    }),
  );
  await paso('API: build', () => correr('npm', ['run', 'build'], { cwd, env: { NODE_OPTIONS: '--max-old-space-size=4096' } }));
}

async function pasosDeWeb() {
  // El `next build` corre en el build de la imagen de producción (más abajo):
  // acá no, para no pisar el .next del servidor de desarrollo.
  const cwd = join(RAIZ, 'web');
  await paso('Web: lint', () => correr('npm', ['run', 'lint'], { cwd }));
  await paso('Web: tipos', async () => {
    // Los tipos de rutas de .next/types pueden ser de otra rama (los dejó next dev):
    // se regeneran antes, como en un checkout limpio del CI.
    await correr('npx', ['next', 'typegen'], { cwd });
    await correr('npx', ['tsc', '--noEmit'], { cwd });
  });
}

function tiposE2e() {
  return paso('E2E: tipos', () => correr('npm', ['run', 'typecheck'], { cwd: join(RAIZ, 'e2e') }));
}

async function auditoria() {
  for (const paquete of ['api', 'web', 'e2e']) {
    const cwd = join(RAIZ, paquete);
    await paso(`npm audit y licencias (${paquete})`, async () => {
      // Lo que viaja en la imagen: falla desde moderate.
      await correr('npm', ['audit', '--package-lock-only', '--omit=dev', '--audit-level=moderate'], { cwd });
      // Todo, desde high, con las excepciones vigentes (npm audit sale con error si encuentra algo: decide el script).
      const reporte = await leer('npm', ['audit', '--package-lock-only', '--json'], { cwd, permitirFalla: true });
      await correr('node', [join(RAIZ, '.github/scripts/npm-audit-con-excepciones.mjs'), 'high'], { cwd, input: reporte });
      await correr('node', [join(RAIZ, '.github/scripts/licencias-prohibidas.mjs')], { cwd });
    });
  }
}

/**
 * Archivos para Semgrep: en el pre-push sólo el código que cambió (escanear el
 * repo entero montado desde Windows tarda más de 10 minutos). null = todo el
 * repo: con --todo, o si son tantos que no entran en la línea de comandos.
 */
function objetivosDeSemgrep(archivos) {
  if (archivos === null) return null;
  const objetivos = archivos.filter(
    (a) => /\.(c|m)?[jt]sx?$|\.ya?ml$/.test(a) && !a.startsWith('api/src/generated/') && existsSync(join(RAIZ, a)),
  );
  return objetivos.length > 200 ? null : objetivos;
}

async function semgrep(archivos) {
  const objetivos = objetivosDeSemgrep(archivos);
  if (objetivos?.length === 0) return;
  await paso(`Análisis estático: Semgrep (${objetivos ? `${objetivos.length} archivo(s) cambiados` : 'todo el repo'})`, async () => {
    const salida = join(SALIDA, 'semgrep');
    mkdirSync(salida, { recursive: true });
    await correr('docker', [
      // safe.directory: el repo montado es de otro usuario y, sin git, Semgrep no
      // lee el .gitignore y termina escaneando node_modules y .next.
      'run', '--rm', '-v', `${RAIZ}:/src`, '-w', '/src',
      '-e', 'GIT_CONFIG_COUNT=1', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', 'GIT_CONFIG_VALUE_0=*',
      IMAGENES.semgrep, 'semgrep', 'scan',
      '--config', 'p/javascript', '--config', 'p/typescript', '--config', 'p/nodejs',
      '--config', 'p/react', '--config', 'p/github-actions',
      '--exclude', 'api/src/generated', '--exclude', 'docs/agentes-whatsapp.html', '--exclude', '.verificar',
      '--exclude', 'node_modules', '--exclude', '.next', '--exclude', 'dist', '--exclude', 'output',
      '--metrics=off', '--disable-version-check', '--quiet',
      '--json-output=.verificar/semgrep/semgrep.json',
      ...(objetivos ?? []),
    ]);
    const { results = [] } = JSON.parse(readFileSync(join(salida, 'semgrep.json'), 'utf8'));
    for (const r of results) log(`  ${r.extra.severity.padEnd(7)} ${r.path}:${r.start.line}  ${r.check_id}`);
    // Igual que en el CI: WARNING/INFO quedan en el reporte; sólo ERROR frena.
    const errores = results.filter((r) => r.extra.severity === 'ERROR').length;
    if (errores > 0) throw new FallaDeVerificacion(`Semgrep: ${errores} hallazgo(s) ERROR (reporte en .verificar/semgrep/).`);
    log('Semgrep sin hallazgos bloqueantes.');
  });
}

/** De a uno: los Grype comparten el volumen de su base de datos y la actualizan al arrancar. */
let filaDeGrype = Promise.resolve();
function enFilaDeGrype(accion) {
  const turno = filaDeGrype.then(accion);
  filaDeGrype = turno.catch(() => {});
  return turno;
}

/** Las dos imágenes se construyen a la vez; cada una corta sólo su propio paso. */
async function imagenes(a) {
  const servicios = ['api', 'web'].filter((servicio) => a[servicio]);
  const resultados = await Promise.allSettled(
    servicios.map((servicio) => {
      const imagen = `trato-${servicio}:verificar`;
      return paso(`Imagen de producción (${servicio}): build, usuario y Grype`, async () => {
        // --no-cache-filter sistema: `apk upgrade` corre siempre (ver docs/seguridad.md, hallazgo 16).
        await correr('docker', ['build', '--target', 'prod', '--no-cache-filter', 'sistema', '-t', imagen, servicio]);
        const usuario = (await leer('docker', ['run', '--rm', '--entrypoint', 'id', imagen, '-un'])).trim();
        log(`Usuario de la imagen: ${usuario}`);
        if (usuario === 'root') throw new FallaDeVerificacion(`La imagen de ${servicio} corre como root.`);
        await enFilaDeGrype(() =>
          correr('docker', [
            'run', '--rm', '-v', '/var/run/docker.sock:/var/run/docker.sock',
            '-v', 'trato-verificar-grype:/root/.cache/grype',
            IMAGENES.grype, `docker:${imagen}`, '--only-fixed', '--fail-on', 'high',
          ]),
        );
      });
    }),
  );
  const fallas = resultados.filter((r) => r.status === 'rejected').map((r) => r.reason);
  if (fallas.length > 0) throw new FallaDeVerificacion(fallas.map((f) => f.message).join('\n'));
}

/** api/.env es obligatorio para el compose; si no está, uno de mentira como el del CI. */
function asegurarEnvDeApi() {
  const ruta = join(RAIZ, 'api', '.env');
  if (existsSync(ruta)) return () => {};
  const clave = () => randomBytes(32).toString('hex');
  writeFileSync(
    ruta,
    [
      'GOOGLE_CLIENT_ID=ci-no-usa-google',
      'GOOGLE_CLIENT_SECRET=ci-no-usa-google',
      'GOOGLE_CALLBACK_URL=http://localhost:4000/auth/google/callback',
      `JWT_SECRET=${clave()}`,
      `TOKEN_ENCRYPTION_KEY=${clave()}`,
      'FRONTEND_URL=http://localhost:3000',
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
  return () => rmSync(ruta, { force: true });
}

/** Devuelve si ZAP no encontró alertas nuevas. */
function zap(destino, nombre) {
  return paso(`OWASP ZAP baseline: ${nombre}`, async () => {
    const salida = join(SALIDA, 'zap');
    mkdirSync(salida, { recursive: true });
    // En Linux ZAP (uid 1000) tiene que poder escribir la carpeta montada.
    if (ES_LINUX) chmodSync(salida, 0o777);
    // En Linux el contenedor ve los puertos del host con --network host; en
    // Docker Desktop (Windows/Mac) se llega por host.docker.internal.
    const red = ES_LINUX ? ['--network', 'host'] : ['--add-host', 'host.docker.internal:host-gateway'];
    const host = ES_LINUX ? 'localhost' : 'host.docker.internal';
    // Escaneo pasivo: araña y mira respuestas, no ataca. Sin -I, un WARN o FAIL que no esté en rules.tsv falla.
    const estado = await correr(
      'docker',
      [
        'run', '--rm', ...red,
        '-v', `${join(RAIZ, '.zap')}:/zap/wrk/.zap:ro`,
        '-v', `${salida}:/zap/wrk/out:rw`,
        IMAGENES.zap, 'zap-baseline.py',
        '-t', `http://${host}:${destino}`,
        '-c', '.zap/rules.tsv', '-a', '-m', '3',
        '-r', `out/${nombre}.html`, '-J', `out/${nombre}.json`,
      ],
      { permitirFalla: true },
    );
    if (estado !== 0) throw new FallaDeVerificacion(`ZAP (${nombre}) encontró alertas nuevas (reportes en .verificar/zap/).`);
  });
}

const ESPERA_STACK_MS = 10 * 60 * 1000;

async function esperarUrl(url, que) {
  const inicio = Date.now();
  while (Date.now() - inicio < ESPERA_STACK_MS) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(10_000) })).ok) {
        log(`Responde ${que} (${minutos(Date.now() - inicio)}).`);
        return;
      }
    } catch {
      // Todavía levantando.
    }
    await esperar(2000);
  }
  throw new FallaDeVerificacion(`No responde ${que} en ${url} después de ${minutos(ESPERA_STACK_MS)}.`);
}

/**
 * El stack de compose, los E2E y ZAP. Sus imágenes se construyen
 * apenas arranca la verificación; el stack se levanta cuando `puedeArrancar` se
 * cumple (la API del host ya terminó de escribir src/generated y dist), y los
 * E2E esperan a `sinCargaPesada` (las imágenes de producción terminadas).
 */
async function e2eYZap(puedeArrancar, sinCargaPesada) {
  const e2e = join(RAIZ, 'e2e');
  const limpiarEnv = asegurarEnvDeApi();
  try {
    await paso('Stack de E2E: build de imágenes', async () => {
      await correr('docker', [...COMPOSE_E2E, 'build']);
      await correr('npx', ['playwright', 'install', 'chromium'], { cwd: e2e });
    });
    await puedeArrancar;
    // Sin --wait: la API de este stack corre en modo dev (generate + migrate +
    // start:dev) y su healthcheck la da por caída antes de que termine de
    // arrancar. global-setup.ts de los E2E espera a la API, el front y los stubs.
    await paso('Stack de E2E: up', () => correr('docker', [...COMPOSE_E2E, 'up', '-d']));
    // Con los otros carriles usando CPU, la API en modo dev tarda más en
    // arrancar que los 90 s de global-setup.ts: E2E y ZAP salen cuando responde.
    await paso('Stack de E2E: esperando que responda', async () => {
      await esperarUrl('http://localhost:4100/health', 'la API');
      await esperarUrl('http://localhost:3100/entrar', 'el front');
    });
    // ZAP primero, los dos a la vez: es pasivo, así que la CPU ocupada sólo lo
    // hace más lento, y su araña deja compiladas las rutas del front en modo dev.
    const resultados = await Promise.allSettled([zap('3100', 'front'), zap('4100', 'api')]);
    // Los E2E solos: con las imágenes de producción construyéndose al lado, el
    // front en modo dev no llega a renderizar y fallan `toBeVisible` por timeout.
    await sinCargaPesada;
    // Con CI=true y sin --workers, Playwright usa la mitad de los núcleos: en una
    // máquina de 16 son 8 workers contra un front en modo dev, que compila cada
    // ruta la primera vez y deja páginas en "Cargando…" hasta el timeout.
    const [e2eResultado] = await Promise.allSettled([
      paso('E2E: Playwright', async () => {
        const estado = await correr('npm', ['run', 'e2e', '--', '--workers=4'], { cwd: e2e, env: { CI: 'true' }, permitirFalla: true });
        if (estado === 0) return;
        log((await leer('docker', [...COMPOSE_E2E, 'logs', '--no-color', '--tail=100', 'api'], { permitirFalla: true })).trimEnd());
        throw new FallaDeVerificacion('Fallaron los E2E (reporte: cd e2e && npm run e2e:reporte).');
      }),
    ]);
    const fallas = [e2eResultado, ...resultados].filter((r) => r.status === 'rejected').map((r) => r.reason);
    if (fallas.length > 0) throw new FallaDeVerificacion(fallas.map((f) => f.message).join('\n'));
  } finally {
    await paso('Stack de E2E: down', () => correr('docker', [...COMPOSE_E2E, 'down', '-v'], { permitirFalla: true }));
    limpiarEnv();
  }
}

function dockerDisponible() {
  if (leerSync('docker', ['info'], { permitirFalla: true }).status !== 0) {
    throw new FallaDeVerificacion('Docker no responde: abrí Docker Desktop (o salteá con git push --no-verify).');
  }
}

// ---------------------------------------------------------------- principal

/**
 * Cuatro carriles en paralelo; dentro de cada uno, en orden:
 *   API:      Prisma → lint → tipos → tests → build   (después arranca el stack)
 *   Stack:    build de imágenes → (espera a la API) → up → ZAP front ‖ ZAP api
 *             → (espera a que terminen resto e imágenes) → E2E → down
 *   Resto:    secretos → actionlint → web → tipos de e2e → audit → Semgrep
 *   Imágenes: (espera a la API) → prod de api ‖ prod de web, con Grype de a uno
 * Si falla la API, el stack no se levanta: los E2E correrían contra otro código.
 * Los E2E van solos al final porque con CPU ocupada fallan por timeout.
 */
async function verificacionCompleta({ a, rangos, archivos, sinE2e }) {
  dockerDisponible();
  // Antes de arrancar: el carril de tipos de e2e y Playwright usan el mismo node_modules.
  if ((a.e2e || a.stack) && !existsSync(join(RAIZ, 'e2e', 'node_modules'))) {
    await paso('E2E: dependencias', () => correr('npm', ['ci'], { cwd: join(RAIZ, 'e2e') }));
  }
  enVivo = false;

  const carrilApi = a.api ? pasosDeApi() : Promise.resolve();
  // El stack sólo espera a la API; su falla ya se cuenta en el carril de la API.
  const apiLista = carrilApi.then(
    () => {},
    () => {
      throw new FallaDeVerificacion('Stack de E2E no levantado: falló la verificación de la API.');
    },
  );
  apiLista.catch(() => {});

  const carrilResto = (async () => {
    await secretos(rangos);
    if (a.workflows) await actionlint();
    if (a.web) await pasosDeWeb();
    if (a.e2e) await tiposE2e();
    await auditoria();
    if (a.codigo) await semgrep(archivos);
  })();
  // Después de la API, haya pasado o no: los *.db.spec.ts usan un Postgres en la misma VM de
  // Docker, y con dos builds al lado fallan por timeout.
  const carrilImagenes = Promise.allSettled([carrilApi]).then(() => imagenes(a));
  // Termine bien o mal, cuando estos carriles terminan ya no cargan la CPU.
  const sinCargaPesada = Promise.allSettled([carrilResto, carrilImagenes]);

  let carrilStack = Promise.resolve();
  if (a.stack && !sinE2e) carrilStack = e2eYZap(apiLista, sinCargaPesada);
  else if (a.stack) console.log('\nE2E y ZAP salteados (--sin-e2e).');

  const resultados = await Promise.allSettled([carrilApi, carrilStack, carrilResto, carrilImagenes]);
  const fallas = resultados.filter((r) => r.status === 'rejected').map((r) => r.reason);
  for (const falla of fallas) if (!(falla instanceof FallaDeVerificacion)) throw falla;
  if (fallas.length > 0) throw new FallaDeVerificacion(fallas.map((f) => f.message).join('\n'));
}

function imprimirResumen(inicio) {
  if (resumen.length < 2) return;
  const total = Date.now() - inicio;
  const enCola = resumen.reduce((suma, p) => suma + p.ms, 0);
  console.log('\nTiempos por paso:');
  for (const { nombre, ms, ok } of [...resumen].sort((x, y) => y.ms - x.ms)) {
    console.log(`  ${ok ? '✔' : '✖'} ${minutos(ms).padStart(8)}  ${nombre}`);
  }
  // Los pasos E2E y ZAP se solapan entre sí, así que la suma es una cota de lo que tardaría en cola.
  console.log(`  Suma de los pasos: ${minutos(enCola)} · tiempo real: ${minutos(total)}`);
}

async function main() {
  const args = process.argv.slice(2);
  const modo = args[0] === 'rapido' ? 'rapido' : 'completo';
  const esHook = args.includes('--hook');
  const todo = args.includes('--todo');
  const sinE2e = args.includes('--sin-e2e') || process.env.VERIFICAR_SIN_E2E === '1';
  const inicio = Date.now();

  const rangos = modo === 'completo' ? rangosASubir(esHook) : [];
  if (modo === 'completo' && esHook && rangos.length === 0) return;
  const archivos = archivosCambiados(modo, rangos, todo);
  const a = areas(archivos);
  if (archivos !== null && archivos.length === 0) {
    console.log('Nada que verificar.');
    return;
  }

  try {
    if (modo === 'rapido') {
      if (a.workflows) dockerDisponible();
      await lintRapido(a);
    } else {
      await verificacionCompleta({ a, rangos, archivos, sinE2e });
    }
  } finally {
    if (modo === 'completo') imprimirResumen(inicio);
  }
  console.log(`\n\x1b[1;32m✔ Verificación ${modo} OK (${minutos(Date.now() - inicio)})\x1b[0m`);
}

try {
  await main();
} catch (e) {
  if (!(e instanceof FallaDeVerificacion)) throw e;
  console.error(`\n\x1b[1;31m✖ ${e.message}\x1b[0m`);
  console.error('Arreglalo y volvé a intentar. Para saltear en una emergencia: --no-verify.');
  process.exit(1);
}
