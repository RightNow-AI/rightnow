// Offline installer tests. Only a temporary copy is pinned to the fixture's
// disposable test key. Test downloads return local data or fail immediately.
import { spawnSync } from "node:child_process";
import { createHash, createPublicKey, generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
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
const program = (version: string): string => "#!/bin/sh\nprintf 'rightnow " + version + "\\n'\n";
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

const cleanedEnv = (root: string): NodeJS.ProcessEnv => {
	const env: NodeJS.ProcessEnv = { ...process.env };
	for (const key of Object.keys(env)) if (/^(?:RIGHTNOW_|CLAUDE_CONFIG_DIR$|BUN_OPTIONS$|BUN_BE_BUN$)/iu.test(key)) delete env[key];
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
const runInstall = (script: string, f: Fixture, extra: string[] = [], envExtra: Record<string, string> = {}): ReturnType<typeof spawnSync> => {
	const localUrl = "file://" + encodeURI(shellPath(f.mirror));
	const wrapper = path.join(f.root, "run.sh");
	writeFileSync(
		wrapper,
		["curl() { return 22; }", `set -- --target linux-x64 --base-url ${quote(localUrl)} --install-dir installed ${extra.map(quote).join(" ")}`, `. ${quote(shellPath(script))}`].join("\n"),
	);
	return spawnSync(shell, [shellPath(wrapper)], { cwd: f.root, env: { ...cleanedEnv(f.root), ...envExtra }, encoding: "utf8", windowsHide: true, timeout: 30_000 });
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
	const installed = path.join(f.install, "rightnow");
	writeFileSync(installed, f.bytes, { mode: 0o755 });
	writeMirror(f, "rightnow-linux-x64", "#!/bin/sh\nexit 126\n");
	const failed = runInstall(signSums(f), f, ["--version", floor]);
	expect(failed.status, output(failed)).toBe(1);
	expect(output(failed)).toContain("will not run here");
	expect(output(failed)).toContain("Nothing has been replaced.");
	expect(output(failed)).not.toContain("mcpServers");
	expect(readFileSync(installed, "utf8")).toBe(f.bytes);
});

// Windows (Git Bash, MSYS2, Cygwin): the release file and the installed one carry .exe, an upgrade steps the old one
// aside before the new one takes its name (Windows will not overwrite a running program), and the PATH advice adds the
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

	const newer = program("999.0.0");
	writeMirror(f, "rightnow-windows-x64.exe", newer);
	const second = runInstall(signSums(f), f, ["--target", "windows-x64", "--version", "999.0.0"]);
	expect(second.status, output(second)).toBe(0);
	expect(output(second)).toContain("Upgrading the rightnow CLI");
	expect(readFileSync(path.join(f.install, "rightnow.exe"), "utf8")).toBe(newer);
	expect(readdirSync(f.install).filter((name) => name.startsWith("."))).toEqual([]);
});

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
const itNoVerifier = it.skipIf(homebrewOpenssl);

const runHttpsInstall = (f: Fixture, envExtra: Record<string, string> = {}, options: {
	official?: boolean; libressl?: boolean; script?: string; args?: string[]; before?: string[]; ssh?: "real" | "agrees";
} = {}): ReturnType<typeof spawnSync> => {
	const wrapper = path.join(f.root, "run.sh");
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
		options.libressl ? 'openssl() { case "$1" in version) echo "LibreSSL 3.3.6" ;; *) return 1 ;; esac; }' : "",
		`set -- --target linux-x64 ${source} --install-dir installed ${(options.args ?? []).map(quote).join(" ")}`,
		`. ${quote(shellPath(options.script ?? shippedScript))}`,
	].join("\n"));
	const env = { ...cleanedEnv(f.root), ...envExtra };
	return spawnSync(shell, [shellPath(wrapper)], { cwd: f.root, env, encoding: "utf8", windowsHide: true, timeout: 30_000 });
};

itNoVerifier("over HTTPS, an openssl that cannot verify Ed25519 stops the install (fails closed)", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	writeFileSync(path.join(f.mirror, "SHA256SUMS.sig"), Buffer.alloc(64, 1));
	const result = runHttpsInstall(f, {}, { libressl: true, before: ["uname() { echo Darwin; }"] });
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
itNoVerifier("a machine that cannot check the signature hears its one line before a lookup, a plan or a folder", () => {
	const f = fixture();
	rmSync(f.install, { recursive: true });
	const result = runHttpsInstall(f, {}, { official: true, libressl: true, before: ["uname() { echo Linux; }", "dnf() { return 1; }"] });
	expect(result.status, output(result)).toBe(1);
	expect(output(result)).toMatch(/^ {4}(?:sudo )?dnf install openssl$/mu);
	for (const other of ["brew install", "apt-get", "apk add", "Looking up", "install to"]) expect(output(result)).not.toContain(other);
	expect(output(result)).toContain("https://www.rightnowai.co/docs/optimizations/cli");
	expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
	expect(existsSync(f.install)).toBe(false);
	expect(readdirSync(path.join(f.root, "temp"))).toEqual([]);
});

itNoVerifier("only the default release source can use the deliberate exception on a machine without a verifier", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	writeFileSync(path.join(f.mirror, "SHA256SUMS.sig"), Buffer.alloc(64, 1));
	writeFileSync(path.join(f.mirror, "latest"), floor + "\n");
	const result = runHttpsInstall(f, { RIGHTNOW_ALLOW_UNSIGNED: "1" }, { official: true, libressl: true });
	expect(result.status, output(result)).toBe(0);
	expect(output(result)).toContain("RIGHTNOW_ALLOW_UNSIGNED=1 is set, so the release signature was NOT checked");
	expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
});

// A new Mac: its openssl is LibreSSL and its ssh-keygen can check the same key's signature in ssh's form.
describe("a machine whose ssh-keygen checks the release", () => {
	const hasSsh = spawnSync(shell, ["-c", "command -v ssh-keygen"], { encoding: "utf8", windowsHide: true }).status === 0;
	const itSsh = it.skipIf(homebrewOpenssl || !hasSsh);
	const signed = (): { f: Fixture; script: string } => {
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		return { f, script: signSums(f) };
	};
	const onMac = (f: Fixture, script: string, extra = {}) => runHttpsInstall(f, {}, { libressl: true, ssh: "real" as const, script, ...extra });
	const fetched = (f: Fixture): string[] => readFileSync(path.join(f.root, "fetched"), "utf8").trim().split("\n").map((u) => u.split("/").pop()!);

	itSsh("installs, with the signature checked and nothing asked of the person", () => {
		const { f, script } = signed();
		const result = onMac(f, script);
		expect(result.status, output(result)).toBe(0);
		expect(output(result)).toContain(`Signature verified. SHA256SUMS was signed by release key ${fingerprint}`);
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
		const result = onMac(f, script, { ssh: "agrees" as const });
		expect(result.status, output(result)).toBe(1);
		expect(output(result)).toContain("The release signature cannot be checked here");
		expect(existsSync(path.join(f.root, "fetched"))).toBe(false);
	});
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
	const old = "#!/bin/sh\nprintf 'old launcher ran' >old-ran\nexit 1\n";
	const prepare = (f: Fixture, body = f.bytes) => {
		const sum = (text: string, name: string) => createHash("sha256").update(text).digest("hex") + "  " + name + "\n";
		writeMirror(f, artifact, body, sum(body, artifact) + sum("new notices", notices));
		writeFileSync(path.join(f.mirror, notices), "new notices");
		return signSums(f);
	};
	const previous = (f: Fixture) => {
		writeFileSync(path.join(f.install, "rightnow"), old, { mode: 0o755 });
		writeFileSync(path.join(f.install, notices), "old notices");
	};
	const unchanged = (f: Fixture) => {
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(old);
		expect(readFileSync(path.join(f.install, notices), "utf8")).toBe("old notices");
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

	itSigns("the default signed latest still upgrades in one step and preserves the official version policy", () => {
		const f = fixture();
		previous(f);
		writeFileSync(path.join(f.mirror, "latest"), floor + "\n");
		const result = runHttpsInstall(f, {}, { official: true, script: prepare(f) });
		expect(result.status, output(result)).toBe(0);
		expect(output(result)).toContain("Looking up the newest release.");
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
		expect(readFileSync(path.join(f.install, notices), "utf8")).toBe("new notices");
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
		expect(readFileSync(path.join(f.install, notices), "utf8")).toBe("new notices");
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
		expect(output(exact)).toContain("Installed rightnow " + version + " to ");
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
		expect(output(result)).toContain(`Signature verified. SHA256SUMS was signed by release key ${fingerprint}`);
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

// The report ends with lines a person or an agent pastes as they are: the full path, doctor before login. They run
// before PATH is set. A Windows or macOS build says it cannot run kit steps, so nobody serves a kit from it.
itSigns("the last lines are full-path commands with doctor before login, and only a Linux build runs kit steps", () => {
	const commandLine = (text: string, words: string): { index: number; file: string } => {
		const match = new RegExp(`^ {2}'([^']+)' ${words}$`, "mu").exec(text);
		return { index: match?.index ?? -1, file: match?.[1] ?? "" };
	};
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	const linux = runInstall(signSums(f), f);
	expect(linux.status, output(linux)).toBe(0);
	const text = output(linux);
	const doctor = commandLine(text, "doctor");
	const request = commandLine(text, "login --request");
	const login = commandLine(text, "login");
	expect(doctor.index, text).toBeGreaterThan(-1);
	// Both sign-ins, by role: login --request asks for runs from this machine, plain login only pulls and verifies kits.
	expect(request.index, text).toBeGreaterThan(doctor.index);
	expect(login.index, text).toBeGreaterThan(request.index);
	expect(doctor.file).toBe(login.file);
	expect(request.file).toBe(login.file);
	expect(text.slice(request.index, login.index)).toContain("only pulls and verifies kits");
	expect(text.slice(doctor.index, request.index)).toContain("to ask for runs from this machine");
	// A person reads these lines: no --json on them. The MCP entry follows them.
	expect(text).not.toMatch(/' (?:doctor|login) --json$/mu);
	expect(text.indexOf('{"mcpServers"')).toBeGreaterThan(login.index);
	const installed = path.join(f.install, "rightnow");
	expect(doctor.file).toBe(printedPath(installed));
	expect(readFileSync(installed, "utf8")).toBe(f.bytes);
	expect(text).not.toContain("cannot run kit steps");
	expect(text.slice(text.indexOf("Installed "))).not.toMatch(/[;–—]/u);

	for (const [target, artifact] of [["windows-x64", "rightnow-windows-x64.exe"], ["darwin-arm64", "rightnow-darwin-arm64"]]) {
		const g = fixture();
		writeMirror(g, artifact!, g.bytes);
		const other = runInstall(signSums(g), g, ["--target", target!]);
		expect(other.status, output(other)).toBe(0);
		expect(output(other)).toContain("This build cannot run kit steps (warm, serve, verify, rollback): install rightnow on the Linux machine with the GPUs.");
		expect(commandLine(output(other), "doctor").index).toBeGreaterThan(-1);
	}
});

// A coding agent runs the binary as an MCP server: the report prints the entry for its settings, with the binary's
// absolute path as JSON, and one line when the folder is not on PATH (the entry works anyway).
itSigns("it ends with the MCP entry for a coding agent, naming the installed binary by its full path, as JSON that parses", () => {
	const f = fixture();
	writeMirror(f, "rightnow-linux-x64", f.bytes);
	const run = runInstall(signSums(f), f);
	expect(run.status, output(run)).toBe(0);
	const text = output(run);
	const doctor = new RegExp(`^ {2}'([^']+)' doctor$`, "mu").exec(text);
	expect(doctor, text).not.toBeNull();
	const entries = text.split("\n").filter((line) => line.startsWith('  {"mcpServers"'));
	expect(entries.length, text).toBe(1);
	const parsed = JSON.parse(entries[0]!);
	expect(parsed).toEqual({ mcpServers: { rightnow: { command: doctor![1], args: ["mcp"] } } });
	expect(text.indexOf(entries[0]!)).toBeGreaterThan(doctor!.index);
	const preview = `  '${doctor![1]}' mcp --config --version-only --human`;
	expect(text.indexOf(preview)).toBeGreaterThan(text.indexOf("' login\n"));
	expect(text.slice(0, text.indexOf(preview))).toContain("Choose one entry.");
	const choice = text.slice(text.indexOf(preview), text.indexOf(entries[0]!));
	expect(choice).toContain("call rightnow_version");
	expect(choice).toContain("full MCP tool list");
	const folder = path.posix.dirname(doctor![1]!);
	expect(text).toContain(`${folder} is not on your PATH: the entry names the full path, so it works anyway.`);
	// Installed again with the folder on PATH, the entry stays and the line goes.
	const onPath = runInstall(signSums(f), f, [], { PATH: f.install + path.delimiter + (process.env.PATH ?? "") });
	expect(onPath.status, output(onPath)).toBe(0);
	expect(output(onPath)).toContain(entries[0]!);
	expect(output(onPath)).not.toContain("the entry names the full path, so it works anyway.");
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
// launcher at the install path is set aside, never deleted; any other rightnow earlier on PATH is named, never touched.
describe("another program named rightnow", () => {
	const OLDER_WRAPPER = '#!/bin/bash\nsource "/home/u/.rightnow-venv/bin/activate"\nexec rightnow "$@"\n';
	const OLDER_PIP = "#!/usr/bin/python3\n# -*- coding: utf-8 -*-\nimport re\nimport sys\nfrom rightnow_cli.cli_minimal import main\nif __name__ == '__main__':\n    sys.exit(main())\n";
	// PATH as the installer sees it: `first` (when given), then the install folder, then this machine's own.
	const pathEnv = (f: Fixture, first?: string): Record<string, string> => {
		const key = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
		return { [key]: [...(first ? [first] : []), f.install, process.env[key] ?? ""].join(path.delimiter) };
	};

	for (const [name, older] of [["its bash wrapper", OLDER_WRAPPER], ["a pip launcher of it", OLDER_PIP]] as const) {
		itSigns(`${name} at the install path is set aside beside it, unchanged, and the new binary takes the name`, () => {
			const f = fixture();
			writeMirror(f, "rightnow-linux-x64", f.bytes);
			writeFileSync(path.join(f.install, "rightnow"), older);
			const result = runInstall(signSums(f), f, ["--version", floor], pathEnv(f));
			expect(result.status, output(result)).toBe(0);
			expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
			expect(readFileSync(path.join(f.install, "rightnow.older"), "utf8")).toBe(older);
			expect(output(result)).toContain("was the launcher of an older program also named rightnow");
			expect(output(result)).not.toContain("comes first on your PATH");
		});
	}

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

	itSigns("an earlier rightnow of ours, or any other file, is replaced as before and nothing is set aside", () => {
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		writeFileSync(path.join(f.install, "rightnow"), "#!/bin/sh\nprintf 'rightnow 0.0.9\\n'\n");
		const result = runInstall(signSums(f), f, ["--version", floor], pathEnv(f));
		expect(result.status, output(result)).toBe(0);
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(f.bytes);
		expect(readdirSync(f.install).filter((n) => n.includes("older"))).toEqual([]);
		expect(output(result)).not.toContain("older program");
	});

	itSigns("an older program's launcher earlier on PATH is named with how to fix it, and left as it is", () => {
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		const earlier = path.join(f.root, "earlier");
		mkdirSync(earlier);
		writeFileSync(path.join(earlier, "rightnow"), OLDER_PIP);
		chmodSync(path.join(earlier, "rightnow"), 0o755);
		const result = runInstall(signSums(f), f, [], pathEnv(f, earlier));
		expect(result.status, output(result)).toBe(0);
		expect(output(result)).toContain("Another rightnow comes first on your PATH:");
		expect(output(result)).toContain("It is an older, unrelated program (the Python package rightnow-cli 1.x).");
		expect(output(result)).not.toContain("pip uninstall");
		expect(output(result)).toContain("Use the full path below to run the new copy.");
		expect(output(result)).toContain(`Put ${printedPath(f.install)} before ${printedPath(earlier)} on your PATH`);
		expect(output(result)).toContain(`'${printedPath(path.join(f.install, "rightnow"))}' doctor`);
		expect(readFileSync(path.join(earlier, "rightnow"), "utf8")).toBe(OLDER_PIP);
	});

	itSigns("any other rightnow earlier on PATH is named, and left as it is", () => {
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", f.bytes);
		const earlier = path.join(f.root, "earlier");
		mkdirSync(earlier);
		const other = "#!/bin/sh\necho other\n";
		writeFileSync(path.join(earlier, "rightnow"), other);
		chmodSync(path.join(earlier, "rightnow"), 0o755);
		const result = runInstall(signSums(f), f, [], pathEnv(f, earlier));
		expect(result.status, output(result)).toBe(0);
		expect(output(result)).toContain("Another rightnow comes first on your PATH:");
		expect(output(result)).toContain("Typing rightnow runs that one, not this one.");
		expect(output(result)).not.toContain("older, unrelated program");
		expect(readFileSync(path.join(earlier, "rightnow"), "utf8")).toBe(other);
	});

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
		expect(text).toContain(`Installed rightnow ${floor} to `);
		expect(text).toContain("BUN_OPTIONS and BUN_BE_BUN are set in this shell. rightnow is built with Bun, which reads them\nbefore rightnow starts, so the lines below may not run here. Unset them first:\n\n  unset BUN_OPTIONS BUN_BE_BUN\n");
		expect(text.indexOf("unset BUN_OPTIONS")).toBeLessThan(text.indexOf("Next, check this machine"));
		expect(text).not.toContain("absent-preload");
		expect(readFileSync(path.join(f.install, "rightnow"), "utf8")).toBe(BUN_LIKE);
	});

	itSigns("one of them is named alone, and values Bun reads as off are not named", () => {
		const f = fixture();
		writeMirror(f, "rightnow-linux-x64", BUN_LIKE);
		const one = runInstall(signSums(f), f, [], { BUN_OPTIONS: "--smol", BUN_BE_BUN: "0" });
		expect(one.status, output(one)).toBe(0);
		expect(output(one)).toContain("BUN_OPTIONS is set in this shell. rightnow is built with Bun, which reads it\n");
		expect(output(one)).toContain("  unset BUN_OPTIONS\n");
		expect(output(one)).not.toContain("BUN_BE_BUN");
		const none = runInstall(signSums(f), f, [], { BUN_OPTIONS: "", BUN_BE_BUN: "false" });
		expect(none.status, output(none)).toBe(0);
		expect(output(none)).not.toContain("set in this shell");
	});
});

// setup agent puts the skill where Claude Code reads it. The installer names it after doctor and login while no skill is
// in Claude Code's folder, or one an older rightnow wrote; a skill of this version, or a file of the person's own, needs
// no line. The fixture uses the current release floor.
describe("the line for Claude Code", () => {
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

	itSigns("with no skill there, it follows doctor and login, before the MCP entry", () => {
		const text = install(null);
		const login = /^ {2}'([^']+)' login$/mu.exec(text);
		expect(login, text).not.toBeNull();
		const at = text.indexOf(`Then, for Claude Code:\n\n  '${login![1]}' setup agent\n`);
		expect(at, text).toBeGreaterThan(login!.index);
		const note = text.slice(login!.index, at);
		expect(note).toContain("can write the skill");
		expect(note).toContain("checks your sign-in with RightNow");
		expect(note).toContain("may open your browser");
		expect(text.indexOf('{"mcpServers"')).toBeGreaterThan(at);
	});

	itSigns("an older skill names its version and this one; this version's, a newer one or the person's own file needs no line", () => {
		const older = install(stamped("0.0.9"));
		expect(older).toContain("checks your sign-in with RightNow");
		expect(older).toContain(`The RightNow skill for Claude Code is from rightnow 0.0.9. To bring it to ${floor}:\n\n`);
		expect(older).toMatch(/^ {2}'[^']+' setup agent$/mu);
		// A Windows CRLF copy is read the same.
		expect(install(stamped("0.0.9").replace(/\n/gu, "\r\n"))).toContain(`is from rightnow 0.0.9. To bring it to ${floor}:`);
		for (const skill of [stamped(floor), stamped("999.0.0"), "---\nname: rightnow\n---\nmine\n"]) {
			expect(install(skill)).not.toMatch(/setup agent|can write the skill/u);
		}
	});

	// Run with --target windows-x64, so the fixture's shell script stands in for the .exe.
	itSigns("the Windows build names the PowerShell line: Git Bash's own window gives rightnow no terminal", () => {
		const folder = "O’Neil ‘tools’ ‚v2‛";
		const text = install(null, ["--target", "windows-x64", "--install-dir", folder]);
		const entry = text.split("\n").find((line) => line.trim().startsWith('{"mcpServers"'));
		const exe = JSON.parse(entry!).mcpServers.rightnow.command as string;
		expect(shellPath(exe)).toEndWith(`/${folder}/rightnow.exe`);
		expect(text).toContain(`/${folder}/rightnow.exe' doctor`);
		expect(text).toContain(`/${folder}/rightnow.exe' mcp --config --version-only --human`);
		const ps = exe.replace(/['\u2018-\u201b]/gu, "$&$&");
		expect(text).toContain(`Then, for Claude Code, in PowerShell:\n\n  & '${ps}' setup agent\n`);
		expect(text).toContain(`+ ';${path.dirname(ps)}', 'User')`);
		expect(text).toContain("run this line in PowerShell.");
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
			expect(r.stderr).toContain("Kit downloads use storage.googleapis.com.");
			expect(r.stderr).not.toMatch(/\*\.|[?&]X-Goog-/i);
			expect(r.stderr).toContain("https://www.rightnowai.co/docs/optimizations/cli");
			expect(r.stderr).not.toMatch(/\b(?:npm|npx)\b|same signed program/i);
			expect(readdirSync(f.install)).toEqual([]);
		}
	}, 90_000);
});
