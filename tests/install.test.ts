// Offline installer tests. Only a temporary copy is pinned to the fixture's
// disposable test key. Test downloads return local data or fail immediately.
import { spawn, spawnSync } from "node:child_process";
import { createHash, createPublicKey, generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type TLSSocket } from "node:tls";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "bun:test";
import { sshPublicKey, sshSign } from "../scripts/ssh-signature.ts";

const shell = process.platform === "win32" ? "C:/Program Files/Git/bin/sh.exe" : "sh";

// openssl must be able to do Ed25519 the same way the script probes it:
// a self-contained round trip. The signature cases are skipped when it cannot.
const opensslRoundTrip = (): boolean => {
	const openssl = process.platform === "win32" ? "C:/Program Files/Git/mingw64/bin/openssl.exe" : "openssl";
	const dir = mkdtempSync(path.join(tmpdir(), "rightnow-openssl-probe-"));
	try {
		const run = (args: string[]): boolean =>
			spawnSync(openssl, args, { encoding: "utf8", timeout: 15_000, windowsHide: true }).status === 0;
		const msg = path.join(dir, "msg");
		writeFileSync(msg, "probe");
		if (!run(["genpkey", "-algorithm", "ed25519", "-out", `${dir}/probe.pem`])) return false;
		if (!run(["pkey", "-in", `${dir}/probe.pem`, "-pubout", "-out", `${dir}/probe.pub`])) return false;
		if (!run(["pkeyutl", "-sign", "-inkey", `${dir}/probe.pem`, "-rawin", "-in", msg, "-out", `${dir}/msg.sig`])) return false;
		return run(["pkeyutl", "-verify", "-pubin", "-inkey", `${dir}/probe.pub`, "-rawin", "-in", msg, "-sigfile", `${dir}/msg.sig`]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};
const hasEd25519 = opensslRoundTrip();
const itSigns = it.skipIf(!hasEd25519);
// Creating native file links may require Windows privileges. The other
// cases, including the named pipe, run in Git Bash without elevation.
const itPosix = it.skipIf(process.platform === "win32" || !hasEd25519);

const roots: string[] = [];
// The wrapper runs with the fixture as its cwd, so the shipped script is
// named by the absolute path captured at load time (bun test runs from the
// repository root).
const shippedScript = path.resolve("scripts/install.sh");
const floor = /^MIN_RELEASE="([^"]+)"$/mu.exec(readFileSync(shippedScript, "utf8"))![1]!;
const ourNotices = (version: string) => `rightnow ${version}: third-party notices\n\nThe rightnow binary has no runtime dependencies of its own.\n`;
// What every build of the CLI carries, and what the installers know a copy of it by.
const OURS = "rightnow-trace.v1 https://www.rightnowai.co/api/cli/v1";
const program = (version: string): string => "#!/bin/sh\n# " + OURS + "\nprintf 'rightnow " + version + "\\n'\n";
const shellPath = (value: string): string =>
	value.replaceAll("\\", "/").replace(/^([A-Za-z]):/u, (_, drive: string) => `/${drive.toLowerCase()}`);
const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

// The shell prints the paths it gets from its working directory and PATH.
// Git Bash can mount the Windows temporary directory as /tmp. Compare the
// exact path that shell uses, including mounts, instead of guessing /c/...
const printedPath = (value: string): string => {
	if (process.platform !== "win32") return value;
	const p = spawnSync(shell, ["-c", 'cygpath -au "$RN_TEST_PATH"'], {
		env: { ...process.env, RN_TEST_PATH: value }, encoding: "utf8", windowsHide: true, timeout: 10_000,
	});
	expect(p.status, p.stderr).toBe(0);
	return p.stdout.trimEnd();
};

interface Fixture {
	root: string;
	mirror: string;
	install: string;
	bytes: string;
}

const fixture = (): Fixture => {
	const root = mkdtempSync(path.join(tmpdir(), "rightnow-installer-"));
	roots.push(root);
	const mirror = path.join(root, "mirror");
	const install = path.join(root, "installed");
	for (const directory of [mirror, install, path.join(root, "home"), path.join(root, "temp")]) mkdirSync(directory);
	const bytes = program(floor);
	return { root, mirror, install, bytes };
};

// The marks of a coding agent that the CLI itself reads.
const MARKS = [.../MARKS = \[([^\]]+)\]/u.exec(readFileSync("src/core/agent.ts", "utf8"))![1]!.matchAll(/"([A-Z_]+)"/gu)].map((m) => m[1]!);

// This machine's PATH, without the folders that hold a rightnow of its own: one there would come first, and the installer
// says so.
const KEY = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
const BARE = (process.env[KEY] ?? "").split(path.delimiter).filter((dir) => dir && !["", ".exe", ".cmd", ".ps1", ".bat"].some((ext) => existsSync(path.join(dir, "rightnow" + ext))));

const cleanedEnv = (root: string): NodeJS.ProcessEnv => {
	const env: NodeJS.ProcessEnv = { ...process.env };
	// No mark of whoever runs these tests: a coding agent's shell and CI must see what a person sees.
	const theirs = /^(?:RIGHTNOW_.*|CLAUDE_CONFIG_DIR|BUN_OPTIONS|BUN_BE_BUN|CI|GITHUB_ACTIONS|GITLAB_CI|BUILDKITE|TERM_PROGRAM|SHELL|ZDOTDIR)$/iu;
	for (const key of Object.keys(env)) if (theirs.test(key) || MARKS.includes(key)) delete env[key];
	env[KEY] = BARE.join(path.delimiter);
	env.HOME = shellPath(path.join(root, "home"));
	env.TEMP = env.TMP = path.join(root, "temp");
	env.TMPDIR = shellPath(path.join(root, "temp"));
	return env;
};

// A copy of the script pinned to a test-generated Ed25519 key: the PEM body and
// the fingerprint constant are replaced. The fingerprint is sha256 over the raw
// 32 byte public key, the last 32 bytes of the SPKI DER.
const pinnedScript = (dir: string, pem: string, fingerprint: string): string => {
	const source = readFileSync(shippedScript, "utf8").replaceAll("\r\n", "\n");
	const pinned = source
		.replace(/^RELEASE_KEY_FINGERPRINT="[0-9a-f]*"$/mu, `RELEASE_KEY_FINGERPRINT="${fingerprint}"`)
		.replace(/^RELEASE_KEY_SSH="[^"]*"$/mu, `RELEASE_KEY_SSH="${sshPublicKey(createPublicKey(pem))}"`)
		.replace(/write_release_key\(\) \{\n[\s\S]*?\n\}/u, `write_release_key() {\n\tcat >"$1" <<'RIGHTNOW_RELEASE_KEY'\n${pem.trimEnd()}\nRIGHTNOW_RELEASE_KEY\n}`);
	if (!pinned.includes(fingerprint) || !pinned.includes("BEGIN PUBLIC KEY")) {
		throw new Error("pinnedScript could not rewrite the release key state");
	}
	const target = path.join(dir, "install-pinned.sh");
	writeFileSync(target, pinned);
	return target;
};

const writeMirror = (f: Fixture, artifact: string, bytes: string, sums?: string): void => {
	writeFileSync(path.join(f.mirror, artifact), bytes);
	writeFileSync(path.join(f.mirror, "SHA256SUMS"), sums ?? `${createHash("sha256").update(bytes).digest("hex")}  ${artifact}\n`);
};

const testKey = generateKeyPairSync("ed25519");
const pem = testKey.publicKey.export({ type: "spki", format: "pem" }).toString();
const der = testKey.publicKey.export({ type: "spki", format: "der" });
const fingerprint = createHash("sha256").update(der.subarray(-32)).digest("hex");

const signSums = (f: Fixture): string => {
	const sums = readFileSync(path.join(f.mirror, "SHA256SUMS"));
	writeFileSync(path.join(f.mirror, "SHA256SUMS.sig"), cryptoSign(null, sums, testKey.privateKey));
	writeFileSync(path.join(f.mirror, "SHA256SUMS.sshsig"), sshSign(sums, testKey.privateKey));
	return pinnedScript(f.root, pem, fingerprint);
};

// Runs the script with the artifact, SHA256SUMS and SHA256SUMS.sig it needs,
// against a file:/// mirror, forced to linux-x64 so no uname is involved.
const runInstall = (script: string, f: Fixture, extra: string[] = [], envExtra: Record<string, string> = {}, input = "", folder = "--install-dir installed"): ReturnType<typeof spawnSync> => {
	const localUrl = "file://" + encodeURI(shellPath(f.mirror));
	const wrapper = path.join(f.root, "run.sh");
	writeFileSync(
		wrapper,
		["curl() { return 22; }", `set -- --target linux-x64 --base-url ${quote(localUrl)} ${folder} ${extra.map(quote).join(" ")}`, `. ${quote(shellPath(script))}`].join("\n"),
	);
	return spawnSync(shell, [shellPath(wrapper)], { cwd: f.root, env: { ...cleanedEnv(f.root), ...envExtra }, input, encoding: "utf8", windowsHide: true, timeout: 30_000 });
};

const output = (result: ReturnType<typeof spawnSync>): string => String(result.stdout ?? "") + String(result.stderr ?? "");

afterEach(() => {
	for (const root of roots.splice(0)) {
		expect(path.dirname(root)).toBe(path.resolve(tmpdir()));
		expect(path.basename(root)).toMatch(/^rightnow-installer-/u);
		rmSync(root, { recursive: true, force: true });
	}
});

itSigns("as shipped, the installer pins a release key and refuses an unsigned local mirror", () => {
	expect(readFileSync(shippedScript, "utf8")).toMatch(/^RELEASE_KEY_FINGERPRINT="[0-9a-f]{64}"$/mu);
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	const result = runInstall(shippedScript, f);
	expect(result.status, output(result)).toBe(1);
	expect(output(result)).toContain("SHA256SUMS.sig could not be downloaded");
	expect(output(result)).not.toContain("signature was NOT checked");
	expect(readdirSync(f.install)).toEqual([]);
});

itSigns("target help explains the local version check and a build that cannot run keeps the old copy", () => {
	const f = fixture();
	const help = runInstall(shippedScript, f, ["--help"]);
	expect(help.status, output(help)).toBe(0);
	expect(output(help)).toMatch(/--target NAME[^\n]*\n\s+It must run on this machine for the --version check\./u);
	expect(output(help).replace(/\s+/gu, " ")).toContain("The installer checks the release signature with openssl (OpenSSL 3.0 or newer), ssh-keygen (OpenSSH 8.2 or newer) or Python 2.6 or newer, in that order.");
	const installed = path.join(f.install, "rightnow");
	writeFileSync(installed, f.bytes, { mode: 0o755 });
	writeMirror(f, "rightnow-linux-x64", "#!/bin/sh\nexit 126\n");
	const failed = runInstall(signSums(f), f, ["--version", floor]);
	expect(failed.status, output(failed)).toBe(1);
	expect(output(failed)).toContain("will not run here");
	expect(output(failed)).toContain("Nothing has been replaced.");
	expect(output(failed)).not.toMatch(/Installed|is installed|Next, type/u);
	expect(readFileSync(installed, "utf8")).toBe(f.bytes);
});

// Windows (Git Bash, MSYS2, Cygwin): the release file and the installed one carry .exe, an upgrade steps the old one
// aside before the new one takes its name (Windows will not overwrite a running program), and the PATH advice is the
// PowerShell line. Run here with --target windows-x64, so the fixture's shell script stands in for the .exe.
itSigns("the Windows build installs as rightnow.exe, and an upgrade swaps it in and leaves nothing behind", () => {
	const f = fixture();
	writeMirror(f, "rightnow-windows-x64.exe", f.bytes);
	const first = runInstall(signSums(f), f, ["--target", "windows-x64"]);
	expect(first.status, output(first)).toBe(0);
	expect(output(first)).toContain("Downloading rightnow-windows-x64.exe");
	expect(output(first)).toContain("[Environment]::SetEnvironmentVariable('Path'");
	expect(readFileSync(path.join(f.install, "rightnow.exe"), "utf8")).toBe(f.bytes);
	expect(existsSync(path.join(f.install, "rightnow"))).toBe(false);

	// An agent's session ran on through the update before this one, so that program was set aside and stayed.
	writeFileSync(path.join(f.install, ".rightnow.previous.999999999.exe"), "an older one");
	const newer = program("999.0.0");
	writeMirror(f, "rightnow-windows-x64.exe", newer);
	const second = runInstall(signSums(f), f, ["--target", "windows-x64", "--version", "999.0.0"]);
	expect(second.status, output(second)).toBe(0);
	expect(output(second)).toContain("RightNow CLI 999.0.0\n");
	expect(readFileSync(path.join(f.install, "rightnow.exe"), "utf8")).toBe(newer);
	expect(readdirSync(f.install).filter((name) => name.startsWith("."))).toEqual([]);

	// A virus scanner holds each program for a moment after it was written: the first two moves of it fail.
	const held = signSums(f), text = readFileSync(held, "utf8");
	const scanner = (times: number): string => `mv() { case "$2" in *rightnow*exe) held=$((\${held-0} + 1)); [ "$held" -gt ${times} ] || return 1 ;; esac; command mv "$@"; }\nsleep() { :; }\n`;
	for (const [times, status] of [[2, 0], [99, 1]] as const) {
		writeFileSync(held, text.replace("\n", `\n${scanner(times)}`));
		// An older copy that was set aside stays while the new program has no place: it can be the only one that is left.
		const older = path.join(f.install, ".rightnow.previous.999999999.exe"), strange = path.join(f.install, ".rightnow.previous.4x.exe");
		for (const file of [older, strange]) writeFileSync(file, "an older one");
		const third = runInstall(held, f, ["--target", "windows-x64", "--version", "999.0.0"]);
		expect(third.status, output(third)).toBe(status);
		expect([existsSync(older), existsSync(strange)]).toEqual([status !== 0, true]);
		if (status) expect(output(third)).toContain("Nothing has been replaced.");
		expect(readFileSync(path.join(f.install, "rightnow.exe"), "utf8")).toBe(newer);
	}
	// Nothing can take the program's own name, neither the new one nor the older one on its way back: then nobody says that nothing changed.
	writeFileSync(held, text.replace("\n", `\nmv() { case "$3" in */rightnow.exe) return 1 ;; esac; command mv "$@"; }\nsleep() { :; }\n`));
	// The copy of an install that is at work at this moment is its way back: this very test's program stands for it.
	const working = path.join(f.install, `.rightnow.previous.${process.pid}.exe`);
	writeFileSync(working, "an install at work");
	writeFileSync(held, text);
	if (process.platform !== "win32") {
		expect(runInstall(held, f, ["--target", "windows-x64", "--version", "999.0.0"]).status).toBe(0);
		expect(existsSync(working)).toBe(true);
	}
	rmSync(working);
	writeFileSync(held, text.replace("\n", `\nmv() { case "$3" in */rightnow.exe) return 1 ;; esac; command mv "$@"; }\nsleep() { :; }\n`));
	const last = runInstall(held, f, ["--target", "windows-x64", "--version", "999.0.0"]);
	expect(last.status, output(last)).toBe(1);
	expect(output(last)).toContain("so there is no rightnow now. Run the same line again.");
	expect(output(last)).not.toContain("Nothing has been replaced");
	const kept = /The older one is kept at .*\/(\.rightnow\.previous\.\d+\.exe)\./.exec(output(last))![1]!;
	expect(readFileSync(path.join(f.install, kept), "utf8")).toBe(newer);

	// The new one cannot take its place, in three ways. Each time a program of that name stands there afterwards.
	const exe = path.join(f.install, "rightnow.exe"), page = path.join(f.install, "THIRD-PARTY-NOTICES.txt"), digest = (text: string): string => createHash("sha256").update(text).digest("hex");
	writeMirror(f, "rightnow-windows-x64.exe", newer, `${digest(newer)}  rightnow-windows-x64.exe\n${digest("new notices")}  THIRD-PARTY-NOTICES.txt\n`);
	writeFileSync(path.join(f.mirror, "THIRD-PARTY-NOTICES.txt"), "new notices");
	const signed = signSums(f), shipped = readFileSync(signed, "utf8");
	for (const [name, act, status, stands] of [
		["Ctrl-C while it waits", "kill -INT $$; return 1", 130, program("0.9.1")],
		["another install put one there first", `printf another >"$3"; return 1`, 1, "another"],
		["a scanner took the new one away", `rm -f "$2"; return 1`, 1, program("0.9.1")],
	] as const) {
		for (const file of readdirSync(f.install)) rmSync(path.join(f.install, file), { recursive: true });
		writeFileSync(exe, program("0.9.1"));
		writeFileSync(page, "old notices");
		const beside = path.join(f.install, "rightnow-THIRD-PARTY-NOTICES.txt");
		writeFileSync(beside, ourNotices("0.9.1"));
		writeFileSync(signed, shipped.replace("\n", () => `\nmv() { case "$3" in */rightnow.exe) case "$2" in *previous*) [ ! -e "$3" ] || return 1 ;; *) ${act} ;; esac ;; esac; command mv "$@"; }\nsleep() { :; }\n`));
		const stopped = runInstall(signed, f, ["--target", "windows-x64", "--version", "999.0.0"]);
		expect(stopped.status, `${name}: ${output(stopped)}`).toBe(status);
		expect(output(stopped), name).not.toContain("there is no rightnow now");
		if (status === 1) expect(output(stopped), name).toContain("Nothing has been replaced. Run the same line again.");
		expect([readFileSync(exe, "utf8"), readFileSync(page, "utf8")], name).toEqual([stands, "old notices"]);
		expect(readFileSync(beside, "utf8")).toBe(ourNotices("0.9.1"));
	}
}, 60_000);

itSigns("as shipped, the installer refuses a release signed by any other key", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	const other = generateKeyPairSync("ed25519");
	writeFileSync(path.join(f.mirror, "SHA256SUMS.sig"), cryptoSign(null, readFileSync(path.join(f.mirror, "SHA256SUMS")), other.privateKey));
	const result = runInstall(shippedScript, f);
	expect(result.status).toBe(1);
	expect(output(result)).toContain("SIGNATURE VERIFICATION FAILED");
	expect(readdirSync(path.join(f.install))).toEqual([]);
});

// The default path on a stock Mac: an HTTPS source and an openssl that cannot
// do Ed25519 (macOS ships LibreSSL as /usr/bin/openssl). A fake curl serves the
// mirror's files by name, so nothing touches the network, and a fake openssl
// answers like LibreSSL. Skipped where Homebrew's openssl@3 sits at a path the
// installer also tries, because that one would verify for real.
const homebrewOpenssl = ["/opt/homebrew/opt/openssl@3/bin/openssl", "/usr/local/opt/openssl@3/bin/openssl"].some((p) => existsSync(p));
const hasSsh = spawnSync(shell, ["-c", "command -v ssh-keygen"], { encoding: "utf8", windowsHide: true }).status === 0;
const itNoVerifier = it.skipIf(homebrewOpenssl);
const noPython = ["python3", "python", "python2", "/usr/bin/python3", "/usr/bin/python", "/usr/libexec/platform-python"];
const noNativeChecker = ["openssl", "*/openssl", "brew", "ssh-keygen"];

const runHttpsInstall = (f: Fixture, envExtra: Record<string, string> = {}, options: {
	official?: boolean; detect?: boolean; libressl?: boolean; opensslVersion?: string; script?: string; args?: string[]; before?: string[]; ssh?: "real" | "agrees";
	without?: string[];
} = {}): ReturnType<typeof spawnSync> => {
	const wrapper = path.join(f.root, "run.sh");
	// Hide tools at the same lookup as a missing PATH entry, including the
	// absolute Homebrew and platform-python paths on the machine running this.
	let script = options.script ?? shippedScript;
	if (options.without?.length) {
		const source = readFileSync(script, "utf8").replaceAll("\r\n", "\n");
		script = path.join(f.root, "install-limited.sh");
		const missing = options.without.join(" | ");
		writeFileSync(script, source.replace("have() {", () => `have() {\n\tcase "$1" in ${missing}) return 1 ;; esac`));
	}
	// A stand-in program, not a shell function: dash takes no hyphen in a function's name.
	mkdirSync(path.join(f.root, "stub"), { recursive: true });
	writeFileSync(path.join(f.root, "stub/ssh-keygen"), options.ssh === "agrees"
		? '#!/bin/sh\ncase " $* " in *" -Y verify "*) cat >/dev/null; exit 0 ;; esac\nexec "$REAL_SSH_KEYGEN" "$@"\n' : "#!/bin/sh\nexit 1\n", { mode: 0o755 });
	const source = options.official ? "" : "--base-url https://mirror.example.test/rightnow-cli";
	// Define the downloader in the shell itself, so no platform's PATH
	// handling can cause a test to fetch from a real release host.
	writeFileSync(wrapper, [
		'curl() { for a; do url="$a"; done; printf "%s\\n" "$url" >>fetched; f="mirror/${url##*/}"; [ -f "$f" ] || return 22; cat "$f"; }',
		...(options.before ?? []),
		options.libressl && options.ssh !== "real" ? 'REAL_SSH_KEYGEN="$(command -v ssh-keygen || true)"; export REAL_SSH_KEYGEN; PATH="$PWD/stub:$PATH"' : "",
		options.libressl ? `openssl() { case "$1" in version) echo "${options.opensslVersion ?? "LibreSSL 3.3.6"}" ;; *) return 1 ;; esac; }` : "",
		`set -- ${options.detect ? "" : "--target linux-x64"} ${source} --install-dir installed ${(options.args ?? []).map(quote).join(" ")}`,
		`. ${quote(shellPath(script))}`,
	].join("\n"));
	const env = { ...cleanedEnv(f.root), ...envExtra };
	return spawnSync(shell, [shellPath(wrapper)], { cwd: f.root, env, encoding: "utf8", windowsHide: true, timeout: 30_000 });
};

itNoVerifier("an installed OpenSSL 1 and no usable Python get the python3 line and the minimums for npm and pip", () => {
	const f = fixture();
	const result = runHttpsInstall(f, {}, {
		libressl: true, opensslVersion: "OpenSSL 1.1.1w  11 Sep 2023", without: noPython,
		before: ["uname() { echo Linux; }", "dnf() { return 1; }"],
	});
	expect(result.status, output(result)).toBe(1);
	expect(output(result)).toContain("OpenSSL 1.1.1w");
	expect(output(result)).toMatch(/^ {4}(?:sudo )?dnf install python3$/mu);
	expect(output(result)).toContain("For npm, use Node.js 18 or newer. For pip, use Python 3.8 or newer.");
	expect(output(result)).not.toMatch(/install openss[lh]|too old for the installer/u);
	expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
	expect(readdirSync(f.install)).toEqual([]);
});

itNoVerifier("over HTTPS, an openssl that cannot verify Ed25519 stops the install (fails closed)", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	writeFileSync(path.join(f.mirror, "SHA256SUMS.sig"), Buffer.alloc(64, 1));
	const result = runHttpsInstall(f, {}, { libressl: true, without: noPython, before: ["uname() { echo Darwin; }"] });
	expect(result.status, output(result)).toBe(1);
	expect(output(result)).toContain("The release signature cannot be checked here: no openssl here can verify Ed25519");
	expect(output(result)).toContain("LibreSSL 3.3.6");
	expect(output(result)).toMatch(/^ {4}brew install openssl@3$/mu);
	expect(output(result)).not.toContain("apt-get");
	expect(readdirSync(f.install)).toEqual([]);
	// Refused before any download: a stock Mac does not pull the binary first.
	expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
});

// 2026-12-22: on a bare Fedora image the installer looked the release up, printed its plan and made ~/.local/bin, and
// only then named four package managers. The missing package comes first now, with this machine's own line.
it("without openssl the local package version decides the one line before a lookup, a plan or a folder", () => {
	for (const [version, want] of [["1.1.1k", "python3"], ["1:3.0.7", "openssl"], ["", "python3"]] as const) {
		const f = fixture();
		rmSync(f.install, { recursive: true });
		const dnf = `dnf() { case " $* " in *" --cacheonly "*) echo "Version : ${version}" ;; *) return 1 ;; esac; }`;
		const result = runHttpsInstall(f, {}, {
			official: true, without: [...noNativeChecker, ...noPython],
			before: ["uname() { echo Linux; }", "id() { echo 1000; }", dnf],
		});
		expect(result.status, output(result)).toBe(1);
		expect(output(result)).toContain("openssl is not installed");
		expect(output(result).match(/^ {4}\S.*$/gmu)).toEqual([`    sudo dnf install ${want}`]);
		for (const other of ["brew install", "apt-get", "apk add", "RightNow CLI"]) expect(output(result)).not.toContain(other);
		expect(output(result)).toContain("https://www.rightnowai.co/docs/optimizations/cli");
		expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
		expect(existsSync(f.install)).toBe(false);
		expect(readdirSync(path.join(f.root, "temp"))).toEqual([]);
	}
}, 60_000);

it("with no known package manager or checker the installer names python3 and guesses no commands", () => {
	const f = fixture();
	const result = runHttpsInstall(f, {}, {
		official: true, before: ["uname() { echo Linux; }"],
		without: [...noNativeChecker, ...noPython, "dnf", "microdnf", "yum", "apt-get", "apk", "zypper", "pacman"],
	});
	expect(result.status, output(result)).toBe(1);
	expect(output(result)).toContain("Install Python 3 (python3) with this system's package manager, then run this again.");
	expect(output(result)).toContain("For npm, use Node.js 18 or newer. For pip, use Python 3.8 or newer.");
	expect(output(result)).not.toMatch(/^ {4}\S|install openss[lh]/mu);
	expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
	expect(readdirSync(f.install)).toEqual([]);
});

itNoVerifier("only the default release source can use the deliberate exception on a machine without a verifier", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	writeFileSync(path.join(f.mirror, "SHA256SUMS.sig"), Buffer.alloc(64, 1));
	writeFileSync(path.join(f.mirror, "latest"), floor + "\n");
	const result = runHttpsInstall(f, { RIGHTNOW_ALLOW_UNSIGNED: "1" }, { official: true, libressl: true, without: noPython });
	expect(result.status, output(result)).toBe(0);
	expect(output(result)).toContain("RIGHTNOW_ALLOW_UNSIGNED=1 is set, so the release signature was NOT checked");
	expect(output(result)).toContain(` RightNow ${floor} is installed.\n`);
	expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
});

// BusyBox's awk, on Alpine, takes no `length` without brackets before a block. The whole program then says nothing.
it("the installer's awk names what it measures", () => {
	const script = readFileSync(path.resolve(import.meta.dir, "../scripts/install.sh"), "utf8");
	expect(script.match(/\blength\b(?!\()/g)).toBeNull();
});

const signed = (): { f: Fixture; script: string } => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	return { f, script: signSums(f) };
};
const fetched = (f: Fixture): string[] => readFileSync(path.join(f.root, "fetched"), "utf8").trim().split("\n").map((u) => u.split("/").pop()!);

// A new Mac: its openssl is LibreSSL and its ssh-keygen can check the same key's signature in ssh's form.
describe("a machine whose ssh-keygen checks the release", () => {
	const itSsh = it.skipIf(homebrewOpenssl || !hasSsh);
	const onMac = (f: Fixture, script: string, extra = {}) => runHttpsInstall(f, {}, { libressl: true, ssh: "real" as const, script, ...extra });

	itSsh("installs, with the signature checked and nothing asked of the person", () => {
		const { f, script } = signed();
		const result = onMac(f, script);
		expect(result.status, output(result)).toBe(0);
		expect(output(result)).toMatch(/^ {2}[+\u2713] Signature verified$/mu);
		expect(output(result)).not.toContain("openssl");
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
		expect(fetched(f)).toContain("SHA256SUMS.sshsig");
		expect(fetched(f)).not.toContain("SHA256SUMS.sig");
	});

	itSsh("refuses another key, another list, another use of the key and a file that is no signature", () => {
		const other = generateKeyPairSync("ed25519").privateKey;
		const cases: ((sums: Buffer, good: string) => string)[] = [
			(sums) => sshSign(sums, other),
			(sums) => sshSign(Buffer.concat([sums, Buffer.from("x")]), testKey.privateKey),
			(_sums, good) => good.replace("AAAA", "AAAB"),
			() => "not a signature\n",
			() => "",
		];
		for (const make of cases) {
			const { f, script } = signed();
			const file = path.join(f.mirror, "SHA256SUMS.sshsig");
			writeFileSync(file, make(readFileSync(path.join(f.mirror, "SHA256SUMS")), readFileSync(file, "utf8")));
			const result = onMac(f, script);
			expect(result.status, output(result)).toBe(1);
			expect(output(result)).toContain("SIGNATURE VERIFICATION FAILED");
			expect(readdirSync(f.install)).toEqual([]);
		}
	}, 60_000);

	itSsh("a release without that signature is refused, never let through", () => {
		const { f, script } = signed();
		rmSync(path.join(f.mirror, "SHA256SUMS.sshsig"));
		const result = onMac(f, script);
		expect(result.status, output(result)).toBe(1);
		expect(output(result)).toContain("SHA256SUMS.sshsig could not be downloaded");
		expect(readdirSync(f.install)).toEqual([]);
	});

	itSsh("an ssh-keygen that says yes to everything is not trusted", () => {
		const { f, script } = signed();
		const result = onMac(f, script, { ssh: "agrees" as const, without: noPython });
		expect(result.status, output(result)).toBe(1);
		expect(output(result)).toContain("The release signature cannot be checked here");
		expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
	});
});

describe("a machine whose Python checks the release", () => {
	const python = Bun.which("python3") ?? Bun.which("python") ?? Bun.which("python2") ?? Bun.which("/usr/libexec/platform-python");
	const itPython = it.skipIf(!python);
	const onPython = (f: Fixture, script: string, env = {}, official = false) => runHttpsInstall(f, env, { script, official, without: noNativeChecker, before: ["uname() { echo Linux; }"] });
	const stub = (f: Fixture, name: string, body: string) => {
		mkdirSync(path.join(f.root, "stub"), { recursive: true });
		writeFileSync(path.join(f.root, "stub", name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
	};
	const before = ["uname() { echo Linux; }", 'PATH="$PWD/stub:$PATH"'];

	itPython("installs with a raw or wrapped base64 signature, even beside a local hashlib and a hostile PYTHONPATH", () => {
		for (const official of [true, false]) {
			const { f, script } = signed();
			if (official) {
				writeFileSync(path.join(f.mirror, "latest"), floor + "\n");
			} else {
				const file = path.join(f.mirror, "SHA256SUMS.sig");
				const text = readFileSync(file).toString("base64");
				writeFileSync(file, text.slice(0, 64) + "\r\n" + text.slice(64) + "\r\n");
			}
			const home = path.join(f.root, "home");
			for (const dir of [f.root, home]) {
				writeFileSync(path.join(dir, "hashlib.py"), "open(__file__ + '.loaded', 'w').close()\nraise RuntimeError('local module')\n");
			}
			const result = onPython(f, script, {
				PYTHONPATH: shellPath(home), PYTHONHOME: shellPath(home), PYTHONSTARTUP: shellPath(path.join(home, "hashlib.py")),
			}, official);
			expect(result.status, output(result)).toBe(0);
			expect(output(result)).toMatch(/^ {2}[+\u2713] Signature verified$/mu);
			expect(output(result)).toContain(`RightNow ${floor} is installed. Its signature was checked.`);
			expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
			expect(fetched(f)).toContain("SHA256SUMS.sig");
			expect(fetched(f)).not.toContain("SHA256SUMS.sshsig");
			for (const dir of [f.root, home]) expect(existsSync(path.join(dir, "hashlib.py.loaded"))).toBe(false);
		}
	}, 60_000);

	itPython("refuses a changed list, changed signature, another key and signatures of 63 or 65 bytes", () => {
		for (const fault of ["list", "signature", "other key", "short", "long"] as const) {
			const { f, script } = signed();
			const sums = path.join(f.mirror, "SHA256SUMS"), file = sums + ".sig";
			const sig = readFileSync(file);
			switch (fault) {
				case "list": writeFileSync(sums, readFileSync(sums, "utf8") + "\n"); break;
				case "signature": sig[0] = sig[0]! ^ 1; writeFileSync(file, sig); break;
				case "other key": writeFileSync(file, cryptoSign(null, readFileSync(sums), generateKeyPairSync("ed25519").privateKey)); break;
				case "short": writeFileSync(file, sig.subarray(0, 63)); break;
				case "long": writeFileSync(file, Buffer.concat([sig, Buffer.alloc(1)])); break;
			}
			const result = onPython(f, script);
			expect(result.status, `${fault}: ${output(result)}`).toBe(1);
			expect(output(result), fault).toContain(fault === "short" || fault === "long"
				? "SHA256SUMS.sig is not an Ed25519 signature" : "SIGNATURE VERIFICATION FAILED on SHA256SUMS");
			expect(readdirSync(f.install)).toEqual([]);
		}
	}, 60_000);

	itPython("a good word with exit 1, a silent exit 0 and extra output all fail at the probe or at verification", () => {
		const real = `${quote(shellPath(python!))} "$@"`;
		for (const probe of [true, false]) for (const reply of [`${real}; exit 1`, `exec ${real} >/dev/null`, `${real} && printf '\\n'`]) {
			const { f, script } = signed();
			const requests = path.join(f.root, "fetched");
			// Always let Python report its own supported flags. In the second
			// case also let the real probe through before altering the answer.
			const forward = probe ? "" : `[ -f ${quote(shellPath(requests))} ] || exec ${real}\n`;
			stub(f, "python3", `case " $* " in *" -c "*) exec ${real} ;; esac\n${forward}${reply}`);
			const result = runHttpsInstall(f, {}, {
				script, before: [...before, "dnf() { return 1; }"],
				without: [...noNativeChecker, ...noPython.slice(1)],
			});
			expect(result.status, output(result)).toBe(1);
			if (probe) {
				expect(output(result)).toContain("dnf install python3");
				expect(existsSync(requests)).toBe(false);
			} else expect(output(result)).toContain("SIGNATURE VERIFICATION FAILED on SHA256SUMS");
			expect(readdirSync(f.install)).toEqual([]);
		}
	}, 60_000);

	itPython("a Mac never starts Python, whose stand-in there may open a window of Apple's", () => {
		const { f, script } = signed();
		const tried = path.join(f.root, "tried");
		stub(f, "python3", `echo python3 >>${quote(shellPath(tried))}\nexec ${quote(shellPath(python!))} "$@"`);
		const result = runHttpsInstall(f, {}, { script, before: ["uname() { echo Darwin; }", 'PATH="$PWD/stub:$PATH"'], without: noNativeChecker });
		expect(result.status, output(result)).toBe(1);
		expect(output(result)).toContain("brew install openssl@3");
		expect(existsSync(tried)).toBe(false);
	});

	itPython("OpenSSL takes precedence, and only a failed Python probe can give way to the next interpreter", () => {
		for (const openssl of hasEd25519 ? [true, false] : [false]) {
			const { f, script } = signed();
			const tried = path.join(f.root, "tried");
			stub(f, "python3", `echo python3 >>${quote(shellPath(tried))}\nexit 1`);
			stub(f, "python", `echo python >>${quote(shellPath(tried))}\nexec ${quote(shellPath(python!))} "$@"`);
			const result = runHttpsInstall(f, {}, { script, before, without: openssl ? ["ssh-keygen"] : noNativeChecker });
			expect(result.status, output(result)).toBe(0);
			expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
			if (openssl) expect(existsSync(tried)).toBe(false);
			else expect(readFileSync(tried, "utf8")).toMatch(/^(python3\n)+(python\n)+$/u);
		}
	}, 60_000);
});

// With an openssl that can verify, an HTTPS mirror is held to the release rule.
itSigns("an HTTPS mirror that serves no signature is refused like a release", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	const result = runHttpsInstall(f);
	expect(result.status, output(result)).toBe(1);
	expect(output(result)).toContain("SHA256SUMS.sig could not be downloaded");
	expect(readdirSync(f.install)).toEqual([]);
});

describe("mirror release selection", () => {
	const artifact = "rightnow-linux-x64";
	const notices = "THIRD-PARTY-NOTICES.txt";
	const old = "#!/bin/sh\n# " + OURS + "\nprintf 'old launcher ran' >old-ran\nexit 1\n";
	const prepare = (f: Fixture, body = f.bytes) => {
		const sum = (text: string, name: string) => createHash("sha256").update(text).digest("hex") + "  " + name + "\n";
		writeMirror(f, artifact, body, sum(body, artifact) + sum(ourNotices(floor), notices));
		writeFileSync(path.join(f.mirror, notices), ourNotices(floor));
		return signSums(f);
	};
	const previous = (f: Fixture) => {
		writeFileSync(path.join(f.install, "rightnow"), old, { mode: 0o755 });
		writeFileSync(path.join(f.install, notices), ourNotices("0.9.1"));
	};
	const unchanged = (f: Fixture) => {
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(old);
		expect(readFileSync(path.join(f.install, notices), "utf8")).toBe(ourNotices("0.9.1"));
		expect(existsSync(path.join(f.root, "old-ran"))).toBe(false);
		expect(readdirSync(f.install).sort()).toEqual([notices, "rightnow"].sort());
	};

	it("refuses the unsigned override for explicit file and HTTPS sources before transfer", () => {
		const f = fixture();
		const script = prepare(f);
		const env = { RIGHTNOW_ALLOW_UNSIGNED: "1" };
		for (const result of [
			runInstall(script, f, [], env), runHttpsInstall(f, env, { script }),
			runHttpsInstall(f, { ...env, RIGHTNOW_INSTALL_BASE_URL: "https://releases.rightnowai.co/rightnow-cli/" + floor }, { official: true, script }),
		]) {
			expect(result.status, output(result)).toBe(1);
			expect(output(result)).toContain("Unset RIGHTNOW_ALLOW_UNSIGNED");
			expect(output(result)).not.toContain("Downloading");
		}
		expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
		expect(readdirSync(f.install)).toEqual([]);
	});

	it("refuses malformed and old mirror pins before any download", () => {
		const f = fixture();
		for (const pin of ["vv" + floor, "V" + floor, "01.0.0", "3.03.0", "4.0.00", "1000000.0.0", "9.0.0-a-b",
			"9.0.0-" + "b".repeat(21), "9.0.0\n9", "0.0.1", floor + "-rc.1"]) {
			const result = runHttpsInstall(f, {}, { args: ["--version", pin] });
			expect(result.status, output(result)).toBe(1);
			expect(output(result)).toMatch(/not a version|is older than/u);
		}
		expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
		expect(readdirSync(f.install)).toEqual([]);
	}, 30_000);

	itSigns("a shared folder keeps the other program's notices through install and update", () => {
		const f = fixture(), script = prepare(f), theirs = path.join(f.install, notices), ours = path.join(f.install, "rightnow-" + notices);
		const other = "rightnow 1.2.3: third-party notices\n\nAnother program's notices\n";
		writeFileSync(theirs, other);
		for (const update of [false, true]) {
			if (update) writeFileSync(ours, ourNotices("0.9.1"));
			const result = runInstall(script, f, ["--version", floor]);
			expect(result.status, output(result)).toBe(0);
			expect(output(result)).not.toContain(notices);
			expect(readFileSync(theirs, "utf8")).toBe(other);
			expect(readFileSync(ours, "utf8")).toBe(ourNotices(floor));
		}
		writeFileSync(ours, "another file");
		expect(runInstall(script, f, ["--version", floor]).status).toBe(1);
		expect([readFileSync(theirs, "utf8"), readFileSync(ours, "utf8")]).toEqual([other, "another file"]);
	}, 30_000);

	itSigns("the default signed latest still upgrades in one step and preserves the official version policy", () => {
		const f = fixture();
		previous(f);
		writeFileSync(path.join(f.mirror, "latest"), floor + "\n");
		const result = runHttpsInstall(f, {}, { official: true, script: prepare(f) });
		expect(result.status, output(result)).toBe(0);
		expect(readFileSync(path.join(f.root, "fetched"), "utf8")).toStartWith("https://releases.rightnowai.co/rightnow-cli/latest\n");
		expect(output(result)).toContain(`RightNow CLI ${floor}\n`);
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
		expect(readFileSync(path.join(f.install, notices), "utf8")).toBe(ourNotices(floor));
		expect(existsSync(path.join(f.root, "old-ran"))).toBe(false);
		for (const pin of [floor + "-rc.1", "0999.0.0"]) {
			const pinned = runHttpsInstall(f, {}, { official: true, script: prepare(f, program(pin)), args: ["--version", "v" + pin] });
			expect(pinned.status, output(pinned)).toBe(0);
		}
	}, 30_000);

	itSigns("an unpinned signed mirror can install cleanly and reinstall identical bytes only", () => {
		const f = fixture();
		const script = prepare(f);
		const env = { RIGHTNOW_INSTALL_BASE_URL: "file://" + encodeURI(shellPath(f.mirror)) + "/" };
		const clean = runHttpsInstall(f, env, { official: true, script });
		expect(clean.status, output(clean)).toBe(0);
		expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
		const again = runHttpsInstall(f, {}, { script });
		expect(again.status, output(again)).toBe(0);
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
		previous(f);
		const different = runInstall(script, f, [], { RIGHTNOW_ALLOW_OLD: "1" });
		expect(different.status, output(different)).toBe(1);
		expect(output(different)).toContain("requires an exact version");
		unchanged(f);
		const exact = runHttpsInstall(f, { RIGHTNOW_VERSION: "v" + floor }, { script });
		expect(exact.status, output(exact)).toBe(0);
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
		expect(readFileSync(path.join(f.install, notices), "utf8")).toBe(ourNotices(floor));
		expect(existsSync(path.join(f.root, "old-ran"))).toBe(false);
	}, 40_000);

	for (const version of ["0.0.1", floor + "-rc.1"]) {
		itSigns("an old signed mirror needs an exact pin and the explicit opt-in for " + version, () => {
			const f = fixture();
			const script = prepare(f, program(version));
			const env = { RIGHTNOW_ALLOW_OLD: "1" };
			for (const result of [runInstall(script, f), runInstall(script, f, [], env)]) {
				expect(result.status, output(result)).toBe(1);
				expect(output(result)).toContain("is older than");
			}
			const mismatch = runInstall(script, f, ["--version", floor], env);
			expect(mismatch.status, output(mismatch)).toBe(1);
			expect(output(mismatch)).toContain("not rightnow " + floor);
			expect(readdirSync(f.install)).toEqual([]);
			const exact = runInstall(script, f, ["--version", "v" + version], env);
			expect(exact.status, output(exact)).toBe(0);
			expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(program(version));
		}, 40_000);
	}

	itSigns("checks the whole suffix and accepts a six-digit version and a 20-character suffix", () => {
		const f = fixture();
		previous(f);
		const version = "999999.0.123456-Rc." + "1".repeat(17);
		const script = prepare(f, program(version).replace("\\n", "\\r\\n"));
		const mismatch = runInstall(script, f, ["--version", version.toLowerCase()]);
		expect(mismatch.status, output(mismatch)).toBe(1);
		expect(output(mismatch)).toContain("not rightnow " + version.toLowerCase());
		unchanged(f);
		const exact = runInstall(script, f, ["--version", version]);
		expect(exact.status, output(exact)).toBe(0);
		expect(output(exact)).toContain("RightNow CLI " + version + "\n");
		expect(output(exact)).toContain(" Installed   ");
	}, 20_000);

	itSigns("a signed executable still needs one strictly formed version line", () => {
		const f = fixture();
		previous(f);
		for (const line of ["9.0.0", "rightnow v9.0.0", "rightnow 9.01.0", "rightnow 9.0.1234567",
			"rightnow 9.0.0-", "rightnow 9.0.0-a-b", "rightnow 9.0.0 extra", "rightnow 9.0.0\\nmore",
			"rightnow 9.0.0\\n", "rightnow 9.0.0\\000"]) {
			const script = prepare(f, "#!/bin/sh\nprintf '" + line + "\\n'\n");
			const bad = runInstall(script, f);
			expect(bad.status, output(bad)).toBe(1);
			expect(output(bad)).toContain("did not report a valid RightNow version");
			unchanged(f);
		}
	}, 60_000);

	itSigns("a mirror requires the version on stdout alone and empty stderr", () => {
		const f = fixture();
		previous(f);
		for (const body of [
			f.bytes.trimEnd() + " >&2\n",
			f.bytes + "printf 'extra diagnostic' >&2\n",
			f.bytes.replace("\\n'", "'") + "printf '\\n' >&2\n",
		]) {
			const bad = runInstall(prepare(f, body), f, ["--version", floor]);
			expect(bad.status, output(bad)).toBe(1);
			expect(output(bad)).toContain("did not report a valid RightNow version");
			expect(output(bad)).not.toContain("extra diagnostic");
			unchanged(f);
		}
	}, 30_000);

	itSigns("checks both signed hashes before running the new file or replacing old notices", () => {
		const f = fixture();
		previous(f);
		for (const file of [artifact, notices]) {
			const script = prepare(f, f.bytes.replace("#!/bin/sh\n", "#!/bin/sh\n: >new-ran\n"));
			writeFileSync(path.join(f.mirror, file), "#!/bin/sh\n: >new-ran\n");
			const bad = runInstall(script, f, ["--version", floor]);
			expect(bad.status, output(bad)).toBe(1);
			expect(output(bad)).toContain("checksum mismatch on " + file);
			expect(existsSync(path.join(f.root, "new-ran"))).toBe(false);
			unchanged(f);
		}
	}, 20_000);

	for (const linked of [true, false]) {
		const check = linked ? itPosix : itSigns;
		check("never reads or replaces a " + (linked ? "link" : "named pipe") + ", even with a matching pin", () => {
			const f = fixture();
			const script = prepare(f);
			const dest = path.join(f.install, "rightnow");
			const target = path.join(f.root, "untouched");
			// Git Bash and the native Windows filesystem have different
			// representations for a FIFO. Ask the installer shell about it.
			const pipe = (cmd: string) => spawnSync(shell, ["-c", cmd], {
				cwd: f.root, env: cleanedEnv(f.root), timeout: 5_000, windowsHide: true,
			}).status;
			writeFileSync(target, f.bytes);
			if (linked) symlinkSync(target, dest);
			else expect(pipe("mkfifo installed/rightnow && test -p installed/rightnow")).toBe(0);
			for (const args of [[], ["--version", floor]]) {
				const bad = runInstall(script, f, args);
				expect(bad.status, output(bad)).toBe(1);
				expect(output(bad)).toContain("must be a regular file");
				if (linked) expect(lstatSync(dest).isSymbolicLink()).toBe(true);
				else expect(pipe("test -p installed/rightnow")).toBe(0);
				expect(readFileSync(target, "utf8")).toBe(f.bytes);
				expect(existsSync(path.join(f.install, notices))).toBe(false);
			}
		}, 40_000);
	}
});

describe("test-pinned installer over a file:/// mirror", () => {
	itSigns("installs a signed artifact and replaces nothing on a checksum mismatch", () => {
		// install
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		const script = signSums(f);
		const result = runInstall(script, f);
		expect(result.status, output(result)).toBe(0);
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
		expect(output(result)).toMatch(/^ {2}[+\u2713] Signature verified$/mu);
		// A mirror is named, and with no version asked for, the program's own answer stands beside its place.
		expect(output(result)).toMatch(/^RightNow CLI\n {2}From file:\/\/\/.*\/mirror\n/mu);
		expect(output(result)).toContain(` Installed ${floor}   ${printedPath(path.join(f.install, "rightnow"))}\n`);
		expect(readdirSync(path.join(f.root, "temp"))).toEqual([]);

		// tamper: SHA256SUMS changed after signing
		const f2 = fixture();
		writeMirror(f2, "rightnow-linux-x64", f2.bytes);
		signSums(f2);
		writeFileSync(path.join(f2.mirror, "SHA256SUMS"), `deadbeef  rightnow-linux-x64\n`);
		writeFileSync(path.join(f2.install, "rightnow"), "previous binary");
		const result2 = runInstall(path.join(f2.root, "install-pinned.sh"), f2);
		expect(result2.status).toBe(1);
		expect(output(result2)).toContain("SIGNATURE VERIFICATION FAILED");
		expect(readFileSync(path.join(f2.install, "rightnow"), "utf8")).toBe("previous binary");
	});
});

// PATH as the installer sees it: `first` (when given), then the install folder, then this machine's own.
const pathEnv = (f: Fixture, first?: string): Record<string, string> => {
	return { [KEY]: [...(first ? [first] : []), f.install, ...BARE].join(path.delimiter) };
};

// The one place that holds the whole screen.
itSigns("a good run on the PATH says what was checked, where rightnow is and what to type next, and an update what it replaced", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	writeFileSync(path.join(f.mirror, "latest"), floor + "\n");
	const script = signSums(f);
	const screen = (mark: string, was: string[] = []): string => [
		"",
		`RightNow CLI ${floor}`,
		"",
		"  Downloading rightnow-linux-x64",
		`  ${mark} Signature verified`,
		`  ${mark} Installed   ${printedPath(path.join(f.install, "rightnow"))}`,
		...was,
		"",
		`${mark} RightNow ${floor} is installed. Its signature was checked.`,
		"",
		"  Next, type:  rightnow",
		"",
	].join("\n");
	const said = (locale: string): string => {
		const result = runHttpsInstall(f, { ...pathEnv(f), LC_ALL: locale }, { official: true, script });
		expect(result.status, output(result)).toBe(0);
		return output(result);
	};
	expect(said("C")).toBe(screen("+"));
	// The check mark only where the locale is UTF-8. What stood there is read from the notices beside it.
	for (const [version, words] of [["0.9.1", "Updated from 0.9.1"], ["999.0.0-rc.1", "Replaced 999.0.0-rc.1"]]) {
		writeFileSync(path.join(f.install, "THIRD-PARTY-NOTICES.txt"), ourNotices(version!));
		expect(said("C.UTF-8")).toBe(screen("\u2713", [`    ${words}`]));
	}
	for (const none of [`rightnow ${floor}: third-party notices\n`, "rightnow 1.2.3 of somebody else\n"]) {
		writeFileSync(path.join(f.install, "THIRD-PARTY-NOTICES.txt"), none);
		expect(said("C")).toBe(screen("+"));
	}
}, 60_000);

// A shell runs a script from a pipe as its lines arrive. Whatever is missing at its end, nothing of it may run: no request,
// no folder, no word on the screen that sounds like done. The whole of it, through the same pipe, installs.
itSigns("of a download that broke off nothing runs, wherever it broke, and the whole one installs", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	const whole = readFileSync(signSums(f));
	// The downloader stands in the shell itself (runHttpsInstall says why), before the script and in the same pipe.
	const curl = Buffer.from('curl() { for a; do url="$a"; done; printf "%s\\n" "$url" >>fetched; f="mirror/${url##*/}"; [ -f "$f" ] || return 22; cat "$f"; }\n');
	const piped = (as: string[], script: Buffer): ReturnType<typeof spawnSync> =>
		spawnSync(shell, ["-c", 'exec "$@"', "sh", ...as, "-s", "--", "--target", "linux-x64", "--version", floor],
			{ cwd: f.root, env: cleanedEnv(f.root), input: Buffer.concat([curl, script]), encoding: "utf8", windowsHide: true, timeout: 30_000 });
	// Every start of a shell is slow on Windows, where sh is bash: fewer of both there.
	const [shellNames, closing, spread] = process.platform === "win32" ? [["sh", "dash"], 24, 6] as const : [["sh", "dash", "bash", "busybox sh"], 60, 60] as const;
	const shells = shellNames.map((name) => name.split(" "))
		.filter(([name]) => spawnSync(shell, ["-c", 'command -v "$1"', "sh", name!], { windowsHide: true }).status === 0);
	// Each byte of the last lines, where a call without its options could stand, the last twenty line ends, and places
	// spread over the whole file, each with the end of its line.
	const ends = [...whole.entries()].filter(([, byte]) => byte === 10).map(([at]) => at + 1);
	const cuts = new Set(ends.slice(-20));
	for (let left = 1; left <= closing; left++) cuts.add(whole.length - left);
	for (let i = 1; i <= spread; i++) {
		const at = Math.floor((i * whole.length) / (spread + 1));
		cuts.add(at).add(ends.find((end) => end > at)!);
	}
	const files = (): string[] => readdirSync(f.root, { recursive: true }).map(String).sort();
	const before = files();
	for (const as of shells) {
		for (const cut of cuts) {
			const result = piped(as, whole.subarray(0, cut));
			const where = `${as.join(" ")}, ${whole.length - cut} bytes missing: ${output(result)}`;
			expect(result.stdout, where).toBe("");
			expect(files(), where).toEqual(before);
		}
		const result = piped(as, whole);
		expect(result.status, output(result)).toBe(0);
		expect(output(result)).toContain(`RightNow CLI ${floor}\n`);
		expect(output(result)).toContain(` RightNow ${floor} is installed. Its signature was checked.\n`);
		expect(readFileSync(path.join(f.root, "home/.local/bin/rightnow"), "utf8")).toBe(f.bytes);
		expect(existsSync(path.join(f.root, "fetched"))).toBe(true);
		rmSync(path.join(f.root, "home/.local"), { recursive: true });
		rmSync(path.join(f.root, "fetched"));
	}
}, 180_000);

// From the line with "is installed." on.
const endOf = (text: string): string => {
	const at = text.indexOf(` RightNow ${floor} is installed.`);
	expect(at, text).toBeGreaterThan(0);
	return text.slice(text.lastIndexOf("\n", at) + 1);
};

itSigns("off the PATH the next step is the full path, and a script is shown the line for the PATH and asked nothing", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	const script = signSums(f);
	const result = runInstall(script, f, [], { SHELL: "/bin/bash" }, "y\n");
	expect(result.status, output(result)).toBe(0);
	const text = output(result), folder = printedPath(f.install);
	expect(endOf(text)).toBe([
		`+ RightNow ${floor} is installed. Its signature was checked.`,
		"",
		"  To type only rightnow in every new terminal, this line goes into ~/.bashrc:",
		`  export PATH='${folder}':"$PATH"`,
		"  Back again: delete that line.",
		"",
		`  Next, type:  ${folder}/rightnow`,
		"",
	].join("\n").replace(/^\+/u, text.includes("\u2713") ? "\u2713" : "+"));
	expect(readdirSync(path.join(f.root, "home"))).toEqual([]);
	// These stand in `rightnow --help`, `rightnow login --help` and `rightnow mcp --help`.
	expect(text).not.toMatch(/mcpServers|--request|RIGHTNOW_TOKEN|kit steps|[0-9a-f]{64}/u);
	expect(text).not.toMatch(/[;\u2013\u2014]/u);
	// A folder whose name a shell would split is quoted, and the line runs as printed.
	const odd = runInstall(script, f, ["--install-dir", "it's a folder"]);
	expect(odd.status, output(odd)).toBe(0);
	const line = /^ {2}Next, type: {2}(.+)$/mu.exec(output(odd))![1]!;
	expect(line).toEndWith("/it'\\''s a folder/rightnow'");
	const ran = spawnSync(shell, ["-c", line], { cwd: f.root, encoding: "utf8", windowsHide: true, timeout: 15_000 });
	expect(ran.stdout, ran.stderr).toBe(`rightnow ${floor}\n`);
}, 30_000);

// A first command that ends with an error is the worst welcome: the next step of both installers is the bare name.
it("rightnow alone, the next step of both installers, ends well", () => {
	const env = cleanedEnv(fixture().root);
	const r = spawnSync(process.execPath, ["--no-env-file", "src/main.ts"], { env: { ...env, USERPROFILE: env.TEMP, APPDATA: env.TEMP, LOCALAPPDATA: env.TEMP, XDG_CONFIG_HOME: env.TEMP }, encoding: "utf8", windowsHide: true, timeout: 30_000 });
	expect(r.status, r.stdout + r.stderr).toBe(0);
	expect(r.stdout).toContain("rightnow");
}, 30_000);

describe("the question before a line goes into the shell's file", () => {
	const LINE = 'export PATH="$HOME/.local/bin:$PATH"';
	const DONE = `RightNow ${floor} is installed. Its signature was checked.`;
	const shown = (file = "~/.bashrc", line = LINE): string => `\n\n  To type only rightnow in every new terminal, this line goes into ${file}:\n  ${line}\n  Back again: delete that line.\n`;
	const NEXT = "\n  Next, type:  ~/.local/bin/rightnow\n", NEW = "  In a new terminal, rightnow is enough.\n", ASK = "Write it? [y/N] ";

	// A person at a terminal, on every platform: only the looks at the terminal are answered for the script, and what the
	// person types comes through stdin. The last test here has a real terminal.
	const seated = (f: Fixture): string => {
		const script = signSums(f);
		let text = readFileSync(script, "utf8");
		for (const [from, to] of [
			['\t[ "$live" = yes ] && [ -t 2 ] || return 1\n\tif [ ! -t 0 ]; then', "\tif false; then"],
			["\tif [ -t 0 ]; then\n\t\tIFS= read", "\tif true; then\n\t\tIFS= read"],
		] as const) {
			expect(text.split(from)).toHaveLength(2);
			text = text.replace(from, () => to);
		}
		writeFileSync(script, text);
		return script;
	};
	const sit = (name = "home", artifact = "rightnow-linux-x64") => {
		const f = fixture();
		writeMirror(f, artifact, f.bytes);
		const script = seated(f), dir = path.join(f.root, name);
		mkdirSync(dir, { recursive: true });
		const home = printedPath(dir);
		return {
			f, dir, script,
			install: (answer: string, env: Record<string, string> = {}, extra: string[] = [], from = script): string => {
				const r = runInstall(from, f, ["--install-dir", `${home}/.local/bin`, ...extra], { HOME: home, SHELL: "/bin/bash", LC_ALL: "C", ...env }, answer);
				expect(r.status, output(r)).toBe(0);
				return endOf(output(r)).slice(2);
			},
			// What a line does in a shell of this home. It goes there in a variable: Git Bash expands a ~ among its own
			// arguments before it reads them as a line.
			types: (line: string): string => {
				const r = spawnSync(shell, ["-c", 'eval "$RN_TEST_LINE"'], { cwd: f.root, env: { ...cleanedEnv(f.root), HOME: home, RN_TEST_LINE: line }, encoding: "utf8", windowsHide: true, timeout: 15_000 });
				return r.stdout + r.stderr;
			},
			read: (file = ".bashrc"): string | null => existsSync(path.join(dir, file)) ? readFileSync(path.join(dir, file), "utf8") : null,
		};
	};

	itSigns("y writes the line that is shown, once, and both the next step and the bare name in a new terminal work", () => {
		const s = sit();
		writeFileSync(path.join(s.dir, ".bashrc"), "alias a=b");
		expect(s.install("y\n")).toBe(DONE + shown() + ASK + NEXT + NEW);
		expect(s.read()).toBe(`alias a=b\n${LINE}\n`);
		expect(s.types("~/.local/bin/rightnow")).toBe(`rightnow ${floor}\n`);
		expect(s.types('. "$HOME/.bashrc"; rightnow')).toBe(`rightnow ${floor}\n`);
		// It stands there now: no question, and it is not written twice.
		expect(s.install("y\n")).toBe(DONE + "\n" + NEXT + NEW);
		expect(s.read()).toBe(`alias a=b\n${LINE}\n`);
		// So does the line that installers before this one showed.
		const older = sit();
		const before = `export PATH='${printedPath(older.dir)}/.local/bin':"$PATH"\n`;
		writeFileSync(path.join(older.dir, ".bashrc"), before);
		expect(older.install("y\n")).toBe(DONE + "\n" + NEXT + NEW);
		expect(older.read()).toBe(before);
	}, 60_000);

	itSigns("beside another program the same question stands under the line that puts ours first, and y makes it true", () => {
		const s = sit(), theirs = path.join(s.dir, ".local", "bin", "rightnow"), own = ".local/share/rightnow-cli/bin", line = `export PATH="$HOME/${own}:$PATH"`;
		mkdirSync(path.dirname(theirs), { recursive: true });
		writeFileSync(theirs, "#!/bin/sh\necho other\n", { mode: 0o755 });
		writeFileSync(path.join(s.dir, ".bashrc"), `${LINE}\n`);
		const install = (answer: string): string => {
			const r = runInstall(s.script, s.f, [], { HOME: printedPath(s.dir), SHELL: "/bin/bash", LC_ALL: "C" }, answer, "");
			expect(r.status, output(r)).toBe(0);
			return endOf(output(r)).slice(2);
		};
		const asked = `\n\n  Another program named rightnow was left alone:  ${printedPath(theirs)}\n  RightNow is at:  ${printedPath(path.join(s.dir, own, "rightnow"))}\n  To type only rightnow, run this here and add it to ~/.bashrc:  ${line}\n  Back again: delete that line.\n`;
		const next = `\n  Next, type:  ~/${own}/rightnow\n`;
		expect(install("n\n")).toBe(DONE + asked + ASK + next);
		expect(s.read()).toBe(`${LINE}\n`);
		expect(s.types('. "$HOME/.bashrc"; rightnow')).toBe("other\n");
		expect(install("y\n")).toBe(DONE + asked + ASK + next + NEW);
		expect(s.read()).toBe(`${LINE}\n${line}\n`);
		expect(s.types('. "$HOME/.bashrc"; rightnow')).toBe(`rightnow ${floor}\n`);
		expect(s.types(`~/${own}/rightnow`)).toBe(`rightnow ${floor}\n`);
		// It stands there now: no question, and it is not written twice.
		expect(install("y\n")).toBe(DONE + "\n" + next + NEW);
		expect(s.read()).toBe(`${LINE}\n${line}\n`);
		expect(readFileSync(theirs, "utf8")).toBe("#!/bin/sh\necho other\n");
	}, 60_000);

	itSigns("Enter, n, any other word and no answer at all write nothing", () => {
		const s = sit();
		for (const answer of ["\n", "n\n", "no\n", "yy\n", "y; touch x\n", "$(touch x)\n"]) expect(s.install(answer)).toBe(DONE + shown() + ASK + NEXT);
		expect(s.install("")).toBe(DONE + shown() + ASK + "\n" + NEXT);
		expect(s.read()).toBeNull();
		expect(existsSync(path.join(s.f.root, "x"))).toBe(false);
		writeFileSync(path.join(s.dir, ".bashrc"), "mine\n");
		s.install("\n");
		expect(s.read()).toBe("mine\n");
		expect(s.install("YES\n")).toEndWith(NEXT + NEW);
		expect(s.read()).toBe(`mine\n${LINE}\n`);
	}, 90_000);

	itSigns("a coding agent, an editor and CI are asked nothing, whichever mark is set", () => {
		const s = sit();
		for (const env of [{ CLAUDECODE: "1" }, { CI: "true" }] as Record<string, string>[]) expect(s.install("y\n", env)).toBe(DONE + shown() + NEXT);
		expect(s.read()).toBeNull();
		// Every mark that the CLI reads, an empty one too.
		const person = /^person_here\(\) \{\n[\s\S]*?\n\}$/mu.exec(readFileSync(s.script, "utf8"))![0];
		const asked = (env: string): string => `(${env}; if person_here; then echo asked; else echo quiet; fi)`;
		const envs = [...MARKS.map((m) => `export ${m}=`), "export TERM_PROGRAM=vscode", "export CI=1", "export CI=yes", "export GITHUB_ACTIONS=true", "export GITLAB_CI=true", "export BUILDKITE=true"];
		const people = [":", "export CI=", "export CI=0", "export CI=False", "export TERM_PROGRAM=iTerm.app", "export GITHUB_ACTIONS=false"];
		expect(MARKS.length).toBeGreaterThan(10);
		expect(s.types([person, ...[...envs, ...people].map(asked)].join("\n")).trim().split("\n")).toEqual([...envs.map(() => "quiet"), ...people.map(() => "asked")]);
	}, 60_000);

	itSigns("a home folder's name never becomes code, in the file or in the next step", () => {
		for (const name of ["a home", "it's home", "home $(touch x)`touch y`", ...(process.platform === "win32" ? [] : ['home "; touch x; "'])]) {
			const s = sit(name);
			expect(s.install("y\n")).toBe(DONE + shown() + ASK + NEXT + NEW);
			expect(s.read()).toBe(LINE + "\n");
			expect(s.types("~/.local/bin/rightnow")).toBe(`rightnow ${floor}\n`);
			expect(s.types('. "$HOME/.bashrc"; rightnow')).toBe(`rightnow ${floor}\n`);
			for (const made of ["x", "y"]) for (const at of [s.f.root, s.dir]) expect(existsSync(path.join(at, made))).toBe(false);
		}
		// Nor does a folder's that was named by hand, outside the home.
		const s = sit(), folder = "it's $(touch x) `touch y`";
		const text = s.install("y\n", {}, ["--install-dir", folder]);
		const quoted = `${printedPath(s.f.root)}/it'\\''s $(touch x) \`touch y\``;
		expect(text).toBe(DONE + shown("~/.bashrc", `export PATH='${quoted}':"$PATH"`) + ASK + `\n  Next, type:  '${quoted}/rightnow'\n` + NEW);
		expect(s.read()).toBe(`export PATH='${quoted}':"$PATH"\n`);
		expect(s.types('. "$HOME/.bashrc"; rightnow')).toBe(`rightnow ${floor}\n`);
		expect(s.types(`'${quoted}/rightnow'`)).toBe(`rightnow ${floor}\n`);
		for (const made of ["x", "y"]) expect(existsSync(path.join(s.f.root, made))).toBe(false);
	}, 120_000);

	itPosix("a folder that a PATH cannot hold gets no line and no question", () => {
		for (const name of ["a:home", "a\nhome", "a\u001b[31mhome"]) {
			const s = sit(name);
			expect(s.install("y\n")).toBe(DONE + "\n" + NEXT);
			expect(s.read()).toBeNull();
		}
	}, 60_000);

	itSigns("each shell gets its own file, and only where that file is sure is it written", () => {
		const zsh = sit();
		expect(zsh.install("y\n", { SHELL: "/usr/bin/zsh" })).toBe(DONE + shown("~/.zshrc") + ASK + NEXT + NEW);
		expect(zsh.read(".zshrc")).toBe(LINE + "\n");
		const s = sit(), folder = `${printedPath(s.dir)}/.local/bin`;
		expect(s.install("y\n", { SHELL: "/usr/bin/zsh", ZDOTDIR: "/somewhere/else" })).toBe(DONE + shown("$ZDOTDIR/.zshrc") + NEXT);
		expect(s.install("y\n", { SHELL: "/usr/bin/fish" })).toBe(DONE + shown("~/.config/fish/config.fish", `fish_add_path '${folder}'`).replace("  Back again: delete that line.\n", "") + NEXT);
		// fish reads a backslash between single quotes, so both marks take one.
		expect(s.install("y\n", { SHELL: "/usr/bin/fish" }, ["--install-dir", "it's $(touch x)"])).toContain(`\n  fish_add_path '${printedPath(s.f.root)}/it\\'s $(touch x)'\n\n  Next, type:`);
		for (const other of ["/bin/ksh", "/opt/some shell"]) expect(s.install("y\n", { SHELL: other })).toBe(DONE + shown("~/.profile") + NEXT);
		expect(readdirSync(s.dir)).toEqual([".local"]);
		expect(existsSync(path.join(s.f.root, "x"))).toBe(false);
		// bash on a Mac reads only the first of three files, so the one that is there already takes the line.
		const mac = sit("home", "rightnow-darwin-arm64");
		writeFileSync(path.join(mac.dir, ".profile"), "mine\n");
		expect(mac.install("y\n", {}, ["--target", "darwin-arm64"])).toBe(DONE + shown("~/.profile") + ASK + NEXT + NEW);
		expect(mac.read(".profile")).toBe(`mine\n${LINE}\n`);
		const fresh = sit("home", "rightnow-darwin-arm64");
		fresh.install("y\n", {}, ["--target", "darwin-arm64"]);
		expect(fresh.read(".bash_profile")).toBe(LINE + "\n");
	}, 120_000);

	itSigns("a file of another user, a folder in its place and a link are not touched, and nothing is asked", () => {
		const s = sit();
		const foreign = path.join(s.f.root, "somebody.sh");
		writeFileSync(foreign, `id() { echo 4242424; }\n. ${quote(shellPath(s.script))}\n`);
		writeFileSync(path.join(s.dir, ".bashrc"), "theirs\n");
		expect(s.install("y\n", {}, [], foreign)).toBe(DONE + shown() + NEXT);
		expect(s.read()).toBe("theirs\n");
		rmSync(path.join(s.dir, ".bashrc"));
		expect(s.install("y\n", {}, [], foreign)).toBe(DONE + shown() + NEXT);
		expect(s.read()).toBeNull();
		mkdirSync(path.join(s.dir, ".bashrc"));
		expect(s.install("y\n")).toBe(DONE + shown() + NEXT);
		expect(readdirSync(path.join(s.dir, ".bashrc"))).toEqual([]);
		if (process.platform === "win32") return;
		rmSync(path.join(s.dir, ".bashrc"), { recursive: true });
		const kept = path.join(s.f.root, "kept");
		writeFileSync(kept, "kept\n");
		symlinkSync(kept, path.join(s.dir, ".bashrc"));
		expect(s.install("y\n")).toBe(DONE + shown() + NEXT);
		expect(readFileSync(kept, "utf8")).toBe("kept\n");
	}, 90_000);

	it.skipIf(process.platform === "win32" || !hasEd25519)("at a real terminal the answer comes from it, also where the script itself comes through a pipe", async () => {
		const at = async (road: string, answer: string, env: Record<string, string> = {}) => {
			const f = fixture();
			writeMirror(f, "rightnow-linux-x64", f.bytes);
			const script = quote(signSums(f)), home = path.join(f.root, "home");
			const args = `--target linux-x64 --base-url ${quote("file://" + encodeURI(f.mirror))} --install-dir ${quote(home + "/.local/bin")}`;
			const line = { file: `sh ${script} ${args}`, pipe: `cat ${script} | sh -s -- ${args}`, script: `sh ${script} ${args} </dev/null` }[road]!;
			let screen = "", answered = false;
			const p = Bun.spawn([shell, "-c", line], {
				cwd: f.root, env: { ...cleanedEnv(f.root), TERM: "xterm", NO_COLOR: "1", LC_ALL: "C", SHELL: "/bin/bash", ...env },
				terminal: { cols: 200, rows: 40, data: (t, d) => {
					screen += new TextDecoder().decode(d);
					if (!answered && screen.includes(ASK)) { answered = true; t.write(answer); }
				} },
			});
			const code = await p.exited;
			p.terminal?.close();
			expect(code, screen).toBe(0);
			const file = path.join(home, ".bashrc");
			return { end: endOf(screen.replaceAll("\r", "")).slice(2), wrote: existsSync(file) ? readFileSync(file, "utf8") : null };
		};
		for (const road of ["file", "pipe"]) {
			expect(await at(road, "y\n")).toEqual({ end: DONE + shown() + ASK + "y\n" + NEXT + NEW, wrote: LINE + "\n" });
			expect(await at(road, "n\n")).toEqual({ end: DONE + shown() + ASK + "n\n" + NEXT, wrote: null });
			expect(await at(road, "\n")).toEqual({ end: DONE + shown() + ASK + "\n" + NEXT, wrote: null });
			expect(await at(road, "y\n", { CLAUDECODE: "1" })).toEqual({ end: DONE + shown() + NEXT, wrote: null });
		}
		expect(await at("script", "y\n")).toEqual({ end: DONE + shown() + NEXT, wrote: null });
	}, 120_000);
});

describe("the release floor", () => {
	it("a pinned release older than the floor is refused before anything is downloaded", () => {
		const f = fixture();
		const run = runHttpsInstall(f, {}, { official: true, args: ["--version", "0.1.2"] });
		expect(run.status).toBe(1);
		expect(run.stderr).toContain("0.1.2 is older than");
		expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
		expect(readdirSync(f.install)).toEqual([]);
	});

	it("no error text tells a person how to skip the signature check", () => {
		const text = readFileSync(shippedScript, "utf8");
		const shown = text.split("\n").filter((line) => /^\s*"/.test(line) || /\bdie\b/.test(line));
		expect(shown.filter((line) => line.includes("RIGHTNOW_ALLOW_UNSIGNED=1"))).toEqual([]);
	});
});

// An older, unrelated program is also named rightnow (the Python package rightnow-cli 1.x). Its installer wrote a bash
// wrapper into ~/.local/bin, this installer's default folder, and pip writes a launcher of its module rightnow_cli. Such a
// launcher at the install path is set aside, never deleted. Any other program is never touched, wherever it stands: ours
// then goes into a folder of its own, and the last lines name both and the line that puts ours first.
describe("another program named rightnow", () => {
	const OLDER_WRAPPER = '#!/bin/bash\nsource "/home/u/.rightnow-venv/bin/activate"\nexec rightnow "$@"\n';
	const OLDER_PIP = "#!/usr/bin/python3\n# -*- coding: utf-8 -*-\nimport re\nimport sys\nfrom rightnow_cli.cli_minimal import main\nif __name__ == '__main__':\n    sys.exit(main())\n";
	for (const [name, older] of [["its bash wrapper", OLDER_WRAPPER], ["a pip launcher of it", OLDER_PIP]] as const) {
		itSigns(`${name} at the install path is set aside beside it, unchanged, and the new binary takes the name`, () => {
			const f = fixture();
			writeMirror(f, "rightnow-linux-x64", f.bytes);
			writeFileSync(path.join(f.install, "rightnow"), older);
			const result = runInstall(signSums(f), f, ["--version", floor], pathEnv(f));
			expect(result.status, output(result)).toBe(0);
			expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
			expect(readFileSync(path.join(f.install, "rightnow.older"), "utf8")).toBe(older);
			expect(output(result)).toContain(`\nThe old Python package rightnow-cli 1.x was set aside, unchanged:  ${printedPath(path.join(f.install, "rightnow"))}.older\n`);
			expect(output(result)).not.toContain("was left alone");
		});
	}

	itSigns("--login signs in with the very program that was just placed, by its path, also behind another program of that name", () => {
		const signs = `#!/bin/sh
# ${OURS}
if [ "\${1:-}" = login ]; then
  [ -z "\${BUN_OPTIONS+x}\${BUN_BE_BUN+x}\${RIGHTNOW_INSTALL_COPY+x}" ] || exit 8
  printf 'SIGNS IN %s\\n' "$0"; exit 7
fi
printf 'rightnow ${floor}\\n'
`;
		const go = (flags: string[], env: Record<string, string>, bytes = signs) => {
			const f = fixture(), home = path.join(f.root, "home"), usual = path.join(home, ".local", "bin"), own = path.join(home, ".local", "share", "rightnow-cli", "bin");
			writeMirror(f, "rightnow-linux-x64", bytes);
			mkdirSync(usual, { recursive: true });
			writeFileSync(path.join(usual, "rightnow"), "#!/bin/sh\necho THE OTHER ONE\n", { mode: 0o755 });
			const r = runInstall(signSums(f), f, ["--version", floor, ...flags], { ...pathEnv(f, usual), ...env }, "", "");
			return { status: r.status, said: output(r), ours: shellPath(path.join(own, "rightnow")), left: readdirSync(path.join(f.root, "temp")) };
		};
		for (const [flags, env] of [[["--login"], {}], [[], { RIGHTNOW_LOGIN: "1" }]] as const) {
			const r = go([...flags], { ...env, BUN_BE_BUN: "1", BUN_OPTIONS: "--preload ./absent.ts", RIGHTNOW_INSTALL_COPY: "stale" });
			// The sign-in's own end is the installer's, and nothing of the install stays behind.
			expect([r.status, r.left], r.said).toEqual([7, []]);
			expect(r.said).toContain(`SIGNS IN ${r.ours}\n`);
			expect(r.said).not.toMatch(/THE OTHER ONE|Next, type/);
		}
		// Nobody is sent to a sign-in who did not ask for one, by another word than 1, or after a failure.
		for (const env of [{}, { RIGHTNOW_LOGIN: "0" }, { RIGHTNOW_LOGIN: "true" }]) {
			const r = go([], env as Record<string, string>);
			expect(r.status, r.said).toBe(0);
			expect(r.said).toContain("Next, type");
			expect(r.said).not.toMatch(/SIGNS IN|Signing in/);
		}
		const fell = go(["--login"], {}, signs.replace(`rightnow ${floor}`, "rightnow 0.0.1"));
		expect(fell.status).not.toBe(0);
		expect(fell.said).not.toMatch(/SIGNS IN|Signing in|THE OTHER ONE/);
	}, 60_000);
	const connectInstall = (version = floor) => {
		const f = fixture(), usual = path.join(f.root, "home/.local/bin"), other = path.join(usual, "rightnow");
		mkdirSync(usual, { recursive: true });
		writeFileSync(other, "#!/bin/sh\necho THE OTHER ONE\n", { mode: 0o755 });
		writeMirror(f, "rightnow-linux-x64", `#!/bin/sh
# ${OURS}
if [ "\${1:-}" = connect ]; then
  [ -z "\${BUN_OPTIONS+x}\${BUN_BE_BUN+x}\${RIGHTNOW_INSTALL_COPY+x}" ] || exit 8
  printf '%s\\000' "$@" >"$HOME/connect-args"
  printf 'CONNECT %s\\n' "$0"
  [ -t 0 ] && IFS= read -r reply && [ "$reply" = here ] || exit 9
  exit 7
fi
printf 'rightnow ${version}\\n'
`);
		return { f, script: signSums(f), env: pathEnv(f, usual), other, ours: shellPath(path.join(f.root, "home/.local/share/rightnow-cli/bin/rightnow")) };
	};
	it("refuses unknown words, actions and malformed connect options before downloading", () => {
		const f = fixture();
		const refused = (args: string[], why: string) => {
			const r = runInstall(shippedScript, f, args);
			expect(r.status, output(r)).toBe(1);
			expect(output(r).trim(), JSON.stringify(args)).toBe("rightnow install: " + why);
			expect(readdirSync(f.install)).toEqual([]);
		};
		refused(["--", "--connect", "private-value"], "Use -- only after --connect.");
		refused(["--install-dir", "--"], "--install-dir needs a path.");
		refused(["--connect", "--unknown=private-value", "--"], "unknown option: --unknown\n  Run with --help to see what this accepts.");
		const tail = ["--connect", "--"];
		const only = "--connect takes only: --hours, --until, --between, --weekend, --model, --fetch-model, --revision, --disk-gb, --gpus, --ask-each.";
		for (const option of ["--stop", "--go", "--not-now", "--remove-python", "--force", "--agreed", "--status", "--watch", "--show"]) {
			const why = option + " can't be handed on here. Run rightnow connect " + option + " yourself.";
			refused([...tail, option], why);
			refused([...tail, "--model", "private-value", option + "=private-value"], why);
		}
		for (const word of ["--json", "--future=private-value", "--HOURS", "--hours --until", "--", "--yes", "-y", "private-value", "Y", " \tYeS\n"]) {
			refused([...tail, "--ask-each", word], only);
		}
		for (const words of [["--hours"], ["--hours="], ["--hours", ""], ["--hours", "--stop"], ["--hours", "--model=private-value"]]) {
			refused([...tail, ...words], "--hours needs a value.");
		}
		refused([...tail, "--hours=4", "--hours", "8"], "Give --hours only once.");
		refused([...tail, "--ask-each", "--hours=4", "--ask-each"], "Give --ask-each only once.");
		refused([...tail, "--ask-each=private-value"], "--ask-each takes no value.");
		refused([...tail, "--ask-each="], "--ask-each takes no value.");
		refused([...tail, "--model", "private-value", "another-value"], only);
		for (const word of ["Y", "yes", " \tYeS\n"]) {
			refused([...tail, "--model", word], "--model can't take an answer here.");
			refused([...tail, "--model=" + word], "--model can't take an answer here.");
		}
	}, 30_000);
	for (const ci of [true, false]) itSigns(`--connect with ${ci ? "CI" : "no terminal and no agent"} ends with directions and never starts connect`, () => {
		const { f, script, env } = connectInstall();
		const tail = ci ? ["--", "--model=private-value", "--hours=4", "--until", "noon", "--between=18:00-08:00", "--weekend", "same",
			"--fetch-model", "org/name", "--revision=one", "--disk-gb", "8", "--gpus=0,1", "--ask-each"] : [];
		const r = runInstall(script, f, ["--version", floor, "--connect", ...tail], { ...env, ...(ci && { CI: "true" }) }, "", "");
		expect(r.status, output(r)).toBe(0);
		expect(output(r)).toContain("Downloading rightnow-linux-x64, 0 s so far.");
		expect(output(r)).toContain("Nothing was offered.");
		expect(output(r)).toContain("~/.local/share/rightnow-cli/bin/rightnow connect");
		expect(output(r)).not.toMatch(/CONNECT |THE OTHER ONE|Next, type|Signing in|about a minute|private-value/);
		expect(readdirSync(path.join(f.root, "temp"))).toEqual([]);
	});
	itPosix("--connect keeps each argument and the keyboard for the checked file, even through a pipe behind another rightnow", async () => {
		for (const mode of ["person", "pipe", "CI", "wrong version"]) {
			const { f, script, env, other, ours } = connectInstall(mode === "wrong version" ? "0.0.1" : floor);
			const words = [
				"--hours", "4", "--until=noon", "--between", "18:00-08:00", "--weekend=same", "--ask-each",
				"--model", "private folder's \"copy\" $(touch dollar-ran) `touch tick-ran` $HOME * ;",
				"--fetch-model=--stop=still-data", "--revision", "one\ttwo\r\x1b\\x1B\x7f\u009b\u202e\u200b\u2066\n", "--disk-gb=8", "--gpus", "0,1",
			];
			const shown = "'--hours' '4' '--until=noon' '--between' '18:00-08:00' '--weekend=same' '--ask-each'" +
				" '--model' 'private folder'\\''s \"copy\" $(touch dollar-ran) `touch tick-ran` $HOME * ;'" +
				" '--fetch-model=--stop=still-data' '--revision' 'one\\x09two\\x0D\\x1B\\\\x1B\\x7F\\x9B\\xE2\\x80\\xAE\\xE2\\x80\\x8B\\xE2\\x81\\xA6\\x0A' '--disk-gb=8' '--gpus' '0,1'";
			const pipe = path.join(f.root, "pipe.sh");
			writeFileSync(pipe, `cat ${quote(script)} | sh -s -- "$@"\n`);
			const args = ["--target", "linux-x64", "--base-url", "file://" + encodeURI(f.mirror), "--version", floor, "--connect"];
			if (mode === "pipe") args.push("--", ...words);
			let screen = "", answered = false;
			const child = Bun.spawn([shell, mode === "pipe" ? pipe : script, ...args], {
				cwd: f.root, env: { ...cleanedEnv(f.root), ...env, TERM: "xterm", NO_COLOR: "1", BUN_BE_BUN: "1",
					BUN_OPTIONS: "--preload ./absent.ts", RIGHTNOW_INSTALL_COPY: "stale", ...(mode === "CI" && { CI: "true" }) },
				terminal: { cols: 200, rows: 40, data: (t, d) => {
					screen += new TextDecoder().decode(d);
					if (!answered && screen.includes("CONNECT ")) { answered = true; t.write("here\n"); }
				} },
			});
			const status = await child.exited;
			child.terminal?.close();
			expect(screen).not.toMatch(/THE OTHER ONE|Next, type|Write it\?/);
			for (const name of ["dollar-ran", "tick-ran"]) expect(existsSync(path.join(f.root, name))).toBe(false);
			expect(readFileSync(other, "utf8")).toBe("#!/bin/sh\necho THE OTHER ONE\n");
			const received = path.join(f.root, "home/connect-args");
			if (mode === "person" || mode === "pipe") {
				expect(status, screen).toBe(7);
				const running = "  Running  ~/.local/share/rightnow-cli/bin/rightnow connect" + (mode === "pipe" ? " " + shown : "");
				expect(screen.replaceAll("\r\n", "\n")).toContain(`${running}\nCONNECT ${ours}`);
				expect(readFileSync(received, "utf8").split("\0")).toEqual(["connect", ...(mode === "pipe" ? words : []), ""]);
			} else {
				expect(existsSync(received)).toBe(false);
				expect(screen).not.toContain("CONNECT ");
				if (mode === "CI") expect(status, screen).toBe(0);
				else expect(status, screen).not.toBe(0);
			}
		}
	}, 60_000);
	itSigns("a failed removal during an interrupted install still leaves the older program in place", () => {
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		const at = path.join(f.install, "rightnow");
		writeFileSync(at, OLDER_WRAPPER);
		const installer = signSums(f), text = readFileSync(installer, "utf8");
		// The signal comes right behind the move that set it aside.
		writeFileSync(installer, text.replace("\n", () => `
interrupted=no
mv() { command mv "$@" || return 1; case "$2" in *.older) interrupted=yes; kill -TERM $$ ;; esac; }
rm() { if [ "$interrupted" = yes ] && [ "$1" = -rf ]; then return 1; fi; command rm "$@"; }
`));
		const result = runInstall(installer, f, ["--version", floor], pathEnv(f));
		expect(result.status, output(result)).toBe(143);
		expect(readFileSync(at, "utf8")).toBe(OLDER_WRAPPER);
		expect(readdirSync(f.install)).toEqual(["rightnow"]);
	});

	itSigns("a second install keeps the first set-aside copy and names a new one", () => {
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		writeFileSync(path.join(f.install, "rightnow.older"), "kept from before\n");
		writeFileSync(path.join(f.install, "rightnow"), OLDER_WRAPPER);
		const result = runInstall(signSums(f), f, ["--version", floor], pathEnv(f));
		expect(result.status, output(result)).toBe(0);
		expect(readFileSync(path.join(f.install, "rightnow.older"), "utf8")).toBe("kept from before\n");
		const named = readdirSync(f.install).filter((n) => /^rightnow\.older\.\d+$/u.test(n));
		expect(named.length).toBe(1);
		expect(readFileSync(path.join(f.install, named[0]!), "utf8")).toBe(OLDER_WRAPPER);
	});

	itSigns("ours, older or newer, is replaced where it stands, and nothing is set aside", () => {
		for (const was of ["0.9.1", "999.0.0"]) {
			const f = fixture();
			writeMirror(f, "rightnow-linux-x64", f.bytes);
			writeFileSync(path.join(f.install, "rightnow"), program(was));
			const result = runInstall(signSums(f), f, ["--version", floor], pathEnv(f));
			expect(result.status, output(result)).toBe(0);
			expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
			expect(readdirSync(f.install)).toEqual(["rightnow"]);
			expect(output(result)).not.toMatch(/set aside|left alone/u);
		}
	});

	const OTHER = "#!/bin/sh\necho other\n";

	// The person named the place, so nothing goes anywhere else. Notices of ours beside it are no proof.
	itSigns("a folder that was named by hand and holds another program is refused, and nothing changes", () => {
		const f = fixture(), exe = path.join(f.install, "rightnow"), page = path.join(f.install, "THIRD-PARTY-NOTICES.txt");
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		const script = signSums(f);
		for (const other of [OTHER, `${OTHER}# rightnow-trace.v1\n`, `${OTHER}# https://www.rightnowai.co/api/cli/v1\n`]) {
			writeFileSync(exe, other);
			writeFileSync(page, ourNotices("0.9.1"));
			const result = runInstall(script, f, ["--version", floor], pathEnv(f));
			expect(result.status, output(result)).toBe(1);
			expect(output(result)).toContain("could not be identified as RightNow, so it stays.\n  Nothing has been replaced. Choose another folder with --install-dir.\n");
			expect([readFileSync(exe, "utf8"), readFileSync(page, "utf8")]).toEqual([other, ourNotices("0.9.1")]);
			expect(readdirSync(f.install).sort()).toEqual(["THIRD-PARTY-NOTICES.txt", "rightnow"]);
		}
		// Every shipped version since 0.1.0 has both texts, so the next one has to have them too.
		expect(readFileSync("src/api/client.ts", "utf8")).toContain('"https://www.rightnowai.co/api/cli/v1"');
		expect(readFileSync("src/trace/record.ts", "utf8")).toContain('schema: "rightnow-trace.v1"');
	}, 30_000);

	// Nobody names a folder here, and the home is a made-up one. `first` stands before the machine's own PATH.
	const AGENT = { CLAUDECODE: "1" };
	const DONE = `RightNow ${floor} is installed. Its signature was checked.\n`;
	const OWN = ".local/share/rightnow-cli/bin", LINE = (dir: string): string => `export PATH="$HOME/${dir}:$PATH"`;
	const unnamed = () => {
		const f = fixture(), home = path.join(f.root, "home");
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		const at = (dir: string): string => path.join(home, dir, "rightnow");
		return {
			f, home, at, shows: (dir: string): string => printedPath(at(dir)),
			put: (dir: string, body: string): void => {
				mkdirSync(path.join(home, dir), { recursive: true });
				writeFileSync(at(dir), body, { mode: 0o755 });
			},
			install: (env: Record<string, string> = {}, first: string[] = [], version = floor): string => {
				const r = runInstall(signSums(f), f, ["--version", version], { HOME: printedPath(home), SHELL: "/bin/bash", LC_ALL: "C", [KEY]: [...first.map((dir) => path.join(home, dir)), ...BARE].join(path.delimiter), ...env }, "", "");
				expect(r.status, output(r)).toBe(0);
				return output(r);
			},
			/** Every file under the home, so that nothing is written unseen. */
			files: (): string[] => (readdirSync(home, { recursive: true }) as string[]).map((file) => file.replaceAll("\\", "/")).filter((file) => !lstatSync(path.join(home, file)).isDirectory()).sort(),
		};
	};
	const three = (what: string, other: string, ours: string, line: string, where = " and add it to ~/.bashrc"): string =>
		`${DONE}\n  ${what} was left alone:  ${other}\n  RightNow is at:  ${ours}\n  To type only rightnow, run this here${where}:  ${line}\n`;

	for (const [kind, check] of [["script", itSigns], ["link", itPosix], ["link that leads nowhere", itPosix], ["folder", itSigns]] as const) {
		check(`another program's ${kind} in the usual place stays, ours goes beside it, and a second run updates that one`, () => {
			const s = unnamed(), usual = s.at(".local/bin");
			mkdirSync(path.dirname(usual), { recursive: true });
			writeFileSync(path.join(path.dirname(usual), "THIRD-PARTY-NOTICES.txt"), ourNotices("0.9.1"));
			if (kind === "script") s.put(".local/bin", OTHER);
			else if (kind === "folder") mkdirSync(usual);
			else {
				if (kind === "link") s.put("theirs", OTHER);
				symlinkSync(s.at("theirs"), usual);
			}
			const before = s.files(), stands = (): unknown => kind === "script" ? readFileSync(usual, "utf8") : kind === "folder" ? readdirSync(usual) : readlinkSync(usual);
			const was = stands(), said = three("Another program named rightnow", s.shows(".local/bin"), s.shows(OWN), LINE(OWN)) + `\n  Next, type:  ~/${OWN}/rightnow\n`;
			expect(endOf(s.install(AGENT)).slice(2)).toBe(said);
			expect(stands()).toEqual(was);
			expect(readFileSync(s.at(OWN), "utf8")).toBe(s.f.bytes);
			const after = [...before, `${OWN}/rightnow`].sort();
			expect(s.files()).toEqual(after);
			// The next version takes that same place, and with its folder first on the PATH the name is enough.
			const newer = program("999.0.0");
			writeMirror(s.f, "rightnow-linux-x64", newer);
			expect(s.install(AGENT, [OWN, ".local/bin"], "999.0.0")).toEndWith("RightNow 999.0.0 is installed. Its signature was checked.\n\n  Next, type:  rightnow\n");
			expect([stands(), readFileSync(s.at(OWN), "utf8"), s.files()]).toEqual([was, newer, after]);
			// Also once the other one is gone.
			rmSync(usual, { recursive: true });
			writeMirror(s.f, "rightnow-linux-x64", s.f.bytes);
			s.install(AGENT);
			expect([existsSync(usual), readFileSync(s.at(OWN), "utf8")]).toEqual([false, s.f.bytes]);
		}, 60_000);
	}

	itSigns("the old Python package in the usual place is set aside there, and ours, older or newer, is updated there", () => {
		for (const [body, kept] of [[OLDER_WRAPPER, [".local/bin/rightnow", ".local/bin/rightnow.older"]], [program("0.9.1"), [".local/bin/rightnow"]], [program("999.0.0"), [".local/bin/rightnow"]]] as const) {
			const s = unnamed();
			s.put(".local/bin", body);
			expect(s.install(AGENT)).toEndWith(`\n  ${LINE(".local/bin")}\n  Back again: delete that line.\n\n  Next, type:  ~/.local/bin/rightnow\n`);
			expect(readFileSync(s.at(".local/bin"), "utf8")).toBe(s.f.bytes);
			expect(s.files()).toEqual([...kept]);
		}
	}, 60_000);

	itSigns("another one earlier on the PATH is named and stays, and ours goes into the usual place", () => {
		for (const [body, what] of [[OTHER, "Another program named rightnow"], [OLDER_PIP, "The old Python package rightnow-cli 1.x"], [program("0.9.1"), "Another copy of RightNow"], [program("999.0.0"), "Another copy of RightNow"]] as const) {
			const s = unnamed();
			s.put("earlier", body);
			// With the usual folder behind it on the PATH and without: the name would run the other one, so the path is told.
			for (const first of [["earlier"], ["earlier", ".local/bin"]]) {
				expect(endOf(s.install(AGENT, first)).slice(2)).toBe(three(what, s.shows("earlier"), s.shows(".local/bin"), LINE(".local/bin")) + "\n  Next, type:  ~/.local/bin/rightnow\n");
				expect([readFileSync(s.at("earlier"), "utf8"), readFileSync(s.at(".local/bin"), "utf8")]).toEqual([body, s.f.bytes]);
				expect(s.files()).toEqual([".local/bin/rightnow", "earlier/rightnow"]);
			}
		}
	}, 90_000);

	itSigns("one in the usual place and one earlier on the PATH are both named", () => {
		const s = unnamed();
		s.put(".local/bin", OTHER);
		s.put("earlier", OTHER);
		expect(s.install(AGENT, ["earlier", ".local/bin"])).toContain(`\n  Another program named rightnow was left alone:  ${s.shows(".local/bin")}, ${s.shows("earlier")}\n`);
	}, 30_000);

	itSigns("fish and zsh get the line that puts ours first in their own words", () => {
		const s = unnamed();
		s.put(".local/bin", OTHER);
		for (const [name, line, where] of [
			["zsh", LINE(OWN), " and add it to ~/.zshrc"],
			["fish", `fish_add_path --move '${path.posix.dirname(s.shows(OWN))}'`, ""],
		] as const) expect(endOf(s.install({ ...AGENT, SHELL: `/usr/bin/${name}` }, [".local/bin"])).slice(2)).toBe(three("Another program named rightnow", s.shows(".local/bin"), s.shows(OWN), line, where) + `\n  Next, type:  ~/${OWN}/rightnow\n`);
		expect(s.files()).toEqual([".local/bin/rightnow", `${OWN}/rightnow`]);
	}, 30_000);

	it("the installers name no internal script", () => {
		for (const file of ["scripts/install.sh", "scripts/install.ps1"]) {
			expect(readFileSync(file, "utf8")).not.toMatch(/publish\.ts|pin-release-key|sign-sums|make-release-key/u);
		}
	});
});

// The binary carries the Bun runtime, which reads BUN_OPTIONS and BUN_BE_BUN before rightnow starts, and no build flag
// turns them off. The installer runs its check of the new binary without them, and names them (never their value) for
// the lines a person runs next. The fixture answers as Bun 1.4.2 does: a missing preload stops it, BUN_BE_BUN makes it Bun.
describe("the Bun variables of the shell that installs", () => {
	const BUN_LIKE = [
		"#!/bin/sh",
		'case "$(printf \'%s\' "${BUN_BE_BUN:-}" | tr A-Z a-z)" in "" | 0 | false | no | off) ;; *) printf \'1.4.2\\n\'; exit 0 ;; esac',
		'if [ -n "${BUN_OPTIONS:-}" ]; then printf \'error: preload not found "./absent-preload.ts"\\n\' >&2; exit 1; fi',
		`printf 'rightnow ${floor}\\n'`,
		"",
	].join("\n");

	itSigns("a stray preload in BUN_OPTIONS and BUN_BE_BUN=1 neither stop the install nor change the version it reads", () => {
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", BUN_LIKE);
		const result = runInstall(signSums(f), f, [], { BUN_OPTIONS: "--preload ./absent-preload.ts", BUN_BE_BUN: "1" });
		const text = output(result);
		expect(result.status, text).toBe(0);
		expect(text).toContain(` Installed ${floor}   `);
		expect(text).toContain("BUN_OPTIONS and BUN_BE_BUN are set in this shell. rightnow is built with Bun, which reads them first, so it may not start.\nUnset them: unset BUN_OPTIONS BUN_BE_BUN\n");
		expect(text.indexOf("unset BUN_OPTIONS")).toBeLessThan(text.indexOf("is installed."));
		expect(text).not.toContain("absent-preload");
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(BUN_LIKE);
	});

	itSigns("one of them is named alone, and values Bun reads as off are not named", () => {
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", BUN_LIKE);
		const one = runInstall(signSums(f), f, [], { BUN_OPTIONS: "--smol", BUN_BE_BUN: "0" });
		expect(one.status, output(one)).toBe(0);
		expect(output(one)).toContain("BUN_OPTIONS is set in this shell. rightnow is built with Bun, which reads it first, so it may not start.\nUnset it: unset BUN_OPTIONS\n");
		expect(output(one)).not.toContain("BUN_BE_BUN");
		const none = runInstall(signSums(f), f, [], { BUN_OPTIONS: "", BUN_BE_BUN: "false" });
		expect(none.status, output(none)).toBe(0);
		expect(output(none)).not.toContain("set in this shell");
	});
});

// setup agent puts the skill where Claude Code reads it. Where an older rightnow wrote it, the line says from which
// version to which; a skill of this version, or a file of the person's own, changes nothing. The fixture uses the current
// release floor.
describe("the line for a coding agent", () => {
	const stamped = (version: string): string => `---\nname: rightnow\n---\n<!-- written by rightnow setup agent ${version} sha256:${"0".repeat(64)} -->\n\n# RightNow\n`;
	const install = (skill: string | null, extra: string[] = []) => {
		const f = fixture();
		writeMirror(f, extra.includes("windows-x64") ? "rightnow-windows-x64.exe" : "rightnow-linux-x64", f.bytes);
		const claude = path.join(f.root, "claude-config");
		if (skill !== null) {
			mkdirSync(path.join(claude, "skills", "rightnow"), { recursive: true });
			writeFileSync(path.join(claude, "skills", "rightnow", "SKILL.md"), skill);
		}
		const result = runInstall(signSums(f), f, extra, { CLAUDE_CONFIG_DIR: shellPath(claude) });
		expect(result.status, output(result)).toBe(0);
		return output(result);
	};

	itSigns("an older skill names its version and this one; no skill, this version's, a newer one or the person's own file does not", () => {
		// A Windows CRLF copy is read the same.
		for (const skill of [stamped("0.0.9"), stamped("0.0.9").replace(/\n/gu, "\r\n")]) {
			const older = install(skill);
			expect(older).toMatch(new RegExp(`^The RightNow skill for Claude Code is from rightnow 0\\.0\\.9\\. To bring it to ${floor.replaceAll(".", "\\.")}: \\S+/rightnow setup agent$`, "mu"));
			// It stands above the end, which stays one next step.
			expect(older.indexOf("The RightNow skill")).toBeLessThan(older.indexOf("is installed."));
		}
		for (const skill of [null, stamped(floor), stamped("999.0.0"), "---\nname: rightnow\n---\nmine\n"]) {
			const text = install(skill);
			expect(text).not.toMatch(/skill for Claude Code|setup agent/u);
		}
	}, 60_000);

	// Run with --target windows-x64, so the fixture's shell script stands in for the .exe.
	itSigns("the Windows build names the PowerShell line: Git Bash's own window gives rightnow no terminal", () => {
		const folder = "O’Neil ‘tools’ ‚v2‛";
		const text = install(stamped("0.0.9"), ["--target", "windows-x64", "--install-dir", folder]);
		const line = /, in PowerShell: & '(.+)' setup agent$/mu.exec(text);
		expect(line, text).not.toBeNull();
		const ps = line![1]!;
		// Each quote mark that PowerShell knows stands twice, and the shell's own lines keep the folder's name.
		expect(shellPath(ps)).toEndWith(`/${folder.replace(/['\u2018-\u201b]/gu, "$&$&")}/rightnow.exe`);
		expect(text).toEndWith(`/${folder}/rightnow.exe'\n`);
		expect(text).toContain(`is not on your PATH. Run this line in PowerShell, then open a new terminal:\n  [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ';${path.dirname(ps)}', 'User')\n`);
	});
});

if (!existsSync(shippedScript)) throw new Error("run bun test from the repository root");

describe("a company network in the way", () => {
	it("separates installer and kit hosts, links current instructions, and installs nothing", () => {
		const f = fixture();
		// A missing fake file simulates a blocked download without network access.
		for (const args of [[], ["--version", "999.0.0"]]) {
			const r = runHttpsInstall(f, {}, { official: true, args });
			expect(r.status).toBe(1);
			expect(r.stderr).toContain("Official installs use releases.rightnowai.co and www.rightnowai.co over HTTPS on port 443.");
			expect(r.stderr).toContain("Kit downloads use kits.rightnowai.co and storage.googleapis.com.");
			expect(r.stderr).not.toMatch(/\*\.|[?&]X-Goog-/i);
			expect(r.stderr).toContain("https://www.rightnowai.co/docs/optimizations/cli");
			expect(r.stderr).not.toMatch(/\b(?:npm|npx)\b|same signed program/i);
			expect(readdirSync(f.install)).toEqual([]);
		}
	}, 90_000);
});

// 2026-12-24: on a full disk, on a line cut in the middle and on one that stood still, the installer said "this release
// has no build for linux-x64". Every case here holds the reason, and that the program that was there stays as it was.
describe("a download that does not arrive says why", () => {
	const NO_BUILD = "this release has no build for";
	const BROKE = "rightnow install: The download broke off. Run the line again.\n  Nothing has been installed.\n";
	const BLOCKED = "Official installs use releases.rightnowai.co and www.rightnowai.co over HTTPS on port 443.";
	const mine = "the program that was here before\n";
	const withProgram = (): Fixture => {
		const f = fixture();
		writeFileSync(path.join(f.install, "rightnow"), mine);
		return f;
	};
	// No half file, no staging folder, and the good program is the one from before.
	const untouched = (f: Fixture): void => {
		expect(readdirSync(f.install)).toEqual(["rightnow"]);
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(mine);
	};
	/** A copy of the shipped script with some of its text exchanged. */
	const changed = (f: Fixture, swaps: [string, string][]): string => {
		let text = readFileSync(shippedScript, "utf8").replaceAll("\r\n", "\n");
		for (const [from, to] of swaps) {
			expect(text).toContain(from);
			text = text.replace(from, () => to);
		}
		const file = path.join(f.root, "install-changed.sh");
		writeFileSync(file, text);
		return file;
	};
	const failed = (result: { status: number | null; stdout: unknown; stderr: unknown }): string => {
		expect(result.status, String(result.stdout) + String(result.stderr)).toBe(1);
		return String(result.stderr);
	};

	// A real curl against a real HTTPS server on this machine, which answers by the folder that is asked for.
	const BYTES = 200_000;
	const answer = (socket: TLSSocket, folder: string, head: boolean): void => {
		const ok = `HTTP/1.1 200 OK\r\nContent-Length: ${BYTES}\r\nConnection: close\r\n\r\n`;
		const refused = (line: string) => socket.end(`HTTP/1.1 ${line}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
		if (folder === "gone") refused("404 Not Found");
		else if (folder === "shut") refused("403 Forbidden");
		else if (head) socket.end(ok);
		else if (folder === "whole") socket.end(Buffer.concat([Buffer.from(ok), Buffer.alloc(BYTES, 65)]));
		else {
			socket.write(Buffer.concat([Buffer.from(ok), Buffer.alloc(BYTES / 2, 65)]));
			if (folder === "cut") setTimeout(() => socket.destroy(), 300);
		}
	};
	const fromServer = async (f: Fixture, folder: string, options: { script?: string; curl?: string; before?: string[] } = {}) => {
		const at = (name: string) => shellPath(path.join(f.root, name));
		const made = spawnSync(shell, ["-c", `MSYS_NO_PATHCONV=1 openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 2 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout key.pem -out cert.pem`],
			{ cwd: f.root, encoding: "utf8", windowsHide: true, timeout: 30_000 });
		expect(made.status, made.stderr).toBe(0);
		const sockets = new Set<TLSSocket>();
		const asked: string[] = [];
		const server = createServer({ key: readFileSync(path.join(f.root, "key.pem")), cert: readFileSync(path.join(f.root, "cert.pem")) }, (socket) => {
			sockets.add(socket);
			socket.on("error", () => {});
			socket.once("data", (data) => {
				const [method, where] = String(data).split(" ");
				asked.push(`${method} ${where}`);
				answer(socket, where!.split("/")[1]!, method === "HEAD");
			});
		});
		server.on("tlsClientError", () => {});
		await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
		try {
			const wrapper = path.join(f.root, "run-server.sh");
			writeFileSync(wrapper, [
				`trusted_curl() { command curl "$@" --cacert ${quote(at("cert.pem"))} --ssl-no-revoke --noproxy localhost; }`,
				options.curl ?? 'curl() { trusted_curl "$@"; }',
				...(options.before ?? []),
				`set -- --target linux-x64 --base-url https://localhost:${(server.address() as AddressInfo).port}/${folder} --install-dir installed`,
				`. ${quote(shellPath(options.script ?? shippedScript))}`,
			].join("\n"));
			const child = spawn(shell, [shellPath(wrapper)], { cwd: f.root, env: cleanedEnv(f.root), windowsHide: true, timeout: 40_000 });
			let stdout = "";
			let stderr = "";
			child.stdout.on("data", (part) => { stdout += String(part); });
			child.stderr.on("data", (part) => { stderr += String(part); });
			const status = await new Promise<number | null>((done, broken) => { child.on("close", done); child.on("error", broken); });
			return { status, stdout, stderr, asked };
		} finally {
			for (const socket of sockets) socket.destroy();
			await new Promise<void>((done) => server.close(() => done()));
		}
	};

	itSigns("only a 404 says that there is no build, and a 403 says 403", async () => {
		const gone = withProgram();
		const missing = await fromServer(gone, "gone");
		const text = failed(missing);
		expect(text).toContain(`rightnow install: ${NO_BUILD} linux-x64.\n  There is no file at https://localhost:`);
		expect(text).toContain("Nothing has been installed.");
		expect(text).not.toContain(BLOCKED);
		expect(missing.asked).toEqual(["GET /gone/rightnow-linux-x64", "HEAD /gone/rightnow-linux-x64"]);
		untouched(gone);

		const shut = withProgram();
		const refused = failed(await fromServer(shut, "shut"));
		expect(refused).not.toContain(NO_BUILD);
		expect(refused).toContain("rightnow install: could not download rightnow-linux-x64\n");
		expect(refused).toContain("The server answered 403. Nothing has been installed.");
		expect(refused).toContain(BLOCKED);
		untouched(shut);
	}, 60_000);

	itSigns("a line cut in the middle, and one that stands still, broke off", async () => {
		const cut = withProgram();
		const broken = await fromServer(cut, "cut");
		expect(failed(broken)).toContain(BROKE);
		expect(broken.stderr).not.toContain(NO_BUILD);
		expect(broken.asked).toEqual(["GET /cut/rightnow-linux-x64"]);
		untouched(cut);

		// The shipped script waits a minute for a line that stands still; two seconds here.
		const still = withProgram();
		const stood = failed(await fromServer(still, "still", { script: changed(still, [["--speed-limit 1024 --speed-time 60", "--speed-limit 1024 --speed-time 2"]]) }));
		expect(stood).toContain(BROKE);
		expect(stood).not.toContain(NO_BUILD);
		untouched(still);
	}, 90_000);

	it.skipIf(process.platform !== "linux" || !hasEd25519)("a real curl that meets a full disk names the folder and the space", async () => {
		const f = withProgram();
		const text = failed(await fromServer(f, "whole", { curl: 'curl() { trusted_curl "$@" >/dev/full; }' }));
		expect(text).toContain(`rightnow install: could not write to ${printedPath(f.install)}\n  RightNow needs 95 MB there.`);
		expect(text).not.toContain(NO_BUILD);
		untouched(f);
	}, 60_000);

	const df = (free: number) => `df() { printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/one disk 102400 1024 ${free * 1024 + 700} 70%% /home\\n'; }`;
	const HALF = "curl() { printf half; return 23; }";

	itSigns("a write that failed says how much is free, how much it takes, and where", () => {
		const f = withProgram();
		const folder = printedPath(f.install);
		const full = failed(runHttpsInstall(f, {}, { before: [HALF, df(30)] }));
		expect(full).toContain(`rightnow install: not enough free space in ${folder}\n  It has 30 MB free and RightNow needs 95 MB there. Nothing has been installed.\n  Free some space, or pick another folder with --install-dir. Then run the line again.\n`);
		// Room enough, so it is a limit on the account; and no df at all, so no number.
		for (const other of [df(5000), "df() { return 127; }"]) {
			const text = failed(runHttpsInstall(f, {}, { before: [HALF, other] }));
			expect(text).toContain(`rightnow install: could not write to ${folder}\n  RightNow needs 95 MB there. A full disk or a limit on your account stops it.`);
			expect(text).not.toContain("MB free");
		}
		expect(full).not.toContain(NO_BUILD);
		untouched(f);
	}, 60_000);

	itSigns("a full temporary folder is named too, also where curl itself says that all is well", () => {
		const f = withProgram();
		// The lookup of the newest release is the first file: written to a full disk it is empty, and curl ends with 0.
		const lookup = failed(runHttpsInstall(f, {}, { official: true, before: ["curl() { return 0; }", df(0)] }));
		expect(lookup).toContain(`rightnow install: not enough free space in ${shellPath(path.join(f.root, "temp"))}\n  It has 0 MB free and RightNow needs 1 MB there.`);
		expect(lookup).toContain("or point TMPDIR at another folder.");
		// With room on the disk an empty answer is still the server's.
		const empty = failed(runHttpsInstall(f, {}, { official: true, before: ["curl() { return 0; }", df(500)] }));
		expect(empty).toContain("could not work out the newest release.");
		const sums = failed(runHttpsInstall(f, {}, { before: ['curl() { for a; do url="$a"; done; printf half; case "$url" in */SHA256SUMS) return 23 ;; esac; }', df(0)] }));
		expect(sums).toContain("rightnow install: not enough free space in ");
		expect(sums).toContain("RightNow needs 1 MB there.");
		untouched(f);
	}, 60_000);

	itSigns("wget alone: its own numbers and words lead to the same sentences", () => {
		const f = withProgram();
		const script = changed(f, [["if have curl; then\n\tdownload_tool=curl\n", "if false; then\n\tdownload_tool=curl\n"]]);
		const gnu = (code: string, bytes: string, status: number) =>
			`wget() { for a; do case "$a" in --version) return 0 ;; --output-document=*) out="\${a#*=}" ;; esac; done; printf '  HTTP/1.1 ${code} x\\n' >&2; printf '${bytes}' >"$out"; return ${status}; }`;
		const busybox = (code: string, bytes: string, words: string) =>
			`wget() { case "$1" in --no-config) return 1 ;; --help) echo BusyBox; return 0 ;; esac; for a; do [ "$last" = -O ] && out="$a"; last="$a"; done; printf '  HTTP/1.1 ${code} x\\n${words}\\n' >&2; printf '${bytes}' >"$out"; return 1; }; last=`;
		const say = (wget: string): string => failed(runHttpsInstall(f, {}, { script, before: [wget, df(30)] }));
		for (const missing of [gnu("404", "", 8), busybox("404", "", "wget: server returned error: HTTP/1.1 404 Not Found")]) expect(say(missing)).toContain(`${NO_BUILD} linux-x64.`);
		for (const shut of [gnu("403", "", 8), busybox("403", "", "wget: server returned error: HTTP/1.1 403 Forbidden")]) {
			const text = say(shut);
			expect(text).toContain("The server answered 403.");
			expect(text).not.toContain(NO_BUILD);
		}
		for (const cut of [gnu("200", "half", 4), busybox("200", "half", "wget: connection closed prematurely")]) expect(say(cut)).toContain(BROKE);
		for (const full of [gnu("200", "half", 3), busybox("200", "half", "wget: short write: No space left on device")]) expect(say(full)).toContain("It has 30 MB free and RightNow needs 95 MB there.");
		// A server cannot put BusyBox's words into its own answer: a header line starts with two spaces.
		expect(say(busybox("200", "half", "  X-Note: wget: short write"))).toContain(BROKE);
		untouched(f);
	}, 120_000);

	// The three downloaders as stand-ins that serve the mirror's files. BROKEN names one file, HOW what happens to it.
	const half = `case "$BROKEN:$HOW" in "\${url##*/}:"*) how="$HOW" ;; *) how=""; [ -f "mirror/\${url##*/}" ] || how=missing ;; esac`;
	const roads: Record<string, string> = {
		curl: `curl() { for a; do url="$a"; done; ${half}; case "$how" in gone) return 7 ;; missing) return 22 ;; cut) printf half; return 18 ;; full) printf half; return 23 ;; esac; cat "mirror/\${url##*/}"; }`,
		"GNU wget": `wget() { for a; do case "$a" in --version) return 0 ;; --output-document=*) out="\${a#*=}" ;; esac; url="$a"; done; ${half}
			if [ "$how" = gone ]; then return 4; fi; if [ "$how" = missing ]; then printf '  HTTP/1.1 404 Not Found\\n' >&2; return 8; fi; printf '  HTTP/1.1 200 OK\\n' >&2
			case "$how" in cut) printf half >"$out"; return 4 ;; full) printf half >"$out"; return 3 ;; esac; cat "mirror/\${url##*/}" >"$out"; }`,
		"BusyBox wget": `wget() { case "$1" in --no-config) return 1 ;; --help) echo BusyBox; return 0 ;; esac; for a; do [ "$url" = -O ] && out="$a"; url="$a"; done; ${half}
			if [ "$how" = gone ]; then echo "wget: can't connect to remote host" >&2; return 1; fi; if [ "$how" = missing ]; then printf '  HTTP/1.1 404 Not Found\\nwget: server returned error: HTTP/1.1 404 Not Found\\n' >&2; return 1; fi; printf '  HTTP/1.1 200 OK\\n' >&2
			case "$how" in cut) printf half >"$out"; echo 'wget: connection closed prematurely' >&2; return 1 ;; full) printf half >"$out"; echo 'wget: short write: No space left on device' >&2; return 1 ;; esac; cat "mirror/\${url##*/}" >"$out"; }; url=`,
	};
	const noCurl: [string, string] = ["if have curl; then\n\tdownload_tool=curl\n", "if false; then\n\tdownload_tool=curl\n"];
	/** A signed release in the mirror and the script pinned to the test key, without curl where the road is a wget. */
	const release = (road: string): { f: Fixture; script: string } => {
		const f = withProgram();
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		const script = signSums(f);
		if (road !== "curl") {
			const text = readFileSync(script, "utf8");
			expect(text).toContain(noCurl[0]);
			writeFileSync(script, text.replace(noCurl[0], noCurl[1]));
		}
		return { f, script };
	};
	const hasSsh = !homebrewOpenssl && spawnSync(shell, ["-c", "command -v ssh-keygen"], { encoding: "utf8", windowsHide: true }).status === 0;
	const SAYS = {
		badSignature: "SIGNATURE VERIFICATION FAILED on SHA256SUMS. Nothing has been installed.",
		noSignature: "is not an Ed25519 signature. Nothing has been installed.",
		missingSignature: "could not be downloaded from https://mirror.example.test/rightnow-cli. Nothing has been installed.",
		badChecksum: "checksum mismatch on rightnow-linux-x64. Nothing has been installed.",
		cut: "The download broke off. Run the line again.",
		full: "not enough free space in ",
		tools: "Install curl or openssl",
		unfinished: "did not complete",
		other: "could not download ",
		noBuild: NO_BUILD,
	};

	// 2026-12-24: with BusyBox a signature that had been checked and was bad was told as "Install curl or openssl".
	for (const road of Object.keys(roads)) for (const checker of ["openssl", "ssh-keygen"]) {
		it.skipIf(!hasEd25519 || (checker === "ssh-keygen" && !hasSsh))(`${road} with ${checker}: every fault of a release has its own sentence, and nothing is installed`, () => {
			const ssh = checker === "ssh-keygen";
			const signature = ssh ? "SHA256SUMS.sshsig" : "SHA256SUMS.sig";
			const other = generateKeyPairSync("ed25519").privateKey;
			const sign = (sums: Buffer) => (ssh ? sshSign(sums, other) : cryptoSign(null, sums, other));
			const cases: [string, keyof typeof SAYS, { broken?: string; how?: string; change?: (f: Fixture) => void; where?: string }][] = [
				["another key's signature", "badSignature", { change: (f) => writeFileSync(path.join(f.mirror, signature), sign(readFileSync(path.join(f.mirror, "SHA256SUMS")))) }],
				["a changed list", "badSignature", { change: (f) => writeFileSync(path.join(f.mirror, "SHA256SUMS"), readFileSync(path.join(f.mirror, "SHA256SUMS"), "utf8").replace(/^./u, (c) => (c === "0" ? "1" : "0"))) }],
				["a file that is no signature", ssh ? "badSignature" : "noSignature", { change: (f) => writeFileSync(path.join(f.mirror, signature), "not a signature\n") }],
				["no signature", "missingSignature", { broken: signature, how: "missing" }],
				["a signature that nobody answers for", "unfinished", { broken: signature, how: "gone" }],
				["a cut signature", "cut", { broken: signature, how: "cut" }],
				["a signature on a full disk", "full", { broken: signature, how: "full", where: "temp" }],
				["a list that nobody answers for", "other", { broken: "SHA256SUMS", how: "gone" }],
				["a cut list", "cut", { broken: "SHA256SUMS", how: "cut" }],
				["a list on a full disk", "full", { broken: "SHA256SUMS", how: "full", where: "temp" }],
				["a changed program", "badChecksum", { change: (f) => writeFileSync(path.join(f.mirror, "rightnow-linux-x64"), program("999.0.0")) }],
				["a cut program", "cut", { broken: "rightnow-linux-x64", how: "cut" }],
				["a program on a full disk", "full", { broken: "rightnow-linux-x64", how: "full", where: "installed" }],
			];
			const { f, script } = release(road);
			const good = Object.fromEntries(readdirSync(f.mirror).map((name) => [name, readFileSync(path.join(f.mirror, name))]));
			const install = (broken = "", how = "") => runHttpsInstall(f, { BROKEN: broken, HOW: how }, { script, before: [roads[road]!, df(0)], ...(ssh ? { libressl: true, ssh: "real" as const } : {}) });
			for (const [what, own, { broken, how, change, where }] of cases) {
				change?.(f);
				const text = failed(install(broken, how));
				expect(text, what).toContain(SAYS[own]);
				if (where) expect(text, what).toContain(`${SAYS.full}${printedPath(path.join(f.root, where))}\n`);
				for (const [name, sentence] of Object.entries(SAYS)) if (name !== own) expect(text, `${what}: ${name}`).not.toContain(sentence);
				untouched(f);
				for (const [name, bytes] of Object.entries(good)) writeFileSync(path.join(f.mirror, name), bytes);
			}
			// The same road with nothing wrong installs, so each refusal above is the fault's own.
			rmSync(path.join(f.install, "rightnow"));
			const result = install();
			expect(result.status, output(result)).toBe(0);
			expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
		}, 120_000);
	}

	itSigns("BusyBox never goes on without a signature, not even with the deliberate exception", () => {
		const { f, script } = release("BusyBox wget");
		writeFileSync(path.join(f.mirror, "latest"), floor + "\n");
		const text = failed(runHttpsInstall(f, { RIGHTNOW_ALLOW_UNSIGNED: "1", BROKEN: "SHA256SUMS.sig", HOW: "missing" }, { official: true, script, before: [roads["BusyBox wget"]!] }));
		expect(text).toContain("rightnow install: Install curl or openssl to verify this download.\n");
		expect(text).not.toContain("was NOT checked");
		untouched(f);
	}, 60_000);

	itSigns("a release key that cannot be written is told as that, on BusyBox too", () => {
		const { f, script } = release("BusyBox wget");
		const text = readFileSync(script, "utf8");
		const write = `cat >"$1" <<'RIGHTNOW_RELEASE_KEY'`;
		expect(text).toContain(write);
		writeFileSync(script, text.replace(write, `cat >"$1/none" <<'RIGHTNOW_RELEASE_KEY'`));
		const said = failed(runHttpsInstall(f, {}, { script, before: [roads["BusyBox wget"]!] }));
		expect(said).toContain("rightnow install: The release key could not be written to a temporary file in ");
		expect(said).not.toContain(SAYS.tools);
		untouched(f);
	}, 60_000);

	itNoVerifier("a full temporary folder is named before a missing package, because the check proves itself on small files", () => {
		const f = withProgram();
		const run = (free: number) => failed(runHttpsInstall(f, {}, { libressl: true, without: noPython, before: ["uname() { echo Linux; }", df(free)] }));
		expect(run(0)).toContain(`rightnow install: not enough free space in ${printedPath(path.join(f.root, "temp"))}\n  It has 0 MB free and RightNow needs 1 MB there. Nothing has been installed.\n`);
		expect(run(500)).toContain("The release signature cannot be checked here: no openssl here can verify Ed25519");
		untouched(f);
	}, 60_000);

	itSigns("a signature that a full disk does not take is no word about the signature", () => {
		const { f } = release("curl");
		const file = path.join(f.mirror, "SHA256SUMS.sig");
		const raw = readFileSync(file), text = raw.toString("base64") + "\n";
		const pinned = readFileSync(path.join(f.root, "install-pinned.sh"), "utf8");
		// Each write of it by itself: the raw bytes, the text without its line ends, the decoded bytes, and those cut short in silence.
		for (const [sent, write, broken] of [
			[raw, 'cat "$1" >"$2" ||', 'cat "$1" >"$2/full" ||'],
			[text, '<"$1" >"${2}.b64" ', '<"$1" >"${2}.b64/full" '],
			[text, '-in "${2}.b64" -out "$2" >', '-in "${2}.b64" -out "$2/full" >'],
			[text, '-in "${2}.b64" -out "$2" >', '-in "${2}.b64" -out "$2.gone" >'],
		] as const) {
			writeFileSync(file, sent);
			expect(pinned).toContain(write);
			const script = path.join(f.root, "install-full.sh");
			writeFileSync(script, pinned.replace(write, () => broken));
			const said = failed(runHttpsInstall(f, {}, { script, before: [df(0)] }));
			expect(said, broken).toContain(`${SAYS.full}${printedPath(path.join(f.root, "temp"))}\n`);
			expect(said, broken).not.toContain(SAYS.noSignature);
			untouched(f);
		}
		for (const sent of [raw, text]) {
			writeFileSync(file, sent);
			rmSync(path.join(f.install, "rightnow"));
			const result = runHttpsInstall(f, {}, { script: path.join(f.root, "install-pinned.sh") });
			expect(result.status, output(result)).toBe(0);
		}
	}, 60_000);

	// What a server, a proxy or a redirect sends is never printed: only the three digits of a status.
	const FOREIGN = /LOOK|\u001b/u;
	itSigns("of a status line only its three digits reach the screen", () => {
		const f = withProgram();
		const script = changed(f, [noCurl]);
		const glued = "403\\033[31mLOOK";
		for (const wget of [
			`wget() { for a; do case "$a" in --version) return 0 ;; --output-document=*) out="\${a#*=}" ;; esac; done; printf '  HTTP/1.1 ${glued} LOOK\\n' >&2; : >"$out"; return 8; }`,
			`wget() { case "$1" in --no-config) return 1 ;; --help) echo BusyBox; return 0 ;; esac; printf '  HTTP/1.1 ${glued} LOOK\\nwget: server returned error: HTTP/1.1 ${glued}\\n' >&2; return 1; }`,
		]) {
			const text = failed(runHttpsInstall(f, {}, { script, before: [wget] }));
			expect(text).toContain("The server answered 403. Nothing has been installed.");
			expect(text).not.toMatch(FOREIGN);
		}
		// Letters where the number belongs are no status at all.
		const none = failed(runHttpsInstall(f, {}, { script, before: [`wget() { [ "$1" != --version ] || return 0; case " $* " in *" --version "*) return 0 ;; esac; printf '  HTTP/1.1 LOOK\\n' >&2; return 8; }`] }));
		expect(none).toContain("could not download rightnow-linux-x64");
		expect(none).not.toContain("The server answered");
		expect(none).not.toMatch(FOREIGN);
		untouched(f);
	}, 60_000);

	itSigns("curl's own words stay, without the words of the server in them", () => {
		const f = withProgram();
		const says = (line: string, status: number): string =>
			failed(runHttpsInstall(f, {}, { before: [`curl() { printf '${line}\\n' >&2; return ${status}; }`] }));
		// A curl before 7.76 ends its line with the text of the status line.
		const refused = says("curl: (22) The requested URL returned error: 403 LOOK\\033[31m here", 22);
		expect(refused).toContain("curl: (22) The requested URL returned error: 403\n");
		expect(refused).toContain("could not download rightnow-linux-x64");
		expect(refused).not.toMatch(FOREIGN);
		for (const [open, close] of [['"', '"'], ["(", ")"]] as const) {
			const named = open === "(" ? `(LOOK.example${close}` : "'\\''LOOK.example'\\''";
			const other = says(`curl: (60) SSL: certificate subject name ${named} does not match target host name`, 60);
			expect(other).toContain("curl: (60) SSL: certificate is for another name\n");
			expect(other).not.toMatch(FOREIGN);
		}
		// The same lines as curl 7.61, 8.5 and 8.17 print them.
		for (const [line, status, kept] of [
			['(1) Protocol "LOOK-HERE" not supported or disabled in libcurl', 1, "(1) The protocol asked for is not supported or disabled in libcurl"],
			["(61) Unsolicited Transfer-Encoding (LOOK\\033[31m) found", 61, "(61) Unsolicited Transfer-Encoding is not what was asked for"],
			["(61) A Transfer-Encoding (LOOK cut before its end", 61, "(61) A Transfer-Encoding is not what was asked for"],
			["(56) invalid chunk size: '\\''FFFFLOOK'\\''", 56, "(56) invalid chunk size"],
			["(92) Invalid HTTP header field was received: frame type: 1, stream: 1, name: [LOOK], value: [LOOK]", 92, "(92) Invalid HTTP header field was received: frame type: 1, stream: 1"],
			// A line break in the server's words starts no line of its own.
			["(92) Invalid HTTP header field was received: frame type: 1, stream: 1, name: [x], value: [\\nrightnow install: LOOK]", 92, "(92) Invalid HTTP header field was received: frame type: 1, stream: 1"],
		] as const) {
			const told = says(`curl: ${line}`, status);
			expect(told).toContain(`curl: ${kept}\n`);
			expect(told).toContain("could not download rightnow-linux-x64");
			expect(told).not.toMatch(FOREIGN);
		}
		// Two lines of curl's own stay two.
		expect(says("curl: (60) SSL certificate problem: unable to get local issuer certificate\\nMore details here: https://curl.se/docs/sslcerts.html", 60))
			.toContain("curl: (60) SSL certificate problem: unable to get local issuer certificate\nMore details here: https://curl.se/docs/sslcerts.html\n");
		expect(says("curl: (56) a line\\033[31m cut", 56)).toContain("curl: (56) a line[31m cut\n");
		expect(says("curl: (6) Could not resolve host: mirror.example.test", 6)).toContain("curl: (6) Could not resolve host: mirror.example.test\n");
		untouched(f);
	}, 60_000);

	it.skipIf(process.platform === "win32" || !hasEd25519)("on a terminal curl draws its bar and an old one keeps the server's words to itself", async () => {
		const f = withProgram();
		// Like curl 7.58 to 7.74: the error line with the server's words comes unless it is told to keep it.
		runHttpsInstall(f, {}, { before: [
			`curl() { case " $* " in *" --progress-bar "*) [ -t 2 ] && printf '#### 40%%\\n' >&2 ;; esac; case " $* " in *" --no-show-error "*) ;; *) printf 'curl: (22) The requested URL returned error: 403 LOOK\\n' >&2 ;; esac; return 22; }`,
		] });
		let screen = "";
		const p = Bun.spawn([shell, shellPath(path.join(f.root, "run.sh"))], {
			cwd: f.root, env: { ...cleanedEnv(f.root), TERM: "xterm", NO_COLOR: "1" },
			terminal: { cols: 200, rows: 40, data: (_t, d) => void (screen += new TextDecoder().decode(d)) },
		});
		const code = await p.exited;
		p.terminal?.close();
		expect(code, screen).toBe(1);
		expect(screen).toContain("#### 40%");
		expect(screen).toContain("could not download rightnow-linux-x64");
		expect(screen).not.toContain("LOOK");
		untouched(f);
	}, 60_000);

	itSigns("without curl and wget it names the one line that installs curl here", () => {
		const f = withProgram();
		// This machine has neither, and of the package managers only the one that is named.
		const script = changed(f, [
			["if have curl; then\n\tdownload_tool=curl\nelif have wget; then", "if false; then\n\tdownload_tool=curl\nelif false; then"],
			['\tcommand -v "$1" >/dev/null 2>&1\n', '\tcase " $MANAGERS " in *" $1 "*) return 0 ;; esac; return 1\n'],
		]);
		const line = (managers: string, user: number): string => failed(runHttpsInstall(f, { MANAGERS: managers }, {
			script, before: ["uname() { echo Linux; }", `id() { echo ${user}; }`],
		}));
		expect(line("apt-get", 1000)).toContain("rightnow install: curl is required. Nothing has been installed.\n  Install it with: sudo apt-get install curl\n  Then run the line again.\n");
		expect(line("apk", 0)).toContain("Install it with: apk add curl\n");
		expect(line("dnf", 1000)).toContain("Install it with: sudo dnf install curl\n");
		expect(line("", 1000)).toContain("Install it with the package manager of this system.\n");
		untouched(f);
	}, 60_000);
});

// The program as gzip, from the release after 2.6.31: under half of it has to arrive, and every check stands as it stood.
describe("the packed program of an official release", () => {
	const NAME = "rightnow-linux-x64";
	const BEFORE = program("0.0.1");
	const roomy = "df() { printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/one disk 9102400 1024 5120700 7%% /home\\n'; }";
	const sum = (bytes: string | Buffer): string => createHash("sha256").update(bytes).digest("hex");
	/** A release that serves the program whole and packed, over a program that was there before. */
	const release = (over: { listed?: Buffer | null; served?: Buffer | null; bytes?: string } = {}, name = NAME) => {
		const f = fixture();
		const bytes = over.bytes ?? f.bytes;
		const pack = over.listed === undefined ? gzipSync(bytes) : over.listed;
		const served = over.served === undefined ? pack : over.served;
		writeMirror(f, name, bytes, `${sum(bytes)}  ${name}\n${pack ? `${sum(pack)}  ${name}.gz\n` : ""}`);
		if (served) writeFileSync(path.join(f.mirror, `${name}.gz`), served);
		writeFileSync(path.join(f.mirror, "latest"), floor + "\n");
		writeFileSync(path.join(f.install, "rightnow"), BEFORE, { mode: 0o755 });
		return { f, bytes, script: signSums(f) };
	};
	const asked = (f: Fixture): string[] => readFileSync(path.join(f.root, "fetched"), "utf8").trim().split("\n").map((l) => l.split("/").pop()!);
	const now = (f: Fixture): string => readFileSync(path.join(f.install, "rightnow"), "utf8");
	const run = (r: { f: Fixture; script: string }, before: string[] = [], env: Record<string, string> = {}) =>
		runHttpsInstall(r.f, env, { official: true, script: r.script, before: [roomy, ...before] });
	const nothingLeft = (f: Fixture): void => {
		expect(readdirSync(f.install).filter((n) => n.startsWith("."))).toEqual([]);
		expect(readdirSync(path.join(f.root, "temp"))).toEqual([]);
	};

	it.skipIf(!hasEd25519 && !hasSsh)("on either Mac the signed list decides between the pack and the whole program", () => {
		for (const [cpu, arch] of [["arm64", "arm64"], ["x86_64", "x64"]] as const) for (const listed of [true, false]) {
			const name = `rightnow-darwin-${arch}`;
			const r = release(listed ? {} : { listed: null }, name);
			const before = [roomy.replace("5120700", String(140 * 1024)),
				`uname() { case "$1" in -s) echo Darwin ;; -m) echo ${cpu} ;; esac; }`, "sysctl() { echo 0; }"];
			const result = runHttpsInstall(r.f, {}, { official: true, detect: true, libressl: hasSsh, ssh: "real", script: r.script, before });
			expect(result.status, output(result)).toBe(0);
			expect(asked(r.f).filter((f) => f.startsWith(name))).toEqual([listed ? `${name}.gz` : name]);
			expect(now(r.f)).toBe(r.bytes);
			nothingLeft(r.f);
		}
	}, 90_000);

	itSigns("comes instead of the whole one, after the list and its signature, whatever GZIP says here", () => {
		for (const env of [{}, { GZIP: "-l" }]) {
			const r = release();
			// A gzip of before 2018 takes switches from that variable, today's no longer does. This one is the old kind.
			const result = run(r, ['gzip() { [ -z "${GZIP:-}" ] || return 1; command gzip "$@"; }'], env as Record<string, string>);
			expect(result.status, output(result)).toBe(0);
			expect(now(r.f)).toBe(r.bytes);
			expect(asked(r.f)).not.toContain(NAME);
			expect(asked(r.f).indexOf("SHA256SUMS.sig")).toBeGreaterThan(asked(r.f).indexOf("SHA256SUMS"));
			expect(asked(r.f).indexOf(`${NAME}.gz`)).toBeGreaterThan(asked(r.f).indexOf("SHA256SUMS.sig"));
			nothingLeft(r.f);
		}
	}, 60_000);

	itSigns("stays away where it is not listed, not served, cannot be opened or has no room: the whole one comes", () => {
		const whole = (r: ReturnType<typeof release>, before: string[], packAsked: boolean): void => {
			const result = run(r, before);
			expect(result.status, output(result)).toBe(0);
			expect(now(r.f)).toBe(r.bytes);
			expect(asked(r.f)).toContain(NAME);
			expect(asked(r.f).includes(`${NAME}.gz`)).toBe(packAsked);
			nothingLeft(r.f);
		};
		whole(release({ listed: null }), [], false);
		whole(release({ served: null }), [], true);
		whole(release({ listed: Buffer.from("no gzip at all") }), [], true);
		whole(release(), ["gzip() { return 127; }"], false);
		whole(release(), [roomy.replace("5120700", String(120 * 1024))], false);
		whole(release(), ["df() { return 127; }"], false);
		// Neither way to hold the limit: that shows before anything packed is fetched.
		whole(release(), ["dd() { return 1; }", "head() { return 1; }"], false);
	}, 90_000);

	itSigns("opens it with dd alone and with head alone: Alpine's head took four seconds for one program", () => {
		for (const without of ['head() { [ "$1" != -c ] || return 1; command head "$@"; }', "dd() { return 1; }"]) {
			const r = release();
			const result = run(r, [without]);
			expect(result.status, output(result)).toBe(0);
			expect(now(r.f)).toBe(r.bytes);
			expect(asked(r.f)).toContain(`${NAME}.gz`);
			expect(asked(r.f)).not.toContain(NAME);
		}
	}, 60_000);

	itSigns("a mirror serves the whole one as ever, and is not asked for another", () => {
		const r = release();
		const result = runHttpsInstall(r.f, {}, { script: r.script, before: [roomy], args: ["--version", floor] });
		expect(result.status, output(result)).toBe(0);
		expect(asked(r.f)[0]).toBe(NAME);
		expect(asked(r.f)).not.toContain(`${NAME}.gz`);
	}, 60_000);

	itSigns("nothing packed is asked for when the signature does not hold, or is not checked", () => {
		const bad = release();
		writeFileSync(path.join(bad.f.mirror, "SHA256SUMS"), readFileSync(path.join(bad.f.mirror, "SHA256SUMS"), "utf8").replace(/^./u, (c) => (c === "0" ? "1" : "0")));
		const refused = run(bad);
		expect(refused.status, output(refused)).toBe(1);
		expect(output(refused)).toContain("SIGNATURE VERIFICATION FAILED");
		expect(asked(bad.f)).not.toContain(`${NAME}.gz`);
		expect(asked(bad.f)).not.toContain(NAME);
		expect(now(bad.f)).toBe(BEFORE);

		const unsigned = release();
		for (const end of ["sig", "sshsig"]) rmSync(path.join(unsigned.f.mirror, `SHA256SUMS.${end}`));
		const allowed = run(unsigned, [], { RIGHTNOW_ALLOW_UNSIGNED: "1" });
		expect(allowed.status, output(allowed)).toBe(0);
		expect(output(allowed)).toContain("signature was NOT checked");
		expect(asked(unsigned.f)).toContain(NAME);
		expect(asked(unsigned.f)).not.toContain(`${NAME}.gz`);
	}, 60_000);

	itSigns("other bytes, another program and one that swells are refused, and the program that was there stays", () => {
		const other = gzipSync(program("6.6.6"));
		const big = `${program(floor)}#${"x".repeat(5000)}\n`;
		const refused = (r: ReturnType<typeof release>, file: string): void => {
			const result = run(r);
			expect(result.status, output(result)).toBe(1);
			expect(output(result)).toContain(`checksum mismatch on ${file}`);
			expect(now(r.f)).toBe(BEFORE);
			nothingLeft(r.f);
		};
		refused(release({ served: other }), `${NAME}.gz. Nothing has been installed.`);
		refused(release({ listed: other }), NAME);
		const swells = release({ bytes: big });
		const text = readFileSync(swells.script, "utf8");
		// Both ways to hold the limit, each made a thousand bytes.
		const small = text.replaceAll("dd bs=1048576 count=512 iflag", "dd bs=1000 count=1 iflag").replace("head -c 536870912", "head -c 1000");
		expect(small.split("dd bs=1000 count=1 iflag=fullblock")).toHaveLength(3);
		expect(small).toContain("head -c 1000");
		writeFileSync(swells.script, small);
		refused(swells, NAME);
	}, 60_000);

	itSigns("on a terminal the line of the download stands while it runs, and is gone at the end", () => {
		const r = release();
		const text = readFileSync(r.script, "utf8");
		expect(text.split("\nwaiting=0\n")).toHaveLength(2);
		writeFileSync(r.script, text.replace("\nwaiting=0\n", "\nwaiting=0\nlive=yes\n"));
		const result = run(r);
		expect(result.status, output(result)).toBe(0);
		const raw = String(result.stdout), after = raw.slice(raw.indexOf("Signature verified"));
		expect(after.match(/Downloading rightnow-linux-x64/gu)).toHaveLength(1);
		// What is left on the screen once each line that was taken away is gone.
		const screen: string[] = [];
		for (const line of raw.split("\n")) {
			const ups = line.split("\u001B[1A\r\u001B[2K").length - 1;
			screen.splice(screen.length - ups, ups);
			screen.push(line.replaceAll("\u001B[1A\r\u001B[2K", ""));
		}
		expect(screen.join("\n")).not.toContain("Downloading");
		expect(screen.join("\n")).toMatch(/Signature verified\n[^\n]*Installed/u);
	}, 60_000);

	itSigns("a line that breaks off says so, and is no reason to ask for more", () => {
		const r = release();
		const result = run(r, ['curl() { for a; do url="$a"; done; printf "%s\\n" "$url" >>fetched; case "$url" in *.gz) printf half; return 18 ;; esac; cat "mirror/${url##*/}"; }']);
		expect(result.status, output(result)).toBe(1);
		expect(output(result)).toContain("The download broke off. Run the line again.");
		expect(asked(r.f)).not.toContain(NAME);
		expect(now(r.f)).toBe(BEFORE);
		nothingLeft(r.f);
	}, 60_000);
});

// 2026-12-24: after a kill -9 the staging folder stayed for ever, with up to 80 MB in it.
itSigns("an install takes away its own old staging folder and nothing else", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	const script = signSums(f);
	const old = new Date(Date.now() - 3 * 86_400_000);
	const folder = (name: string, files: string[], when: Date | null): string => {
		const at = path.join(f.install, name);
		mkdirSync(at);
		for (const file of files) writeFileSync(path.join(at, file), "x");
		if (when) utimesSync(at, when, when);
		return name;
	};
	const ours = folder(".rightnow.download.AbC123", ["rightnow", "rightnow.gz", "THIRD-PARTY-NOTICES.txt"], old);
	const windows = folder(".rightnow.download.Zz9y8x", ["rightnow.exe"], old);
	const kept = [
		folder(".rightnow.download.NewOne", ["rightnow"], null),
		folder(".rightnow.download.Theirs", ["rightnow", "notes.txt"], old),
		folder(".rightnow.download.ab.def", ["rightnow"], old),
		folder(".rightnow.download.AbC1234", ["rightnow"], old),
		folder(".rightnow.downloads.AbC12", ["rightnow"], old),
	];
	writeFileSync(path.join(f.install, ".rightnow.download.AsFile"), "x");
	utimesSync(path.join(f.install, ".rightnow.download.AsFile"), old, old);
	kept.push(".rightnow.download.AsFile");
	if (process.platform !== "win32") {
		const elsewhere = path.join(f.root, "elsewhere");
		mkdirSync(elsewhere);
		writeFileSync(path.join(elsewhere, "rightnow"), "x");
		utimesSync(elsewhere, old, old);
		symlinkSync(elsewhere, path.join(f.install, ".rightnow.download.Linked"));
		kept.push(".rightnow.download.Linked");
	}
	// Another user's folder stays: here everything belongs to somebody else.
	const wrapped = path.join(f.root, "somebody.sh");
	writeFileSync(wrapped, `id() { echo 4242424; }\n. ${quote(shellPath(script))}\n`);
	const foreign = runInstall(wrapped, f);
	expect(foreign.status, output(foreign)).toBe(0);
	expect(readdirSync(f.install).sort()).toEqual([...kept, ours, windows, "rightnow"].sort());

	const result = runInstall(script, f);
	expect(result.status, output(result)).toBe(0);
	expect(readdirSync(f.install).sort()).toEqual([...kept, "rightnow"].sort());
	expect(readdirSync(path.join(f.install, ".rightnow.download.Theirs")).sort()).toEqual(["notes.txt", "rightnow"]);
	if (process.platform !== "win32") expect(readdirSync(path.join(f.root, "elsewhere"))).toEqual(["rightnow"]);
}, 60_000);
