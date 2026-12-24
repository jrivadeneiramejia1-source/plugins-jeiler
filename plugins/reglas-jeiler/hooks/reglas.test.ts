import { expect, test } from 'claude-code/testing'

const salida = (stdout = '', exitCode = 0) => ({ exitCode, stdout, stderr: '' })
const sha = 'a'.repeat(40)
const cambio = ':000000 100644 0000000 abcdef0 A\0app.js\0'
function preparar(on: any, respuestas: ReturnType<typeof salida>[] = []) {
  on('process.run', () => ({ value: respuestas.shift() ?? salida('', 2) }))
  on('tool.call', () => ({ result: {} }))
}
const bash = (command: string) => ({ tool: 'Bash' as const, command })

test('bloquea main y deja subir la rama de trabajo actual', async ($, on) => {
  const remoto = 'ref: refs/heads/main\tHEAD\n' + sha + '\tHEAD\n'
  preparar(on, [salida(), salida('mi-rama\n'), salida('', 1), salida('origin-url\n'), salida('origin-url\n'), salida(remoto), salida(), salida()])
  expect((await $.tool.call(bash('git push origin main'))).deny).toBeDefined()
  expect((await $.tool.call(bash('git push -u origin mi-rama'))).deny).toBeUndefined()
})

test('bloquea refspecs, borrados remotos, fuerza, opciones y comandos múltiples', async ($, on) => {
  preparar(on)
  for (const command of ['git push', 'git push origin :mi-rama', 'git push origin +mi-rama',
    'git push --force-with-lease origin mi-rama', 'git push --mirror origin', 'git push origin mi-rama:main',
    'git push origin --delete mi-rama', 'git -C /x push origin mi-rama', 'git push origin mi-rama && pwd',
    'git commit -am x', 'git commit --amend'])
    expect((await $.tool.call(bash(command))).deny).toBeDefined()
})

test('bloquea rama principal remota con nombre diferente', async ($, on) => {
  preparar(on, [salida(), salida('principal\n'), salida('', 1), salida('origin-url\n'), salida('origin-url\n'),
    salida('ref: refs/heads/principal\tHEAD\n' + sha + '\tHEAD\n')])
  expect((await $.tool.call(bash('git push origin principal'))).deny).toBeDefined()
})

test('bloquea tocar carpetas indígenas pero deja leerlas', async ($, on) => {
  preparar(on)
  expect((await $.tool.call({ tool: 'Edit', file_path: '/x/consulta-previa/a.md', old_string: 'a', new_string: 'b' })).deny).toBeDefined()
  expect((await $.tool.call(bash('rm /x/indigena/a.md'))).deny).toBeDefined()
  expect((await $.tool.call(bash('mv /x/indigena/a.md /x/revision/a.md'))).deny).toBeDefined()
  expect((await $.tool.call(bash('cat /x/consulta-previa/a.md'))).deny).toBeUndefined()
})

test('bloquea claves en archivos y borrados peligrosos', async ($, on) => {
  preparar(on)
  const falsa = 'ghp_' + 'a'.repeat(30)
  expect((await $.tool.call({ tool: 'Write', file_path: '/x/a.txt', content: falsa })).deny).toBeDefined()
  for (const command of ['rm -rf ~', 'rm app.js', 'git clean -fd', 'git reset --hard'])
    expect((await $.tool.call(bash(command))).deny).toBeDefined()
  expect((await $.tool.call(bash('ls -la'))).deny).toBeUndefined()
})

test('commit limpio pasa, con secreto o fallo del escáner se bloquea', async ($, on) => {
  preparar(on, [
    salida(), salida('trabajo\n'), salida(cambio), salida('/x\n'), salida('', 1),
    salida(), salida('trabajo\n'), salida(cambio), salida('/x\n'), salida('', 0),
    salida(), salida('trabajo\n'), salida(cambio), salida('/x\n'), salida('', 2),
  ])
  expect((await $.tool.call(bash('git commit -m limpio'))).deny).toBeUndefined()
  expect((await $.tool.call(bash('git commit -m secreto'))).deny).toBeDefined()
  expect((await $.tool.call(bash('git commit -m fallo'))).deny).toBeDefined()
})

test('falla revisión del remoto: no se sube', async ($, on) => {
  preparar(on, [salida(), salida('trabajo\n'), salida('', 1), salida('origin-url\n'), salida('origin-url\n'), salida('', 128)])
  expect((await $.tool.call(bash('git push origin trabajo'))).deny).toBeDefined()
})
