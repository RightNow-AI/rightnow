/**
 * The Windows program without a window of its own. A coding agent's app that has no console starts `rightnow mcp`, and Windows then opened a
 * black window with our program's name for as long as it ran. Windows 11 from 24H2 on reads `consoleAllocationPolicy` in a program's manifest:
 * with `detached` it opens none, and a program that is started in a terminal still uses that terminal. An older Windows reads over it
 * (src/core/own-console.ts closes the window there).
 *
 * The manifest is Bun's own, inside the runtime that every Windows build starts from. It is written anew with that one setting, in the very
 * space that it has: nothing else in the file moves, so this works on any system that builds. It throws where the manifest is another one
 * than it knows, so no build goes out with a window by mistake.
 */
const HEAD = Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), END = Buffer.from("</assembly>");
const POLICY = '<consoleAllocationPolicy xmlns="http://schemas.microsoft.com/SMI/2024/WindowsSettings">detached</consoleAllocationPolicy>';

export function withoutWindow(program: Buffer): Buffer {
  const at = program.indexOf(HEAD), end = program.indexOf(END, at) + END.length;
  if (at < 0 || program.indexOf(HEAD, at + 1) >= 0 || end < END.length || end - at > 4096) throw new Error("the Windows program has not the one manifest that is known here");
  const old = program.toString("latin1", at, end), set = [...old.matchAll(/<(\w+) xmlns="(http:\/\/schemas\.microsoft\.com\/SMI\/\d{4}\/WindowsSettings)">(\w+)<\/\1>/g)];
  // What is left without the settings is the frame alone: anything else in it would be lost here.
  const frame = set.reduce((rest, m) => rest.replace(m[0], ""), old).replace(/\s+/g, " ").replace(/> </g, "><");
  if (set.some(m => m[1] === "consoleAllocationPolicy") || !/^<\?xml [^>]*\?><assembly xmlns="urn:schemas-microsoft-com:asm\.v1" manifestVersion="1\.0" xmlns:asmv3="urn:schemas-microsoft-com:asm\.v3"><asmv3:application><asmv3:windowsSettings><\/asmv3:windowsSettings><\/asmv3:application><\/assembly>$/.test(frame))
    throw new Error(`the Windows program's manifest is another one than is known here: ${frame.slice(0, 300)}`);
  const text = '<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>' +
    set.map(m => m[0]).join("") + POLICY + "</windowsSettings></application></assembly>";
  if (text.length > end - at) throw new Error(`the manifest without a window needs ${text.length} bytes, and there are ${end - at}`);
  const out = Buffer.from(program);
  out.write(text.padEnd(end - at, " "), at, "latin1");
  return out;
}
