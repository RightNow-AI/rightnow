// Windows PowerShell installer tests (scripts/install.ps1). The installer checks Ed25519 itself, in PowerShell, so
// these prove that check on RFC 8032's vectors, then run the whole chain over a file:/// mirror with a test-local copy
// pinned to a test key, and a fake rightnow.exe that Windows PowerShell 5.1 compiles. The key pin itself is checked
// on every platform: both installers must trust the same release key.
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";

// Every test here starts Windows PowerShell, and some compile a fake rightnow.exe first: on a busy machine that alone
// passes bun's 5 second default. Each spawn has its own 120 second limit (run, below), so the test limit matches it.
setDefaultTimeout(120_000);

const shipped = readFileSync(path.resolve("scripts/install.ps1"), "utf8");
const shippedSh = readFileSync(path.resolve("scripts/install.sh"), "utf8");

// powershell.exe is Windows PowerShell 5.1, the one every Windows 10 and 11 has; pwsh is PowerShell 7 where installed.
const powershell = process.platform === "win32" ? "powershell.exe" : null;
const anyPowerShell = powershell ?? (Bun.which("pwsh") ? "pwsh" : null);
const itPs = it.skipIf(anyPowerShell === null);
const itWin = it.skipIf(powershell === null);

const run = (exe: string, args: string[], env: Record<string, string> = {}) =>
	spawnSync(exe, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", ...args], {
		encoding: "utf8",
		timeout: 120_000,
		env: { ...process.env, ...env },
	});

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
	let fakeExe = "";
	let pinned = "";
	const notices = Buffer.from("third party notices fixture\n");

	const buildExe = (dir: string, line: string) => {
		const exe = path.join(dir, "fake.exe");
		const source = `public static class P { public static void Main() { System.Console.WriteLine(${JSON.stringify(line)}); } }`;
		const built = run(powershell!, [
			"-Command",
			`Add-Type -TypeDefinition '${source}' -OutputAssembly '${exe}' -OutputType ConsoleApplication`,
		]);
		expect(built.status).toBe(0);
		return exe;
	};

	beforeAll(() => {
		if (powershell === null) return;
		const dir = scratch();
		fakeExe = buildExe(dir, `rightnow ${floor}`);
		pinned = path.join(dir, "install.ps1");
		const swapped = shipped
			.replace(/\$RELEASE_KEY_SPKI = '[^']+'/u, `$RELEASE_KEY_SPKI = '${spki.toString("base64")}'`)
			.replace(/\$RELEASE_KEY_FINGERPRINT = '[0-9a-f]+'/u, `$RELEASE_KEY_FINGERPRINT = '${fingerprint}'`);
		expect(swapped).not.toBe(shipped);
		writeFileSync(pinned, swapped);
	});

	const mirror = (opts: { sign?: "good" | "other" | "none"; tamperSums?: boolean; tamperExe?: boolean; line?: string } = {}) => {
		const root = scratch();
		const dir = path.join(root, "mirror");
		mkdirSync(dir);
		const exe = readFileSync(opts.line === undefined ? fakeExe : buildExe(root, opts.line));
		const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
		const sums = Buffer.from(
			`${sha(exe)}  rightnow-windows-x64.exe\n${sha(notices)}  THIRD-PARTY-NOTICES.txt\n`,
		);
		writeFileSync(path.join(dir, "rightnow-windows-x64.exe"), opts.tamperExe ? Buffer.concat([exe, Buffer.from("x")]) : exe);
		writeFileSync(path.join(dir, "THIRD-PARTY-NOTICES.txt"), notices);
		const signer = opts.sign === "other" ? generateKeyPairSync("ed25519").privateKey : keys.privateKey;
		if (opts.sign !== "none") writeFileSync(path.join(dir, "SHA256SUMS.sig"), cryptoSign(null, sums, signer));
		const served = Buffer.from(sums);
		if (opts.tamperSums) served[0] = served[0] === 0x30 ? 0x31 : 0x30;
		writeFileSync(path.join(dir, "SHA256SUMS"), served);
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
		expect(out.stdout).toContain(`Signature verified. SHA256SUMS was signed by release key ${fingerprint}`);
		expect(readdirSync(m.install).sort()).toEqual(["THIRD-PARTY-NOTICES.txt", "rightnow.exe"]);
		// Again over the first: the old binary steps aside and is gone, the notices are replaced, nothing staged is left.
		const again = install(m);
		expect(again.status).toBe(0);
		expect(readdirSync(m.install).sort()).toEqual(["THIRD-PARTY-NOTICES.txt", "rightnow.exe"]);
	});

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
		expect(exact.stdout).toContain(`Installed rightnow ${floor} to`);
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
		expect(pinnedOld.stdout).toContain("Installed rightnow 0.1.0 to");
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
		expect(readFileSync(notes).equals(notices)).toBe(true);
		expect(existsSync(marker)).toBe(false);
	});

	// An older, unrelated program is also named rightnow (the Python package rightnow-cli 1.x). Its installer wrote
	// %LOCALAPPDATA%\Microsoft\WindowsApps\rightnow.bat, which comes before the install folder on PATH. That exact small
	// launcher is set aside, never deleted; any other rightnow earlier on PATH is named, never touched.
	const OLDER_BAT = '@echo off\r\ncall "C:\\Users\\u\\.rightnow-venv\\Scripts\\activate.bat"\r\npython -m rightnow_cli %*\r\n';
	const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "Path";
	const system = [process.env.SystemRoot ?? "C:\\Windows", "System32"].join("\\");
	const installWith = (m: { url: string; install: string }, env: { localAppData: string; earlier?: string }) =>
		run(powershell!, ["-File", pinned, "-BaseUrl", m.url, "-InstallDir", m.install], {
			LOCALAPPDATA: env.localAppData,
			[pathKey]: [...(env.earlier ? [env.earlier] : []), m.install, system, `${system}\\WindowsPowerShell\\v1.0`].join(";"),
		});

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
		expect(out.stdout).toContain("WindowsApps\\rightnow.bat was the launcher of an older program also named rightnow");
		expect(out.stdout).not.toContain("comes first on your PATH");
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
		expect(out.stdout).not.toContain("older program");
	});

	itWin("a rightnow earlier on PATH is named with how to select the new copy, without uninstalling either", () => {
		for (const [body, line] of [
			[OLDER_BAT, "It is an older, unrelated program (the Python package rightnow-cli 1.x)."],
			["@echo off\r\necho other\r\n", "Typing rightnow runs that one, not this one."],
		] as const) {
			const m = mirror();
			const earlier = path.join(scratch(), "earlier");
			mkdirSync(earlier);
			writeFileSync(path.join(earlier, "rightnow.bat"), body);
			const out = installWith(m, { localAppData: scratch(), earlier });
			expect(out.status, out.stdout + out.stderr).toBe(0);
			expect(out.stdout).toContain(`Another rightnow comes first on your PATH: ${path.join(earlier, "rightnow.bat")}`);
			expect(out.stdout).toContain(line);
			expect(out.stdout).not.toContain("pip uninstall");
			if (body === OLDER_BAT) {
				expect(out.stdout).toContain("Use the full paths below to run the new copy.");
				expect(out.stdout).toContain(`Put ${m.install} before ${earlier} on your PATH`);
				expect(out.stdout).toContain(`'${path.join(m.install, "rightnow.exe")}' doctor`);
			}
			expect(readFileSync(path.join(earlier, "rightnow.bat"), "utf8")).toBe(body);
		}
	});

	itWin("the last lines are full-path commands with doctor before login, and say this build cannot run kit steps", () => {
		const m = mirror();
		const out = install(m);
		expect(out.status).toBe(0);
		const exe = path.join(m.install, "rightnow.exe");
		const lines = out.stdout.split(/\r?\n/u).map((line) => line.trim());
		const at = (line: string): number => lines.indexOf(line);
		expect(at(`& '${exe}' doctor`), out.stdout).toBeGreaterThan(-1);
		expect(at(`& '${exe}' login`)).toBeGreaterThan(at(`& '${exe}' doctor`));
		expect(at(`"${exe}" doctor`)).toBeGreaterThan(-1);
		expect(at(`"${exe}" login`)).toBeGreaterThan(at(`"${exe}" doctor`));
		// Both sign-ins, by role, in each shell: login --request asks for runs from this machine, plain login only pulls
		// and verifies kits.
		for (const lead of [`& '${exe}'`, `"${exe}"`]) {
			expect(at(`${lead} login --request`), lead).toBeGreaterThan(at(`${lead} doctor`));
			expect(at(`${lead} login`), lead).toBeGreaterThan(at(`${lead} login --request`));
		}
		expect(out.stdout).toContain("to ask for runs from this machine");
		expect(out.stdout).toContain("only pulls and verifies kits");
		// A person reads these lines: no --json on them, and the MCP entry comes after them.
		expect(out.stdout).not.toMatch(/ (?:doctor|login) --json\s*$/mu);
		expect(lines.findIndex((line) => line.startsWith('{"mcpServers"'))).toBeGreaterThan(at(`"${exe}" login`));
		expect(out.stdout).toContain("This build cannot run kit steps (warm, serve, verify, rollback): install rightnow on the Linux machine with the GPUs.");
		// The doctor line runs as printed, in PowerShell, and the binary answers.
		const ran = run(powershell!, ["-Command", lines[at(`& '${exe}' doctor`)]!]);
		expect(ran.status).toBe(0);
		expect(ran.stdout).toContain(`rightnow ${floor}`);
	});

	itWin("it ends with the MCP entry for a coding agent, naming the installed binary by its full path, as JSON that parses", () => {
		const m = mirror();
		m.install += " O’Neil's ‘tools’ ‚v2‛";
		// Preserve the actual characters when Windows PowerShell writes to the test's pipe.
		const out = run(powershell!, [
			"-Command",
			"[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); & $env:TEST_SCRIPT -BaseUrl $env:TEST_MIRROR -InstallDir $env:TEST_FOLDER",
		], { TEST_SCRIPT: pinned, TEST_MIRROR: m.url, TEST_FOLDER: m.install, CLAUDE_CONFIG_DIR: path.join(m.install, "empty") });
		expect(out.status, out.stdout + out.stderr).toBe(0);
		const lines = out.stdout.split(/\r?\n/u);
		const entry = lines.filter((line) => line.trim().startsWith('{"mcpServers"'));
		expect(entry.length, out.stdout).toBe(1);
		const parsed = JSON.parse(entry[0]!.trim());
		expect(parsed).toEqual({ mcpServers: { rightnow: { command: path.join(m.install, "rightnow.exe"), args: ["mcp"] } } });
		expect(lines.indexOf(entry[0]!)).toBeGreaterThan(lines.findIndex((line) => line.trim().endsWith("' login")));
		// Only PowerShell needs doubled apostrophes. The MCP entry and cmd keep the actual filename.
		const original = path.join(m.install, "rightnow.exe");
		const exe = original.replace(/['\u2018-\u201b]/gu, "$&$&");
		for (const step of ["doctor", "login --request", "login", "setup agent"]) {
			expect(lines).toContain(`  & '${exe}' ${step}`);
		}
		expect(lines).toContain(`Every command: & '${exe}' --help`);
		expect(lines).toContain(`  "${original}" doctor`);
		const preview = lines.indexOf(`  & '${exe}' mcp --config --version-only --human`);
		expect(preview).toBeGreaterThan(lines.findIndex((line) => line.trim().endsWith("' login")));
		expect(lines.slice(0, preview).join("\n")).toContain("Choose one entry.");
		const choice = lines.slice(preview, lines.indexOf(entry[0]!)).join("\n");
		expect(choice).toContain("call rightnow_version");
		expect(choice).toContain("full MCP tool list");
		// The install folder is not on this user's PATH (no -AddToPath), and the entry works anyway.
		expect(out.stdout).toContain(`${m.install} is not on your user PATH: the entry names the full path, so it works anyway.`);
		// The command the entry names runs.
		const ran = spawnSync(parsed.mcpServers.rightnow.command, ["--version"], { encoding: "utf8", timeout: 60_000 });
		expect(ran.stdout).toContain(`rightnow ${floor}`);
	});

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
		const out = run(powershell!, ["-Command", script]);
		expect(out.status).toBe(0);
		expect(out.stdout).toMatch(/left=\r?\n/u);
		// `powershell -Command` ends with the install, so its PATH dies with it: no claim about this window.
		expect(out.stdout).toContain(`Installed rightnow ${floor}`);
		expect(out.stdout).not.toContain("works in this window");
		const bad = mirror({ tamperSums: true });
		const failed = run(powershell!, [
			"-Command",
			`$env:RIGHTNOW_INSTALL_BASE_URL = '${bad.url}'; $env:RIGHTNOW_INSTALL_DIR = '${bad.install}'; Get-Content -Raw '${pinned}' | Invoke-Expression`,
		]);
		expect(failed.status).not.toBe(0);
		expect(failed.stdout).toContain("SIGNATURE VERIFICATION FAILED");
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
		expect(text).toContain(`Installed rightnow ${floor} to `);
		expect(text).toContain("BUN_OPTIONS and BUN_BE_BUN are set in this window. rightnow is built with Bun, which reads them\nbefore rightnow starts, so the lines below may not run here. Unset them first:\n\n  Remove-Item Env:BUN_OPTIONS, Env:BUN_BE_BUN\n");
		expect(text.indexOf("Remove-Item Env:BUN_OPTIONS")).toBeLessThan(text.indexOf("Next, check this machine"));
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
		expect(dupText).toContain(`Installed rightnow ${floor}`);
		// The window still holds both after the check, so the report still names them.
		expect(dupText).toContain("Remove-Item Env:BUN_OPTIONS, Env:BUN_BE_BUN");
	});

	// setup agent puts the skill where Claude Code reads it (CLAUDE_CONFIG_DIR when it is a full path, else
	// %USERPROFILE%\.claude). The installer names it after doctor and login while no skill is there, or one an older
	// rightnow wrote; a skill of this version, or a file of the person's own, needs no line.
	itWin("the line for Claude Code follows doctor and login while no skill, or an older one, is in Claude Code's folder", () => {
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
		const fresh = withSkill(null);
		const line = `Then, for Claude Code, in PowerShell:\n\n  & '${fresh.exe}' setup agent\n`;
		expect(fresh.text).toContain(line);
		const note = fresh.text.slice(fresh.text.indexOf(`"${fresh.exe}" login`), fresh.text.indexOf(line));
		expect(note).toContain("can write the skill");
		expect(note).toContain("checks your sign-in with RightNow");
		expect(note).toContain("may open your browser");
		expect(fresh.text.indexOf(line)).toBeGreaterThan(fresh.text.indexOf(`"${fresh.exe}" login`));
		expect(fresh.text.indexOf('{"mcpServers"')).toBeGreaterThan(fresh.text.indexOf(line));
		const older = withSkill(stamped("0.0.9").replace(/\n/gu, "\r\n"), true);
		expect(older.text).toContain("checks your sign-in with RightNow");
		expect(older.text).toContain(`The RightNow skill for Claude Code is from rightnow 0.0.9. To bring it to ${floor}, in PowerShell:\n\n  & '${older.exe}' setup agent\n`);
		for (const skill of [stamped(floor), "---\nname: rightnow\n---\nmine\n"]) expect(withSkill(skill).text).not.toMatch(/setup agent|can write the skill/u);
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
		expect(out.stdout).toContain("unknown option -Verison 0.1.1. The options are -Version, -InstallDir, -BaseUrl and -AddToPath.");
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

describe("the release floor", () => {
	it("both installers carry the same floor for a default install from latest", () => {
		const ps1 = /^\s*\$MIN_RELEASE = '([0-9]+\.[0-9]+\.[0-9]+)'$/mu.exec(shipped)?.[1];
		const sh = /^MIN_RELEASE="([0-9]+\.[0-9]+\.[0-9]+)"$/mu.exec(shippedSh)?.[1];
		expect(ps1).toBeDefined();
		expect(ps1).toBe(sh);
	});
});
