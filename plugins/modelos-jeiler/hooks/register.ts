import type { Register } from 'claude-code'

// Estas funciones se mantienen iguales en ambos plugins: pueden instalarse por separado.
const SECRETO =
  /ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/
const PROTEGIDA = /^(main|master)$/i
const RAMA = /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/
const PLAN = /^\.planes\/[a-zA-Z0-9][a-zA-Z0-9_-]*\.md$/
const ERROR = 'No se pudo completar la revisión de seguridad. Comprueba el estado antes de continuar.'
const MAX_COMMITS = 30

// Solo palabras simples o comillas sin expansión de shell. No se interpreta Bash.
export function palabras(comando: string): string[] | undefined {
  if (typeof comando !== 'string' || /[\r\n\t\x00-\x1f;&|<>$`\\!*?\[\]{}()#~]/.test(comando)) return undefined
  const tokens: string[] = []
  let i = 0
  while (i < comando.length) {
    while (comando[i] === ' ') i++
    if (i === comando.length) break
    const inicio = i
    const comilla = comando[i] === '"' || comando[i] === "'" ? comando[i++] : ''
    if (comilla) {
      const fin = comando.indexOf(comilla, i)
      if (fin < 0) return undefined
      tokens.push(comando.slice(i, fin))
      i = fin + 1
      if (i < comando.length && comando[i] !== ' ') return undefined
    } else {
      while (i < comando.length && comando[i] !== ' ') {
        if (comando[i] === '"' || comando[i] === "'") return undefined
        i++
      }
      tokens.push(comando.slice(inicio, i))
    }
  }
  return tokens.length ? tokens : undefined
}

async function ejecutarGit($: any, args: string[]) {
  const r = await $.process.run(['git', ...args], { timeoutMs: 15000 })
  if (!r || typeof r.exitCode !== 'number' || typeof r.stdout !== 'string' || r.truncated === true || r.stdoutTruncated === true) throw new Error(ERROR)
  return r
}

async function git($: any, args: string[]): Promise<string> {
  const r = await ejecutarGit($, args)
  if (r.exitCode !== 0) throw new Error(ERROR)
  return r.stdout
}

function ramaValida(rama: string): boolean {
  return RAMA.test(rama) && !PROTEGIDA.test(rama) &&
    !rama.includes('..') && !rama.includes('//') && !rama.endsWith('/') &&
    rama.split('/').every(p => p.length > 0 && !p.startsWith('.') && !p.endsWith('.') && !p.endsWith('.lock'))
}

function destinoPush(tokens: string[]): string | undefined {
  const args = tokens.slice(2)
  if (args[0] === '-u' || args[0] === '--set-upstream') args.shift()
  return tokens[0] === 'git' && tokens[1] === 'push' && args.length === 2 &&
    args[0] === 'origin' && ramaValida(args[1]) ? args[1] : undefined
}

function commitSimple(tokens: string[]): boolean {
  return tokens.length === 4 && tokens[0] === 'git' && tokens[1] === 'commit' &&
    (tokens[2] === '-m' || tokens[2] === '--message') && tokens[3].trim().length > 0
}

type Cambio = { modo: string; estado: string; ruta: string }

// Git entrega registros NUL para no confundir espacios, comillas o saltos de línea.
function cambios(raw: string): Cambio[] {
  if (!raw) return []
  const campos = raw.split('\0')
  if (campos.pop() !== '' || campos.length % 2 !== 0) throw new Error(ERROR)
  const resultado: Cambio[] = []
  for (let i = 0; i < campos.length; i += 2) {
    const m = /^:[0-7]{6} ([0-7]{6}) [0-9a-f]+ [0-9a-f]+ ([A-Z])$/.exec(campos[i])
    if (!m || !campos[i + 1]) throw new Error(ERROR)
    resultado.push({ modo: m[1], estado: m[2], ruta: campos[i + 1] })
  }
  return resultado
}

async function staged($: any): Promise<Cambio[]> {
  return cambios(await git($, ['diff', '--cached', '--raw', '--no-renames', '--no-relative', '--ignore-submodules=none', '--no-ext-diff', '-z']))
}

function sonPlanes(lista: Cambio[]): boolean {
  return lista.length > 0 && lista.every(c => PLAN.test(c.ruta) && c.modo === '100644' && /^(A|M)$/.test(c.estado))
}

// git grep -q comprueba el contenido completo sin devolver ni imprimir el secreto.
// Salida 1 = no encontró coincidencia; cualquier otro fallo cierra el paso.
async function sinSecretos($: any, revision: string, rutas?: string[]): Promise<boolean> {
  if (rutas && rutas.length === 0) return true
  const args = ['--literal-pathspecs', 'grep', '-a', '-q', '-E', '-e', SECRETO.source]
  // --cached va antes de -e para que Git no lo interprete como revisión.
  if (revision === '--cached') args.splice(2, 0, '--cached')
  else args.push(revision)
  if (rutas) args.push('--', ...rutas)
  const r = await ejecutarGit($, args)
  if (r.exitCode === 0) return false
  if (r.exitCode === 1) return true
  throw new Error(ERROR)
}

async function revisarCommit($: any, soloPlanes: boolean, proteger?: (lista: Cambio[]) => Promise<boolean>): Promise<string | undefined> {
  if ((await git($, ['rev-parse', '--show-prefix'])).trim()) return 'Ejecuta git commit desde la raíz del repositorio.'
  const rama = (await git($, ['branch', '--show-current'])).trim()
  if (!ramaValida(rama)) return 'Guarda el commit en una rama de trabajo, no en main/master ni en HEAD separado.'
  const lista = await staged($)
  if (!lista.length) return 'No hay archivos preparados para guardar.'
  if (proteger && !(await proteger(lista))) return 'Hay cambios sobre archivos indígenas existentes. No se guardó.'
  if (soloPlanes && !sonPlanes(lista)) return 'En Opus solo se guardan archivos Markdown de .planes/ (sin borrados ni cambios de tipo).'
  if (lista.some(c => !/^(A|M|D|T)$/.test(c.estado))) return 'Hay cambios sin resolver. Revisa los archivos antes de guardar.'
  // Incluye archivos completos preparados, no solo las líneas del diff.
  if (!(await sinSecretos($, '--cached', lista.filter(c => c.estado !== 'D').map(c => c.ruta))))
    return 'Hay una posible clave o token en los archivos preparados. No se guardó.'
  return undefined
}

async function revisarPush($: any, destino: string, soloPlanes: boolean, proteger?: (lista: Cambio[]) => Promise<boolean>): Promise<string | undefined> {
  if ((await git($, ['rev-parse', '--show-prefix'])).trim()) return 'Ejecuta git push desde la raíz del repositorio.'
  const actual = (await git($, ['branch', '--show-current'])).trim()
  if (actual !== destino || !ramaValida(actual)) return 'Solo se puede subir la rama de trabajo actual, de forma explícita.'
  // Configuraciones que pueden cambiar el destino o hacer que un push incluya más referencias.
  const cfg = await ejecutarGit($, ['config', '--get-regexp', '^(remote\\.origin\\.(mirror|push|pushurl)|push\\.(followtags|recursesubmodules)|url\\..*\\.(insteadof|pushinsteadof))$'])
  if (cfg.exitCode !== 1) return 'Hay una configuración de push especial o no se pudo revisar. Pide una revisión manual.'
  const origen = (await git($, ['remote', 'get-url', '--all', 'origin'])).trim()
  const salida = (await git($, ['remote', 'get-url', '--push', '--all', 'origin'])).trim()
  if (!origen || origen !== salida || origen.includes('\n')) return 'No se pudo comprobar un único destino origin.'
  // Consulta el servidor, no confía en referencias locales posiblemente desactualizadas.
  const remoto = await git($, ['ls-remote', '--symref', 'origin', 'HEAD', 'refs/heads/' + destino])
  const lineas = remoto.trim().split('\n')
  const principal = lineas.map(l => /^ref: refs\/heads\/(.+)\tHEAD$/.exec(l)?.[1]).filter(Boolean)
  if (principal.length !== 1 || principal[0] === destino) return 'No se pudo verificar la rama principal remota, o intentas subir a ella.'
  const referencia = (nombre: string) => lineas.filter(l => l.endsWith('\t' + nombre)).map(l => l.split('\t')[0]).filter(s => /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(s))
  const ramaRemota = referencia('refs/heads/' + destino)
  const headRemoto = referencia('HEAD')
  if (ramaRemota.length > 1 || headRemoto.length !== 1) return ERROR
  const base = ramaRemota[0] ?? headRemoto[0]
  // Si la rama es nueva, solo desde una base remota conocida. No se fuerza ni se descarga nada.
  const ancestro = await ejecutarGit($, ['merge-base', '--is-ancestor', base, 'HEAD'])
  if (ancestro.exitCode !== 0) return 'La rama no parte de la referencia remota comprobada. Actualízala con Sonnet, sin forzar.'
  const lista = (await git($, ['rev-list', '--parents', '--max-count=' + (MAX_COMMITS + 1), base + '..HEAD'])).trim()
  const commits = lista ? lista.split('\n').map(l => l.split(' ')) : []
  if (commits.length > MAX_COMMITS) return 'Hay demasiados commits para revisar de forma automática. Revisión manual necesaria.'
  for (const [sha, ...padres] of commits) {
    if (![sha, ...padres].every(s => /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(s))) return ERROR
    if (soloPlanes) {
      if (padres.length !== 1) return 'Opus no sube commits de fusión ni commits raíz.'
      const lista = cambios(await git($, ['diff-tree', '--no-commit-id', '-r', '--raw', '--no-renames', '--no-relative', '--ignore-submodules=none', '-z', sha]))
      if (!sonPlanes(lista)) return 'Opus no sube commits que incluyan cambios fuera de .planes/.'
    }
    if (proteger) {
      // -m compara los commits de fusión con cada padre. Se conservan los registros NUL.
      const lista = cambios(await git($, ['diff-tree', '--root', '-m', '--no-commit-id', '-r', '--raw', '--no-renames', '--no-relative', '--ignore-submodules=none', '-z', sha]))
      if (!(await proteger(lista))) return 'Hay cambios en archivos indígenas existentes en el historial a subir.'
    }
    // Cada commit saliente, incluso si la clave se eliminó en uno posterior.
    if (!(await sinSecretos($, sha))) return 'Hay una posible clave o token en el historial a subir. No se subió.'
  }
  return undefined
}

type Modelo = 'opus' | 'sonnet' | 'haiku' | 'desconocido'
const MENSAJE = 'Opus planea: solo puedes escribir y guardar planes Markdown en .planes/ y subirlos a tu rama. Para ejecutar, cambia a Sonnet con /model.'

function familia(modelo: unknown): Modelo {
  const valor = String(modelo ?? '').toLowerCase()
  const nombres = (['opus', 'sonnet', 'haiku'] as const).filter(m =>
    new RegExp('(^|[-./ :])' + m + '($|[-./ :])').test(valor))
  return nombres.length === 1 ? nombres[0] : 'desconocido'
}

// Un subagente en Sonnet ejecuta aunque la sesión esté en Opus. En los demás casos manda la sesión.
async function modeloActual($: any, agentId?: string): Promise<Modelo> {
  if (agentId) {
    try {
      const agentes = await $.agent.list()
      if (familia(agentes.find((a: { id: string }) => a.id === agentId)?.model) === 'sonnet') return 'sonnet'
    } catch {
      // Sin lista de agentes: manda la sesión, así el bloqueo sigue.
    }
  }
  try {
    const filas = await $.config.list()
    return familia(filas.find((f: { key: string }) => f.key === 'model')?.value)
  } catch {
    return 'desconocido'
  }
}

// Solo se comprueban rutas; no se modifica nada. Se usa el proceso Node del equipo
// para comprobar límites reales, enlaces simbólicos, junctions y enlaces duros.
const COMPROBAR_RUTA = [
  "const fs=require('node:fs'),p=require('node:path');",
  "const [raiz,entrada,existente]=process.argv.slice(1);",
  "const error=()=>{process.exitCode=1};",
  "try{",
  "const root=fs.realpathSync(raiz);",
  "const raw=entrada.replace(/\\\\/g,'/');",
  "if(raw.split('/').includes('..')||raw.includes('\\0'))throw Error();",
  "const target=p.resolve(raw),rel=p.relative(root,target).split(p.sep).join('/');",
  "if(!/^\\.planes\\/[a-zA-Z0-9][a-zA-Z0-9_-]*\\.md$/.test(rel))throw Error();",
  "const dir=p.join(root,'.planes');",
  "for(const [ruta,esDir] of [[dir,true],[target,false]]){",
  "let st;try{st=fs.lstatSync(ruta)}catch(e){if(e.code==='ENOENT'&&existente!=='si')continue;throw e}",
  "if(st.isSymbolicLink()||(esDir?!st.isDirectory():!st.isFile()||st.nlink!==1))throw Error();",
  "if(fs.realpathSync(ruta)!==ruta)throw Error();",
  "}",
  "process.stdout.write(rel);",
  "}catch{error()}"
].join('')

async function rutaPlan($: any, ruta: unknown, existente: boolean): Promise<string | undefined> {
  if (typeof ruta !== 'string' || !ruta || /[\x00-\x1f]/.test(ruta)) return undefined
  const raiz = (await git($, ['rev-parse', '--show-toplevel'])).trim()
  if (!raiz || /[\r\n]/.test(raiz)) return undefined
  const r = await $.process.run(['node', '-e', COMPROBAR_RUTA, raiz, ruta, existente ? 'si' : 'no'], { timeoutMs: 5000 })
  if (r.exitCode !== 0 || typeof r.stdout !== 'string' || !PLAN.test(r.stdout)) return undefined
  return r.stdout
}

// Lectura por Bash limitada a órdenes y opciones concretas. Para el resto: Read/Glob/Grep.
export function lectura(tokens: string[]): boolean {
  const [cmd, sub, ...args] = tokens
  if (cmd === 'pwd') return tokens.length === 1
  if (cmd === 'ls') return tokens.slice(1).every(a => !a.startsWith('-') || /^-[alh1]+$/.test(a))
  if (cmd === 'cat') return tokens.slice(1).every(a => !a.startsWith('-'))
  if (cmd !== 'git') return false
  if (sub === 'status') return args.every(a => ['--short', '-s', '--branch', '-b', '--porcelain'].includes(a))
  if (sub === 'branch') return args.length === 1 && args[0] === '--show-current'
  if (sub === 'rev-parse') return args.length === 1 && ['--show-toplevel', 'HEAD'].includes(args[0])
  // Sin opciones de ejecución, escritura, paginador externo o comparación externa.
  if (sub === 'diff' || sub === 'log' || sub === 'show')
    return args.every(a => ['--stat', '--name-only', '--name-status', '--oneline', '--cached', '--no-ext-diff', '--no-textconv', 'HEAD'].includes(a) || /^-[1-9][0-9]?$/.test(a))
  return false
}

async function bloquearEdicion($: any, e: any, next: any) {
  const modelo = await modeloActual($, e.agentId)
  if (modelo === 'sonnet') return next(e)
  if (modelo !== 'opus') return { deny: modelo === 'haiku' ? 'Haiku solo responde preguntas.' : ERROR }
  // NotebookEdit cambia un cuaderno, no un plan Markdown.
  if (e.tool === 'NotebookEdit' || e.notebook_path) return { deny: MENSAJE }
  if (SECRETO.test(String(e.content ?? e.new_string ?? ''))) return { deny: 'Se detectó una posible clave o token.' }
  try {
    return (await rutaPlan($, e.file_path, false)) ? next(e) : { deny: MENSAJE }
  } catch {
    return { deny: ERROR }
  }
}

export async function revisarBash($: any, comando: string, agentId?: string): Promise<string | undefined> {
  const modelo = await modeloActual($, agentId)
  if (modelo === 'sonnet') return undefined
  const tokens = palabras(comando)
  if (!tokens) return MENSAJE
  if (lectura(tokens)) return undefined
  if (modelo !== 'opus') return modelo === 'haiku' ? 'Haiku solo responde preguntas.' : ERROR
  if (SECRETO.test(comando)) return 'Se detectó una posible clave o token en el comando.'
  const [cmd, sub, ...args] = tokens
  if (cmd !== 'git') return MENSAJE
  try {
    if (sub === 'add') {
      if (args[0] === '--') args.shift()
      if (!args.length || !args.every(a => PLAN.test(a))) return 'Usa git add -- .planes/plan-tema.md con archivos de plan concretos.'
      if ((await git($, ['rev-parse', '--show-prefix'])).trim()) return 'Ejecuta git add desde la raíz del repositorio.'
      for (const a of args) if (!(await rutaPlan($, a, true))) return 'La ruta del plan no es un archivo normal dentro de .planes/.'
      return undefined
    }
    if (sub === 'commit' && commitSimple(tokens)) return await revisarCommit($, true)
    if (sub === 'push') {
      const destino = destinoPush(tokens)
      return destino ? await revisarPush($, destino, true) : 'Usa git push origin nombre-de-tu-rama (sin forzar).'
    }
    return MENSAJE
  } catch {
    return ERROR
  }
}

export const register: Register = on => {
  on('tool.call', { tool: 'Edit' }, bloquearEdicion).catch(($, e, next) => next.called ? next(e) : { deny: ERROR })
  on('tool.call', { tool: 'Write' }, bloquearEdicion).catch(($, e, next) => next.called ? next(e) : { deny: ERROR })
  on('tool.call', { tool: 'NotebookEdit' }, bloquearEdicion).catch(($, e, next) => next.called ? next(e) : { deny: ERROR })
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const motivo = await revisarBash($, e.command, e.agentId)
    return motivo ? { deny: motivo } : next(e)
  }).catch(($, e, next) => next.called ? next(e) : { deny: ERROR })

  on('turn.start', async ($, e, next) => {
    const m = await modeloActual($)
    if (m === 'opus') $.ui.status('Opus: solo planes')
    else if (m === 'sonnet') $.ui.status('Sonnet: ejecutar')
    else if (m === 'haiku') $.ui.status('Haiku: preguntas rápidas')
    else $.ui.status('Modelo desconocido: solo lectura')
    return next(e)
  }).catch(($, e, next) => next(e))
}
