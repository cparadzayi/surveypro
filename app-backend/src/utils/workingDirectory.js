import os from 'os'
import path from 'path'

/** A project's saved working directory as an absolute path: relative ones are under the user's home folder. */
export function resolveWorkingDirectory(workingDirectory) {
  if (path.isAbsolute(workingDirectory)) return workingDirectory
  return path.join(process.env.USERPROFILE || process.env.HOME || os.homedir(), workingDirectory)
}
