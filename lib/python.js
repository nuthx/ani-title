import { spawn } from "node:child_process"
import path from "node:path"

const root = process.cwd()

export function getPythonBin() {
  return process.env.ANITITLE_PYTHON || path.join(root, ".venv/bin/python")
}

export function spawnPython(args) {
  return spawn(getPythonBin(), args, {
    cwd: root,
    env: { ...process.env, PYTHONPATH: path.join(root, "scripts") },
  })
}
