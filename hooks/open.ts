import type { EngineInterface } from 'claude-code'

// What Windows, or a program commonly installed on it, runs or installs when opened, macros
// included. A reply can name any file, so one click on its name must never run it.
const RUNS = new Set((
  'exe com scr pif cpl msc msi msp mst msix msixbundle appx appxbundle appinstaller application appref-ms gadget ' +
  'bat cmd ps1 ps1xml psm1 psd1 psc1 vbs vbe vb js jse mjs cjs ws wsf wsh wsc sct hta chm hlp ' +
  'reg inf lnk url website scf library-ms search-ms searchconnector-ms settingcontent-ms diagcab theme themepack ' +
  'jar jnlp py pyw pyz pyc pyzw rb rbw pl php phar lua tcl ahk au3 sh bash zsh fish run ' +
  'iso img vhd vhdx rdp ' +
  'docm dotm xlsm xltm xlsb xlam xla xll xlm pptm potm ppam ppsm sldm slk iqy odc accdb accde accda mdb mde ade adp'
).split(' '))

/** Whether opening the file could run it, by the name Windows sees: it drops dots and spaces at the end. */
export function couldRun(path: string) {
  const name = path.split('/').pop()!.replace(/[. ]+$/, '')

  return name.includes(':') || RUNS.has(/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '')
}

/**
 * Opens a folder in Explorer and a file in the program Windows has for it; with none, Windows asks
 * which. For a file that could run, it always asks.
 */
export async function openInWindows($: EngineInterface, path: string) {
  try {
    const { kind } = await $.fs.stat(path)
    const isAsking = kind !== 'dir' && couldRun(path)
    // The question takes the path as the rest of its command line, unquoted. WSL quotes an argument
    // with a space in it, so the path goes in pieces; one that cannot has its folder opened.
    const isPlain = !/ {2}|^ | $|["\t]/.test(path)
    const shown = isAsking && !isPlain ? path.slice(0, path.lastIndexOf('/')) || '/' : path
    const { exitCode, stdout } = await $.process.run(['wslpath', '-w', shown])
    if (exitCode !== 0) throw new Error('wslpath')
    const target = stdout.replace(/\r?\n$/, '')
    if (isAsking && isPlain) {
      // It ends when the person has answered, or not at all: neither is a failure.
      await $.process.run(['rundll32.exe', 'shell32.dll,OpenAs_RunDLL', ...target.split(' ')], { timeoutMs: 600_000 })
        .catch(() => undefined)
    } else {
      // Its exit code does not say whether the file opened.
      await $.process.run(['explorer.exe', target])
    }
  } catch {
    $.ui.toast(`Could not open ${path}`)
  }
}
