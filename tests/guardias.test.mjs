import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, linkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as modelos from '../plugins/modelos-jeiler/hooks/register.ts'
import * as reglas from '../plugins/reglas-jeiler/hooks/register.ts'

const carpeta = mkdtempSync(join(tmpdir(), 'jeiler-guardias-'))
after(() => rmSync(carpeta, { recursive: true, force: true })) // Solo el directorio temporal de esta prueba.
let secuencia = 0
const claveFalsa = 'ghp_' + 'a'.repeat(30)
const plan = '.planes/plan-a.md'

function run(cwd, argv) {
  const r = spawnSync(argv[0], argv.slice(1), { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 15000,
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' } })
  if (r.error) throw r.error
  return { exitCode: r.status, stdout: r.stdout, stderr: r.stderr }
}
function git(cwd, ...args) {
  const r = run(cwd, ['git', ...args])
  assert.equal(r.exitCode, 0, r.stderr)
  return r.stdout.trim()
}
function repo({ principal = 'main', subir = false } = {}) {
  const root = join(carpeta, String(++secuencia)), local = join(root, 'local'), remote = join(root, 'remote.git')
  mkdirSync(local, { recursive: true })
  mkdirSync(remote)
  git(remote, 'init', '--bare', '-b', principal)
  git(local, 'init', '-b', principal)
  git(local, 'config', 'user.name', 'Pruebas')
  git(local, 'config', 'user.email', 'pruebas@example.invalid')
  git(local, 'remote', 'add', 'origin', remote)
  writeFileSync(join(local, 'app.js'), 'const app = 1\n')
  git(local, 'add', 'app.js')
  git(local, 'commit', '-m', 'base')
  git(local, 'push', '-u', 'origin', principal)
  git(local, 'switch', '-c', 'trabajo')
  if (subir) git(local, 'push', '-u', 'origin', 'trabajo')
  mkdirSync(join(local, '.planes'))
  writeFileSync(join(local, plan), '# Plan\n')
  return { local, remote }
}
function contexto(local, model = 'claude-opus-5-5', falla) {
  return {
    config: { list: async () => { if (model === null) throw Error('fallo config'); return [{ key: 'model', value: model }] } },
    process: { run: async argv => falla?.(argv) ?? run(local, argv) },
    fs: { exists: async path => { try { readFileSync(path); return true } catch { return false } } },
    ui: { status() {} },
  }
}
function registrar(plugin) {
  const handlers = new Map()
  plugin.register((evento, filtro, fn) => {
    if (evento === 'tool.call') handlers.set(filtro.tool, fn)
    return { catch(handler) { if (evento === 'tool.call') handlers.set(filtro.tool + ':catch', handler) } }
  })
  return handlers
}
const hm = registrar(modelos), hr = registrar(reglas)
async function llamada(handlers, $, input, final = async () => ({ result: {} })) {
  const fn = handlers.get(input.tool)
  assert.ok(fn, input.tool)
  try { return await fn($, input, final) } catch (e) { return handlers.get(input.tool + ':catch')($, input, final) }
}
async function ambos($, input) {
  return llamada(hm, $, input, () => llamada(hr, $, input))
}
const pasa = result => assert.equal(result.deny, undefined, JSON.stringify(result))
const bloquea = result => assert.equal(typeof result.deny, 'string', JSON.stringify(result))
const bash = command => ({ tool: 'Bash', command })
const write = file_path => ({ tool: 'Write', file_path, content: '# Plan' })

test('lexer: comillas, espacios y comandos individuales', () => {
  assert.deepEqual(modelos.palabras('git  commit -m "plan de trabajo"'), ['git', 'commit', '-m', 'plan de trabajo'])
  assert.deepEqual(modelos.palabras("git push origin 'trabajo'"), ['git', 'push', 'origin', 'trabajo'])
  for (const cmd of ['git push origin trabajo; pwd', 'git push origin trabajo && pwd', 'git push origin $(pwd)', 'git push origin tra"bajo"', 'git push origin "trabajo', 'git push origin trabajo\nls', 'git push > a', 'git add .planes/*', 'git push origin tra\\bajo']) assert.equal(modelos.palabras(cmd), undefined, cmd)
})

test('flujo completo: Write, add, commit y push real con los dos plugins', async () => {
  const { local, remote } = repo(), $ = contexto(local)
  pasa(await ambos($, write(join(local, plan))))
  pasa(await ambos($, bash('git add -- ' + plan)))
  git(local, 'add', '--', plan)
  pasa(await ambos($, bash('git commit -m "Plan de trabajo"')))
  git(local, 'commit', '-m', 'Plan de trabajo')
  pasa(await ambos($, bash('git push -u origin trabajo')))
  git(local, 'push', '-u', 'origin', 'trabajo')
  assert.equal(git(remote, 'rev-parse', 'refs/heads/trabajo'), git(local, 'rev-parse', 'HEAD'))
  pasa(await ambos($, bash('git push origin trabajo')))
})

test('Opus: solo Markdown en .planes; rechazo de pasos peligrosos', async () => {
  const { local } = repo(), $ = contexto(local)
  for (const p of ['app.js','plan-a.md','.planes/app.js','.planes/../app.js','.planes/sub/plan-a.md','../.planes/plan-a.md',join(carpeta, 'fuera', plan)])
    bloquea(await ambos($, write(p)))
  pasa(await ambos($, write('.planes/otro-plan.md')))
  bloquea(await ambos($, { tool:'Edit', file_path:'app.js', old_string:'a', new_string:'b' }))
  bloquea(await ambos($, { tool:'NotebookEdit', notebook_path:'.planes/plan-a.md' }))
  bloquea(await ambos($, { ...write(plan), content:claveFalsa }))
  for (const c of ['rm app.js','mv app.js otro.js','cp app.js otro.js','git clean -fd','git reset --hard','git checkout -- app.js','git restore app.js','git merge trabajo','git rebase main','git rm app.js','echo x > app.js','sed -i x app.js','tee app.js','npm install','node -e "x"','git add .','git add -A','git add -- .planes','git add -- .planes/../app.js','git commit -am x','git commit --amend','git commit -m x app.js','git -C . add .','git add -- .planes/ausente.md'])
    bloquea(await ambos($, bash(c)))
  for (const c of ['pwd','ls -la','cat app.js','git status --short','git branch --show-current','git diff --stat','git log --oneline -5'])
    pasa(await ambos($, bash(c)))
})

test('Opus: enlaces simbólicos, enlaces duros y directorio enlazado', async () => {
  const { local } = repo(), $ = contexto(local)
  symlinkSync(join(local, 'app.js'), join(local, '.planes/link.md'))
  linkSync(join(local, 'app.js'), join(local, '.planes/duro.md'))
  for (const p of ['.planes/link.md','.planes/duro.md']) {
    bloquea(await ambos($, write(p)))
    bloquea(await ambos($, bash('git add -- ' + p)))
  }
  const otro = repo().local
  rmSync(join(otro, '.planes'), { recursive: true }) // Solo directorio del repositorio de prueba.
  symlinkSync(join(local, '.planes'), join(otro, '.planes'), 'dir')
  bloquea(await ambos(contexto(otro), write(plan)))
})

test('Opus: ruta relativa desde subcarpeta no autoriza escribir fuera del plan raíz', async () => {
  const { local } = repo()
  const sub = join(local, 'sub')
  mkdirSync(join(sub, '.planes'), { recursive: true })
  writeFileSync(join(sub, plan), 'plan fuera de la raíz')
  bloquea(await ambos(contexto(sub), write(plan)))
  bloquea(await ambos(contexto(sub), bash('git add -- ' + plan)))
  pasa(await ambos(contexto(sub), write(join(local, plan))))
})

test('Opus: commit rechaza índice vacío, código preparado, borrados y archivos especiales', async () => {
  const { local } = repo(), $ = contexto(local)
  bloquea(await ambos($, bash('git commit -m plan')))
  git(local, 'add', plan)
  writeFileSync(join(local, 'app.js'), 'const app = 2\n')
  git(local, 'add', 'app.js')
  bloquea(await ambos($, bash('git commit -m plan')))
  git(local, 'restore', '--staged', 'app.js') // Solo fixture.
  pasa(await ambos($, bash('git commit -m plan')))
  git(local, 'commit', '-m', 'plan')
  git(local, 'rm', plan) // Solo fixture.
  bloquea(await ambos($, bash('git commit -m plan')))
  git(local, 'restore', '--staged', '--worktree', plan)
  symlinkSync(join(local, 'app.js'), join(local, '.planes/link.md'))
  git(local, 'add', '.planes/link.md')
  bloquea(await ambos($, bash('git commit -m plan')))
})

test('Sonnet ejecuta; Haiku y modelo desconocido no cambian archivos', async () => {
  const { local } = repo()
  pasa(await ambos(contexto(local, 'claude-sonnet-5-5'), write('app.js')))
  pasa(await ambos(contexto(local, 'sonnet'), bash('npm test')))
  for (const m of ['claude-haiku-5-5','default','',null,'sonnet-opus']) {
    const $ = contexto(local,m)
    bloquea(await ambos($, write(plan)))
    bloquea(await ambos($, bash('git add -- ' + plan)))
    bloquea(await ambos($, bash('npm install')))
    pasa(await ambos($, bash('git status')))
  }
})

test('Reglas: sin push implícito, forzado, borrado, tags, refspecs ni rama ajena', async () => {
  const { local } = repo(), $ = contexto(local, 'sonnet')
  for (const c of ['git push','git push origin main','git push origin master','git push origin otra','git push origin :trabajo','git push origin +trabajo','git push origin trabajo:main','git push --force origin trabajo','git push --force-with-lease origin trabajo','git push origin --delete trabajo','git push --mirror origin','git push --all origin','git push origin --tags','git push upstream trabajo','git -C . push origin trabajo','git push origin trabajo && echo ok','git commit -am x','git commit --amend','git commit -m x app.js','gh pr merge 6','rm app.js','git clean -fd','git reset --hard','git restore app.js'])
    bloquea(await ambos($, bash(c)))
  pasa(await ambos($, bash('git push origin trabajo')))
})

test('Reglas: protege rama principal remota aunque no sea main/master', async () => {
  const { local } = repo({ principal:'principal' })
  git(local, 'switch', 'principal')
  for (const model of ['opus','sonnet']) bloquea(await ambos(contexto(local,model), bash('git push origin principal')))
})

test('Reglas: configuración de push especial se bloquea y no publica', async () => {
  const { local } = repo(), $ = contexto(local,'sonnet')
  git(local, 'config', 'push.followTags', 'true')
  bloquea(await ambos($, bash('git push origin trabajo')))
  git(local, 'config', '--unset', 'push.followTags')
  git(local, 'config', 'remote.origin.pushurl', '/tmp/no-es-origin')
  bloquea(await ambos($, bash('git push origin trabajo')))
})

test('Opus: rechaza historial saliente con código, aunque el diff final solo tenga plan', async () => {
  const { local } = repo({ subir:true }), $ = contexto(local)
  writeFileSync(join(local,'app.js'),'cambio\n')
  git(local,'add','app.js'); git(local,'commit','-m','codigo')
  writeFileSync(join(local,'app.js'),'const app = 1\n')
  git(local,'add','app.js'); git(local,'commit','-m','revertir codigo')
  git(local,'add',plan); git(local,'commit','-m','plan')
  bloquea(await ambos($, bash('git push origin trabajo')))
  pasa(await ambos(contexto(local,'sonnet'), bash('git push origin trabajo')))
})

test('Reglas: revisa el contenido completo preparado y cada commit saliente', async () => {
  const { local } = repo({ subir:true })
  const $ = contexto(local,'sonnet')
  writeFileSync(join(local,'app.js'),claveFalsa)
  git(local,'add','app.js')
  bloquea(await ambos($, bash('git commit -m prueba')))
  git(local,'commit','-m','fixture secreto ficticio')
  writeFileSync(join(local,'app.js'),'const app = 1\n')
  git(local,'add','app.js'); git(local,'commit','-m','retirar fixture')
  bloquea(await ambos($, bash('git push origin trabajo')))
})

test('Reglas: archivos de comunidades, lecturas y cambios preparados', async () => {
  const { local } = repo(), $ = contexto(local,'sonnet')
  const path = join(local, 'consulta-previa', 'acta.md')
  mkdirSync(join(local,'consulta-previa'))
  pasa(await ambos($, write(path)))
  writeFileSync(path,'acta')
  bloquea(await ambos($, write(path)))
  bloquea(await ambos($, {tool:'Edit',file_path:path,new_string:'cambio'}))
  bloquea(await ambos($, bash('mv consulta-previa/acta.md revision/acta.md')))
  pasa(await ambos($, bash('cat consulta-previa/acta.md')))
  git(local,'add','consulta-previa/acta.md'); pasa(await ambos($,bash('git commit -m acta')))
  git(local,'commit','-m','acta'); git(local,'push','-u','origin','trabajo')
  writeFileSync(path,'acta modificada')
  git(local,'add','consulta-previa/acta.md')
  bloquea(await ambos($,bash('git commit -m acta')))
  git(local,'commit','-m','fixture cambio')
  bloquea(await ambos($,bash('git push origin trabajo')))
})

test('Fallo de Git, escáner, lectura de modelo o salida truncada: bloqueo seguro', async () => {
  const { local } = repo()
  git(local,'add',plan)
  for (const selector of [a=>a[1]==='branch',a=>a[1]==='diff',a=>a.includes('grep')]) {
    for (const model of ['opus','sonnet']) {
      const $ = contexto(local,model,a=>selector(a)?{exitCode:2,stdout:'',stderr:'fallo'}:undefined)
      bloquea(await ambos($,bash('git commit -m plan')))
    }
  }
  bloquea(await ambos(contexto(local,'opus',a=>a[1]==='diff'?{exitCode:0,stdout:'',truncated:true}:undefined),bash('git commit -m plan')))
  bloquea(await ambos(contexto(local,'sonnet',a=>a[1]==='ls-remote'?{exitCode:128,stdout:'',stderr:'sin red'}:undefined),bash('git push origin trabajo')))
  bloquea(await ambos(contexto(local,'opus',a=>a[0]==='node'?{exitCode:127,stdout:''}:undefined),write(plan)))
})

test('Los dos plugins mantienen la misma política Git independiente', () => {
  const extraer = path => readFileSync(new URL(path,import.meta.url),'utf8').split('// Estas funciones')[1].split(/\n(type Modelo|\/\/ Guardián general)/)[0]
  assert.equal(extraer('../plugins/modelos-jeiler/hooks/register.ts'),extraer('../plugins/reglas-jeiler/hooks/register.ts'))
})

test('Commit y push desde subcarpeta no omiten archivos del índice', async () => {
  const { local } = repo()
  const sub = join(local, 'sub')
  mkdirSync(sub)
  git(local,'config','diff.relative','true')
  writeFileSync(join(local,'app.js'),'cambio\n')
  git(local,'add','app.js',plan)
  bloquea(await ambos(contexto(local,'opus'),bash('git commit -m plan')))
  for (const modelo of ['sonnet','opus']) {
    bloquea(await ambos(contexto(sub,modelo),bash('git commit -m plan')))
    bloquea(await ambos(contexto(sub,modelo),bash('git push origin trabajo')))
  }
})

test('Los guardianes también actúan cuando se instalan individualmente', async () => {
  const { local } = repo()
  const opus = contexto(local,'opus'), sonnet = contexto(local,'sonnet')
  bloquea(await llamada(hm,opus,bash('git push origin main')))
  bloquea(await llamada(hm,opus,bash('git push origin :trabajo')))
  bloquea(await llamada(hr,sonnet,bash('git push origin +trabajo')))
  git(local,'add',plan)
  pasa(await llamada(hm,opus,bash('git commit -m plan')))
  pasa(await llamada(hr,sonnet,bash('git commit -m plan')))
  git(local,'commit','-m','plan')
  pasa(await llamada(hm,opus,bash('git push origin trabajo')))
  pasa(await llamada(hr,sonnet,bash('git push origin trabajo')))
})

test('Una rama remota divergente se rechaza sin intentar forzar', async () => {
  const { local, remote } = repo({ subir:true })
  const copia = join(carpeta,'otro-' + ++secuencia)
  git(carpeta,'clone','-b','trabajo',remote,copia)
  git(copia,'config','user.name','Pruebas')
  git(copia,'config','user.email','pruebas@example.invalid')
  writeFileSync(join(copia,'app.js'),'cambio remoto\n')
  git(copia,'add','app.js'); git(copia,'commit','-m','remoto'); git(copia,'push','origin','trabajo')
  git(local,'add',plan); git(local,'commit','-m','plan')
  for (const modelo of ['sonnet','opus']) bloquea(await ambos(contexto(local,modelo),bash('git push origin trabajo')))
})
