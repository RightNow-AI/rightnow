import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, setDefaultTimeout } from "bun:test";

// The options that the installer for PowerShell hands on to connect, and those it refuses before it installs anything.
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

const roots: string[] = [];
const scratch = (): string => {
	const root = mkdtempSync(path.join(tmpdir(), "rightnow-ps1-"));
	roots.push(root);
	return root;
};
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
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
