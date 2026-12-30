import { expect, test } from 'claude-code/testing'

const salida = (stdout = '', exitCode = 0) => ({ exitCode, stdout, stderr: '' })
const sha = 'a'.repeat(40), nuevo = 'b'.repeat(40)
const plan = '.planes/plan-a.md'
const cambio = (ruta = plan, estado = 'A', modo = '100644') =>
  ':000000 ' + modo + ' 0000000 abcdef0 ' + estado + '\0' + ruta + '\0'

function preparar(on: any, modelo: string, respuestas: ReturnType<typeof salida>[] = []) {
  on('config.list', () => ({ value: [{ key: 'model', value: modelo }] }))
  on('process.run', () => ({ value: respuestas.shift() ?? salida('', 2) }))
  on('tool.call', () => ({ result: {} }))
}
const bash = (command: string) => ({ tool: 'Bash' as const, command })

test('Opus bloquea escribir fuera de .planes y permite escribir un Markdown validado', async ($, on) => {
  preparar(on, 'claude-opus-5-5', [salida('/x\n'), salida('', 1), salida('/x\n'), salida(plan)])
  expect((await $.tool.call({ tool: 'Write', file_path: '/x/app.js', content: 'a' })).deny).toBeDefined()
  expect((await $.tool.call({ tool: 'Write', file_path: '/x/' + plan, content: 'a' })).deny).toBeUndefined()
})

test('Opus permite git add de un plan validado, no todo el repositorio', async ($, on) => {
  preparar(on, 'opus', [salida(), salida('/x\n'), salida(plan)])
  expect((await $.tool.call(bash('git add .'))).deny).toBeDefined()
  expect((await $.tool.call(bash('git add -- ' + plan))).deny).toBeUndefined()
})

test('Opus permite commit solamente de planes preparados y sin claves', async ($, on) => {
  preparar(on, 'opus', [salida(), salida('trabajo\n'), salida(cambio()), salida('', 1)])
  expect((await $.tool.call(bash('git commit -m plan'))).deny).toBeUndefined()
})

test('Opus bloquea código previamente preparado', async ($, on) => {
  preparar(on, 'opus', [salida(), salida('trabajo\n'), salida(cambio() + cambio('app.js'))])
  expect((await $.tool.call(bash('git commit -m plan'))).deny).toBeDefined()
})

test('Opus bloquea un commit si falla la revisión del índice', async ($, on) => {
  preparar(on, 'opus', [salida(), salida('trabajo\n'), salida('', 2)])
  expect((await $.tool.call(bash('git commit -m plan'))).deny).toBeDefined()
})

test('Opus permite push solo de planes a la rama de trabajo actual', async ($, on) => {
  const remoto = 'ref: refs/heads/main\tHEAD\n' + sha + '\tHEAD\n'
  preparar(on, 'opus', [salida(), salida('trabajo\n'), salida('', 1), salida('origin-url\n'), salida('origin-url\n'),
    salida(remoto), salida(), salida(nuevo + ' ' + sha + '\n'), salida(cambio()), salida('', 1)])
  expect((await $.tool.call(bash('git push -u origin trabajo'))).deny).toBeUndefined()
})

test('Opus bloquea comandos destructivos, encadenados y push peligroso', async ($, on) => {
  preparar(on, 'opus')
  for (const command of ['rm a.js', 'mv a b', 'git reset --hard', 'git clean -fd', 'echo x > app.js',
    'git commit -am x', 'git push', 'git push --force origin trabajo', 'git push origin :trabajo',
    'git push origin trabajo:main', 'git status; rm a.js'])
    expect((await $.tool.call(bash(command))).deny).toBeDefined()
  expect((await $.tool.call(bash('git status --short'))).deny).toBeUndefined()
})

test('Sonnet ejecuta cambios y Haiku queda en modo lectura', async ($, on) => {
  preparar(on, 'sonnet')
  expect((await $.tool.call({ tool: 'Write', file_path: '/x/app.js', content: 'a' })).deny).toBeUndefined()
})

test('Haiku no escribe y deja leer', async ($, on) => {
  preparar(on, 'haiku')
  expect((await $.tool.call({ tool: 'Write', file_path: '/x/' + plan, content: 'a' })).deny).toBeDefined()
  expect((await $.tool.call(bash('pwd'))).deny).toBeUndefined()
})

test('Modelo desconocido: no permite escribir ni ejecutar comandos de cambio', async ($, on) => {
  preparar(on, 'default')
  expect((await $.tool.call({ tool: 'Write', file_path: '/x/' + plan, content: 'a' })).deny).toBeDefined()
  expect((await $.tool.call(bash('git add -- ' + plan))).deny).toBeDefined()
})

const subagentes = (on: any) => on('agent.list', () => ({
  value: [{ id: 'ejecutor', model: 'claude-sonnet-5-6' }, { id: 'planificador', model: 'claude-opus-5-6' }],
}))

test('En Opus, un subagente Sonnet puede editar y ejecutar', async ($, on) => {
  preparar(on, 'opus'); subagentes(on)
  expect((await $.tool.call({ tool: 'Write', file_path: '/x/app.js', content: 'a', agentId: 'ejecutor' })).deny).toBeUndefined()
  expect((await $.tool.call({ ...bash('git commit -am x'), agentId: 'ejecutor' })).deny).toBeUndefined()
})

test('En Opus siguen bloqueados el subagente Opus, el desconocido y la sesión principal', async ($, on) => {
  preparar(on, 'opus'); subagentes(on)
  for (const agentId of ['planificador', 'nadie', undefined]) {
    expect((await $.tool.call({ tool: 'Write', file_path: '/x/app.js', content: 'a', agentId })).deny).toBeDefined()
    expect((await $.tool.call({ ...bash('git commit -am x'), agentId })).deny).toBeDefined()
  }
})
