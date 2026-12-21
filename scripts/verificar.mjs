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
// Las herramientas corren en contenedores con versión fija: no hay que
// instalar nada más que Node y Docker. Se salta todo con `git push --no-verify`.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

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

function titulo(texto) {
  console.log(`\n\x1b[1;36m▶ ${texto}\x1b[0m`);
}

/**
 * Lanza un comando por su ruta absoluta. npm y npx son .cmd en Windows y sólo
 * arrancan por la shell: van como una línea (los argumentos son fijos de este
 * script, sin datos de afuera). El resto corre directo, sin shell.
 */
function lanzar(comando, args, opciones) {
  const ruta = ejecutable(comando);
  if (/\.(cmd|bat)$/i.test(ruta)) {
    return spawnSync([`"${ruta}"`, ...args].join(' '), { ...opciones, shell: true });
  }
  return spawnSync(ruta, args, opciones);
}

/** Corre un comando sin mostrar nada y devuelve si terminó bien. */
function anda(comando, args, opciones = {}) {
  return lanzar(comando, args, { stdio: 'ignore', ...opciones }).status === 0;
}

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

/** Corre un comando mostrando su salida; si falla, corta la verificación. */
function correr(comando, args, { cwd = RAIZ, env, input, permitirFalla = false } = {}) {
  const r = lanzar(comando, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'],
    input,
  });
  if (r.error) throw new FallaDeVerificacion(`No se pudo correr ${comando}: ${r.error.message}`);
  if (r.status !== 0 && !permitirFalla) throw new FallaDeVerificacion(`Falló: ${comando} ${args.join(' ')}`);
  return r.status;
}

/** Corre un comando y devuelve su stdout (sin mostrarlo). */
function leer(comando, args, { cwd = RAIZ, permitirFalla = false } = {}) {
  const r = lanzar(comando, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new FallaDeVerificacion(`No se pudo correr ${comando}: ${r.error.message}`);
  if (r.status !== 0 && !permitirFalla) throw new FallaDeVerificacion(`Falló: ${comando} ${args.join(' ')}\n${r.stderr}`);
  return r.stdout ?? '';
}

function git(...args) {
  return leer('git', args).trim();
}

function refExiste(ref) {
  return anda('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: RAIZ });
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

function lintRapido(a) {
  if (a.api) {
    titulo('API: lint (oxlint)');
    correr('npm', ['run', 'lint'], { cwd: join(RAIZ, 'api') });
  }
  if (a.web) {
    titulo('Web: lint (eslint)');
    correr('npm', ['run', 'lint'], { cwd: join(RAIZ, 'web') });
  }
  if (a.e2e) {
    titulo('E2E: tipos');
    correr('npm', ['run', 'typecheck'], { cwd: join(RAIZ, 'e2e') });
  }
  if (a.workflows) actionlint();
}

function actionlint() {
  titulo('Workflows: actionlint');
  correr('docker', ['run', '--rm', '-v', `${RAIZ}:/repo`, '-w', '/repo', IMAGENES.actionlint, '-color']);
}

function secretos(rangos) {
  for (const { desde, hasta, rama } of rangos) {
    titulo(`Secretos: TruffleHog sobre ${rama} (${desde.slice(0, 7)}..${hasta.slice(0, 7)})`);
    if (desde === hasta) {
      console.log('Sin commits nuevos.');
      continue;
    }
    correr('docker', [
      'run', '--rm',
      '-v', `${RAIZ}:/repo:ro`,
      // El repo es de otro usuario que el del contenedor: git lo rechaza sin esto.
      '-e', 'GIT_CONFIG_COUNT=1', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', 'GIT_CONFIG_VALUE_0=*',
      IMAGENES.trufflehog,
      'git', 'file:///repo', `--since-commit=${desde}`, `--branch=${hasta}`,
      '--results=verified,unknown', '--exclude-paths=/repo/.trufflehog-ignore', '--fail', '--no-update',
    ]);
  }
}

function conPostgres(accion) {
  anda('docker', ['rm', '-f', CONTENEDOR_DB]);
  correr('docker', [
    'run', '-d', '--rm', '--name', CONTENEDOR_DB, '-p', `127.0.0.1:${PUERTO_DB}:5432`,
    // Base descartable, sólo en 127.0.0.1: sin contraseña, como en el CI.
    '-e', 'POSTGRES_USER=postgres', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'POSTGRES_DB=trato_test',
    IMAGENES.postgres,
  ]);
  try {
    let lista = false;
    for (let i = 0; i < 60 && !lista; i++) {
      lista = anda('docker', ['exec', CONTENEDOR_DB, 'pg_isready', '-U', 'postgres', '-d', 'trato_test']);
      if (!lista) spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},1000)']);
    }
    if (!lista) throw new FallaDeVerificacion('El Postgres de prueba no arrancó.');
    accion(`postgresql://postgres@127.0.0.1:${PUERTO_DB}/trato_test`);
  } finally {
    anda('docker', ['rm', '-f', CONTENEDOR_DB]);
  }
}

function paquetes(a) {
  if (a.api) {
    const cwd = join(RAIZ, 'api');
    titulo('API: Prisma, lint, tipos, tests y build');
    correr('npx', ['prisma', 'generate'], { cwd });
    correr('npx', ['prisma', 'validate'], { cwd });
    correr('npm', ['run', 'lint'], { cwd });
    // tsconfig.build.json: el código que va a producción; los specs los chequea vitest.
    correr('npx', ['tsc', '--noEmit', '-p', 'tsconfig.build.json'], { cwd });
    conPostgres((url) => {
      correr('npx', ['prisma', 'migrate', 'deploy'], { cwd, env: { DATABASE_URL: url } });
      correr('npm', ['test'], { cwd, env: { TEST_DATABASE_URL: url } });
    });
    correr('npm', ['run', 'build'], { cwd, env: { NODE_OPTIONS: '--max-old-space-size=4096' } });
  }
  if (a.web) {
    // El `next build` corre en el build de la imagen de producción (más abajo):
    // acá no, para no pisar el .next del servidor de desarrollo.
    const cwd = join(RAIZ, 'web');
    titulo('Web: lint y tipos');
    correr('npm', ['run', 'lint'], { cwd });
    // Los tipos de rutas de .next/types pueden ser de otra rama (los dejó next dev):
    // se regeneran antes, como en un checkout limpio del CI.
    correr('npx', ['next', 'typegen'], { cwd });
    correr('npx', ['tsc', '--noEmit'], { cwd });
  }
  if (a.e2e) {
    titulo('E2E: tipos');
    correr('npm', ['run', 'typecheck'], { cwd: join(RAIZ, 'e2e') });
  }
}

function auditoria() {
  for (const paquete of ['api', 'web', 'e2e']) {
    const cwd = join(RAIZ, paquete);
    titulo(`npm audit y licencias (${paquete})`);
    // Lo que viaja en la imagen: falla desde moderate.
    correr('npm', ['audit', '--package-lock-only', '--omit=dev', '--audit-level=moderate'], { cwd });
    // Todo, desde high, con las excepciones vigentes (npm audit sale con error si encuentra algo: decide el script).
    const reporte = leer('npm', ['audit', '--package-lock-only', '--json'], { cwd, permitirFalla: true });
    correr('node', [join(RAIZ, '.github/scripts/npm-audit-con-excepciones.mjs'), 'high'], { cwd, input: reporte });
    correr('node', [join(RAIZ, '.github/scripts/licencias-prohibidas.mjs')], { cwd });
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

function semgrep(archivos) {
  const objetivos = objetivosDeSemgrep(archivos);
  if (objetivos?.length === 0) return;
  titulo(`Análisis estático: Semgrep (${objetivos ? `${objetivos.length} archivo(s) cambiados` : 'todo el repo'})`);
  const salida = join(SALIDA, 'semgrep');
  mkdirSync(salida, { recursive: true });
  correr('docker', [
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
  for (const r of results) console.log(`  ${r.extra.severity.padEnd(7)} ${r.path}:${r.start.line}  ${r.check_id}`);
  // Igual que en el CI: WARNING/INFO quedan en el reporte; sólo ERROR frena.
  const errores = results.filter((r) => r.extra.severity === 'ERROR').length;
  if (errores > 0) throw new FallaDeVerificacion(`Semgrep: ${errores} hallazgo(s) ERROR (reporte en .verificar/semgrep/).`);
  console.log('Semgrep sin hallazgos bloqueantes.');
}

function imagenes(a) {
  for (const servicio of ['api', 'web']) {
    if (!a[servicio]) continue;
    const imagen = `trato-${servicio}:verificar`;
    titulo(`Imagen de producción (${servicio}): build, usuario y Grype`);
    // --no-cache-filter prod: `apk upgrade` corre siempre (ver docs/seguridad.md, hallazgo 16).
    correr('docker', ['build', '--target', 'prod', '--no-cache-filter', 'prod', '-t', imagen, servicio]);
    const usuario = leer('docker', ['run', '--rm', '--entrypoint', 'id', imagen, '-un']).trim();
    console.log(`Usuario de la imagen: ${usuario}`);
    if (usuario === 'root') throw new FallaDeVerificacion(`La imagen de ${servicio} corre como root.`);
    correr('docker', [
      'run', '--rm', '-v', '/var/run/docker.sock:/var/run/docker.sock',
      '-v', 'trato-verificar-grype:/root/.cache/grype',
      IMAGENES.grype, `docker:${imagen}`, '--only-fixed', '--fail-on', 'high',
    ]);
  }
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

function zap(destino, nombre) {
  const salida = join(SALIDA, 'zap');
  mkdirSync(salida, { recursive: true });
  // En Linux ZAP (uid 1000) tiene que poder escribir la carpeta montada.
  if (ES_LINUX) chmodSync(salida, 0o777);
  // En Linux el contenedor ve los puertos del host con --network host; en
  // Docker Desktop (Windows/Mac) se llega por host.docker.internal.
  const red = ES_LINUX ? ['--network', 'host'] : ['--add-host', 'host.docker.internal:host-gateway'];
  const host = ES_LINUX ? 'localhost' : 'host.docker.internal';
  titulo(`OWASP ZAP baseline: ${nombre}`);
  // Escaneo pasivo: araña y mira respuestas, no ataca. Sin -I, un WARN o FAIL que no esté en rules.tsv falla.
  return correr(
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
}

function e2eYZap({ sinE2e }) {
  if (sinE2e) {
    console.log('\nE2E y ZAP salteados (--sin-e2e).');
    return;
  }
  const limpiarEnv = asegurarEnvDeApi();
  try {
    titulo('Stack de E2E (docker compose)');
    // Sin --wait: la API de este stack corre en modo dev (generate + migrate +
    // start:dev) y su healthcheck la da por caída antes de que termine de
    // arrancar. global-setup.ts de los E2E espera a la API, el front y los stubs.
    correr('docker', [...COMPOSE_E2E, 'up', '--build', '-d']);
    titulo('E2E: Playwright');
    const e2e = join(RAIZ, 'e2e');
    if (!existsSync(join(e2e, 'node_modules'))) correr('npm', ['ci'], { cwd: e2e });
    correr('npx', ['playwright', 'install', 'chromium'], { cwd: e2e });
    // Con CI=true y sin --workers, Playwright usa la mitad de los núcleos: en una
    // máquina de 16 son 8 workers contra un front en modo dev, que compila cada
    // ruta la primera vez y deja páginas en "Cargando…" hasta el timeout.
    const estadoE2e = correr('npm', ['run', 'e2e', '--', '--workers=4'], { cwd: e2e, env: { CI: 'true' }, permitirFalla: true });
    // ZAP corre igual aunque falle algún E2E, para tener los dos resultados de una vez.
    const estadoFront = zap('3100', 'front');
    const estadoApi = zap('4100', 'api');
    if (estadoE2e !== 0) {
      lanzar('docker', [...COMPOSE_E2E, 'logs', '--no-color', '--tail=100', 'api'], { cwd: RAIZ, stdio: 'inherit' });
      throw new FallaDeVerificacion('Fallaron los E2E (reporte: cd e2e && npm run e2e:reporte).');
    }
    if (estadoFront !== 0 || estadoApi !== 0) throw new FallaDeVerificacion('ZAP encontró alertas nuevas (reportes en .verificar/zap/).');
  } finally {
    titulo('Bajando el stack de E2E');
    lanzar('docker', [...COMPOSE_E2E, 'down', '-v'], { cwd: RAIZ, stdio: 'inherit' });
    limpiarEnv();
  }
}

function dockerDisponible() {
  if (!anda('docker', ['info'])) {
    throw new FallaDeVerificacion('Docker no responde: abrí Docker Desktop (o salteá con git push --no-verify).');
  }
}

// ---------------------------------------------------------------- principal

function verificacionCompleta({ a, rangos, archivos, sinE2e }) {
  dockerDisponible();
  secretos(rangos);
  if (a.workflows) actionlint();
  paquetes(a);
  auditoria();
  if (a.codigo) semgrep(archivos);
  imagenes(a);
  if (a.stack) e2eYZap({ sinE2e });
}

function main() {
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

  if (modo === 'rapido') {
    if (a.workflows) dockerDisponible();
    lintRapido(a);
  } else {
    verificacionCompleta({ a, rangos, archivos, sinE2e });
  }
  const minutos = ((Date.now() - inicio) / 60000).toFixed(1);
  console.log(`\n\x1b[1;32m✔ Verificación ${modo} OK (${minutos} min)\x1b[0m`);
}

try {
  main();
} catch (e) {
  if (!(e instanceof FallaDeVerificacion)) throw e;
  console.error(`\n\x1b[1;31m✖ ${e.message}\x1b[0m`);
  console.error('Arreglalo y volvé a intentar. Para saltear en una emergencia: --no-verify.');
  process.exit(1);
}
