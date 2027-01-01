// Windows PowerShell installer tests (scripts/install.ps1). The installer checks Ed25519 itself, in PowerShell, so
// these prove that check on RFC 8032's vectors, then run the whole chain over a file:/// mirror with a test-local copy
// pinned to a test key, and a fake rightnow.exe that Windows PowerShell 5.1 compiles. The key pin itself is checked
// on every platform: both installers must trust the same release key.
import { spawn, spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { type AddressInfo, createServer as createLineServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { VERSION } from "../src/core/version.ts";

// Every test here starts Windows PowerShell, and some compile a fake rightnow.exe first: on a busy machine that alone
// passes bun's 5 second default. Each spawn has its own 120 second limit (run, below), so the test limit matches it.
setDefaultTimeout(120_000);

const shipped = readFileSync(path.resolve("scripts/install.ps1"), "utf8");
const shippedSh = readFileSync(path.resolve("scripts/install.sh"), "utf8");

// powershell.exe is Windows PowerShell 5.1, the one every Windows 10 and 11 has; pwsh is PowerShell 7 where installed.
const powershell = process.platform === "win32" ? "powershell.exe" : null;
const pwsh = Bun.which("pwsh");
const anyPowerShell = powershell ?? pwsh;
const itPs = it.skipIf(anyPowerShell === null);
const itWin = it.skipIf(powershell === null);

const run = (exe: string, args: string[], env: Record<string, string> = {}) =>
	spawnSync(exe, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", ...args], {
		encoding: "utf8",
		windowsHide: true,
		timeout: 120_000,
		env: { ...process.env, ...env },
	});

/** What a run said, with one kind of line ending: Write-Host's own differs between a console and a pipe. */
const screenOf = (out: ReturnType<typeof run>): string => out.stdout.replace(/\r\n/gu, "\n");

const roots: string[] = [];
const scratch = (): string => {
	const root = mkdtempSync(path.join(tmpdir(), "rightnow-ps1-"));
	roots.push(root);
	return root;
};
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("the pinned release key", () => {
	it("is the key install.sh pins, and its fingerprint is sha256 of the raw key", () => {
		const spki = /\$RELEASE_KEY_SPKI = '([A-Za-z0-9+/=]+)'/u.exec(shipped)?.[1];
		const fingerprint = /\$RELEASE_KEY_FINGERPRINT = '([0-9a-f]{64})'/u.exec(shipped)?.[1];
		const shPem = /-----BEGIN PUBLIC KEY-----\n([A-Za-z0-9+/=]+)\n-----END PUBLIC KEY-----/u.exec(shippedSh)?.[1];
		const shFingerprint = /RELEASE_KEY_FINGERPRINT="([0-9a-f]{64})"/u.exec(shippedSh)?.[1];
		expect(spki).toBe(shPem);
		expect(fingerprint).toBe(shFingerprint);
		const raw = Buffer.from(spki!, "base64").subarray(12);
		expect(createHash("sha256").update(raw).digest("hex")).toBe(fingerprint!);
	});

	it("is plain ASCII, so Invoke-RestMethod and Invoke-Expression read it the same under every code page", () => {
		expect(/[^\x09\x0a\x0d\x20-\x7e]/u.test(shipped)).toBe(false);
	});
});

// Each check starts PowerShell and does the curve math in it, about 1.7 s on the CI runner: bun's 5 s default stopped
// the third start on a busy runner, so these take a minute.
describe("the Ed25519 check, in PowerShell", () => {
	// The verifier is the script's #region ed25519, run alone, so a test never touches the network.
	const region = shipped.slice(shipped.indexOf("\t#region ed25519"), shipped.indexOf("\t#endregion ed25519"));
	const verify = (key: Buffer, message: Buffer, signature: Buffer): string => {
		const dir = scratch();
		const harness = path.join(dir, "verify.ps1");
		writeFileSync(path.join(dir, "msg"), message);
		writeFileSync(
			harness,
			[
				"$ErrorActionPreference = 'Stop'",
				"Set-StrictMode -Version 2.0",
				region,
				`$key = ConvertFrom-Hex '${key.toString("hex")}'`,
				`$sig = ConvertFrom-Hex '${signature.toString("hex")}'`,
				"$msg = [IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'msg'))",
				"Write-Output ('works=' + (Test-Ed25519Works) + ' valid=' + (Test-Ed25519 $key $msg $sig))",
			].join("\n"),
		);
		const out = run(anyPowerShell!, ["-File", harness]);
		expect(out.stderr).toBe("");
		return out.stdout.trim();
	};

	itPs("passes RFC 8032 test 1 and refuses it with one bit changed", () => {
		const key = Buffer.from("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "hex");
		const sig = Buffer.from(
			"e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
			"hex",
		);
		expect(verify(key, Buffer.alloc(0), sig)).toBe("works=True valid=True");
		const flipped = Buffer.from(sig);
		flipped[63] = flipped[63]! ^ 0x01;
		expect(verify(key, Buffer.alloc(0), flipped)).toBe("works=True valid=False");
	}, 60_000);

	itPs("agrees with node:crypto on a fresh key, and refuses another key's signature and S + L", () => {
		const message = Buffer.from("50a5662a  rightnow-windows-x64.exe\n");
		const mine = generateKeyPairSync("ed25519");
		const other = generateKeyPairSync("ed25519");
		const raw = mine.publicKey.export({ format: "der", type: "spki" }).subarray(12);
		const sig = cryptoSign(null, message, mine.privateKey);
		expect(verify(raw, message, sig)).toBe("works=True valid=True");
		expect(verify(raw, message, cryptoSign(null, message, other.privateKey))).toBe("works=True valid=False");
		// S + L is the same point but not the canonical scalar: RFC 8032 refuses it, and so must this.
		const L = (1n << 252n) + 27742317777372353535851937790883648493n;
		let s = 0n;
		for (let i = 63; i >= 32; i--) s = (s << 8n) | BigInt(sig[i]!);
		s += L;
		const bumped = Buffer.from(sig);
		for (let i = 32; i < 64; i++) {
			bumped[i] = Number(s & 0xffn);
			s >>= 8n;
		}
		expect(verify(raw, message, bumped)).toBe("works=True valid=False");
	}, 60_000);
});

describe("test-pinned installer over a file:/// mirror (Windows PowerShell 5.1)", () => {
	const floor = /^\s*\$MIN_RELEASE = '([0-9.]+)'$/mu.exec(shipped)?.[1];
	if (!floor) throw new Error("Missing installer minimum");
	const keys = generateKeyPairSync("ed25519");
	const spki = keys.publicKey.export({ format: "der", type: "spki" });
	const fingerprint = createHash("sha256").update(spki.subarray(12)).digest("hex");
	// What every build of the CLI carries, and what the installers know a copy of it by.
	const OURS = "rightnow-trace.v1 https://www.rightnowai.co/api/cli/v1";
	const oldCli = `an older copy of ours, ${OURS}`;
	let fakeExe = "";
	let pinned = "";
	const ourNotices = (version: string) => Buffer.from(`rightnow ${version}: third-party notices\n\nThe rightnow binary has no runtime dependencies of its own.\n`);
	const notices = ourNotices(floor);
	// The user's part of the registry, in a file: the value as it is stored, and the kind it was written as.
	const KEY = [
		"(New-Object PSObject | Add-Member -PassThru ScriptMethod GetValue { param($n, $d, $o) if ($n -ne 'Path' -or \"$o\" -ne 'DoNotExpandEnvironmentNames') { throw 'another value' }; [IO.File]::ReadAllText($env:RN_TEST_KEY) }",
		"Add-Member -PassThru ScriptMethod SetValue { param($n, $v, $k) if ($n -ne 'Path' -or \"$k\" -ne 'ExpandString') { throw 'another value' }; [IO.File]::WriteAllText($env:RN_TEST_KEY, $v) }",
		"Add-Member -PassThru ScriptMethod Dispose { })",
	].join(" | ");

	const buildExe = (dir: string, line: string) => {
		const exe = path.join(dir, "fake.exe");
		const source = `using System;
public static class P {
    public static int Main(string[] args) {
        if (args.Length > 0 && args[0] == "connect") {
            foreach (string name in new[] { "BUN_OPTIONS", "BUN_BE_BUN", "RIGHTNOW_INSTALL_COPY" })
                if (Environment.GetEnvironmentVariable(name) != null) return 8;
            System.IO.File.WriteAllText(Environment.GetEnvironmentVariable("RN_TEST_CONNECT"), string.Join("\\0", Environment.GetCommandLineArgs()));
            Console.WriteLine("CONNECT");
            return Console.ReadLine() == "here" ? 7 : 9;
        }
        Console.WriteLine(${JSON.stringify(line)});
        return 0;
    }
}`;
		const built = run(powershell!, [
			"-Command",
			`Add-Type -TypeDefinition '${source}' -OutputAssembly '${exe}' -OutputType ConsoleApplication`,
		]);
		expect(built.status).toBe(0);
		// Behind the end of the program, where Windows does not look.
		appendFileSync(exe, `\n${OURS}\n`);
		return exe;
	};

	beforeAll(() => {
		if (powershell === null) return;
		const dir = scratch();
		fakeExe = buildExe(dir, `rightnow ${floor}`);
		pinned = path.join(dir, "install.ps1");
		const swapped = shipped
			.replace(/\$RELEASE_KEY_SPKI = '[^']+'/u, `$RELEASE_KEY_SPKI = '${spki.toString("base64")}'`)
			.replace(/\$RELEASE_KEY_FINGERPRINT = '[0-9a-f]+'/u, `$RELEASE_KEY_FINGERPRINT = '${fingerprint}'`)
			// The user PATH of the person who runs the tests is never read: a test says what it holds.
			.replace("[Environment]::GetEnvironmentVariable('Path', 'User')", "$env:RN_TEST_USER_PATH")
			// Nor is it ever written: a file stands in for the key, and nothing is announced.
			.replace("[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)", () => KEY)
			.replace("[Environment]::SetEnvironmentVariable('RIGHTNOW_PATH_REFRESH', [NullString]::Value, 'User')", "$null = 'announced'");
		expect(swapped).toContain(fingerprint);
		expect(swapped).toContain("$env:RN_TEST_USER_PATH");
		expect(swapped).toContain(KEY);
		expect(swapped).not.toMatch(/CurrentUser|SetEnvironmentVariable\([^)]*'User'\)/u);
		writeFileSync(pinned, swapped);
	});

	const mirror = (opts: { sign?: "good" | "other" | "none"; tamperSums?: boolean; tamperExe?: boolean; line?: string; packed?: { listed?: (exe: Buffer) => Buffer; served?: (exe: Buffer) => Buffer | null } } = {}) => {
		const root = scratch();
		const dir = path.join(root, "mirror");
		mkdirSync(dir);
		const exe = readFileSync(opts.line === undefined ? fakeExe : buildExe(root, opts.line));
		const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
		const pack = opts.packed ? (opts.packed.listed ?? gzipSync)(exe) : null;
		const served = pack && (opts.packed!.served ? opts.packed!.served(exe) : pack);
		if (served) writeFileSync(path.join(dir, "rightnow-windows-x64.exe.gz"), served);
		const sums = Buffer.from(
			`${sha(exe)}  rightnow-windows-x64.exe\n${sha(notices)}  THIRD-PARTY-NOTICES.txt\n${pack ? `${sha(pack)}  rightnow-windows-x64.exe.gz\n` : ""}`,
		);
		writeFileSync(path.join(dir, "rightnow-windows-x64.exe"), opts.tamperExe ? Buffer.concat([exe, Buffer.from("x")]) : exe);
		writeFileSync(path.join(dir, "THIRD-PARTY-NOTICES.txt"), notices);
		const signer = opts.sign === "other" ? generateKeyPairSync("ed25519").privateKey : keys.privateKey;
		if (opts.sign !== "none") writeFileSync(path.join(dir, "SHA256SUMS.sig"), cryptoSign(null, sums, signer));
		const list = Buffer.from(sums);
		if (opts.tamperSums) list[0] = list[0] === 0x30 ? 0x31 : 0x30;
		writeFileSync(path.join(dir, "SHA256SUMS"), list);
		return { url: `file:///${dir.replaceAll("\\", "/")}`, install: path.join(root, "bin") };
	};

	const install = (m: { url: string; install: string }, env: Record<string, string> = {}, args: string[] = []) =>
		run(powershell!, ["-File", pinned, "-BaseUrl", m.url, "-InstallDir", m.install, ...args], {
			RIGHTNOW_VERSION: "", RIGHTNOW_ALLOW_UNSIGNED: "", RIGHTNOW_ALLOW_OLD: "", ...env,
		});

	itWin("installs a signed mirror: signature, checksums, notices, then the binary under its name", () => {
		const m = mirror();
		const out = install(m);
		expect(out.status).toBe(0);
		expect(screenOf(out)).toContain(`RightNow CLI\n  From ${m.url}\n`);
		expect(screenOf(out)).toMatch(/^ {2}[+\u2713] Signature verified$/mu);
		// No version was named, so the version that the program itself answered stands beside its place.
		expect(screenOf(out)).toContain(` Installed ${floor}   ${path.join(m.install, "rightnow.exe")}\n`);
		expect(readdirSync(m.install).sort()).toEqual(["THIRD-PARTY-NOTICES.txt", "rightnow.exe"]);
		// Again over the first: the old binary steps aside and is gone, the notices are replaced, nothing staged is left.
		// So does what an update before it had to leave, because a session still ran it. A file of another name is not ours.
		// The copy of an install that is at work at this moment is its way back: this very test's program stands for it.
		const working = `.rightnow.previous.${process.pid}.exe`;
		for (const name of [".rightnow.previous.4711.exe", ".rightnow.previous.mine.exe", working]) writeFileSync(path.join(m.install, name), "an older one");
		const again = install(m);
		expect(again.status).toBe(0);
		expect(readdirSync(m.install).sort()).toEqual([working, ".rightnow.previous.mine.exe", "THIRD-PARTY-NOTICES.txt", "rightnow.exe"].sort());
		rmSync(path.join(m.install, working));
	});

	itWin("a shared folder keeps the other program's notices through install and update", () => {
		const m = mirror(), name = "THIRD-PARTY-NOTICES.txt", theirs = path.join(m.install, name), ours = path.join(m.install, "rightnow-" + name);
		mkdirSync(m.install);
		const other = "rightnow 1.2.3: third-party notices\n\nAnother program's notices\n";
		writeFileSync(theirs, other);
		for (const update of [false, true]) {
			if (update) writeFileSync(ours, ourNotices("0.9.1"));
			const out = install(m);
			expect(out.status, screenOf(out)).toBe(0);
			expect(screenOf(out)).not.toContain(name);
			expect(readFileSync(theirs, "utf8")).toBe(other);
			expect(readFileSync(ours)).toEqual(notices);
		}
		writeFileSync(ours, "another file");
		expect(install(m).status).toBe(1);
		expect([readFileSync(theirs, "utf8"), readFileSync(ours, "utf8")]).toEqual([other, "another file"]);
	}, 60_000);

	itWin("an interruption on either side of the program rename keeps the matching notices", () => {
		const text = readFileSync(pinned, "utf8"), start = "\t$ProgressPreference = 'SilentlyContinue'\n";
		for (const after of [false, true]) {
			const m = mirror(), script = path.join(scratch(), "install.ps1");
			mkdirSync(m.install);
			const exe = path.join(m.install, "rightnow.exe"), page = path.join(m.install, "THIRD-PARTY-NOTICES.txt");
			writeFileSync(exe, oldCli);
			writeFileSync(page, "old notices");
			const beside = path.join(m.install, "rightnow-THIRD-PARTY-NOTICES.txt");
			writeFileSync(beside, ourNotices("0.9.1"));
			const stop = "if ($LiteralPath -like '*.exe.download.*' -and $Destination -like '*\\rightnow.exe') { exit 130 }";
			writeFileSync(script, text.replace(start, `${start}	function Move-Item([string]$LiteralPath, [string]$Destination, [switch]$Force) {
		${after ? "" : stop}
		Microsoft.PowerShell.Management\\Move-Item -LiteralPath $LiteralPath -Destination $Destination -Force:$Force
		${after ? stop : ""}
	}
`));
			const out = run(powershell!, ["-File", script, "-BaseUrl", m.url, "-InstallDir", m.install, "-Version", floor], { RIGHTNOW_VERSION: "", RIGHTNOW_ALLOW_UNSIGNED: "", RIGHTNOW_ALLOW_OLD: "" });
			expect(out.status, screenOf(out)).toBe(130);
			expect(readFileSync(exe)).toEqual(after ? readFileSync(fakeExe) : Buffer.from(oldCli));
			expect(readFileSync(page, "utf8")).toBe("old notices");
			expect(readFileSync(beside)).toEqual(after ? notices : ourNotices("0.9.1"));
		}
	}, 60_000);

	itWin("waits for a virus scanner that holds a program which was just written, and gives up after a while", () => {
		const m = mirror(), text = readFileSync(pinned, "utf8"), start = "\t$ProgressPreference = 'SilentlyContinue'\n";
		expect(text.split(start)).toHaveLength(2);
		// The first install moves the new program, the second also the one that is there.
		for (const [times, status] of [[2, 0], [2, 0], [99, 1]] as const) {
			const script = path.join(scratch(), "install.ps1");
			writeFileSync(script, text.replace(start, `${start}\t$scanner = @{}
	function Start-Sleep { }
	function Move-Item([string]$LiteralPath, [string]$Destination, [switch]$Force) {
		$scanner[$LiteralPath] = 1 + [int]$scanner[$LiteralPath]
		if ($LiteralPath -like '*.exe*' -and $scanner[$LiteralPath] -le ${times}) { throw 'The process cannot access the file.' }
		Microsoft.PowerShell.Management\\Move-Item -LiteralPath $LiteralPath -Destination $Destination -Force:$Force
	}
`));
			// An older copy that an earlier update set aside stays while the new program has no place: it can be the only one that is left.
			if (status) writeFileSync(path.join(m.install, ".rightnow.previous.4711.exe"), "an older one");
			const out = run(powershell!, ["-File", script, "-BaseUrl", m.url, "-InstallDir", m.install], { RIGHTNOW_VERSION: "", RIGHTNOW_ALLOW_UNSIGNED: "", RIGHTNOW_ALLOW_OLD: "" });
			expect(out.status, screenOf(out)).toBe(status);
			if (status) expect(screenOf(out)).toContain("Nothing has been replaced.");
			expect(readdirSync(m.install).sort()).toEqual([...(status ? [".rightnow.previous.4711.exe"] : []), "THIRD-PARTY-NOTICES.txt", "rightnow.exe"]);
		}
		// Nothing can take the program's own name, neither the new one nor the older one on its way back: then nobody says that nothing changed.
		const script = path.join(scratch(), "install.ps1"), was = readFileSync(path.join(m.install, "rightnow.exe"));
		writeFileSync(script, text.replace(start, `${start}\tfunction Start-Sleep { }
	function Move-Item([string]$LiteralPath, [string]$Destination, [switch]$Force) {
		if ($Destination -like '*\\rightnow.exe') { throw 'The process cannot access the file.' }
		Microsoft.PowerShell.Management\\Move-Item -LiteralPath $LiteralPath -Destination $Destination -Force:$Force
	}
`));
		const out = run(powershell!, ["-File", script, "-BaseUrl", m.url, "-InstallDir", m.install], { RIGHTNOW_VERSION: "", RIGHTNOW_ALLOW_UNSIGNED: "", RIGHTNOW_ALLOW_OLD: "" });
		expect(out.status, screenOf(out)).toBe(1);
		expect(screenOf(out)).toContain("so there is no rightnow now. Run the same line again.");
		expect(screenOf(out)).not.toContain("Nothing has been replaced");
		const kept = readdirSync(m.install).find((name) => /^\.rightnow\.previous\.\d+\.exe$/.test(name) && name !== ".rightnow.previous.4711.exe");
		expect(screenOf(out).replace(/\s+/g, "")).toContain(`Theolderoneiskeptat${path.join(m.install, kept!)}.`.replace(/\s+/g, ""));
		expect(readFileSync(path.join(m.install, kept!)).equals(was)).toBe(true);
		// Another install at the same moment put one there: then nobody says that there is none.
		for (const file of readdirSync(m.install)) rmSync(path.join(m.install, file), { recursive: true });
		writeFileSync(path.join(m.install, "rightnow.exe"), was);
		writeFileSync(script, text.replace(start, `${start}\tfunction Start-Sleep { }
	function Move-Item([string]$LiteralPath, [string]$Destination, [switch]$Force) {
		if ($Destination -like '*\\rightnow.exe') { [IO.File]::WriteAllText($Destination, 'another'); throw 'The process cannot access the file.' }
		Microsoft.PowerShell.Management\\Move-Item -LiteralPath $LiteralPath -Destination $Destination -Force:$Force
	}
`));
		const two = run(powershell!, ["-File", script, "-BaseUrl", m.url, "-InstallDir", m.install], { RIGHTNOW_VERSION: "", RIGHTNOW_ALLOW_UNSIGNED: "", RIGHTNOW_ALLOW_OLD: "" });
		expect(two.status, screenOf(two)).toBe(1);
		expect(screenOf(two)).toContain("Nothing has been replaced. Run the same line again.");
		expect(screenOf(two)).not.toContain("there is no rightnow now");
		expect(readFileSync(path.join(m.install, "rightnow.exe"), "utf8")).toBe("another");
	}, 60_000);

	itWin("refuses a SHA256SUMS the pinned key did not sign, and installs nothing", () => {
		for (const opts of [{ tamperSums: true }, { sign: "other" as const }]) {
			const m = mirror(opts);
			const out = install(m);
			expect(out.status).toBe(1);
			expect(out.stdout).toContain("SIGNATURE VERIFICATION FAILED on SHA256SUMS. Nothing has been installed.");
			expect(existsSync(path.join(m.install, "rightnow.exe"))).toBe(false);
		}
	});

	itWin("refuses a binary that does not match the signed checksum, and leaves no staged file", () => {
		const m = mirror({ tamperExe: true });
		const out = install(m);
		expect(out.status).toBe(1);
		expect(out.stdout).toContain("checksum mismatch on rightnow-windows-x64.exe. Nothing has been installed.");
		expect(existsSync(m.install) ? readdirSync(m.install) : []).toEqual([]);
	});

	itWin("stops a binary that never answers --version at the limit, and installs nothing", () => {
		const dir = scratch();
		const hangExe = path.join(dir, "hang.exe");
		const source =
			'public static class P { public static int Main(string[] a) { System.Console.WriteLine("rightnow 0.1.0 fixture"); System.Threading.Thread.Sleep(60000); return 0; } }';
		const built = run(powershell!, ["-Command", `Add-Type -TypeDefinition '${source}' -OutputAssembly '${hangExe}' -OutputType ConsoleApplication`]);
		expect(built.status).toBe(0);
		// The same installer with a 3 second limit in place of 60, so the test does not wait a minute.
		const quick = path.join(dir, "install.ps1");
		const limited = readFileSync(pinned, "utf8").replace("$process.WaitForExit(60000)", "$process.WaitForExit(3000)");
		expect(limited).not.toBe(readFileSync(pinned, "utf8"));
		writeFileSync(quick, limited);
		const m = mirror();
		const exe = readFileSync(hangExe);
		const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
		const mirrorDir = m.url.replace(/^file:\/\/\//u, "");
		const sums = Buffer.from(`${sha(exe)}  rightnow-windows-x64.exe\n${sha(notices)}  THIRD-PARTY-NOTICES.txt\n`);
		writeFileSync(path.join(mirrorDir, "rightnow-windows-x64.exe"), exe);
		writeFileSync(path.join(mirrorDir, "SHA256SUMS"), sums);
		writeFileSync(path.join(mirrorDir, "SHA256SUMS.sig"), cryptoSign(null, sums, keys.privateKey));
		const started = Date.now();
		const out = run(powershell!, ["-File", quick, "-BaseUrl", m.url, "-InstallDir", m.install]);
		expect(Date.now() - started).toBeLessThan(45_000);
		expect(out.status).toBe(1);
		expect(out.stdout).toContain("it did not answer --version within 60 seconds");
		expect(existsSync(path.join(m.install, "rightnow.exe"))).toBe(false);
	});

	itWin("refuses a file mirror without a signature before staging any files", () => {
		const m = mirror({ sign: "none" });
		const out = install(m);
		expect(out.status).toBe(1);
		expect(out.stdout).toContain("serves no SHA256SUMS.sig");
		expect(existsSync(m.install)).toBe(false);
	});

	itWin("refuses the unsigned option for both signed and unsigned mirrors", () => {
		for (const sign of ["good", "none"] as const) {
			const m = mirror({ sign });
			const out = install(m, { RIGHTNOW_ALLOW_UNSIGNED: "1" });
			expect(out.status).toBe(1);
			expect(out.stdout).toContain("a mirror requires a signed SHA256SUMS");
			expect(existsSync(m.install)).toBe(false);
		}
	});

	// Keep source selection, version checks and the signed files real. Only the
	// transport is local, including when the default source is selected.
	const fromHttps = (m: { url: string; install: string }, env: Record<string, string>) => {
		const fixture = path.join(path.dirname(m.install), "install.ps1");
		const local = readFileSync(pinned, "utf8")
			.replace("$mirror = Get-MirrorFolder $Url", "$mirror = Get-MirrorFolder ($env:RN_TEST_FILES + '/' + ([uri]$Url).Segments[-1])")
			.replace("$client = Get-HttpClient", "throw 'Unexpected network access'");
		if (!local.includes("$env:RN_TEST_FILES") || !local.includes("Unexpected network access")) throw new Error("Missing local transport");
		writeFileSync(fixture, local);
		return run(powershell!, ["-File", fixture, "-InstallDir", m.install], {
			RN_TEST_FILES: m.url, RIGHTNOW_INSTALL_BASE_URL: "", RIGHTNOW_VERSION: floor, RIGHTNOW_ALLOW_UNSIGNED: "", ...env,
		});
	};

	// The program as gzip, from the release after 2.6.31. What is asked for is written down by the installer's own download.
	describe("the packed program of an official release", () => {
		const EXE = "rightnow-windows-x64.exe";
		const ROOM: [string, string] = ["[math]::Floor((New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot([System.IO.Path]::GetFullPath($Folder)))).AvailableFreeSpace / 1MB)", "[math]::Floor(5000)"];
		const packedRun = (m: { url: string; install: string }, swaps: [string, string][] = [], env: Record<string, string> = {}) => {
			const fixture = path.join(path.dirname(m.install), "install-packed.ps1");
			const log = path.join(path.dirname(m.install), "asked.txt");
			let text = readFileSync(pinned, "utf8");
			for (const [from, to] of [
				["$mirror = Get-MirrorFolder $Url", "[System.IO.File]::AppendAllText($env:RN_TEST_ASKED, ([uri]$Url).Segments[-1] + \"`n\"); $mirror = Get-MirrorFolder ($env:RN_TEST_FILES + '/' + ([uri]$Url).Segments[-1])"],
				["$client = Get-HttpClient", "throw 'Unexpected network access'"], ...(swaps.some(([from]) => from === ROOM[0]) ? [] : [ROOM]), ...swaps,
			] as [string, string][]) {
				if (!text.includes(from)) throw new Error(`install.ps1 no longer holds: ${from}`);
				text = text.replace(from, () => to);
			}
			writeFileSync(fixture, text);
			mkdirSync(m.install, { recursive: true });
			writeFileSync(path.join(m.install, "rightnow.exe"), oldCli);
			writeFileSync(log, "");
			const out = run(powershell!, ["-File", fixture, "-InstallDir", m.install], {
				RN_TEST_FILES: m.url, RN_TEST_ASKED: log, RIGHTNOW_INSTALL_BASE_URL: "", RIGHTNOW_VERSION: floor, RIGHTNOW_ALLOW_UNSIGNED: "", ...env,
			});
			return { ...out, asked: readFileSync(log, "utf8").trim().split("\n") };
		};
		const program = (m: { url: string }): Buffer => readFileSync(path.join(m.url.replace(/^file:\/\/\//u, ""), EXE));
		const installed = (m: { url: string; install: string }, out: ReturnType<typeof packedRun>): void => {
			expect(out.status, out.stdout).toBe(0);
			expect(readFileSync(path.join(m.install, "rightnow.exe")).equals(program(m))).toBe(true);
			expect(readdirSync(m.install).sort()).toEqual(["THIRD-PARTY-NOTICES.txt", "rightnow.exe"]);
		};
		const refused = (m: { install: string }, out: ReturnType<typeof packedRun>, words: string): void => {
			expect(out.status, out.stdout).toBe(1);
			expect(out.stdout).toContain(words);
			expect(readdirSync(m.install)).toEqual(["rightnow.exe"]);
			expect(readFileSync(path.join(m.install, "rightnow.exe"), "utf8")).toBe(oldCli);
		};

		itWin("comes instead of the whole one, after the list and its signature", () => {
			const m = mirror({ packed: {} });
			const out = packedRun(m);
			installed(m, out);
			expect(out.asked).not.toContain(EXE);
			expect(out.asked.indexOf(`${EXE}.gz`)).toBeGreaterThan(out.asked.indexOf("SHA256SUMS.sig"));
			expect(out.asked.indexOf("SHA256SUMS.sig")).toBeGreaterThan(out.asked.indexOf("SHA256SUMS"));
		});

		itWin("stays away where it is not listed, not served, does not open or has no room: the whole one comes", () => {
			for (const [opts, swaps, packAsked] of [
				[{}, [], false],
				[{ packed: { served: () => null } }, [], true],
				[{ packed: { listed: () => Buffer.from("no gzip at all") } }, [], true],
				[{ packed: {} }, [[ROOM[0], "[math]::Floor(120)"]], false],
			] as [Parameters<typeof mirror>[0], [string, string][], boolean][]) {
				const m = mirror(opts);
				const out = packedRun(m, swaps);
				installed(m, out);
				expect(out.asked).toContain(EXE);
				expect(out.asked.includes(`${EXE}.gz`)).toBe(packAsked);
			}
		});

		itWin("is not asked for from a mirror, or where the signature does not hold or is not checked", () => {
			const other = mirror({ packed: {} });
			const fromMirror = packedRun(other, [], { RIGHTNOW_INSTALL_BASE_URL: "https://mirror.invalid/release" });
			installed(other, fromMirror);
			expect(fromMirror.asked).not.toContain(`${EXE}.gz`);
			const bad = mirror({ packed: {}, tamperSums: true });
			const stopped = packedRun(bad);
			refused(bad, stopped, "SIGNATURE VERIFICATION FAILED");
			expect(stopped.asked).not.toContain(`${EXE}.gz`);
			const unsigned = mirror({ packed: {}, sign: "none" });
			const allowed = packedRun(unsigned, [], { RIGHTNOW_ALLOW_UNSIGNED: "1" });
			installed(unsigned, allowed);
			expect(allowed.asked).not.toContain(`${EXE}.gz`);
		});

		itWin("one that is refused brings the whole one, one that breaks off says so", () => {
			const head = "function Save-RnFile([string]$Url, [string]$Destination, [long]$MaxBytes, [bool]$Tell = $false) {";
			const answers = (then: string): [string, string][] => [[head, `${head}\n\t\tif ($Url.EndsWith('.gz')) { ${then} }`]];
			const shut = mirror({ packed: {} });
			const whole = packedRun(shut, answers("Fail 'downloading failed: HTTP 403.'"));
			installed(shut, whole);
			expect(whole.stdout).not.toContain("403");
			const cut = mirror({ packed: {} });
			const broken = packedRun(cut, answers("[System.IO.File]::WriteAllText($Destination, 'half'); Fail 'The download broke off. Run the line again.'"));
			refused(cut, broken, "rightnow install: The download broke off. Run the line again.");
			expect(broken.asked).not.toContain(EXE);
		});

		itWin("other bytes and another program are refused, one that swells is left, and the program that was there stays", () => {
			const another = gzipSync("another program");
			const bytes = mirror({ packed: { served: () => another } });
			refused(bytes, packedRun(bytes), `checksum mismatch on ${EXE}.gz. Nothing has been installed.`);
			const opens = mirror({ packed: { listed: () => another } });
			refused(opens, packedRun(opens), `checksum mismatch on ${EXE}. Nothing has been installed.`);
			// The limit of the opened file, here below the program's own size: the packed form is given up and the whole one comes.
			const swells = mirror({ packed: {} });
			const out = packedRun(swells, [["Expand-RnFile $packed $staged $MAX_BINARY", "Expand-RnFile $packed $staged 1000"]]);
			installed(swells, out);
			expect(out.asked.slice(-2)).toContain(EXE);
		});
	});

	itWin("HTTPS mirrors use the same signature and exact version rules as file mirrors", () => {
		const env = { RIGHTNOW_INSTALL_BASE_URL: "https://mirror.invalid/release" };
		const m = mirror();
		const unsigned = fromHttps(m, { ...env, RIGHTNOW_ALLOW_UNSIGNED: "1" });
		expect(unsigned.status).toBe(1);
		expect(unsigned.stdout).toContain("a mirror requires a signed SHA256SUMS");
		expect(existsSync(m.install)).toBe(false);
		const missing = fromHttps(mirror({ sign: "none" }), env);
		expect(missing.status).toBe(1);
		expect(missing.stdout).toContain("serves no SHA256SUMS.sig");
		const mismatch = fromHttps(m, { ...env, RIGHTNOW_VERSION: "987.6.5" });
		expect(mismatch.status).toBe(1);
		expect(mismatch.stdout).toContain(`rightnow ${floor}, not rightnow 987.6.5`);
		expect(readdirSync(m.install)).toEqual([]);
		expect(fromHttps(m, env).status).toBe(0);
	});

	// 2026-12-24: a full disk, a line cut in the middle and one that stands still each say what happened. The transport
	// is real: .NET's own client against a server on this machine, which answers for the program as it is told to.
	const swapped = (m: { install: string }, swaps: [string, string][]): string => {
		let text = readFileSync(pinned, "utf8");
		for (const [from, to] of swaps) {
			if (!text.includes(from)) throw new Error(`install.ps1 no longer holds: ${from}`);
			text = text.replace(from, () => to);
		}
		const file = path.join(path.dirname(m.install), "install-swapped.ps1");
		writeFileSync(file, text);
		return file;
	};
	const fromServer = async (m: { url: string; install: string }, how: "whole" | "cut" | "still" | "gone", swaps: [string, string][] = []) => {
		const folder = m.url.replace(/^file:\/\/\//u, "");
		const server = createServer((request, response) => {
			const name = path.basename(request.url!);
			if (name === "rightnow-windows-x64.exe" && how === "gone") {
				response.writeHead(404).end();
				return;
			}
			const bytes = readFileSync(path.join(folder, name));
			response.writeHead(200, { "content-length": bytes.length });
			if (name !== "rightnow-windows-x64.exe" || how === "whole") {
				response.end(bytes);
				return;
			}
			response.write(bytes.subarray(0, 1024));
			if (how === "cut") setTimeout(() => response.destroy(), 300);
		});
		await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
		try {
			const script = swapped(m, [["-or $Uri.Scheme -ne 'https'", ""], ...swaps]);
			const child = spawn(powershell!, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script,
				"-BaseUrl", `http://127.0.0.1:${(server.address() as AddressInfo).port}/release`, "-InstallDir", m.install], {
				env: { ...process.env, RIGHTNOW_VERSION: floor, RIGHTNOW_ALLOW_UNSIGNED: "", RIGHTNOW_ALLOW_OLD: "" }, timeout: 60_000,
			});
			let stdout = "";
			child.stdout.on("data", (part) => { stdout += String(part); });
			const status = await new Promise<number | null>((done, broken) => { child.on("close", done); child.on("error", broken); });
			return { status, stdout: stdout.replace(/\r\n/gu, "\n") };
		} finally {
			server.closeAllConnections();
			await new Promise<void>((done) => server.close(() => done()));
		}
	};
	const withProgram = () => {
		const m = mirror();
		mkdirSync(m.install);
		writeFileSync(path.join(m.install, "rightnow.exe"), oldCli);
		return m;
	};
	const untouched = (m: { install: string }): void => {
		expect(readdirSync(m.install)).toEqual(["rightnow.exe"]);
		expect(readFileSync(path.join(m.install, "rightnow.exe"), "utf8")).toBe(oldCli);
	};

	itWin("a line that is cut or stands still broke off, and the program that was there stays", async () => {
		const m = withProgram();
		const cut = await fromServer(m, "cut");
		expect(cut.status).toBe(1);
		expect(cut.stdout).toContain("rightnow install: The download broke off. Run the line again.\n");
		expect(cut.stdout).toContain("Nothing has been installed.");
		untouched(m);
		// Some streams end quietly where the line was cut: the promised length still tells.
		const quiet = await fromServer(m, "whole", [["$length = $response.Content.Headers.ContentLength", "$length = $response.Content.Headers.ContentLength + 1"]]);
		expect(quiet.status).toBe(1);
		expect(quiet.stdout).toContain("The download broke off. Run the line again.");
		untouched(m);
		// The shipped script waits a minute; two seconds here.
		const still = await fromServer(m, "still", [["[TimeSpan]::FromSeconds(60)", "[TimeSpan]::FromSeconds(2)"]]);
		expect(still.status).toBe(1);
		expect(still.stdout).toContain("rightnow install: The download broke off. Run the line again.\n  127.0.0.1 sent nothing for a minute. Nothing has been installed.\n");
		untouched(m);
		const gone = await fromServer(m, "gone");
		expect(gone.status).toBe(1);
		expect(gone.stdout).toContain("lists rightnow-windows-x64.exe but does not serve it.");
		untouched(m);
	}, 120_000);

	itWin("a write that failed says how much is free, how much it takes, and where", async () => {
		const m = withProgram();
		const full = "throw (New-Object System.IO.IOException 'There is not enough space on the disk.')";
		const little: [string, string] = ["[math]::Floor((New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot([System.IO.Path]::GetFullPath($Folder)))).AvailableFreeSpace / 1MB)", "[math]::Floor(30.7)"];
		const where = `rightnow install: not enough free space in ${m.install}\n  It has 30 MB free and RightNow needs 95 MB there. Nothing has been installed.\n  Free some space, or pick another folder with -InstallDir. Then run the line again.\n`;
		const onProgram = "if ($MaxBytes -ge $MAX_BINARY) { ";
		for (const [from, to] of [
			["$out.Write($buffer, 0, $read)", `${onProgram}${full} } else { $out.Write($buffer, 0, $read) }`],
			["$out.Flush()", `${onProgram}${full} } else { $out.Flush() }`],
		] as [string, string][]) {
			const out = await fromServer(m, "whole", [[from, to], little]);
			expect(out.status).toBe(1);
			expect(out.stdout).toContain(where);
			untouched(m);
		}
		const copy = "Copy-Item -LiteralPath $mirror -Destination $Destination -ErrorAction Stop";
		const fromFile = (swaps: [string, string][]) => screenOf(run(powershell!, ["-File", swapped(m, swaps), "-BaseUrl", m.url, "-InstallDir", m.install], { RIGHTNOW_VERSION: floor }));
		expect(fromFile([[copy, `${onProgram}${full} } else { ${copy} }`], little])).toContain(where);
		untouched(m);
		// Room enough: the system's own reason, and no number that would mislead.
		const other = fromFile([[copy, `${onProgram}throw 'Your quota is used up.' } else { ${copy} }`], [little[0], "[math]::Floor(5000)"]]);
		expect(other).toContain(`rightnow install: could not write to ${m.install}\n  Your quota is used up.\n  RightNow needs 95 MB there. Nothing has been installed.\n`);
		untouched(m);
		// The first small file lands in the temporary folder, so another install folder would not help.
		expect(fromFile([[copy, full], [little[0], "[math]::Floor(0.2)"]])).toContain("It has 0 MB free and RightNow needs 1 MB there. Nothing has been installed.\n  Free some space, or point TEMP at another folder.");
		untouched(m);
	}, 120_000);

	itWin("an install takes away its own old downloads and nothing else", () => {
		const m = mirror();
		mkdirSync(m.install);
		const old = new Date(Date.now() - 3 * 86_400_000);
		const file = (name: string, when: Date | null = old): string => {
			writeFileSync(path.join(m.install, name), "x");
			if (when) utimesSync(path.join(m.install, name), when, when);
			return name;
		};
		file(".rightnow-windows-x64.exe.download.4242");
		file(".THIRD-PARTY-NOTICES.txt.download.4242");
		file(".rightnow-windows-x64.exe.gz.download.4242");
		const kept = [
			file(".rightnow-windows-x64.exe.download.4243", null),
			file(".rightnow-windows-x64.exe.download.42a"),
			file(".rightnow-windows-x64.exe.download."),
			file("x.rightnow-windows-x64.exe.download.4242"),
			file(".Rightnow-windows-x64.exe.download.77"),
			file(".notes.txt.download.4242"),
		];
		mkdirSync(path.join(m.install, ".rightnow-windows-x64.exe.download.99"));
		utimesSync(path.join(m.install, ".rightnow-windows-x64.exe.download.99"), old, old);
		kept.push(".rightnow-windows-x64.exe.download.99");
		// Somebody else's files stay, whatever their name.
		const foreign = run(powershell!, ["-File", swapped(m, [["$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User", "$me = New-Object System.Security.Principal.SecurityIdentifier 'S-1-5-18'"]]), "-BaseUrl", m.url, "-InstallDir", m.install]);
		expect(foreign.status, foreign.stdout).toBe(0);
		expect(readdirSync(m.install)).toContain(".rightnow-windows-x64.exe.download.4242");
		const out = install(m, { RIGHTNOW_VERSION: floor });
		expect(out.status, out.stdout).toBe(0);
		expect(readdirSync(m.install).sort()).toEqual([...kept, "THIRD-PARTY-NOTICES.txt", "rightnow.exe"].sort());
	}, 60_000);

	itWin("only the official source allows a missing signature by explicit opt-in, never a bad one", () => {
		const missing = mirror({ sign: "none" });
		expect(fromHttps(missing, {}).status).toBe(1);
		const env = { RIGHTNOW_ALLOW_UNSIGNED: "1" };
		const explicit = fromHttps(missing, env);
		expect(explicit.status).toBe(0);
		expect(explicit.stdout).toContain("SIGNATURE NOT CHECKED");
		const bad = fromHttps(mirror({ tamperSums: true }), env);
		expect(bad.status).toBe(1);
		expect(bad.stdout).toContain("SIGNATURE VERIFICATION FAILED");
	});

	itWin("a mirror must serve the exact version named by the flag or environment", () => {
		const m = mirror();
		const mismatch = install(m, { RIGHTNOW_VERSION: "987.6.5" });
		expect(mismatch.status).toBe(1);
		expect(mismatch.stdout).toContain(`rightnow ${floor}, not rightnow 987.6.5`);
		expect(readdirSync(m.install)).toEqual([]);
		const exact = install(m, { RIGHTNOW_VERSION: "987.6.5" }, ["-Version", `v${floor}`]);
		expect(exact.status).toBe(0);
		expect(screenOf(exact)).toContain(`RightNow CLI ${floor}\n`);
		expect(screenOf(exact)).toContain(` Installed   ${path.join(m.install, "rightnow.exe")}\n`);
	});

	itWin("a mirror refuses malformed version lines and pins even when an older release was allowed", () => {
		const m = mirror();
		for (const version of ["0.01.2", "1234567.2.3", `${floor} extra`]) {
			const bad = install(m, { RIGHTNOW_VERSION: version, RIGHTNOW_ALLOW_OLD: "1" });
			expect(bad.status).toBe(1);
			expect(bad.stdout).toContain("is not a release version");
			expect(existsSync(m.install)).toBe(false);
		}
		for (const line of [`RightNow ${floor}`, `rightnow ${floor} extra`, `rightnow ${floor}\nrightnow ${floor}`, "rightnow 999.01.0", "rightnow 1234567.2.3"]) {
			const invalid = mirror({ line });
			const bad = install(invalid, { RIGHTNOW_ALLOW_OLD: "1" });
			expect(bad.status).toBe(1);
			expect(bad.stdout).toContain("did not report a valid rightnow version");
			expect(readdirSync(invalid.install)).toEqual([]);
		}
	});

	itWin("a signed mirror below the minimum needs both an exact pin and the older release option", () => {
		const m = mirror({ line: "rightnow 0.1.0" });
		const prerelease = mirror({ line: `rightnow ${floor}-rc.1` });
		const oldPin = install(m, { RIGHTNOW_VERSION: "0.1.0" });
		expect(oldPin.status).toBe(1);
		expect(oldPin.stdout).toContain(`older than ${floor}`);
		expect(existsSync(m.install)).toBe(false);
		for (const refused of [
			install(m, { RIGHTNOW_ALLOW_OLD: "1" }),
			install(prerelease),
		]) {
			expect(refused.status).toBe(1);
			expect(refused.stdout).toContain(`older than ${floor}`);
		}
		expect(readdirSync(prerelease.install)).toEqual([]);
		const wrong = install(m, { RIGHTNOW_ALLOW_OLD: "1", RIGHTNOW_VERSION: "0.1.1" });
		expect(wrong.status).toBe(1);
		expect(wrong.stdout).toContain("rightnow 0.1.0, not rightnow 0.1.1");
		expect(readdirSync(m.install)).toEqual([]);
		const pinnedOld = install(m, { RIGHTNOW_ALLOW_OLD: "1", RIGHTNOW_VERSION: "0.1.0" });
		expect(pinnedOld.status).toBe(0);
		expect(screenOf(pinnedOld)).toContain("RightNow CLI 0.1.0\n");
		expect(screenOf(pinnedOld)).toContain(` Installed   ${path.join(m.install, "rightnow.exe")}\n`);
	});

	itWin("a mirror leaves a different binary and its notices untouched until the version is pinned", () => {
		const m = mirror();
		mkdirSync(m.install);
		const dest = path.join(m.install, "rightnow.exe");
		const notes = path.join(m.install, "THIRD-PARTY-NOTICES.txt");
		const marker = path.join(m.install, "old-ran");
		const source = 'public static class P { public static void Main() { System.IO.File.WriteAllText(System.Environment.GetEnvironmentVariable("RN_TEST_MARKER"), "ran"); } }';
		const built = run(powershell!, ["-Command", `Add-Type -TypeDefinition '${source}' -OutputAssembly '${dest}' -OutputType ConsoleApplication`]);
		expect(built.status).toBe(0);
		appendFileSync(dest, `\n${OURS}\n`);
		const previous = readFileSync(dest);
		writeFileSync(notes, "previous notices");
		const env = { RN_TEST_MARKER: marker };
		const unpinned = install(m, env);
		expect(unpinned.status).toBe(1);
		expect(unpinned.stdout).toContain(`-Version ${floor}`);
		expect(readdirSync(m.install).sort()).toEqual(["THIRD-PARTY-NOTICES.txt", "rightnow.exe"]);
		expect(readFileSync(dest).equals(previous)).toBe(true);
		expect(readFileSync(notes, "utf8")).toBe("previous notices");
		const exact = install(m, env, ["-Version", floor]);
		expect(exact.status).toBe(0);
		expect(readFileSync(dest).equals(readFileSync(fakeExe))).toBe(true);
		expect(readFileSync(notes, "utf8")).toBe("previous notices");
		expect(readFileSync(path.join(m.install, "rightnow-THIRD-PARTY-NOTICES.txt"))).toEqual(notices);
		expect(existsSync(marker)).toBe(false);
	});

	// An older, unrelated program is also named rightnow (the Python package rightnow-cli 1.x). Its installer wrote
	// %LOCALAPPDATA%\Microsoft\WindowsApps\rightnow.bat, which comes before the install folder on PATH. That exact small
	// launcher is set aside, never deleted; any other rightnow earlier on PATH is named, never touched.
	const OLDER_BAT = '@echo off\r\ncall "C:\\Users\\u\\.rightnow-venv\\Scripts\\activate.bat"\r\npython -m rightnow_cli %*\r\n';
	const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "Path";
	const system = [process.env.SystemRoot ?? "C:\\Windows", "System32"].join("\\");
	const onPath = (m: { install: string }, earlier?: string): Record<string, string> => ({
		RN_TEST_USER_PATH: m.install,
		[pathKey]: [...(earlier ? [earlier] : []), m.install, system, `${system}\\WindowsPowerShell\\v1.0`].join(";"),
	});
	const installWith = (m: { url: string; install: string }, env: { localAppData: string; earlier?: string }) =>
		run(powershell!, ["-File", pinned, "-BaseUrl", m.url, "-InstallDir", m.install], { LOCALAPPDATA: env.localAppData, ...onPath(m, env.earlier) });

	itWin("the older program's WindowsApps\\rightnow.bat is set aside beside itself, unchanged", () => {
		const m = mirror();
		const local = scratch();
		const apps = path.join(local, "Microsoft", "WindowsApps");
		mkdirSync(apps, { recursive: true });
		writeFileSync(path.join(apps, "rightnow.bat"), OLDER_BAT);
		const out = installWith(m, { localAppData: local });
		expect(out.status, out.stdout + out.stderr).toBe(0);
		expect(existsSync(path.join(apps, "rightnow.bat"))).toBe(false);
		expect(readFileSync(path.join(apps, "rightnow.bat.older"), "utf8")).toBe(OLDER_BAT);
		expect(screenOf(out)).toContain(`\nThe old Python package rightnow-cli 1.x was set aside, unchanged:  ${path.join(apps, "rightnow.bat.older")}\n`);
		expect(out.stdout).not.toContain("was left alone");
	});

	itWin("any other rightnow.bat in WindowsApps is left as it is", () => {
		const m = mirror();
		const local = scratch();
		const apps = path.join(local, "Microsoft", "WindowsApps");
		mkdirSync(apps, { recursive: true });
		const mine = "@echo off\r\necho mine\r\n";
		writeFileSync(path.join(apps, "rightnow.bat"), mine);
		const out = installWith(m, { localAppData: local });
		expect(out.status, out.stdout + out.stderr).toBe(0);
		expect(readFileSync(path.join(apps, "rightnow.bat"), "utf8")).toBe(mine);
		expect(readdirSync(apps)).toEqual(["rightnow.bat"]);
		expect(out.stdout).not.toMatch(/set aside|left alone/u);
	});

	// The line that puts ours first, here and in new windows. It is only shown: `RN_TEST_USER_PATH` and the file for the
	// registry are all that a test's user PATH is.
	const HERE = (folder: string): string => `$env:Path = '${folder.replaceAll("'", "''")};' + $env:Path`;
	const EVER = (folder: string): string => `${HERE(folder)}; [Environment]::SetEnvironmentVariable('Path', '${folder.replaceAll("'", "''")};' + [Environment]::GetEnvironmentVariable('Path', 'User'), 'User')`;
	const three = (what: string, other: string, folder: string): string =>
		`${DONE}\n  ${what} was left alone:  ${other}\n  RightNow is at:  ${path.join(folder, "rightnow.exe")}\n  To type only rightnow, here and in new windows, run this:  ${EVER(folder)}\n\n  Next, type:  & '${path.join(folder, "rightnow.exe").replaceAll("'", "''")}'\n`;
	const OTHER_BAT = "@echo off\r\necho other\r\n";

	itWin("a rightnow earlier on PATH is named with the line that puts ours first, and stays as it is", () => {
		for (const [file, body, what] of [
			["rightnow.bat", OLDER_BAT, "The old Python package rightnow-cli 1.x"],
			["rightnow.bat", OTHER_BAT, "Another program named rightnow"],
			["rightnow.ps1", "'other'\r\n", "Another program named rightnow"],
			["rightnow.exe", oldCli, "Another copy of RightNow"],
		] as const) {
			const m = mirror();
			const earlier = path.join(scratch(), "earlier");
			mkdirSync(earlier);
			writeFileSync(path.join(earlier, file), body);
			const out = installWith(m, { localAppData: scratch(), earlier });
			expect(out.status, out.stdout + out.stderr).toBe(0);
			// The name would run the other one, so the next step is the full path, though the folder is on the PATH.
			expect(endOf(out)).toBe(three(what, path.join(earlier, file), m.install));
			expect(readFileSync(path.join(earlier, file), "utf8")).toBe(body);
		}
	}, 60_000);

	itWin("a folder that was named by hand and holds another program is refused, and nothing changes", () => {
		const m = mirror(), exe = path.join(m.install, "rightnow.exe"), page = path.join(m.install, "THIRD-PARTY-NOTICES.txt");
		mkdirSync(m.install);
		for (const other of ["another program", "another program, rightnow-trace.v1", "another program, https://www.rightnowai.co/api/cli/v1"]) {
			writeFileSync(exe, other);
			// Notices of ours beside it are no proof.
			writeFileSync(page, ourNotices("0.9.1"));
			const out = install(m, {}, ["-Version", floor]);
			expect(out.status, screenOf(out)).toBe(1);
			expect(screenOf(out).replace(/\s+/gu, " ")).toContain("could not be identified as RightNow, so it stays. Nothing has been replaced. Choose another folder with -InstallDir.");
			expect([readFileSync(exe, "utf8"), readFileSync(page, "utf8")]).toEqual([other, ourNotices("0.9.1").toString()]);
			expect(readdirSync(m.install).sort()).toEqual(["THIRD-PARTY-NOTICES.txt", "rightnow.exe"]);
		}
	}, 60_000);

	// Nobody names a folder here. $HOME is PowerShell's own and not for a test to move, so a copy of the script gets a
	// made-up one in its place.
	const HOMES = "$InstallDir = Join-Path $HOME '.local\\bin'", OWNS = "$ownDir = Join-Path $HOME '.local\\share\\rightnow-cli\\bin'";
	const unnamed = (seat = false) => {
		const m = mirror(), home = path.join(scratch(), "it's home"), script = path.join(scratch(), "unnamed.ps1"), key = path.join(home, "key");
		let text = readFileSync(pinned, "utf8");
		for (const from of [HOMES, OWNS, LOOK]) {
			expect(text.split(from)).toHaveLength(2);
			if (from !== LOOK || seat) text = text.replace(from, () => from === LOOK ? "" : from.replace("$HOME", "$env:RN_TEST_HOME"));
		}
		writeFileSync(script, text);
		mkdirSync(home);
		writeFileSync(key, STORED);
		const usual = path.join(home, ".local", "bin"), own = path.join(home, ".local", "share", "rightnow-cli", "bin");
		mkdirSync(usual, { recursive: true });
		return {
			usual, own, home, key, script, url: m.url,
			install: (first: string[] = [], env: Record<string, string> = {}) => {
				const out = spawnSync(powershell!, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-BaseUrl", m.url, "-Version", floor], {
					encoding: "utf8", windowsHide: true, timeout: 120_000, input: "y\r\n",
					env: cleaned({ RN_TEST_KEY: key, RN_TEST_HOME: home, RN_TEST_USER_PATH: [...first, "C:\\other"].join(";"), LOCALAPPDATA: home, [pathKey]: [...first, BARE[pathKey]].join(";"), ...env }),
				});
				expect(out.status, out.stdout + out.stderr).toBe(0);
				return endOf(out);
			},
		};
	};

	itWin("another program in the usual folder stays, ours goes beside it, and a second run updates that one", () => {
		// Also with a person at the terminal: behind another program nothing is asked, the line is only shown.
		const s = unnamed(true), theirs = path.join(s.usual, "rightnow.exe"), ours = path.join(s.own, "rightnow.exe"), page = path.join(s.usual, "THIRD-PARTY-NOTICES.txt");
		writeFileSync(theirs, "another program");
		writeFileSync(page, ourNotices("0.9.1"));
		for (const first of [[], [s.usual], [s.usual, s.own]]) {
			expect(s.install(first)).toBe(three("Another program named rightnow", theirs, s.own));
			expect(readFileSync(ours)).toEqual(readFileSync(fakeExe));
			writeFileSync(ours, oldCli);
		}
		// With its folder first the name is enough, and once the other one is gone the same copy is updated.
		expect(s.install([s.own, s.usual])).toBe(`${DONE}\n  Next, type:  rightnow\n`);
		expect([readFileSync(theirs, "utf8"), readFileSync(page, "utf8")]).toEqual(["another program", ourNotices("0.9.1").toString()]);
		expect(readFileSync(s.key, "utf8")).toBe(STORED);
		rmSync(theirs);
		writeFileSync(ours, oldCli);
		s.install();
		expect([existsSync(theirs), readFileSync(ours).equals(readFileSync(fakeExe))]).toEqual([false, true]);
		expect(readdirSync(s.own).sort()).toEqual(["THIRD-PARTY-NOTICES.txt", "rightnow.exe"]);
		// Nobody is in front of it now, so the question of every install is asked again, and this person says y.
		expect(readFileSync(s.key, "utf8")).toBe(STORED + s.own);
	}, 120_000);

	itWin("RIGHTNOW_LOGIN=1 signs in with the very program that was just placed, by its path, also behind another program of that name", () => {
		const s = unnamed(), ours = path.join(s.own, "rightnow.exe"), typed = `& '${ours.replaceAll("'", "''")}'`;
		writeFileSync(path.join(s.usual, "rightnow.exe"), "another program");
		// The stand-in prints its version for login, so we know ours ran.
		const signed = s.install([s.usual], { RIGHTNOW_LOGIN: "1" });
		expect(signed).toEndWith(`\n  Signing in:  ${typed} login\nrightnow ${floor}\n`);
		expect(signed).not.toContain("Next, type");
		for (const not of ["", "0", "true"]) expect(s.install([s.usual], { RIGHTNOW_LOGIN: not })).toEndWith(`\n  Next, type:  ${typed}\n`);
	}, 120_000);

	const connect = (exe: string, mode: "file" | "block" | "redirected", words?: string[], shown = "") => {
		const s = unnamed(mode !== "redirected"), other = path.join(s.usual, "rightnow.exe");
		const received = path.join(s.home, "received"), ran = path.join(s.home, "ran");
		writeFileSync(other, "another program");
		// Give the installer a real PowerShell array. No value goes in the command text.
		const out = spawnSync(exe, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `
$setup = $env:RN_TEST_SCRIPT
if ($env:RN_TEST_BLOCK -eq '1') { $setup = [scriptblock]::Create([IO.File]::ReadAllText($setup)) }
if ($env:RN_TEST_WORDS) {
    $words = ConvertFrom-Json -InputObject $env:RN_TEST_WORDS
    & $setup -Connect -ConnectArgs $words
} else { & $setup -Connect }
exit $LASTEXITCODE`], {
			encoding: "utf8", windowsHide: true, timeout: 120_000, input: "here\r\n",
			env: cleaned({
				RN_TEST_SCRIPT: s.script, RN_TEST_HOME: s.home, RN_TEST_KEY: s.key, LOCALAPPDATA: s.home,
				RN_TEST_CONNECT: received, RN_TEST_RAN: ran, RN_TEST_WORDS: words ? JSON.stringify(words) : "", RN_TEST_BLOCK: mode === "block" ? "1" : "0",
				RIGHTNOW_INSTALL_BASE_URL: s.url, RIGHTNOW_VERSION: floor, RIGHTNOW_LOGIN: "1", [pathKey]: [s.usual, BARE[pathKey]].join(";"),
				BUN_OPTIONS: "--preload ./absent.ts", BUN_BE_BUN: "1", RIGHTNOW_INSTALL_COPY: "stale",
			}),
		});
		const program = path.join(s.own, "rightnow.exe"), command = `& '${program.replaceAll("'", "''")}' connect`;
		expect(out.stdout + out.stderr).not.toMatch(/Signing in|Next, type|Write it\?/);
		if (mode === "redirected") {
			expect(out.status, out.stdout + out.stderr).toBe(0);
			expect(screenOf(out)).toContain("Nothing was offered.");
			expect(screenOf(out)).toEndWith("  " + command + "\n");
			expect(out.stdout + out.stderr).not.toMatch(/private-value|Running  /);
			expect(existsSync(received)).toBe(false);
			return;
		}
		expect(out.status, out.stdout + out.stderr).toBe(7);
		expect(screenOf(out)).toContain(`  Running  ${command}${shown}\nCONNECT\n`);
		expect(readFileSync(received, "utf8").split("\0")).toEqual([program, "connect", ...(words ?? [])]);
		expect(existsSync(ran)).toBe(false);
		expect(readFileSync(other, "utf8")).toBe("another program");
	};

	itWin("-Connect keeps the keyboard and exit code of the checked file, with and without -ConnectArgs", () => {
		connect(powershell!, "file");
		connect(powershell!, "block", [
			"--hours", "4", "--until=noon", "--between", "18:00-08:00", "--weekend=same", "--ask-each",
			"--model", "private folder's copy $(New-Item $env:RN_TEST_RAN) `literal` $HOME * ;",
			"--fetch-model=--stop=still-data", "--revision", "one\ttwo\r\x1b\\x1B\x7f\u009b\u202e\u200b\u2066\n", "--disk-gb=8", "--gpus", "0,1",
		], " '--hours' '4' '--until=noon' '--between' '18:00-08:00' '--weekend=same' '--ask-each'" +
			" '--model' 'private folder''s copy $(New-Item $env:RN_TEST_RAN) `literal` $HOME * ;'" +
			" '--fetch-model=--stop=still-data' '--revision' 'one\\x09two\\x0D\\x1B\\\\x1B\\x7F\\x9B\\x202E\\x200B\\x2066\\x0A' '--disk-gb=8' '--gpus' '0,1'");
	});

	itWin("-Connect without a console gives directions without starting either command or showing arguments", () => {
		connect(powershell!, "redirected", ["--model=private-value"]);
	});

	it.skipIf(!powershell || !pwsh)("PowerShell 7 keeps each argument, including quotes in Windows and Standard modes", () => {
		const passing = run(pwsh!, ["-Command", "$PSNativeCommandArgumentPassing"]);
		expect(passing.status, passing.stderr).toBe(0);
		const modern = ["Windows", "Standard"].includes(passing.stdout.trim());
		const model = modern ? 'private "copy"' : "private copy";
		connect(pwsh!, "file", ["--model=" + model, "--hours=4", "--until", "noon", "--between=18:00-08:00", "--weekend", "same",
			"--fetch-model", "org/name", "--revision=one", "--disk-gb", "8", "--gpus=0,1", "--ask-each"],
			` '--model=${model}' '--hours=4' '--until' 'noon' '--between=18:00-08:00' '--weekend' 'same'` +
			" '--fetch-model' 'org/name' '--revision=one' '--disk-gb' '8' '--gpus=0,1' '--ask-each'");
	});

	itWin("ours in the usual folder is updated there, and beside a folder of that name it goes into its own", () => {
		const s = unnamed(), exe = path.join(s.usual, "rightnow.exe");
		writeFileSync(exe, oldCli);
		expect(s.install()).toBe(`${DONE}${block(s.usual)}\n  Next, type:  & '${exe.replaceAll("'", "''")}'\n`);
		expect(readFileSync(exe)).toEqual(readFileSync(fakeExe));
		expect(existsSync(s.own)).toBe(false);
		const beside = unnamed(), folder = path.join(beside.usual, "rightnow.exe");
		mkdirSync(folder);
		writeFileSync(path.join(folder, "mine.txt"), "mine\n");
		expect(beside.install()).toBe(three("Another program named rightnow", folder, beside.own));
		expect(readFileSync(path.join(folder, "mine.txt"), "utf8")).toBe("mine\n");
	}, 60_000);

	// The one place that holds the whole screen.
	itWin("a good run on the PATH says what was checked, where rightnow is and what to type next, and an update what it replaced", () => {
		const m = mirror();
		const exe = path.join(m.install, "rightnow.exe");
		const quiet = { LOCALAPPDATA: scratch(), CLAUDE_CONFIG_DIR: scratch(), BUN_OPTIONS: "", BUN_BE_BUN: "", ...onPath(m) };
		const screen = (mark: string, was: string[] = []): string => [
			"",
			`RightNow CLI ${floor}`,
			"",
			`  ${mark} Signature verified`,
			"  Downloading",
			`  ${mark} Installed   ${exe}`,
			...was,
			"",
			`${mark} RightNow ${floor} is installed. Its signature was checked.`,
			"",
			"  Next, type:  rightnow",
			"",
		].join("\n");
		const said = () => {
			const out = fromHttps(m, quiet);
			expect(out.status, out.stdout + out.stderr).toBe(0);
			const text = screenOf(out);
			return { text, mark: text.includes("\u2713") ? "\u2713" : "+" };
		};
		const first = said();
		expect(first.text).toBe(screen(first.mark));
		// What stood there is read from the notices beside it, and an older one is an update.
		for (const [version, words] of [["0.9.1", "Updated from 0.9.1"], ["999.0.0-rc.1", "Replaced 999.0.0-rc.1"]]) {
			writeFileSync(path.join(m.install, "THIRD-PARTY-NOTICES.txt"), ourNotices(version!));
			const again = said();
			expect(again.text).toBe(screen(again.mark, [`    ${words}`]));
		}
	});

	// A PATH without a rightnow of the computer that runs these tests: one there would come first, and the installer says so.
	const BARE = { [pathKey]: `${system};${system}\\WindowsPowerShell\\v1.0` };

	// From the line with "is installed." on, without its mark.
	const DONE = `RightNow ${floor} is installed. Its signature was checked.\n`;
	const endOf = (out: ReturnType<typeof run>): string => {
		const text = screenOf(out), at = text.indexOf(`RightNow ${floor} is installed.`);
		expect(at, text + out.stderr).toBeGreaterThan(0);
		return text.slice(at);
	};
	const block = (folder: string): string => `\n  To type only rightnow in every new terminal, this line goes into your user PATH:\n  ${folder}\n  Back again: delete that line.\n`;

	itWin("off the PATH the next step is the full path, quoted for PowerShell, and a script is shown the folder and asked nothing", () => {
		const m = mirror();
		m.install += " O’Neil's ‘tools’ ‚v2‛ $(1)";
		// Preserve the actual characters when Windows PowerShell writes to the test's pipe.
		const out = run(powershell!, [
			"-Command",
			"[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); & $env:TEST_SCRIPT -BaseUrl $env:TEST_MIRROR -InstallDir $env:TEST_FOLDER",
		], { TEST_SCRIPT: pinned, TEST_MIRROR: m.url, TEST_FOLDER: m.install, CLAUDE_CONFIG_DIR: path.join(m.install, "empty"), ...BARE });
		expect(out.status, out.stdout + out.stderr).toBe(0);
		// An output encoding of UTF-8 shows the check mark. The place is the file's own name, with nothing doubled.
		const original = path.join(m.install, "rightnow.exe");
		expect(screenOf(out)).toContain(`  \u2713 Installed ${floor}   ${original}\n`);
		const line = `& '${original.replace(/['\u2018-\u201b]/gu, "$&$&")}'`;
		expect(endOf(out)).toBe(`${DONE}${block(m.install)}\n  Next, type:  ${line}\n`);
		// These stand in `rightnow --help`, `rightnow login --help` and `rightnow mcp --help`.
		expect(out.stdout).not.toMatch(/mcpServers|--request|RIGHTNOW_TOKEN|kit steps|Git Bash|[0-9a-f]{64}/u);
		// The line runs as printed, and the installed binary answers.
		const ran = run(powershell!, ["-Command", "Invoke-Expression $env:TEST_LINE"], { TEST_LINE: line });
		expect(ran.status, ran.stderr).toBe(0);
		expect(ran.stdout).toContain(`rightnow ${floor}`);
	});

	// A person at a terminal: only the look at the terminal is answered for the script, and what the person types comes
	// through stdin. The marks of whoever runs these tests are taken away.
	const STORED = "%USERPROFILE%\\tools;C:\\other;";
	const MARKS = [.../MARKS = \[([^\]]+)\]/u.exec(readFileSync("src/core/agent.ts", "utf8"))![1]!.matchAll(/"([A-Z_]+)"/gu)].map((m) => m[1]!);
	const LOOK = "if ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected -or [Console]::IsErrorRedirected) { return $false }";
	const cleaned = (env: Record<string, string>): NodeJS.ProcessEnv => {
		const all: NodeJS.ProcessEnv = { ...process.env };
		for (const key of Object.keys(all)) if (MARKS.includes(key.toUpperCase()) || /^(?:CI|GITHUB_ACTIONS|GITLAB_CI|BUILDKITE|TERM_PROGRAM|RIGHTNOW_.*|BUN_OPTIONS|BUN_BE_BUN)$/iu.test(key)) delete all[key];
		return { ...all, CLAUDE_CONFIG_DIR: path.join(tmpdir(), "rightnow-no-such-folder"), ...env };
	};
	const seated = (answer: string, opts: { env?: Record<string, string>; args?: string[]; folder?: string; look?: boolean; flags?: string[] } = {}) => {
		const m = mirror(), dir = path.dirname(m.install), script = path.join(dir, "seated.ps1"), key = path.join(dir, "key");
		if (opts.folder) m.install = path.join(dir, opts.folder);
		const text = readFileSync(pinned, "utf8");
		expect(text.split(LOOK)).toHaveLength(2);
		writeFileSync(script, opts.look ? text : text.replace(LOOK, ""));
		writeFileSync(key, STORED);
		const out = spawnSync(powershell!, ["-NoProfile", ...(opts.flags ?? []), "-ExecutionPolicy", "Bypass", "-File", script, "-BaseUrl", m.url, "-InstallDir", m.install, ...(opts.args ?? [])], {
			encoding: "utf8", windowsHide: true, timeout: 120_000, input: answer, env: cleaned({ RN_TEST_KEY: key, RN_TEST_USER_PATH: "C:\\other", ...BARE, ...opts.env }),
		});
		expect(out.status, out.stdout + out.stderr).toBe(0);
		return { end: endOf(out), text: screenOf(out), key: readFileSync(key, "utf8"), folder: m.install, next: `\n  Next, type:  & '${path.join(m.install, "rightnow.exe").replaceAll("'", "''")}'\n` };
	};
	const ASK = "Write it? [y/N] ", NEW = "  In a new terminal, rightnow is enough.\n";

	itWin("y puts the folder that is shown into the user PATH, and every other answer writes nothing", () => {
		for (const [answer, folder] of [["y\r\n", undefined], ["Yes\r\n", "it's a $(1) folder"]] as const) {
			const s = seated(answer, { folder });
			expect(s.end).toBe(DONE + block(s.folder) + ASK + s.next + NEW);
			// Added at the end, once, and what stood there stands there as it was.
			expect(s.key).toBe(`${STORED}${s.folder}`);
		}
		for (const answer of ["\r\n", "n\r\n", "yy\r\n", "y; 1\r\n", ""]) {
			const s = seated(answer);
			expect(s.end).toBe(DONE + block(s.folder) + ASK + s.next);
			expect(s.key).toBe(STORED);
		}
	}, 120_000);

	itWin("no console, a coding agent, an editor and CI get no question and nothing written", () => {
		const quietly: Parameters<typeof seated>[1][] = [{ look: true }, { flags: ["-NonInteractive"] }, { env: { CLAUDECODE: "1" } }, { env: { CI: "true" } }];
		for (const opts of quietly) {
			const s = seated("y\r\n", opts);
			expect(s.end).toBe(DONE + block(s.folder) + s.next);
			expect(s.key).toBe(STORED);
		}
		// Every mark that the CLI reads, whatever it holds.
		const text = readFileSync(pinned, "utf8").replace(LOOK, "");
		const person = /^\tfunction Test-PersonHere \{\n[\s\S]*?\n\t\}$/mu.exec(text)![0];
		const quiet = [...MARKS.map((m) => [m, "x"]), ["TERM_PROGRAM", "vscode"], ["CI", "1"], ["CI", " True "], ["GITHUB_ACTIONS", "true"], ["GITLAB_CI", "true"], ["BUILDKITE", "true"]];
		const asked = [["CI", "0"], ["CI", "False"], ["CI", " "], ["TERM_PROGRAM", "x"], ["GITHUB_ACTIONS", "false"]];
		const probe = path.join(scratch(), "probe.ps1");
		writeFileSync(probe, `${person}\nTest-PersonHere\n${[...quiet, ...asked].map(([k, v]) => `$env:${k} = '${v}'; Test-PersonHere; Remove-Item Env:${k}`).join("\n")}\n`);
		const out = spawnSync(powershell!, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", probe], { encoding: "utf8", windowsHide: true, timeout: 60_000, env: cleaned({}) });
		expect(MARKS.length).toBeGreaterThan(10);
		expect(out.stdout.trim().split(/\r?\n/u), out.stderr).toEqual(["True", ...quiet.map(() => "False"), ...asked.map(() => "True")]);
	}, 120_000);

	itWin("a user PATH that is right already gets no question, and neither does a folder that a PATH cannot hold", () => {
		const m = mirror();
		const there = run(powershell!, ["-File", pinned, "-BaseUrl", m.url, "-InstallDir", m.install], { RN_TEST_USER_PATH: `C:\\other;${m.install}\\`, ...BARE });
		expect(endOf(there)).toBe(`${DONE}\n  Next, type:  & '${path.join(m.install, "rightnow.exe")}'\n${NEW}`);
		for (const folder of ["a;b", "a%TEMP%b"]) {
			const s = seated("y\r\n", { folder });
			expect(s.end).toBe(DONE + s.next);
			expect(s.key).toBe(STORED);
			const asked = seated("", { folder, args: ["-AddToPath"] });
			expect(asked.text).toContain(`\n${asked.folder} was not added to your user PATH: a folder there cannot have ; or % in its name.\n`);
			expect(asked.key).toBe(STORED);
		}
		// The switch says yes before the question, for a script too.
		const s = seated("", { args: ["-AddToPath"], env: { CI: "true" } });
		expect(s.text).toContain(`\nAdded ${s.folder} to your user PATH.\n`);
		expect(s.end).toBe(DONE + s.next + NEW);
		expect(s.key).toBe(`${STORED}${s.folder}`);
	}, 120_000);

	itWin("run through Invoke-Expression it leaves nothing in the window, and a failure ends the command non-zero", () => {
		const m = mirror();
		const script = [
			"$before = (Get-Variable).Name",
			`$env:RIGHTNOW_INSTALL_BASE_URL = '${m.url}'`,
			`$env:RIGHTNOW_INSTALL_DIR = '${m.install}'`,
			`Get-Content -Raw '${pinned}' | Invoke-Expression`,
			"$left = Compare-Object $before (Get-Variable).Name | Where-Object SideIndicator -eq '=>' | ForEach-Object InputObject",
			"Write-Output ('left=' + (($left | Where-Object { $_ -ne 'before' }) -join ','))",
		].join("; ");
		const out = run(powershell!, ["-Command", script], BARE);
		expect(out.status).toBe(0);
		expect(out.stdout).toMatch(/left=\r?\n/u);
		// `powershell -Command` ends with the install, so its PATH dies with it: no claim about this window.
		expect(out.stdout).toContain(` Installed ${floor}   `);
		expect(screenOf(out)).toContain(`${DONE}${block(m.install)}\n  Next, type:  & '${path.join(m.install, "rightnow.exe")}'\nleft=`);
		// A window that stays open finds the name, and only that one.
		const stays = run(powershell!, ["-NoExit", "-Command", script], BARE);
		expect(screenOf(stays)).toContain(`${DONE}${block(m.install)}\n  Next, type:  rightnow\n`);
		const bad = mirror({ tamperSums: true });
		const failed = run(powershell!, [
			"-Command",
			`$env:RIGHTNOW_INSTALL_BASE_URL = '${bad.url}'; $env:RIGHTNOW_INSTALL_DIR = '${bad.install}'; Get-Content -Raw '${pinned}' | Invoke-Expression`,
		]);
		expect(failed.status).not.toBe(0);
		expect(failed.stdout).toContain("SIGNATURE VERIFICATION FAILED");
	});

	// PowerShell reads a text whole before it runs it, so what is left of a broken-off one must never be a whole text
	// that installs without the options, or without saying that it failed.
	itWin("of a download that broke off nothing runs, wherever it broke, and the whole one installs", () => {
		const m = mirror();
		const text = readFileSync(pinned, "latin1");
		const ends = [...text.matchAll(/\n/gu)].map((end) => end.index + 1);
		const cuts = new Set(ends.slice(-20));
		for (let left = 1; left <= 400; left++) cuts.add(text.length - left);
		for (let i = 1; i <= 60; i++) {
			const at = Math.floor((i * text.length) / 61);
			cuts.add(at).add(ends.find((end) => end > at)!);
		}
		const dir = scratch();
		const each = path.join(dir, "each.ps1");
		writeFileSync(each, [
			"$text = [IO.File]::ReadAllText($env:RN_TEST_FILE)",
			"foreach ($cut in $env:RN_TEST_CUTS -split ',') {",
			"	$said = ''",
			"	try { $said = Invoke-Expression $text.Substring(0, [int]$cut) 2>$null 6>&1 | Out-String } catch { }",
			"	if ($said.Trim() -or (Test-Path -LiteralPath $env:RIGHTNOW_INSTALL_DIR)) { \"ran with $($text.Length - $cut) missing: $said\"; break }",
			"}",
			"'every cut was tried'",
			"Invoke-Expression $text",
		].join("\n"));
		// Through -Command, as `irm | iex` runs it: inside a file the installer would take itself for one.
		const out = run(powershell!, ["-Command", `Invoke-Expression ([IO.File]::ReadAllText('${each}'))`], {
			...BARE, RN_TEST_FILE: pinned, RN_TEST_CUTS: [...cuts].join(","), RIGHTNOW_INSTALL_BASE_URL: m.url, RIGHTNOW_INSTALL_DIR: m.install, RIGHTNOW_VERSION: floor,
		});
		expect(screenOf(out)).toStartWith(`every cut was tried\n\nRightNow CLI ${floor}\n`);
		expect(screenOf(out)).toContain(` RightNow ${floor} is installed. Its signature was checked.\n`);
		expect(readdirSync(m.install).sort()).toEqual(["THIRD-PARTY-NOTICES.txt", "rightnow.exe"]);
		// The same as a file, with its options: broken off in the very line that hands them on, and at the last byte.
		const options = text.lastIndexOf("} $Version $InstallDir");
		expect(options).toBeGreaterThan(0);
		for (const cut of [options + 1, options + "} $Version".length, text.indexOf("\n", options), text.length - 1]) {
			const none = mirror();
			const file = path.join(dir, `cut-${cut}.ps1`);
			writeFileSync(file, text.slice(0, cut), "latin1");
			const result = run(powershell!, ["-File", file, "-BaseUrl", none.url, "-InstallDir", none.install], { ...BARE, RIGHTNOW_INSTALL_DIR: none.install });
			expect(result.status, `cut at ${cut}: ${result.stdout}`).not.toBe(0);
			expect(result.stdout).not.toContain("RightNow CLI");
			expect(existsSync(none.install)).toBe(false);
		}
	});

	// `latest` is not signed and every older release still verifies: a default install refuses a `latest` below the
	// floor the installer carries (review of 2026-12-04). A pinned version below it is refused too, unless
	// RIGHTNOW_ALLOW_OLD=1 says so on purpose.
	itWin("refuses a latest, or a pinned version, older than its floor; RIGHTNOW_ALLOW_OLD=1 lets a pinned one through", () => {
		const root = scratch();
		writeFileSync(path.join(root, "latest"), "0.1.1\n");
		const base = `file:///${root.replaceAll("\\", "/")}`;
		const floored = path.join(root, "install.ps1");
		writeFileSync(floored, readFileSync(pinned, "utf8").replace(/\$DOWNLOAD_BASE_DEFAULT = '[^']+'/u, `$DOWNLOAD_BASE_DEFAULT = '${base}'`));
		const bin = path.join(root, "bin");
		const out = run(powershell!, ["-File", floored, "-InstallDir", bin], { RIGHTNOW_VERSION: "", RIGHTNOW_INSTALL_BASE_URL: "" });
		expect(out.status).toBe(1);
		expect(out.stdout).toContain(`the newest release is named as 0.1.1, older than ${floor}, the oldest this installer takes.`);
		expect(existsSync(bin)).toBe(false);
		const pinnedOld = run(powershell!, ["-File", floored, "-InstallDir", bin, "-Version", "0.1.1"], { RIGHTNOW_INSTALL_BASE_URL: "" });
		expect(pinnedOld.status).toBe(1);
		expect(pinnedOld.stdout).toContain(`0.1.1 is older than ${floor}, the oldest this installer takes. Nothing has been installed.`);
		expect(pinnedOld.stdout).not.toContain("has no SHA256SUMS");
		const allowedOld = run(powershell!, ["-File", floored, "-InstallDir", bin, "-Version", "0.1.1"], { RIGHTNOW_INSTALL_BASE_URL: "", RIGHTNOW_ALLOW_OLD: "1" });
		expect(allowedOld.status).toBe(1);
		expect(allowedOld.stdout).not.toContain("older than");
		expect(allowedOld.stdout).toContain("has no SHA256SUMS");
	});

	// The binary carries the Bun runtime, which reads BUN_OPTIONS and BUN_BE_BUN before rightnow starts, and no build
	// flag turns them off. The installer runs its check of the new binary without them, and names them (never their value)
	// for the lines a person runs next. This fake answers as Bun 1.4.2 does: BUN_BE_BUN makes it Bun, a preload stops it.
	itWin("a stray preload in BUN_OPTIONS and BUN_BE_BUN=1 neither stop the install nor change the version it reads", () => {
		const dir = scratch();
		const bunExe = path.join(dir, "bunlike.exe");
		const source =
			`public static class P { public static int Main(string[] a) { string be = System.Environment.GetEnvironmentVariable("BUN_BE_BUN"); if (be != null && be != "" && be != "0") { System.Console.WriteLine("1.4.2"); return 0; } if (!string.IsNullOrEmpty(System.Environment.GetEnvironmentVariable("BUN_OPTIONS"))) { System.Console.Error.WriteLine("error: preload not found"); return 1; } System.Console.WriteLine("rightnow ${floor}"); return 0; } }`;
		const built = run(powershell!, ["-Command", `Add-Type -TypeDefinition '${source}' -OutputAssembly '${bunExe}' -OutputType ConsoleApplication`]);
		expect(built.status, built.stdout + built.stderr).toBe(0);
		const m = mirror();
		const exe = readFileSync(bunExe);
		const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
		const mirrorDir = m.url.replace(/^file:\/\/\//u, "");
		const sums = Buffer.from(`${sha(exe)}  rightnow-windows-x64.exe\n${sha(notices)}  THIRD-PARTY-NOTICES.txt\n`);
		writeFileSync(path.join(mirrorDir, "rightnow-windows-x64.exe"), exe);
		writeFileSync(path.join(mirrorDir, "SHA256SUMS"), sums);
		writeFileSync(path.join(mirrorDir, "SHA256SUMS.sig"), cryptoSign(null, sums, keys.privateKey));
		const out = run(powershell!, ["-File", pinned, "-BaseUrl", m.url, "-InstallDir", m.install], { BUN_OPTIONS: "--preload ./absent-preload.ts", BUN_BE_BUN: "1" });
		const text = out.stdout.replace(/\r\n/gu, "\n");
		expect(out.status, text + out.stderr).toBe(0);
		expect(text).toContain(` Installed ${floor}   `);
		expect(text).toContain("BUN_OPTIONS and BUN_BE_BUN are set in this window. rightnow is built with Bun, which reads them first, so it may not start.\nUnset them: Remove-Item Env:BUN_OPTIONS, Env:BUN_BE_BUN\n");
		expect(text.indexOf("Remove-Item Env:BUN_OPTIONS")).toBeLessThan(text.indexOf("is installed."));
		expect(text).not.toContain("absent-preload");
		// Values Bun reads as off are not named.
		const off = run(powershell!, ["-File", pinned, "-BaseUrl", m.url, "-InstallDir", m.install], { BUN_OPTIONS: "", BUN_BE_BUN: "0" });
		expect(off.status, off.stdout + off.stderr).toBe(0);
		expect(off.stdout).not.toContain("set in this window");
		// Two names that differ only in case reach PowerShell when it starts from Cygwin or MSYS, or from a script that
		// passes both Path and PATH. Windows PowerShell 5.1 cannot read ProcessStartInfo.EnvironmentVariables then, so the
		// check of the new binary must start it without that list, and still without the two Bun names. node:child_process
		// keeps one of two such names; Bun.spawnSync passes both, as Cygwin and MSYS do.
		const dup = Bun.spawnSync([powershell!, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", pinned, "-BaseUrl", m.url, "-InstallDir", m.install], {
			env: { ...process.env, rn_dup_probe: "1", RN_DUP_PROBE: "2", BUN_OPTIONS: "--preload ./absent-preload.ts", BUN_BE_BUN: "1" },
			timeout: 120_000,
		});
		const dupText = dup.stdout.toString() + dup.stderr.toString();
		expect(dup.exitCode, dupText).toBe(0);
		expect(dupText).toContain(` Installed ${floor}   `);
		// The window still holds both after the check, so the report still names them.
		expect(dupText).toContain("Remove-Item Env:BUN_OPTIONS, Env:BUN_BE_BUN");
	});

	// setup agent puts the skill where Claude Code reads it (CLAUDE_CONFIG_DIR when it is a full path, else
	// %USERPROFILE%\.claude). Where an older rightnow wrote it, the line says from which version to which.
	itWin("the line for a coding agent names an older RightNow skill in Claude Code's folder, and no other skill", () => {
		const stamped = (version: string): string => `---\nname: rightnow\n---\n<!-- written by rightnow setup agent ${version} sha256:${"0".repeat(64)} -->\n\n# RightNow\n`;
		const withSkill = (skill: string | null, moved = false) => {
			const m = mirror();
			const home = scratch();
			const claude = moved ? path.join(home, "moved-claude") : path.join(home, ".claude");
			if (skill !== null) {
				mkdirSync(path.join(claude, "skills", "rightnow"), { recursive: true });
				writeFileSync(path.join(claude, "skills", "rightnow", "SKILL.md"), skill);
			}
			const out = run(powershell!, ["-File", pinned, "-BaseUrl", m.url, "-InstallDir", m.install], { USERPROFILE: home, ...(moved ? { CLAUDE_CONFIG_DIR: claude } : {}) });
			expect(out.status, out.stdout + out.stderr).toBe(0);
			return { text: out.stdout.replace(/\r\n/gu, "\n"), exe: path.join(m.install, "rightnow.exe") };
		};
		const older = withSkill(stamped("0.0.9").replace(/\n/gu, "\r\n"), true);
		expect(older.text).toContain(`\nThe RightNow skill for Claude Code is from rightnow 0.0.9. To bring it to ${floor}: & '${older.exe}' setup agent\n`);
		// It stands above the end, which stays one next step.
		expect(older.text.indexOf("The RightNow skill")).toBeLessThan(older.text.indexOf("is installed."));
		for (const skill of [null, stamped(floor), "---\nname: rightnow\n---\nmine\n"]) {
			const other = withSkill(skill);
			expect(other.text).not.toMatch(/skill for Claude Code|setup agent/u);
		}
	});

	itWin("in Constrained Language Mode it says why, installs nothing and leaves nothing in the window", () => {
		const m = mirror();
		const script = [
			"$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'",
			`$env:RIGHTNOW_INSTALL_BASE_URL = '${m.url}'`,
			`$env:RIGHTNOW_INSTALL_DIR = '${m.install}'`,
			`try { Get-Content -Raw '${pinned}' | Invoke-Expression } catch { Write-Output ('caught=' + $_.Exception.Message) }`,
			"Write-Output ('left=' + ((Get-Variable rightnowInstall* -ErrorAction SilentlyContinue).Name -join ','))",
		].join("; ");
		const out = run(powershell!, ["-Command", script]);
		expect(out.stdout).toContain("PowerShell here runs in ConstrainedLanguage mode (a device policy)");
		expect(out.stdout).toContain("caught=rightnow install did not finish");
		expect(out.stdout).toMatch(/left=\r?\n/u);
		expect(existsSync(path.join(m.install, "rightnow.exe"))).toBe(false);
	});
});

describe("options the installers can hand on to connect", () => {
	const allowed = ["hours", "until", "between", "weekend", "model", "fetch-model", "revision", "disk-gb", "gpus", "ask-each"];
	const refused = ["stop", "go", "not-now", "remove-python", "force", "agreed", "status", "watch", "show"];
	/** Newer than both installers, which know no such name and refuse it. Whoever wants it types connect once the install is done. */
	const newer = ["rightnow-python"];

	it("classifies every connect option in the catalog and allows only --ask-each without a value", () => {
		type Param = { name: string; type: string; positional: boolean };
		const catalog = JSON.parse(readFileSync("docs/commands.json", "utf8")) as { commands: { name: string; params: Param[] }[] };
		const options = catalog.commands.find((command) => command.name === "connect")!.params.filter((p) => !p.positional);
		expect(options.map((p) => p.name).sort()).toEqual([...allowed, ...refused, ...newer].sort());
		expect(options.filter((p) => allowed.includes(p.name) && p.type === "boolean").map((p) => p.name)).toEqual(["ask-each"]);
	});

	it("uses the same ten options in both installers", () => {
		const sh = /connect_options='([^']+)'/u.exec(shippedSh)![1]!.split(" ");
		const ps = /\$connectOptions = '([^']+)'/u.exec(shipped)![1]!.split(" ");
		expect(sh).toEqual(allowed.map((name) => "--" + name));
		expect(ps).toEqual(sh);
	});

	const reject = (words: string[], why: string, opts: { noConnect?: boolean; legacy?: boolean } = {}) => {
		const root = scratch(), bin = path.join(root, "bin");
		const out = run(opts.legacy ? pwsh! : anyPowerShell!, ["-Command", `
if ($env:RN_TEST_LEGACY -eq '1') { $PSNativeCommandArgumentPassing = 'Legacy' }
# In Windows PowerShell 5.1 the reader gives the whole list as one object. An assignment takes it apart.
$words = ConvertFrom-Json -InputObject $env:RN_TEST_WORDS
$options = @{ ConnectArgs = [string[]]$words }
if ($env:RN_TEST_CONNECT -eq '1') { $options.Connect = $true }
& $env:RN_TEST_SCRIPT @options
exit $LASTEXITCODE`], {
			RN_TEST_SCRIPT: path.resolve("scripts/install.ps1"), RN_TEST_WORDS: JSON.stringify(words),
			RN_TEST_CONNECT: opts.noConnect ? "0" : "1", RN_TEST_LEGACY: opts.legacy ? "1" : "0",
			RIGHTNOW_INSTALL_BASE_URL: `file:///${root.replaceAll("\\", "/")}/none`, RIGHTNOW_INSTALL_DIR: bin,
		});
		expect(out.status, out.stdout + out.stderr).toBe(2);
		expect((out.stdout + out.stderr).trim(), JSON.stringify(words)).toBe("rightnow install: " + why);
		expect(existsSync(bin)).toBe(false);
	};

	itPs("refuses other connect actions by name without showing their values", () => {
		for (const name of refused) {
			const option = "--" + name;
			const why = option + " can't be handed on here. Run rightnow connect " + option + " yourself.";
			reject([option], why);
			reject(["--model", "private-value", option + "=private-value"], why);
		}
	});

	itPs("refuses unknown words, missing values, duplicates and answers before installation", () => {
		reject(["--model=private-value"], "Use -ConnectArgs only with -Connect.", { noConnect: true });
		const only = "--connect takes only: --" + allowed.join(", --") + ".";
		for (const word of ["--json", "--future=private-value", "--HOURS", "--hours --until", "--", "--yes", "-y", "private-value", "Y", " \tYeS\n"]) {
			reject(["--ask-each", word], only);
		}
		for (const words of [["--hours"], ["--hours="], ["--hours", "--stop"], ["--hours", "--model=private-value"]]) {
			reject(words, "--hours needs a value.");
		}
		reject(["--hours=4", "--hours", "8"], "Give --hours only once.");
		reject(["--ask-each", "--hours=4", "--ask-each"], "Give --ask-each only once.");
		reject(["--ask-each=private-value"], "--ask-each takes no value.");
		reject(["--ask-each="], "--ask-each takes no value.");
		reject(["--model", "private-value", "another-value"], only);
		for (const word of ["Y", "yes", " \tYeS\n"]) {
			reject(["--model", word], "--model can't take an answer here.");
			reject(["--model=" + word], "--model can't take an answer here.");
		}
	});

	itWin("Windows PowerShell 5.1 refuses arguments it would change before installing", () => {
		for (const word of ['private "copy"', "", "a folder\\", "--%"]) {
			reject(["--model", word], "PowerShell cannot pass one of these arguments unchanged.");
		}
	});

	it.skipIf(!pwsh)("PowerShell 7 in Legacy mode also refuses quotes and empty arguments", () => {
		for (const word of ['private "copy"', ""]) {
			reject(["--model", word], "PowerShell cannot pass one of these arguments unchanged.", { legacy: true });
		}
	});
});

describe("test-pinned installer, refusals before any download (Windows PowerShell 5.1)", () => {
	itWin("refuses a folder named rightnow.exe in the install folder and leaves it and its files alone", () => {
		const root = scratch();
		const bin = path.join(root, "bin");
		mkdirSync(path.join(bin, "rightnow.exe"), { recursive: true });
		writeFileSync(path.join(bin, "rightnow.exe", "mine.txt"), "mine\n");
		const out = run(powershell!, ["-File", path.resolve("scripts/install.ps1"), "-BaseUrl", `file:///${root.replaceAll("\\", "/")}/none`, "-InstallDir", bin]);
		expect(out.status).toBe(1);
		expect(out.stdout).toContain("is a folder, not the rightnow program.");
		expect(readdirSync(bin)).toEqual(["rightnow.exe"]);
		expect(readFileSync(path.join(bin, "rightnow.exe", "mine.txt"), "utf8")).toBe("mine\n");
	});

	itWin("refuses an option it does not know instead of installing the newest release into the default folder", () => {
		const root = scratch();
		const bin = path.join(root, "bin");
		const out = run(powershell!, ["-File", path.resolve("scripts/install.ps1"), "-Verison", "0.1.1", "-InstallDir", bin]);
		expect(out.status).toBe(2);
		expect(out.stdout).toContain("unknown option -Verison. The options are -Version, -InstallDir, -BaseUrl, -AddToPath, -Login, -Connect and -ConnectArgs.");
		expect(out.stdout + out.stderr).not.toContain("0.1.1");
		expect(existsSync(bin)).toBe(false);
	});

	itWin("refuses to run under an alias named like one of its steps, so a refusal can never become a printed line", () => {
		const root = scratch();
		const script = [
			"Set-Alias Fail Write-Host -Scope Global",
			`$env:RIGHTNOW_INSTALL_BASE_URL = 'file:///${root.replaceAll("\\", "/")}/none'`,
			`$env:RIGHTNOW_INSTALL_DIR = '${path.join(root, "bin")}'`,
			`try { Get-Content -Raw '${path.resolve("scripts/install.ps1")}' | Invoke-Expression } catch { Write-Output ('caught=' + $_.Exception.Message) }`,
		].join("; ");
		const out = run(powershell!, ["-Command", script]);
		expect(out.stdout).toContain("this window has an alias named like a step of this installer (Fail)");
		expect(out.stdout).toContain("caught=rightnow install did not finish");
		expect(existsSync(path.join(root, "bin"))).toBe(false);
	});
});

describe("a proxy gets no Windows sign-in unless you ask (Windows PowerShell 5.1)", () => {
	// The handler the installer's one client is built on, run as the installer defines it. A proxy found by automatic
	// discovery must not receive this window's Windows sign-in; RIGHTNOW_PROXY_WINDOWS_SIGNIN=1 opts in.
	const source = readFileSync(path.resolve("scripts/install.ps1"), "utf8");
	const start = source.indexOf("\tfunction New-RnHandler {");
	const end = source.indexOf("\n\t}\n", start);
	const fn = source.slice(start, end + 3);
	const probe = `${fn}\n$h = New-RnHandler\nif (($h.PSObject.Properties['DefaultProxyCredentials'] -and $null -ne $h.DefaultProxyCredentials) -or ($null -ne $h.Proxy -and $null -ne $h.Proxy.Credentials)) { 'sign-in' } else { 'none' }`;
	itWin("without the variable the handler carries no credential, with it the proxy gets the sign-in", () => {
		expect(start).toBeGreaterThan(-1);
		const plain = run(powershell!, ["-Command", probe], { RIGHTNOW_PROXY_WINDOWS_SIGNIN: "" });
		expect(plain.stdout.trim()).toBe("none");
		const asked = run(powershell!, ["-Command", probe], { RIGHTNOW_PROXY_WINDOWS_SIGNIN: "1" });
		expect(asked.stdout.trim()).toBe("sign-in");
	});
});

// 2026-12-24: a refused download printed the whole address that a redirect had named, and the text of `latest` as it came.
describe("nothing that the network sent is printed", () => {
	const between = (from: string, to: string): string => {
		const start = shipped.indexOf(from), end = shipped.indexOf(to, start);
		if (start < 0 || end < 0) throw new Error(`install.ps1 no longer holds: ${start < 0 ? from : to}`);
		return shipped.slice(start, end);
	};
	const words = between("\t$DOWNLOAD_BASE_DEFAULT = ", "\tfunction Get-Sha256Hex(");
	// The installer's own transfers, alone. Plain http stands in for https, so that this machine can be the server.
	const transfers = between("\t# --------------------------------------------------------------- transfers", "\t# ------------------------------------------------------------------ checks");
	const https = "-or $Uri.Scheme -ne 'https'";
	const script = (lines: string[]): string => {
		const file = path.join(scratch(), "part.ps1");
		writeFileSync(file, ["$ErrorActionPreference = 'Stop'", "Set-StrictMode -Version 2.0", words, "$tempDir = $PSScriptRoot", ...lines].join("\n"));
		return file;
	};
	const ask = async (answer: string): Promise<string> => {
		expect(transfers).toContain(https);
		const file = script([transfers.replace(https, "-or $Uri.Scheme -eq 'ftp'"),
			"try { $got = Save-RnFile $env:TEST_URL (Join-Path $PSScriptRoot 'got') $MAX_SMALL; Write-Host \"saved=$got\" } catch { Write-Host $_.Exception.Message }"]);
		const server = createLineServer((socket) => {
			socket.on("error", () => {});
			socket.once("data", (data) => {
				const next = String(data).startsWith("GET /LOOK") ? answer : `HTTP/1.1 302 Found\r\nLocation: /LOOK/${path.basename("rightnow.exe")}?LOOK=1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`;
				socket.end(next);
			});
		});
		await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
		try {
			const child = spawn(anyPowerShell!, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file],
				{ env: { ...process.env, TEST_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/release/SHA256SUMS` }, timeout: 60_000 });
			let said = "";
			child.stdout.on("data", (part) => { said += String(part); });
			child.stderr.on("data", (part) => { said += String(part); });
			await new Promise<void>((done, broken) => { child.on("close", () => done()); child.on("error", broken); });
			return said.replace(/\r\n/gu, "\n");
		} finally {
			await new Promise<void>((done) => server.close(() => done()));
		}
	};

	itPs("a redirect's address is named by its host alone, and a broken answer by what is wrong with it", async () => {
		const close = "Content-Length: 0\r\nConnection: close\r\n\r\n";
		for (const [answer, sentence] of [
			[`HTTP/1.1 403 LOOK\r\n${close}`, "rightnow install: downloading SHA256SUMS from 127.0.0.1 failed: HTTP 403. Nothing has been installed.\n"],
			[`HTTP/1.1 302 LOOK\r\n${close}`, "rightnow install: 127.0.0.1 answered a redirect with no address for SHA256SUMS. Nothing has been installed.\n"],
			[`HTTP/1.1 302 Found\r\nLocation: //LOOK:LOOK/x\r\n${close}`, "rightnow install: 127.0.0.1 answered a redirect with no address for SHA256SUMS. Nothing has been installed.\n"],
			[`HTTP/1.1 302 Found\r\nLocation: ftp://look.example/LOOK\r\n${close}`, "rightnow install: downloads require an HTTPS URL. Nothing has been installed.\n"],
			["HTTP/1.1 200 OK\r\nContent-Length: 99999999\r\nConnection: close\r\n\r\n", "rightnow install: SHA256SUMS from 127.0.0.1 is larger than this installer accepts. Nothing has been installed.\n"],
			["LOOK at this line\r\n\r\n", "rightnow install: could not reach 127.0.0.1.\n"],
			["HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nLOOK here\r\n", "rightnow install: The download broke off. Run the line again.\n"],
		] as const) {
			const said = await ask(answer);
			expect(said).toContain(sentence);
			expect(said).not.toMatch(/LOOK|look\.example/u);
		}
		expect(await ask("HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\ngood")).toBe("saved=True\n");
	}, 120_000);

	itPs("a newest release that cannot be read is told without the text that came", () => {
		const from = between("\t\t$releaseVersion = ''\n", "\t\t# ------------------------------------------------- the signature check");
		const file = script(["$BaseUrl = ''", "$Version = $env:TEST_PIN", "$allowUnsigned = $false",
			"function Save-RnFile($Url, $To, $Max) { [System.IO.File]::WriteAllText($To, $env:TEST_LATEST); return $true }",
			"try {", from, "\tWrite-Host $sourceBase", "} catch { Write-Host $_.Exception.Message }"]);
		const said = (latest: string, pin = ""): string => screenOf(run(anyPowerShell!, ["-File", file], { TEST_LATEST: latest, TEST_PIN: pin, RIGHTNOW_ALLOW_OLD: "" }));
		for (const text of ["<html>LOOK at this page</html>", "LOOK", "99999999999999999999.0.0"]) {
			expect(said(text)).toBe("rightnow install: could not work out the newest release. Nothing has been installed.\n"
				+ "  Official installs use releases.rightnowai.co and www.rightnowai.co over HTTPS on port 443. Kit downloads use kits.rightnowai.co and storage.googleapis.com.\n"
				+ "  For other install options, see https://www.rightnowai.co/docs/optimizations/cli\n");
		}
		expect(said("987.6.5\n")).toBe("https://releases.rightnowai.co/rightnow-cli/987.6.5\n");
		// What the person typed is their own word, so it is named.
		expect(said("", "newest")).toContain(`rightnow install: 'newest' is not a release version.\n  A version looks like ${VERSION}.`);
	}, 120_000);
});

describe("the release floor", () => {
	it("both installers carry the same floor for a default install from latest", () => {
		const ps1 = /^\s*\$MIN_RELEASE = '([0-9]+\.[0-9]+\.[0-9]+)'$/mu.exec(shipped)?.[1];
		const sh = /^MIN_RELEASE="([0-9]+\.[0-9]+\.[0-9]+)"$/mu.exec(shippedSh)?.[1];
		expect(ps1).toBeDefined();
		expect(ps1).toBe(sh);
	});
});
