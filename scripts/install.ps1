#
# RightNow CLI installer for Windows, in plain PowerShell: Windows PowerShell 5.1
# (built into Windows 10 and 11) or PowerShell 7. No Git Bash, no openssl, no
# admin rights.
#
#   irm https://www.rightnowai.co/cli/install.ps1 | iex
#
# Installs the standalone `rightnow` binary (rightnow-windows-x64.exe, renamed
# rightnow.exe), which needs no Node and no Python on the machine. The binary
# is verified against the release's SHA256SUMS file, and SHA256SUMS is itself
# checked against an Ed25519 signature made by a key pinned inside this script,
# before anything is written into place. Windows has no Ed25519 check built in,
# so this script carries one (RFC 8032, verification only, about 150 lines in
# the ed25519 region below). Before it trusts that check it proves it here: a
# known good signature must pass and the same signature with one bit changed
# must fail, or nothing is installed.
#
# This is the same installer as https://www.rightnowai.co/cli/install.sh (the
# one for Linux, macOS and Git Bash): the same files, the same pinned key, the
# same order of checks, the same refusals.
#
# Every mirror, including a local folder, must serve the signed SHA256SUMS.
# Only the official source allows an explicit opt-in below when the signature
# is missing. A bad signature or a checksum mismatch always ends the install.
#
# The installer changes your user PATH only after your y, or when you ask it to
# (-AddToPath, or RIGHTNOW_ADD_TO_PATH=1). At a terminal it shows the folder and
# asks. Enter is a no. A script, CI and a coding agent are not asked, and nothing
# is written. Run through `irm | iex`, it also adds the folder to the PATH of the
# window you ran it in, so `rightnow` works there at once; that change ends with
# the window.
#
# OPTIONS. `irm | iex` cannot take parameters. Set an environment variable
# first or run the script as a block:
#
#   $env:RIGHTNOW_VERSION = '2.6.50'; irm https://www.rightnowai.co/cli/install.ps1 | iex
#   & ([scriptblock]::Create((irm https://www.rightnowai.co/cli/install.ps1))) -Version 2.6.50
#   & ([scriptblock]::Create((irm https://www.rightnowai.co/cli/install.ps1))) -Connect -ConnectArgs @('--hours', '4')
#
#   RIGHTNOW_VERSION          -Version      Pin a release, "2.6.50" or "v2.6.50".
#                                           Default: the newest release, which
#                                           must meet MIN_RELEASE. A pin below
#                                           that minimum also requires
#                                           RIGHTNOW_ALLOW_OLD=1.
#   RIGHTNOW_INSTALL_DIR      -InstallDir   Default: %USERPROFILE%\.local\bin
#                                           (where install.sh puts it under Git
#                                           Bash, so both installers agree).
#                                           Where another program has the name
#                                           there, it stays and this one goes to
#                                           %USERPROFILE%\.local\share\rightnow-cli\bin.
#   RIGHTNOW_INSTALL_BASE_URL -BaseUrl      Take the files from this directory
#                                           URL instead of a release: HTTPS, or
#                                           an explicit file:/// mirror. Skips
#                                           the latest lookup. Pin the exact
#                                           version to replace a different copy.
#   RIGHTNOW_ADD_TO_PATH=1    -AddToPath    Add the folder to your user PATH.
#   RIGHTNOW_LOGIN=1          -Login        Sign in right afterwards, with the
#                                           program that this run installed, by
#                                           its full path. Not after a failure.
#   RIGHTNOW_PROXY_WINDOWS_SIGNIN=1         Send your Windows sign-in to a
#                                           company proxy that asks for one.
#                                           Off by default.
#
# RIGHTNOW_ALLOW_UNSIGNED=1 is the one escape hatch, and it has no parameter on
# purpose: it lets an official install go on if SHA256SUMS.sig is missing.
# A mirror refuses this option even if it has the signature.
# An ordinary install never needs it, and it never overrides a signature that
# is served and fails.
#
# WHAT THE SIGNATURE PROVES. SHA256SUMS.sig is an Ed25519 signature over
# SHA256SUMS. The public half of the key is pinned below as a literal and is
# never downloaded, so a good signature proves: this script trusts one key,
# that key signed this SHA256SUMS, and this SHA256SUMS names the hash of the
# binary now on disk. It proves the file came out of the RightNow release
# pipeline; it does not prove the pipeline was not subverted. It closes a
# release file changed after publication, and a mirror or a network path that
# serves something other than what was published.
#
# Report anything that fails a signature to security@rightnowai.co.

# .SYNOPSIS
# Installs the rightnow CLI for Windows.
# .DESCRIPTION
# Use outbound HTTPS on port 443. The installer comes from www.rightnowai.co
# and downloads the program from releases.rightnowai.co. Sign-in and API
# requests use www.rightnowai.co. Kit downloads use kits.rightnowai.co and storage.googleapis.com.
# Allow only the hosts you need. Never share a signed download link.
# .PARAMETER Version
# The newest official release must meet the minimum version. For an official
# release below that minimum, pin it with -Version or RIGHTNOW_VERSION and set
# RIGHTNOW_ALLOW_OLD=1. Signature checks still apply.
# .PARAMETER BaseUrl
# Use a signed HTTPS or file:/// mirror. To replace a different copy, name the
# exact version with -Version or RIGHTNOW_VERSION. The same minimum applies.
# .PARAMETER Connect
# Run rightnow connect with the program just installed. It asks before lending.
# .PARAMETER ConnectArgs
# With -Connect, pass one string per argument, as in -ConnectArgs @('--hours', '4').
param(
	[string]$Version = '',
	[string]$InstallDir = '',
	[string]$BaseUrl = '',
	[switch]$AddToPath,
	[switch]$Login,
	[switch]$Connect,
	[string[]]$ConnectArgs = @()
)

# Everything below stands in one pair of braces, and the last of them is the
# last character of this file, with no line end after it. PowerShell reads a
# statement whole before it runs any of it, so a download that broke off runs
# nothing. It is no function: that would leave a name in your window, an alias
# of that name would run in its place, and $args would no longer be this file's.
if ($true) {
# Everything runs inside one script block, so `irm | iex` leaves no variable or
# function behind in your window. A failure ends the block with a message; only
# a script run as a file ends its process with an exit code, because `exit`
# under `iex` would close your window.
$rightnowInstallAsFile = [bool]$PSCommandPath
$rightnowInstallFailed = $false
$rightnowInstallAt = ''
$rightnowSignIn = [bool]$Login -or $env:RIGHTNOW_LOGIN -eq '1'
# Under `irm | iex` there are no options, and $args is your window's own.
$rightnowOptionError = ''
if (($rightnowInstallAsFile -or $PSBoundParameters.Count -gt 0) -and $args.Count -gt 0) {
	$rightnowOptionError = 'unknown option ' + (([string]$args[0]) -replace '=.*$', '') + '. The options are -Version, -InstallDir, -BaseUrl, -AddToPath, -Login, -Connect and -ConnectArgs. Nothing has been installed.'
} elseif (-not $Connect -and $PSBoundParameters.Keys -contains 'ConnectArgs') {
	$rightnowOptionError = 'Use -ConnectArgs only with -Connect.'
} elseif ($Connect) {
	$rightnowOptionError = & {
		# Legacy native argument passing loses empty strings and embedded quotes.
		# A trailing backslash can also escape the closing quote around a path.
		$legacy = [version]$PSVersionTable.PSVersion -lt [version]'7.3' -or $PSNativeCommandArgumentPassing -notin 'Windows', 'Standard'
		foreach ($word in $ConnectArgs) {
			# --% changes how PowerShell passes the rest of a native command.
			if ($null -eq $word -or $word.Contains([char]0) -or $word -eq '--%' -or
				($legacy -and ($word -eq '' -or $word.Contains('"') -or ($word -match '\s' -and $word.EndsWith('\'))))) {
				return 'PowerShell cannot pass one of these arguments unchanged.'
			}
		}

		# Inspect the words in place. Only the original array goes to the program.
		$connectOptions = '--hours --until --between --weekend --model --fetch-model --revision --disk-gb --gpus --ask-each' -split ' '
		$seen = @{}
		for ($i = 0; $i -lt $ConnectArgs.Count; $i++) {
			$parts = $ConnectArgs[$i] -split '=', 2
			$option = $parts[0]
			if (-not $connectOptions.Contains($option)) {
				if ($option -cmatch '\A--(stop|go|not-now|remove-python|force|agreed|status|watch|show)\z') {
					return "$option can't be handed on here. Run rightnow connect $option yourself."
				}
				return "--connect takes only: $($connectOptions -join ', ')."
			}
			if ($seen.ContainsKey($option)) { return "Give $option only once." }
			$seen[$option] = $true
			if ($option -ceq '--ask-each') {
				if ($parts.Count -ne 1) { return "$option takes no value." }
				continue
			}
			if ($parts.Count -eq 2) {
				$value = $parts[1]
			} else {
				$i++
				if ($i -ge $ConnectArgs.Count -or $ConnectArgs[$i].StartsWith('--', [StringComparison]::Ordinal)) {
					return "$option needs a value."
				}
				$value = $ConnectArgs[$i]
			}
			if ($value.Length -eq 0) { return "$option needs a value." }
			if ($value -match '\A\s*y(es)?\s*\z') { return "$option can't take an answer here." }
		}
	}
}
if ($rightnowOptionError) {
	if (-not $rightnowInstallAsFile) { throw "rightnow install: $rightnowOptionError" }
	Write-Host "rightnow install: $rightnowOptionError" -ForegroundColor Red
	exit 2
}
Remove-Variable rightnowOptionError
& {
	param([string]$Version, [string]$InstallDir, [string]$BaseUrl, [bool]$AddToPath)

	Set-StrictMode -Version 2.0
	$ErrorActionPreference = 'Stop'
	$ProgressPreference = 'SilentlyContinue'

	# A device policy (AppLocker or WDAC) can run PowerShell in Constrained
	# Language Mode, where the signature check below cannot run. Say so before
	# anything else, and install nothing.
	if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
		Write-Host ('rightnow install: PowerShell here runs in ' + $ExecutionContext.SessionState.LanguageMode + ' mode (a device policy), so it cannot check the release signature. Nothing has been installed.') -ForegroundColor Red
		Write-Host '  Install from Git Bash instead: curl -fsSL https://www.rightnowai.co/cli/install.sh | sh' -ForegroundColor Red
		Set-Variable -Name rightnowInstallFailed -Value $true -Scope 1
		return
	}
	# An alias in this window beats a function of the same name, even this
	# block's own: an alias named Fail would turn every refusal (the signature
	# check included) into a printed line. Refuse to run under one.
	$shadowed = @(Get-Alias -ErrorAction SilentlyContinue | Where-Object { $_.Name -in @(
		'Say', 'SayDim', 'SayDone', 'SayDownloading', 'Fail', 'Get-Sha256Hex', 'Get-BytesSha256Hex', 'EdMod', 'EdInv', 'EdInt', 'EdAdd', 'EdMul', 'EdEqual', 'EdDecode',
		'Test-Ed25519', 'ConvertFrom-Hex', 'Test-Ed25519Works', 'Get-ReleaseKey', 'Assert-HttpsUri', 'Get-MirrorFolder', 'Get-Reason',
		'Get-HttpClient', 'Get-FreeMb', 'Fail-Write', 'Remove-LeftOver', 'Save-RnFile', 'Get-ManifestHash', 'Read-Signature', 'Assert-MirrorFloor', 'Invoke-Version',
		'Test-PersonHere', 'Test-HasText', 'Test-OurProgram', 'Add-ToUserPath') } | ForEach-Object { $_.Name })
	if ($shadowed.Count -gt 0) {
		Write-Host ('rightnow install: this window has an alias named like a step of this installer (' + ($shadowed -join ', ') + '), so it would not run as written. Nothing has been installed.') -ForegroundColor Red
		Write-Host '  Run it in a new terminal window.' -ForegroundColor Red
		Set-Variable -Name rightnowInstallFailed -Value $true -Scope 1
		return
	}

	$DOWNLOAD_BASE_DEFAULT = 'https://releases.rightnowai.co/rightnow-cli'
	# What a person behind a company proxy can do about a download that did not arrive.
	$BLOCKED_HINT = 'Official installs use releases.rightnowai.co and www.rightnowai.co over HTTPS on port 443. Kit downloads use kits.rightnowai.co and storage.googleapis.com.'
	$OTHER_WAY_HINT = 'For other install options, see https://www.rightnowai.co/docs/optimizations/cli'
	$BROKE_OFF = 'The download broke off. Run the line again.'
	$ARTIFACT = 'rightnow-windows-x64.exe'
	$BINARY = 'rightnow.exe'
	$NOTICES = 'THIRD-PARTY-NOTICES.txt'
	$MAX_SMALL = 1MB
	$MAX_BINARY = 512MB
	# The free space an install takes, in MB, for the one sentence that says a disk is full. The release names no
	# sizes, so the estimate allows 88 MB for the Windows build plus a little room to grow (install.sh: NEEDED_MB).
	$NEEDED_MB = 95
	# The same with the packed program lying beside the opened one for a moment.
	$PACKED_NEEDED_MB = 140

	# The minimum version for official releases. The `latest` file is
	# not signed, and every older release still verifies, so without this floor
	# whoever can rewrite it could hand out an old release. This file is served
	# by the website, not the release bucket, and the release upload refuses a
	# release whose installers name another floor. RIGHTNOW_ALLOW_OLD=1 applies
	# only to an explicit -Version or RIGHTNOW_VERSION, never to `latest`.
	$MIN_RELEASE = '2.6.50'

	# The public half of the RightNow CLI release key (Ed25519), the same key
	# install.sh pins, as its SPKI DER in base64. The fingerprint is sha256 over
	# the raw 32 byte key (the last 32 bytes of the DER); it is published with
	# the release so it can be compared against a copy that did not arrive with
	# this file.
	$RELEASE_KEY_SPKI = 'MCowBQYDK2VwAyEAoeoLzC8fs/bb5EjXzee7Dgc/nC+Ygxc0nnapscwgfyg='
	$RELEASE_KEY_FINGERPRINT = '234718cf3920ba73985a1f747e8929f08e88a95aa0af581843d3ef93009eb41f'

	# What a person sees. Colour, and a line that goes when its work is done, only
	# in a console window: a file, a pipe and any other host get plain whole
	# lines. This file stays ASCII, so the check mark is written by its code, and
	# only where it surely shows: Windows Terminal, or a UTF-8 output encoding.
	$live = $false
	try { $live = $Host.Name -eq 'ConsoleHost' -and -not [Console]::IsOutputRedirected } catch { }
	$utf8 = $false
	try { $utf8 = [Console]::OutputEncoding.CodePage -eq 65001 } catch { }
	$mark = if ($utf8 -or ($live -and $env:WT_SESSION)) { [string][char]0x2713 } else { '+' }
	$colour = $live -and -not $env:NO_COLOR
	$screen = @{ Waiting = 0 }

	function Say([string]$Line) { Write-Host $Line }
	function SayDim([string]$Line) { if ($colour) { Write-Host $Line -ForegroundColor DarkGray } else { Write-Host $Line } }
	# The one line that stands while the program downloads. SayDone writes over it.
	function SayDownloading($Bytes) {
		$line = '  Downloading' + $(if ($Bytes -ge 1MB) { ' {0:0} MB' -f ($Bytes / 1MB) } else { '' })
		SayDim $line
		$screen.Waiting = $line.Length
	}
	function SayDone([string]$Line) {
		if ($screen.Waiting -and $live) {
			try {
				$row = [Console]::CursorTop - 1
				[Console]::SetCursorPosition(0, $row)
				[Console]::Write(' ' * $screen.Waiting)
				[Console]::SetCursorPosition(0, $row)
			} catch { }
		}
		$screen.Waiting = 0
		if ($colour) {
			Write-Host '  ' -NoNewline
			Write-Host $mark -ForegroundColor Green -NoNewline
			Write-Host " $Line"
		} else { Write-Host "  $mark $Line" }
	}

	# Whether a person sits here who can answer: a console window, nothing
	# redirected, and no mark of a coding agent, an editor or CI. The marks are
	# those of src/core/agent.ts. Whether one is set is all that is asked, never
	# what it holds.
	function Test-PersonHere {
		if ($Host.Name -ne 'ConsoleHost') { return $false }
		try { if ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected -or [Console]::IsErrorRedirected) { return $false } } catch { return $false }
		if (@([Environment]::GetCommandLineArgs() | Where-Object { $_ -match '^[-/]noni[a-z]*$' }).Count -gt 0) { return $false }
		foreach ($name in @('AI_AGENT', 'CLAUDECODE', 'CLINE_ACTIVE', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'CODEX_THREAD_ID', 'COPILOT_AGENT_SESSION_ID', 'COPILOT_CLI', 'CURSOR_AGENT',
			'CURSOR_TRACE_ID', 'GEMINI_CLI', 'GOOSE_TERMINAL', 'OPENCODE', 'VSCODE_PID')) {
			if (Test-Path -LiteralPath "Env:$name") { return $false }
		}
		if ($env:TERM_PROGRAM -eq 'vscode') { return $false }
		if (([string]$env:CI).Trim() -notmatch '\A(0|false)?\z') { return $false }
		return -not (@($env:GITHUB_ACTIONS, $env:GITLAB_CI, $env:BUILDKITE) -contains 'true')
	}

	# A virus scanner can hold a file that was just written for a moment, and then
	# Windows lets nobody move it. Five seconds are enough for that.
	function Move-IntoPlace([string]$From, [string]$To) {
		for ($try = 1; ; $try++) {
			try { Move-Item -LiteralPath $From -Destination $To -Force; return }
			catch { if ($try -ge 20) { throw } }
			Start-Sleep -Milliseconds 250
		}
	}

	# True when the file holds every one of these texts. It is read in pieces that
	# overlap, so a text on the edge of two is found, and it is never run.
	function Test-HasText([string]$Path, [string[]]$Texts) {
		$stream = $null
		try {
			if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $false }
			$stream = [IO.File]::Open($Path, 'Open', 'Read', 'ReadWrite, Delete')
			$buffer = New-Object byte[] 1048576
			$left = @($Texts)
			$tail = ''
			while (($count = $stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
				$piece = $tail + [Text.Encoding]::ASCII.GetString($buffer, 0, $count)
				$left = @($left | Where-Object { -not $piece.Contains($_) })
				if ($left.Count -eq 0) { return $true }
				$tail = $piece.Substring([Math]::Max(0, $piece.Length - 64))
			}
			return $false
		} catch { return $false }
		finally { if ($stream) { $stream.Dispose() } }
	}

	# True when this is the CLI: every build carries the name of its trace format
	# and the address of its API. The notices beside it prove nothing, they can be
	# left over. A link is never ours to replace.
	function Test-OurProgram([string]$Path) {
		$item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
		if (-not $item -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
		return (Test-HasText $Path @('rightnow-trace.v1', 'rightnowai.co/api/cli/v1'))
	}

	# The folder at the end of the user PATH: the stored value, %VARS% unexpanded,
	# written back as the same expandable kind; then the change is announced so new
	# terminals see it.
	function Add-ToUserPath([string]$Folder) {
		$envKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
		try {
			$raw = [string]$envKey.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
			$joined = if ($raw) { $raw.TrimEnd(';') + ';' + $Folder } else { $Folder }
			$envKey.SetValue('Path', $joined, [Microsoft.Win32.RegistryValueKind]::ExpandString)
		} finally { $envKey.Dispose() }
		[Environment]::SetEnvironmentVariable('RIGHTNOW_PATH_REFRESH', [NullString]::Value, 'User')
	}

	# The failure, then each indented line of context under it. The message
	# travels in the exception; the outer handler prints it once.
	function Fail([string]$Message, [string[]]$Context = @()) {
		$text = 'rightnow install: ' + $Message
		foreach ($line in $Context) { $text += [Environment]::NewLine + '  ' + $line }
		throw (New-Object System.Exception $text)
	}

	function Get-Sha256Hex([string]$Path) {
		$sha = [System.Security.Cryptography.SHA256]::Create()
		$stream = [System.IO.File]::OpenRead($Path)
		try { $hash = $sha.ComputeHash($stream) } finally { $stream.Dispose(); $sha.Dispose() }
		return (($hash | ForEach-Object { $_.ToString('x2') }) -join '')
	}

	function Get-BytesSha256Hex([byte[]]$Bytes) {
		$sha = [System.Security.Cryptography.SHA256]::Create()
		try { $hash = $sha.ComputeHash($Bytes) } finally { $sha.Dispose() }
		return (($hash | ForEach-Object { $_.ToString('x2') }) -join '')
	}

	#region ed25519
	# Ed25519 signature verification, RFC 8032 section 5.1.7, in PowerShell over
	# System.Numerics.BigInteger. Verification only: no secret ever exists here,
	# so the timing of this arithmetic reveals nothing. Points are extended
	# coordinates (X, Y, Z, T); the addition law of RFC 8032 section 5.1.4 is
	# complete on this curve, so it also doubles. The check is the cofactorless
	# one RFC 8032 and OpenSSL make: [S]B == R + [k]A, with S < L enforced.
	try { Add-Type -AssemblyName System.Numerics } catch { }
	$BI = [System.Numerics.BigInteger]
	$EdP = $BI::Subtract($BI::Pow(2, 255), 19)
	$EdL = $BI::Add($BI::Pow(2, 252), $BI::Parse('27742317777372353535851937790883648493'))
	function EdMod($a) { $r = [System.Numerics.BigInteger]::Remainder($a, $EdP); if ($r.Sign -lt 0) { $r = [System.Numerics.BigInteger]::Add($r, $EdP) }; return $r }
	function EdInv($a) { return [System.Numerics.BigInteger]::ModPow((EdMod $a), [System.Numerics.BigInteger]::Subtract($EdP, 2), $EdP) }
	$EdD = EdMod ($BI::Multiply((New-Object System.Numerics.BigInteger -121665), (EdInv (New-Object System.Numerics.BigInteger 121666))))
	$EdD2 = EdMod ($BI::Multiply($EdD, 2))
	$EdSqrtM1 = $BI::ModPow(2, $BI::Divide($BI::Subtract($EdP, 1), 4), $EdP)

	# A little-endian byte string as a non-negative integer.
	function EdInt([byte[]]$Bytes) {
		$wide = New-Object byte[] ($Bytes.Length + 1)
		[Array]::Copy($Bytes, $wide, $Bytes.Length)
		return (New-Object System.Numerics.BigInteger (, $wide))
	}

	function EdAdd($p1, $p2) {
		$M = [System.Numerics.BigInteger]
		$a = $M::Remainder($M::Multiply($M::Subtract($p1[1], $p1[0]), $M::Subtract($p2[1], $p2[0])), $EdP)
		$b = $M::Remainder($M::Multiply($M::Add($p1[1], $p1[0]), $M::Add($p2[1], $p2[0])), $EdP)
		$c = $M::Remainder($M::Multiply($M::Multiply($p1[3], $EdD2), $p2[3]), $EdP)
		$d = $M::Remainder($M::Multiply($M::Multiply($p1[2], 2), $p2[2]), $EdP)
		$e = $M::Subtract($b, $a); $f = $M::Subtract($d, $c); $g = $M::Add($d, $c); $h = $M::Add($b, $a)
		return @(
			$M::Remainder($M::Multiply($e, $f), $EdP),
			$M::Remainder($M::Multiply($g, $h), $EdP),
			$M::Remainder($M::Multiply($f, $g), $EdP),
			$M::Remainder($M::Multiply($e, $h), $EdP))
	}

	# [s]P by double and add over the bits of s, lowest first.
	function EdMul($s, $pt) {
		$M = [System.Numerics.BigInteger]
		$q = @($M::Zero, $M::One, $M::One, $M::Zero)
		$bytes = $s.ToByteArray()
		foreach ($byte in $bytes) {
			for ($bit = 0; $bit -lt 8; $bit++) {
				if (($byte -shr $bit) -band 1) { $q = EdAdd $q $pt }
				$pt = EdAdd $pt $pt
			}
		}
		return $q
	}

	function EdEqual($p1, $p2) {
		$M = [System.Numerics.BigInteger]
		$x = $M::Remainder($M::Subtract($M::Multiply($p1[0], $p2[2]), $M::Multiply($p2[0], $p1[2])), $EdP)
		$y = $M::Remainder($M::Subtract($M::Multiply($p1[1], $p2[2]), $M::Multiply($p2[1], $p1[2])), $EdP)
		return ($x.IsZero -and $y.IsZero)
	}

	# A 32 byte encoding as a point, or $null when it is not one.
	function EdDecode([byte[]]$Encoded) {
		$M = [System.Numerics.BigInteger]
		if ($Encoded.Length -ne 32) { return $null }
		$bytes = New-Object byte[] 32
		[Array]::Copy($Encoded, $bytes, 32)
		$sign = ($bytes[31] -shr 7) -band 1
		$bytes[31] = $bytes[31] -band 0x7f
		$y = EdInt $bytes
		if ($M::Compare($y, $EdP) -ge 0) { return $null }
		$y2 = EdMod ($M::Multiply($y, $y))
		$x2 = EdMod ($M::Multiply($M::Subtract($y2, 1), (EdInv ($M::Add($M::Multiply($EdD, $y2), 1)))))
		if ($x2.IsZero) {
			if ($sign -eq 1) { return $null }
			$x = $M::Zero
		} else {
			$x = $M::ModPow($x2, $M::Divide($M::Add($EdP, 3), 8), $EdP)
			if (-not (EdMod ($M::Subtract($M::Multiply($x, $x), $x2))).IsZero) { $x = EdMod ($M::Multiply($x, $EdSqrtM1)) }
			if (-not (EdMod ($M::Subtract($M::Multiply($x, $x), $x2))).IsZero) { return $null }
			if ([int]($M::Remainder($x, 2)) -ne $sign) { $x = $M::Subtract($EdP, $x) }
		}
		return @($x, $y, $M::One, (EdMod ($M::Multiply($x, $y))))
	}

	# The base point B: y = 4/5, x even.
	$EdBase = EdDecode ([byte[]](@(0x58) + @(,0x66 * 31)))

	# True only when $Signature (64 bytes) is $PublicKey's (32 bytes) Ed25519
	# signature over $Message.
	function Test-Ed25519([byte[]]$PublicKey, [byte[]]$Message, [byte[]]$Signature) {
		if ($PublicKey.Length -ne 32 -or $Signature.Length -ne 64) { return $false }
		$a = EdDecode $PublicKey
		if ($null -eq $a) { return $false }
		$rBytes = New-Object byte[] 32
		$sBytes = New-Object byte[] 32
		[Array]::Copy($Signature, 0, $rBytes, 0, 32)
		[Array]::Copy($Signature, 32, $sBytes, 0, 32)
		$r = EdDecode $rBytes
		if ($null -eq $r) { return $false }
		$s = EdInt $sBytes
		if ([System.Numerics.BigInteger]::Compare($s, $EdL) -ge 0) { return $false }
		$sha = [System.Security.Cryptography.SHA512]::Create()
		try {
			$hashInput = New-Object byte[] (64 + $Message.Length)
			[Array]::Copy($rBytes, 0, $hashInput, 0, 32)
			[Array]::Copy($PublicKey, 0, $hashInput, 32, 32)
			[Array]::Copy($Message, 0, $hashInput, 64, $Message.Length)
			$digest = $sha.ComputeHash($hashInput)
		} finally { $sha.Dispose() }
		$k = [System.Numerics.BigInteger]::Remainder((EdInt $digest), $EdL)
		$left = EdMul $s $EdBase
		$right = EdAdd $r (EdMul $k $a)
		return [bool](EdEqual $left $right)
	}

	function ConvertFrom-Hex([string]$Hex) {
		$out = New-Object byte[] ($Hex.Length / 2)
		for ($i = 0; $i -lt $out.Length; $i++) { $out[$i] = [Convert]::ToByte($Hex.Substring($i * 2, 2), 16) }
		return , $out
	}

	# Proof that the check works in this PowerShell before it is trusted: RFC
	# 8032 section 7.1, test 2 (one byte message) must pass, and the same
	# signature with one bit changed must fail. A failure here is a PowerShell
	# that cannot do the check, not evidence about the download.
	function Test-Ed25519Works {
		$key = ConvertFrom-Hex '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c'
		$msg = ConvertFrom-Hex '72'
		$sig = ConvertFrom-Hex ('92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da' + '085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00')
		if (-not (Test-Ed25519 $key $msg $sig)) { return $false }
		$sig[5] = $sig[5] -bxor 0x01
		return (-not (Test-Ed25519 $key $msg $sig))
	}
	#endregion ed25519

	function Get-ReleaseKey {
		$der = [Convert]::FromBase64String($RELEASE_KEY_SPKI)
		$prefix = ConvertFrom-Hex '302a300506032b6570032100'
		if ($der.Length -ne 44) { Fail 'the pinned release key is not an Ed25519 key.' @('This installer is damaged. Download it again from https://www.rightnowai.co/cli/install.ps1') }
		for ($i = 0; $i -lt 12; $i++) {
			if ($der[$i] -ne $prefix[$i]) { Fail 'the pinned release key is not an Ed25519 key.' @('This installer is damaged. Download it again from https://www.rightnowai.co/cli/install.ps1') }
		}
		$raw = New-Object byte[] 32
		[Array]::Copy($der, 12, $raw, 0, 32)
		if ((Get-BytesSha256Hex $raw) -ne $RELEASE_KEY_FINGERPRINT) {
			Fail 'the pinned release key does not match its fingerprint.' @('This installer is damaged. Download it again from https://www.rightnowai.co/cli/install.ps1')
		}
		return , $raw
	}

	# --------------------------------------------------------------- transfers

	function Assert-HttpsUri([Uri]$Uri) {
		if (-not $Uri.IsAbsoluteUri -or $Uri.Scheme -ne 'https') { Fail 'downloads require an HTTPS URL. Nothing has been installed.' }
		if ($Uri.UserInfo) { Fail 'downloads require an HTTPS URL without user information.' }
		if ($Uri.OriginalString -match '[\s\x00-\x1f\x7f]') { Fail 'download URLs must not contain whitespace or control characters.' }
	}

	# A file:/// mirror's folder, or $null when $Base is not one.
	function Get-MirrorFolder([string]$Base) {
		if (-not $Base.StartsWith('file:///')) { return $null }
		$uri = New-Object Uri $Base
		if (-not $uri.IsFile -or $uri.IsUnc -or $uri.Query -or $uri.Fragment) { Fail 'a file mirror must be a local folder: file:///C:/path/to/release' }
		return $uri.LocalPath
	}

	# Held in a table so the functions below share one client without a
	# script-scope variable, which `irm | iex` would leave in your window.
	$state = @{ Client = $null }
	# The client's handler. Redirects are followed by hand below, so every hop is
	# held to HTTPS. The system proxy is used with no credential: a proxy found by
	# automatic discovery could otherwise take this window's Windows sign-in. A
	# company proxy that asks for a sign-in gets it only when you set
	# RIGHTNOW_PROXY_WINDOWS_SIGNIN=1, and then only the proxy: the release server
	# is never sent a credential.
	function New-RnHandler {
		Add-Type -AssemblyName System.Net.Http
		$handler = New-Object System.Net.Http.HttpClientHandler
		$handler.AllowAutoRedirect = $false
		if ($env:RIGHTNOW_PROXY_WINDOWS_SIGNIN -eq '1') {
			try {
				if ($handler.PSObject.Properties['DefaultProxyCredentials']) {
					$handler.DefaultProxyCredentials = [System.Net.CredentialCache]::DefaultCredentials
				} else {
					$proxy = [System.Net.WebRequest]::GetSystemWebProxy()
					$proxy.Credentials = [System.Net.CredentialCache]::DefaultCredentials
					$handler.Proxy = $proxy
					$handler.UseProxy = $true
				}
			} catch { }
		}
		return $handler
	}

	function Get-HttpClient {
		if ($null -eq $state.Client) {
			$handler = New-RnHandler
			$client = New-Object System.Net.Http.HttpClient $handler
			$client.Timeout = [TimeSpan]::FromMinutes(15)
			$client.DefaultRequestHeaders.UserAgent.ParseAdd('rightnow-install-ps1/1')
			$state.Client = $client
		}
		return $state.Client
	}

	# The free space, in whole MB, that this account has on the disk of $Folder, or $null where Windows does not say.
	function Get-FreeMb([string]$Folder) {
		try { return [long][math]::Floor((New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot([System.IO.Path]::GetFullPath($Folder)))).AvailableFreeSpace / 1MB) }
		catch { return $null }
	}

	# Ends the install because a file could not be written: how much room there is, how much it takes, and where.
	function Fail-Write([string]$Destination, [long]$MaxBytes, [string]$Reason) {
		$folder = Split-Path -Parent $Destination
		$need = $(if ($MaxBytes -ge $MAX_BINARY) { $NEEDED_MB } else { 1 })
		$free = Get-FreeMb $folder
		$other = $(if ($folder -eq $tempDir) { 'point TEMP at another folder' } else { 'pick another folder with -InstallDir' })
		$advice = "Free some space, or $other. Then run the line again."
		if ($null -ne $free -and $free -lt $need) {
			Fail "not enough free space in $folder" @("It has $free MB free and RightNow needs $need MB there. Nothing has been installed.", $advice)
		}
		Fail "could not write to $folder" @($Reason, "RightNow needs $need MB there. Nothing has been installed.", $advice)
	}

	# An install that was killed outright leaves its two downloads in $InstallDir, up to 90 MB. Takes away only a file
	# this script made: the exact name with a process number at its end, a plain file and no link, of this user, not
	# written to for a day. Nothing here stops an install.
	function Remove-LeftOver([string]$Folder) {
		try {
			$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
			$name = '\A\.(' + [regex]::Escape($ARTIFACT) + '(\.gz)?|' + [regex]::Escape($NOTICES) + ')\.download\.[0-9]{1,10}\z'
			foreach ($item in @(Get-ChildItem -LiteralPath $Folder -Force -ErrorAction Stop)) {
				if ($item.PSIsContainer -or $item.Name -cnotmatch $name) { continue }
				if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
				if ($item.LastWriteTimeUtc -gt [DateTime]::UtcNow.AddDays(-1)) { continue }
				try {
					$owner = (Get-Acl -LiteralPath $item.FullName -ErrorAction Stop).GetOwner([System.Security.Principal.SecurityIdentifier])
					if ($owner -eq $me) { Remove-Item -LiteralPath $item.FullName -Force -ErrorAction Stop }
				} catch { }
			}
		} catch { }
	}

	# Why a transfer failed, in this machine's own words. PowerShell 7 ends some of them with the line the server sent,
	# after a colon and in quotes: those stop at the colon.
	function Get-Reason($Caught) {
		return ($Caught.Exception.GetBaseException().Message -replace "(?s): '.*", '.') -replace '[\x00-\x1f\x7f]', ' '
	}

	# Saves $Url to $Destination (a new file). Returns $true, or $false when the
	# file is not there (404 or a missing mirror file); any other failure ends
	# the install. With $Tell it says that it downloads, and how much.
	function Save-RnFile([string]$Url, [string]$Destination, [long]$MaxBytes, [bool]$Tell = $false) {
		$mirror = Get-MirrorFolder $Url
		if ($null -ne $mirror) {
			if (-not (Test-Path -LiteralPath $mirror -PathType Leaf)) { return $false }
			if ((Get-Item -LiteralPath $mirror).Length -gt $MaxBytes) { Fail "$Url is larger than this installer accepts." }
			if ($Tell) { SayDownloading (Get-Item -LiteralPath $mirror).Length }
			[System.IO.File]::OpenRead($mirror).Dispose()
			try { Copy-Item -LiteralPath $mirror -Destination $Destination -ErrorAction Stop }
			catch { Fail-Write $Destination $MaxBytes $_.Exception.GetBaseException().Message }
			return $true
		}
		$current = New-Object Uri $Url
		$file = $Url.Substring($Url.LastIndexOf('/') + 1)
		$client = Get-HttpClient
		for ($hop = 0; $hop -le 5; $hop++) {
			Assert-HttpsUri $current
			try {
				$response = $client.GetAsync($current, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
			} catch {
				Fail "could not reach $($current.Host)." @((Get-Reason $_), 'Nothing has been installed. Check the network or proxy, then run this again.', $BLOCKED_HINT, $OTHER_WAY_HINT)
			}
			try {
				$code = [int]$response.StatusCode
				if ($code -eq 301 -or $code -eq 302 -or $code -eq 303 -or $code -eq 307 -or $code -eq 308) {
					$next = $response.Headers.Location
					if ($null -ne $next -and -not $next.IsAbsoluteUri) { try { $next = New-Object Uri ($current, $next) } catch { $next = $null } }
					if ($null -eq $next) { Fail "$($current.Host) answered a redirect with no address for $file. Nothing has been installed." }
					$current = $next
					continue
				}
				if ($code -eq 404) { return $false }
				if ($code -eq 407) {
					Fail "the proxy between this machine and $($current.Host) asked for a sign-in that this window's Windows account does not pass." @(
						'Nothing has been installed. Ask your IT team to allow releases.rightnowai.co and www.rightnowai.co, or run this from a network without that proxy.')
				}
				if ($code -lt 200 -or $code -ge 300) { Fail "downloading $file from $($current.Host) failed: HTTP $code. Nothing has been installed." }
				$length = $response.Content.Headers.ContentLength
				if ($null -ne $length -and $length -gt $MaxBytes) { Fail "$file from $($current.Host) is larger than this installer accepts. Nothing has been installed." }
				if ($Tell) { SayDownloading $length }
				$in = $response.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
				$out = New-Object System.IO.FileStream ($Destination, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
				try {
					$buffer = New-Object byte[] 1048576
					[long]$total = 0
					# The client's timeout covers only the headers: a server that
					# stops sending ends the install after a minute of silence, and a
					# small file gets two minutes in all (install.sh: curl's
					# --speed-time 60 and --max-time 120).
					$watch = [System.Diagnostics.Stopwatch]::StartNew()
					while ($true) {
						# A broken line can throw at the call or in the wait.
						try {
							$task = $in.ReadAsync($buffer, 0, $buffer.Length)
							$arrived = $task.Wait([TimeSpan]::FromSeconds(60))
						}
						catch { Fail $BROKE_OFF @((Get-Reason $_), 'Nothing has been installed.', $OTHER_WAY_HINT) }
						if (-not $arrived) { Fail $BROKE_OFF @("$($current.Host) sent nothing for a minute. Nothing has been installed.", $OTHER_WAY_HINT) }
						$read = $task.Result
						if ($read -le 0) { break }
						$total += $read
						if ($total -gt $MaxBytes) { Fail "$file from $($current.Host) is larger than this installer accepts. Nothing has been installed." }
						if ($MaxBytes -le 8MB -and $watch.Elapsed.TotalSeconds -gt 120) { Fail "$file from $($current.Host) took more than two minutes for a small file." @('Nothing has been installed. Check the network or proxy, then run this again.') }
						try { $out.Write($buffer, 0, $read) }
						catch { Fail-Write $Destination $MaxBytes $_.Exception.GetBaseException().Message }
					}
					# A line cut in the middle can look like the end of the file.
					if ($null -ne $length -and $total -lt $length) { Fail $BROKE_OFF @('Nothing has been installed.', $OTHER_WAY_HINT) }
					try { $out.Flush() }
					catch { Fail-Write $Destination $MaxBytes $_.Exception.GetBaseException().Message }
				} finally {
					# Everything is on the disk by now, or the reason why not is on its way: closing never puts another in its place.
					try { $out.Dispose() } catch { }
					$in.Dispose()
				}
				return $true
			} finally { $response.Dispose() }
		}
		Fail "too many redirects downloading $Url."
	}

	# ------------------------------------------------------------------ checks

	# The one line of SHA256SUMS for $Name: its lowercase hash, '' when it is not
	# listed, or 'duplicate' / 'invalid' (the rules of install.sh's
	# manifest_checksum: one "<hash>  <name>" line, "*<name>" accepted).
	function Get-ManifestHash([string]$Name, [string]$SumsPath) {
		$count = 0; $hash = ''; $malformed = $false
		foreach ($raw in [System.IO.File]::ReadAllLines($SumsPath)) {
			$fields = @($raw.TrimEnd("`r") -split '\s+' | Where-Object { $_ -ne '' })
			$listed = $false
			foreach ($field in $fields) { if ($field -ceq $Name -or $field -ceq ('*' + $Name)) { $listed = $true } }
			if ($listed) {
				$count++
				$hash = $fields[0]
				if ($fields.Count -ne 2 -or ($fields[1] -cne $Name -and $fields[1] -cne ('*' + $Name))) { $malformed = $true }
			}
		}
		if ($count -eq 0) { return '' }
		if ($count -gt 1) { return 'duplicate' }
		if ($malformed -or $hash -notmatch '^[0-9a-fA-F]{64}$') { return 'invalid' }
		return $hash.ToLowerInvariant()
	}

	# Opens gzip into a new file, and never more of it than $MaxBytes. Windows brings what this uses: nothing is installed for
	# it. Returns $false where it does not open, does not fit, or gives more than that.
	function Expand-RnFile([string]$Packed, [string]$Destination, [long]$MaxBytes) {
		$in = $null; $gzip = $null; $out = $null
		try {
			$in = [System.IO.File]::OpenRead($Packed)
			$gzip = New-Object System.IO.Compression.GZipStream ($in, [System.IO.Compression.CompressionMode]::Decompress)
			$out = New-Object System.IO.FileStream ($Destination, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
			$buffer = New-Object byte[] 1048576
			[long]$total = 0
			while (($read = $gzip.Read($buffer, 0, $buffer.Length)) -gt 0) {
				$total += $read
				if ($total -gt $MaxBytes) { return $false }
				$out.Write($buffer, 0, $read)
			}
			$out.Flush()
			return $true
		} catch { return $false } finally {
			foreach ($one in @($out, $gzip, $in)) { if ($null -ne $one) { try { $one.Dispose() } catch { } } }
		}
	}

	# 64 raw bytes, or the base64 of them with any line wrapping; else $null.
	function Read-Signature([string]$Path) {
		$bytes = [System.IO.File]::ReadAllBytes($Path)
		if ($bytes.Length -eq 64) { return , $bytes }
		$text = -join ($bytes | Where-Object { $_ -gt 0x20 } | ForEach-Object { [char]$_ })
		try { $decoded = [Convert]::FromBase64String($text) } catch { return $null }
		if ($decoded.Length -ne 64) { return $null }
		return , $decoded
	}

	# A prerelease of the minimum stable version is older than that release.
	function Assert-MirrorFloor([string]$Name, [bool]$Pinned) {
		$number = [version]($Name -replace '-.*$', '')
		$belowFloor = $number -lt [version]$MIN_RELEASE -or ($number -eq [version]$MIN_RELEASE -and $Name.Contains('-'))
		if ($belowFloor -and (-not $Pinned -or $env:RIGHTNOW_ALLOW_OLD -ne '1')) {
			Fail "the mirror version $Name is older than $MIN_RELEASE. Nothing has been replaced." @(
				'Use a current signed release or install from the official source.')
		}
	}

	# Runs $Exe --version with no stdin and returns @(exitCode, output). It runs
	# without BUN_OPTIONS and BUN_BE_BUN: the binary carries the Bun runtime,
	# which reads them before rightnow starts, and no build flag turns them off.
	# A stray preload in BUN_OPTIONS would stop it, and BUN_BE_BUN would make it
	# answer as Bun. They leave this process only for the moment of the start,
	# and come back after it; the report names them. It never reads
	# $info.EnvironmentVariables: Windows PowerShell 5.1 cannot build that list
	# when the window holds two names that differ only in case (PowerShell
	# started from Cygwin or MSYS, or given both Path and PATH).
	function Invoke-Version([string]$Exe, [bool]$Mirror) {
		$info = New-Object System.Diagnostics.ProcessStartInfo
		$info.FileName = $Exe
		$info.Arguments = '--version'
		$info.UseShellExecute = $false
		$info.RedirectStandardOutput = $true
		$info.RedirectStandardError = $true
		$info.RedirectStandardInput = $true
		$info.CreateNoWindow = $true
		$bunKept = @{}
		foreach ($bunName in @('BUN_OPTIONS', 'BUN_BE_BUN', 'RIGHTNOW_INSTALL_COPY')) {
			$bunValue = [Environment]::GetEnvironmentVariable($bunName, 'Process')
			# PowerShell hands $null on as an empty text, and a newer .NET then keeps the variable, empty. NullString takes it away in each.
			if ($null -ne $bunValue) { $bunKept[$bunName] = $bunValue; [Environment]::SetEnvironmentVariable($bunName, [NullString]::Value, 'Process') }
		}
		try {
			if (-not $Mirror -and $signatureChecked -and -not $Version) {
				[Environment]::SetEnvironmentVariable('RIGHTNOW_INSTALL_COPY', "windows-x64:$expected", 'Process')
			}
			$process = [System.Diagnostics.Process]::Start($info)
		} finally {
			[Environment]::SetEnvironmentVariable('RIGHTNOW_INSTALL_COPY', [NullString]::Value, 'Process')
			foreach ($bunName in @($bunKept.Keys)) { [Environment]::SetEnvironmentVariable($bunName, $bunKept[$bunName], 'Process') }
		}
		try {
			$process.StandardInput.Close()
			$errTask = $process.StandardError.ReadToEndAsync()
			$outTask = $process.StandardOutput.ReadToEndAsync()
			if (-not $process.WaitForExit(60000)) { try { $process.Kill() } catch { }; return @(124, 'it did not answer --version within 60 seconds') }
			$stdout = $outTask.GetAwaiter().GetResult()
			$stderr = $errTask.GetAwaiter().GetResult()
			if ($Mirror -and $process.ExitCode -eq 0) {
				# Expect one version line on stdout, with at most one line ending.
				if ($stderr) { Fail 'the mirror did not report a valid rightnow version. Nothing has been replaced.' }
				return @(0, ($stdout -creplace '\r?\n\z', ''))
			}
			return @($process.ExitCode, ($stdout + $stderr).Trim())
		} finally { $process.Dispose() }
	}

	# --------------------------------------------------------------- the run

	$staged = ''
	$installNote = ''
	$previous = ''
	$packed = ''
	$stagedNotices = ''
	$noticesBackup = ''
	$noticesDestination = ''
	$noticesReplaced = $false
	$placing = $false
	$tempDir = ''
	$oldProtocols = $null
	$oldCertCallback = $null
	$oldCertPolicy = $null
	$certHooksCleared = $false
	try {
		if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
			Fail 'this installer is for Windows.' @('On Linux and macOS: curl -fsSL https://www.rightnowai.co/cli/install.sh | sh')
		}
		if ($PSVersionTable.PSVersion.Major -lt 5) {
			Fail "PowerShell $($PSVersionTable.PSVersion) is too old; this needs Windows PowerShell 5.1 or PowerShell 7."
		}
		$emulated = $false
		$arch = $env:PROCESSOR_ARCHITEW6432
		if (-not $arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
		switch ($arch) {
			'AMD64' { }
			'ARM64' {
				if ([Environment]::OSVersion.Version.Build -lt 22000) {
					Fail 'this is Windows 10 on ARM, which cannot run x64 programs.' @('The RightNow CLI ships for x64 Windows; Windows 11 on ARM runs it.')
				}
				$emulated = $true
			}
			default { Fail "this machine is $arch; the RightNow CLI ships for 64-bit Windows (x64) only." }
		}

		# Windows PowerShell 5.1 may start with TLS 1.2 off; turn it on for this
		# run and put the setting back after.
		try {
			$oldProtocols = [Net.ServicePointManager]::SecurityProtocol
			[Net.ServicePointManager]::SecurityProtocol = $oldProtocols -bor [Net.SecurityProtocolType]::Tls12
		} catch { $oldProtocols = $null }
		# Windows PowerShell 5.1's HttpClient obeys two session-wide certificate
		# hooks. One pasted earlier in this window to trust every certificate
		# would turn off the TLS check for every download here, so both are
		# cleared for this run and put back after.
		try {
			$oldCertCallback = [Net.ServicePointManager]::ServerCertificateValidationCallback
			$oldCertPolicy = [Net.ServicePointManager]::CertificatePolicy
			$certHooksCleared = $true
			[Net.ServicePointManager]::ServerCertificateValidationCallback = $null
			[Net.ServicePointManager]::CertificatePolicy = $null
		} catch { }

		if (-not $Version) { $Version = [string]$env:RIGHTNOW_VERSION }
		if (-not $InstallDir) { $InstallDir = [string]$env:RIGHTNOW_INSTALL_DIR }
		if (-not $BaseUrl) { $BaseUrl = [string]$env:RIGHTNOW_INSTALL_BASE_URL }
		if (-not $AddToPath) { $AddToPath = ($env:RIGHTNOW_ADD_TO_PATH -eq '1') }
		$allowUnsigned = ($env:RIGHTNOW_ALLOW_UNSIGNED -eq '1')
		# Nobody named a folder. Where another program has the name in the usual
		# one, it stays as it is and this one goes into a folder of its own. A later
		# run finds it there and updates it, also once the usual name is free.
		$leftAlone = ''
		if (-not $InstallDir) {
			$InstallDir = Join-Path $HOME '.local\bin'
			$usual = Join-Path $InstallDir $BINARY
			$ownDir = Join-Path $HOME '.local\share\rightnow-cli\bin'
			if (-not (Test-OurProgram $usual)) {
				if (Get-Item -LiteralPath $usual -Force -ErrorAction SilentlyContinue) { $leftAlone = $usual }
				if ($leftAlone -or (Test-OurProgram (Join-Path $ownDir $BINARY))) { $InstallDir = $ownDir }
			}
		}
		$InstallDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($InstallDir)
		# A folder (or a junction) under the program's name would be moved aside
		# and deleted with everything in it: refuse before anything is fetched.
		if (Test-Path -LiteralPath (Join-Path $InstallDir $BINARY) -PathType Container) {
			Fail "$(Join-Path $InstallDir $BINARY) is a folder, not the rightnow program." @('Nothing has been installed. Move it aside or pick another install folder.')
		}

		$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ('rightnow-install-' + [Guid]::NewGuid().ToString('n'))
		New-Item -ItemType Directory -Path $tempDir | Out-Null

		# ------------------------------------------------------- where from
		$releaseVersion = ''
		# The end says that the signature was checked only where this start checked it.
		$signatureChecked = $false
		if ($BaseUrl) {
			if ($allowUnsigned) {
				Fail 'a mirror requires a signed SHA256SUMS. Nothing has been installed.' @(
					'Remove RIGHTNOW_ALLOW_UNSIGNED and use the signed release files.')
			}
			$part = '(?:0|[1-9][0-9]{0,5})'
			$mirrorVersion = "$part\.$part\.$part(?:-[0-9A-Za-z.]{1,20})?"
			if ($Version) {
				$releaseVersion = $Version -creplace '\Av', ''
				if ($releaseVersion -cnotmatch "\A$mirrorVersion\z") {
					Fail 'the requested mirror version is not a release version.' @("A version looks like $MIN_RELEASE.")
				}
				Assert-MirrorFloor $releaseVersion $true
			}
			$BaseUrl = $BaseUrl.TrimEnd('/')
			if ($null -eq (Get-MirrorFolder $BaseUrl)) { Assert-HttpsUri (New-Object Uri $BaseUrl) }
			$sourceBase = $BaseUrl
			$sourceIsRelease = $false
			$sourceLabel = $BaseUrl
		} else {
			if ($Version) {
				$releaseVersion = $Version.Trim()
				if ($releaseVersion.StartsWith('v')) { $releaseVersion = $releaseVersion.Substring(1) }
			} else {
				$latestFile = Join-Path $tempDir 'latest'
				if (-not (Save-RnFile "$DOWNLOAD_BASE_DEFAULT/latest" $latestFile $MAX_SMALL)) {
					Fail 'could not find the newest release.' @("$DOWNLOAD_BASE_DEFAULT/latest is not there. Pin one: `$env:RIGHTNOW_VERSION = '2.6.50'")
				}
				$releaseVersion = (-join ([System.IO.File]::ReadAllBytes($latestFile) | Where-Object { $_ -gt 0x20 -and $_ -lt 0x7f } | ForEach-Object { [char]$_ }))
			}
			if ($releaseVersion -notmatch '^[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}(-[0-9A-Za-z.]{1,20})?$') {
				# What came is never shown: it is not signed, and it can be a page of something in between.
				if (-not $Version) { Fail 'could not work out the newest release. Nothing has been installed.' @($BLOCKED_HINT, $OTHER_WAY_HINT) }
				Fail "'$releaseVersion' is not a release version." @('A version looks like 2.6.50.')
			}
			$belowFloor = ([version]($releaseVersion -replace '-.*$', '')) -lt [version]$MIN_RELEASE
			if ($belowFloor -and -not $Version) {
				Fail "the newest release is named as $releaseVersion, older than $MIN_RELEASE, the oldest this installer takes." @(
					'Nothing has been installed. Run this again in a few minutes, or pin a release with -Version.')
			}
			# An old release can carry what a later one fixed: below the floor only on purpose.
			if ($belowFloor -and $env:RIGHTNOW_ALLOW_OLD -ne '1') {
				Fail "$releaseVersion is older than $MIN_RELEASE, the oldest this installer takes. Nothing has been installed." @(
					'Install the newest release instead: leave out -Version and RIGHTNOW_VERSION.')
			}
			$sourceBase = "$DOWNLOAD_BASE_DEFAULT/$releaseVersion"
			$sourceIsRelease = $true
			$sourceLabel = "release $releaseVersion"
		}

		# ------------------------------------------------- the signature check
		$releaseKey = Get-ReleaseKey
		if (-not (Test-Ed25519Works)) {
			Fail 'this PowerShell cannot check Ed25519 signatures, so nothing has been installed.' @(
				'Its own known-answer test failed. Try PowerShell 7 (winget install Microsoft.PowerShell),',
				'or install from Git Bash: curl -fsSL https://www.rightnowai.co/cli/install.sh | sh')
		}

		Say ''
		Say ('RightNow CLI' + $(if ($releaseVersion) { " $releaseVersion" } else { '' }))
		if (-not $sourceIsRelease) { SayDim "  From $sourceLabel" }
		if ($emulated) { SayDim '  Windows on ARM: this is the x64 build, which Windows 11 runs through its x64 emulation.' }
		Say ''
		$sums = Join-Path $tempDir 'SHA256SUMS'
		if (-not (Save-RnFile "$sourceBase/SHA256SUMS" $sums $MAX_SMALL)) {
			Fail "$sourceLabel has no SHA256SUMS." @('Nothing has been installed. This release is incomplete.')
		}
		$sigFile = Join-Path $tempDir 'SHA256SUMS.sig'
		if (-not (Save-RnFile "$sourceBase/SHA256SUMS.sig" $sigFile $MAX_SMALL)) {
			if (-not $sourceIsRelease -or -not $allowUnsigned) {
				Fail "$sourceLabel serves no SHA256SUMS.sig, so its files cannot be authenticated. Nothing has been installed." @(
					'Every RightNow release is signed. A release without its signature is one',
					'that was changed, or a mirror that is not serving what was published.',
					'Do not run these bytes. Report it to security@rightnowai.co.')
			}
			Say 'SIGNATURE NOT CHECKED: SHA256SUMS.sig is not there and RIGHTNOW_ALLOW_UNSIGNED=1. The checksums below are not authenticated.'
		} else {
			$signature = Read-Signature $sigFile
			if ($null -eq $signature) {
				Fail 'SHA256SUMS.sig is not an Ed25519 signature. Nothing has been installed.' @(
					'It is neither 64 raw bytes nor the base64 form of them.',
					'A signature file that is not a signature means the published file was replaced.',
					'Do not use this download.')
			}
			if (-not (Test-Ed25519 $releaseKey ([System.IO.File]::ReadAllBytes($sums)) $signature)) {
				Fail 'SIGNATURE VERIFICATION FAILED on SHA256SUMS. Nothing has been installed.' @(
					'SHA256SUMS was not signed by the RightNow release key',
					$RELEASE_KEY_FINGERPRINT,
					'which is pinned inside this installer.',
					'',
					'This is not a damaged download. A damaged file fails the checksum,',
					'it does not carry a signature that verifies against the wrong key.',
					"Someone has changed what $sourceLabel is serving, or something",
					'between you and it is rewriting the response.',
					'Do not run these bytes. Report it to security@rightnowai.co.')
			}
			SayDone 'Signature verified'
			$signatureChecked = $true
		}

		# --------------------------------------------------------- the binary
		$expected = Get-ManifestHash $ARTIFACT $sums
		if ($expected -eq '') { Fail "$sourceLabel has no $ARTIFACT." @('Nothing has been installed.') }
		if ($expected -eq 'duplicate') { Fail "SHA256SUMS contains a duplicate entry for $ARTIFACT." @('Nothing has been installed.') }
		if ($expected -eq 'invalid') { Fail "SHA256SUMS must contain exactly one valid sha256 hash for $ARTIFACT." @('Nothing has been installed.') }

		$writeHint = 'Choose a folder you can write with -InstallDir, or set $env:RIGHTNOW_INSTALL_DIR first. Nothing has been installed.'
		if (-not (Test-Path -LiteralPath $InstallDir)) {
			try { New-Item -ItemType Directory -Path $InstallDir | Out-Null }
			catch { Fail "could not create $InstallDir." @($_.Exception.GetBaseException().Message, $writeHint) }
		}
		if (-not (Test-Path -LiteralPath $InstallDir -PathType Container)) { Fail "$InstallDir is not a folder." }
		$probe = Join-Path $InstallDir (".rightnow-write-check.$PID")
		try { [System.IO.File]::WriteAllBytes($probe, [byte[]]@()); Remove-Item -LiteralPath $probe -Force }
		catch { Fail "cannot write to $InstallDir." @($_.Exception.GetBaseException().Message, $writeHint) }
		Remove-LeftOver $InstallDir
		$staged = Join-Path $InstallDir (".$ARTIFACT.download.$PID")
		# A release also serves the program packed, as gzip of exactly the program,
		# and SHA256SUMS lists both. Packed, less than half has to arrive. Nothing
		# packed is opened before the signature over that list held and the packed
		# bytes are the ones it names, and what comes out is held to the program's
		# own hash below. A mirror, and a disk without room for both, get the
		# program whole as ever.
		$opened = $false
		$packedExpected = $(if ($sourceIsRelease -and $signatureChecked) { Get-ManifestHash "$ARTIFACT.gz" $sums } else { '' })
		if ($packedExpected -match '^[0-9a-f]{64}$' -and (Get-FreeMb $InstallDir) -ge $PACKED_NEEDED_MB) {
			$packed = Join-Path $InstallDir (".$ARTIFACT.gz.download.$PID")
			# Where it is refused, for whatever reason, the program is asked for whole, and that gives the reason. One that broke
			# off or had no room to be written says so, as the whole one does.
			$came = $false
			try { $came = Save-RnFile "$sourceBase/$ARTIFACT.gz" $packed $MAX_BINARY $true } catch { if (Test-Path -LiteralPath $packed) { throw } }
			if ($came) {
				$actual = Get-Sha256Hex $packed
				if ($actual -ne $packedExpected) {
					Fail "checksum mismatch on $ARTIFACT.gz. Nothing has been installed." @(
						"expected  $packedExpected",
						"got       $actual",
						'The download is damaged or it is not the file the release published.',
						'Try again, and if it happens twice do not use the file.')
				}
				$opened = Expand-RnFile $packed $staged $MAX_BINARY
				if (-not $opened) { Remove-Item -LiteralPath $staged -Force -ErrorAction SilentlyContinue }
			}
			Remove-Item -LiteralPath $packed -Force -ErrorAction SilentlyContinue
			$packed = ''
		}
		if (-not $opened -and -not (Save-RnFile "$sourceBase/$ARTIFACT" $staged $MAX_BINARY $true)) {
			Fail "$sourceLabel lists $ARTIFACT but does not serve it." @('Nothing has been installed. This release is incomplete.')
		}
		$actual = Get-Sha256Hex $staged
		if ($actual -ne $expected) {
			Fail "checksum mismatch on $ARTIFACT. Nothing has been installed." @(
				"expected  $expected",
				"got       $actual",
				'The download is damaged or it is not the file the release published.',
				'Try again, and if it happens twice do not use the file.')
		}

		# Older releases did not list notices. Once listed, they are downloaded
		# and verified before the binary runs or either installed file changes.
		$noticesExpected = Get-ManifestHash $NOTICES $sums
		if ($noticesExpected -eq 'duplicate') { Fail "SHA256SUMS contains a duplicate entry for $NOTICES." @('Nothing has been installed.') }
		if ($noticesExpected -eq 'invalid') { Fail "SHA256SUMS must contain exactly one valid sha256 hash for $NOTICES." @('Nothing has been installed.') }
		if ($noticesExpected) {
			$stagedNotices = Join-Path $InstallDir (".$NOTICES.download.$PID")
			if (-not (Save-RnFile "$sourceBase/$NOTICES" $stagedNotices ($MAX_SMALL * 8))) {
				Fail "could not download $NOTICES listed in SHA256SUMS." @('Nothing has been installed. This release is incomplete.')
			}
			$noticesActual = Get-Sha256Hex $stagedNotices
			if ($noticesActual -ne $noticesExpected) {
				Fail "checksum mismatch on $NOTICES. Nothing has been installed." @("expected  $noticesExpected", "got       $noticesActual", 'Try again, and if it happens twice do not use the file.')
			}
		}

		# Run the staged copy before it takes the real name: a binary that
		# cannot run here must not replace one that can.
		if (-not (Test-Path -LiteralPath "$staged.install")) { $installNote = "$staged.install" }
		$run = Invoke-Version $staged (-not $sourceIsRelease)
		if ($run[0] -ne 0) {
			Fail 'the downloaded binary passed its checksum but will not run here.' @([string]$run[1], 'Nothing has been replaced. It needs 64-bit Windows 10 or 11.')
		}
		$installedVersion = [string]$run[1]
		$destination = Join-Path $InstallDir $BINARY
		# An older signed release served in place of the one asked for passes
		# the signature check; the binary's own version line does not.
		if ($sourceIsRelease -and $installedVersion -ne "rightnow $releaseVersion") {
			Fail "this release serves $installedVersion, not rightnow $releaseVersion." @('Nothing has been replaced.')
		}
		if (-not $sourceIsRelease) {
			if ($installedVersion -cnotmatch "\Arightnow ($mirrorVersion)\z") {
				Fail 'the mirror did not report a valid rightnow version. Nothing has been replaced.'
			}
			$reported = $Matches[1]
			if ($Version -and $reported -cne $releaseVersion) {
				Fail "this mirror serves $installedVersion, not rightnow $releaseVersion." @('Nothing has been replaced.')
			}
			if (-not $Version) { Assert-MirrorFloor $reported $false }
			# Never run an existing program to discover its version. Only identical
			# bytes can be recognized by the signed hash without an explicit pin.
			if (Test-Path -LiteralPath $destination) {
				$item = Get-Item -LiteralPath $destination -Force
				if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
					Fail 'the install destination must be a regular file or absent. Nothing has been replaced.'
				}
				if (-not $Version -and (Get-Sha256Hex $destination) -ne $expected) {
					Fail 'the installed copy differs from the signed mirror release. Nothing has been replaced.' @(
						"If you intend to replace it with this release, run again with -Version $reported.")
				}
			}
		}

		# A program that is not this CLI is never moved and never overwritten, whatever
		# version was asked for. Only a folder that somebody named ends here.
		if ((Test-Path -LiteralPath $destination) -and -not (Test-OurProgram $destination)) {
			$linked = (Get-Item -LiteralPath $destination -Force).Attributes -band [IO.FileAttributes]::ReparsePoint
			if ($linked -or (Get-Sha256Hex $destination) -ne $expected) {
				Fail "the program at $destination could not be identified as RightNow, so it stays." @('Nothing has been replaced. Choose another folder with -InstallDir.')
			}
		}

		# Prefer our existing notices, then the first unused name in a shared folder.
		$replaced = ''
		$ourNotices = $false
		foreach ($name in @($NOTICES, "rightnow-$NOTICES")) {
			$candidate = Join-Path $InstallDir $name
			try {
				if (-not (Test-Path -LiteralPath $candidate)) {
					if (-not $noticesDestination) { $noticesDestination = $candidate }
					continue
				}
				$item = Get-Item -LiteralPath $candidate -Force -ErrorAction Stop
				if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
				$lines = @(Get-Content -LiteralPath $candidate -TotalCount 3 -ErrorAction Stop)
				if ($lines.Count -ne 3 -or $lines[1] -cne '' -or -not $lines[2].StartsWith('The rightnow binary has no runtime dependencies of its own.')) { continue }
				$title = [regex]::Match($lines[0], '\Arightnow ([0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.+-]+)?): third-party notices\z')
				if (-not $title.Success) { continue }
				$ourNotices = $true
				$noticesDestination = $candidate
				if ($title.Groups[1].Value -cmatch '\A[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}(?:-[0-9A-Za-z.]{1,20})?\z' -and (Test-Path -LiteralPath $destination -PathType Leaf)) { $replaced = $title.Groups[1].Value }
				break
			} catch { continue }
		}

		# ------------------------------------------------------ into place
		$marker = Join-Path $InstallDir '.rightnow-install.json'
		$renewal = Join-Path $InstallDir '.rightnow-renew'
		if ([IO.File]::Exists($marker) -and [IO.Directory]::Exists($renewal)) {
			if (Get-ChildItem -LiteralPath $renewal -Force -ErrorAction Stop | Where-Object { $_.Name -match '^(run|start)-' } | Select-Object -First 1) {
				Fail 'Updates are paused until the run ends and its kit is here.'
			}
		}
		if ($stagedNotices) {
			if (-not $noticesDestination) { Fail 'Both notices files belong to other programs.' @('Choose another install folder.') }
			if (Test-Path -LiteralPath $noticesDestination) {
				$item = Get-Item -LiteralPath $noticesDestination -Force
				if (-not $ourNotices -or $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { Fail 'The notices file changed. Nothing has been replaced.' }
				$noticesBackup = Join-Path $InstallDir (".$($item.Name).previous.$PID")
				Copy-Item -LiteralPath $noticesDestination -Destination $noticesBackup
			}
			$noticesReplaced = $true
			Move-IntoPlace $stagedNotices $noticesDestination
			$stagedNotices = ''
		}

		# Windows will not overwrite a program that is running (a coding
		# agent's `rightnow mcp`), but it lets one be renamed: the old one steps
		# aside first, and comes back if the new one cannot take its name.
		$previous = ''
		if (Test-Path -LiteralPath $destination) {
			$previous = Join-Path $InstallDir (".rightnow.previous.$PID.exe")
			try { Move-IntoPlace $destination $previous }
			catch { Fail "could not move $destination aside." @('Nothing has been replaced. Stop any rightnow that is running (an agent''s MCP server), then run this again.') }
		}
		$placing = $true
		try { Move-IntoPlace $staged $destination }
		catch {
			$placing = $false
			if ($previous) {
				try { Move-IntoPlace $previous $destination }
				catch {
					# Another install at the same moment can have put one there: then nothing is missing.
					if (-not (Test-Path -LiteralPath $destination)) {
						$kept = $previous
						$previous = ''
						Fail "could not move the new binary into $destination." @('The older rightnow could not go back there either, so there is no rightnow now. Run the same line again.', "The older one is kept at $kept.")
					}
				}
			}
			Fail "could not move the new binary into $destination." @('Nothing has been replaced. Run the same line again.')
		}
		$noticesReplaced = $false
		$staged = ''
		# What an earlier update set aside goes now, if it has stopped. Not before the new
		# one has its place: until then an older copy can be the only one that is left.
		# That of an install at work at this moment is its way back, so it stays.
		foreach ($older in @(Get-ChildItem -LiteralPath $InstallDir -Filter '.rightnow.previous.*.exe' -File -Force -ErrorAction SilentlyContinue)) {
			if ($older.Name -match '\A\.rightnow\.previous\.([0-9]{1,9})\.exe\z' -and $Matches[1] -ne "$PID" -and -not (Get-Process -Id $Matches[1] -ErrorAction SilentlyContinue)) { try { Remove-Item -LiteralPath $older.FullName -Force } catch { } }
		}
		if ($noticesBackup) { Remove-Item -LiteralPath $noticesBackup -Force -ErrorAction SilentlyContinue; $noticesBackup = '' }
		$stillRunning = ''
		if ($previous) {
			try { Remove-Item -LiteralPath $previous -Force }
			catch { $stillRunning = "The previous rightnow.exe is still running. It stays at $previous. Delete it once it stops, or the next update does." }
		}

		# An older, unrelated program also named rightnow (the Python package
		# rightnow-cli 1.x) put rightnow.bat in WindowsApps, which comes before
		# this folder on PATH, so typing rightnow would run it. Only that exact
		# small launcher is set aside beside itself, never deleted, so whoever
		# still uses that program keeps it.
		$olderKept = ''
		try {
			if ($env:LOCALAPPDATA) {
				$olderBat = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\rightnow.bat'
				$olderItem = Get-Item -LiteralPath $olderBat -Force -ErrorAction SilentlyContinue
				if ($olderItem -and -not $olderItem.PSIsContainer -and -not ($olderItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
					$olderItem.Length -le 4096 -and ([IO.File]::ReadAllText($olderBat) -match 'rightnow_cli')) {
					$olderKept = "$olderBat.older"
					if (Test-Path -LiteralPath $olderKept) { $olderKept = "$olderBat.older.$PID" }
					Move-Item -LiteralPath $olderBat -Destination $olderKept -ErrorAction Stop
				}
			}
		} catch { $olderKept = '' }

		# ----------------------------------------------------------- report
		# A good run says what was checked, where the program is and what to type
		# next. Every other line below is said only where it applies.
		$newVersion = $installedVersion -creplace '\Arightnow ', ''
		# A mirror with no version named says its version only now.
		SayDone ('Installed' + $(if ($releaseVersion) { '' } else { " $newVersion" }) + "   $destination")
		if ($replaced -and $replaced -cne $newVersion) {
			$older = [version]($replaced -replace '-.*$', '') -le [version]($newVersion -replace '-.*$', '')
			SayDim ('    ' + $(if ($older) { 'Updated from ' } else { 'Replaced ' }) + $replaced)
		}
		if ($stillRunning) { Say ''; Say $stillRunning }
		if ($olderKept) {
			Say ''
			Say "The old Python package rightnow-cli 1.x was set aside, unchanged:  $olderKept"
		}
		$userPath = [string][Environment]::GetEnvironmentVariable('Path', 'User')
		$machinePath = [string][Environment]::GetEnvironmentVariable('Path', 'Machine')
		# On the machine PATH already, new terminals find it too: nothing to add.
		$onUserPath = @(($userPath + ';' + $machinePath) -split ';' | Where-Object { $_ -and ($_.TrimEnd('\') -ieq $InstallDir.TrimEnd('\')) }).Count -gt 0
		# In a PATH a ; ends one folder and a % starts a variable, so a folder with
		# either in its name would stand there as something else: it is never added.
		$pathFits = $InstallDir -notmatch '[;%]'
		$pathAdded = $false
		if (-not $onUserPath -and $AddToPath -and $pathFits) {
			Add-ToUserPath $InstallDir
			$onUserPath = $true
			$pathAdded = $true
		}
		$onSessionPath = @($env:Path -split ';' | Where-Object { $_ -and ($_.TrimEnd('\') -ieq $InstallDir.TrimEnd('\')) }).Count -gt 0
		# `powershell -c "irm ... | iex"` from cmd, Git Bash or CI ends with this
		# command, so its PATH dies with it: claim this window only when one stays open.
		$hostArgs = @([Environment]::GetCommandLineArgs() | Select-Object -Skip 1)
		$oneShot = (@($hostArgs | Where-Object { $_ -match '^[-/](c|co|com|comm|comma|comman|command|e|ec|en|enc|enco|encod|encode|encoded|encodedc|encodedco|encodedcom|encodedcomm|encodedcomma|encodedcomman|encodedcommand|f|fi|fil|file)$' }).Count -gt 0) -and
			(@($hostArgs | Where-Object { $_ -match '^[-/]noe(x(it?)?)?$' }).Count -eq 0)
		$nameWorksHere = $onSessionPath -or (-not $rightnowInstallAsFile -and -not $oneShot)
		if (-not $onSessionPath -and -not $rightnowInstallAsFile) {
			$env:Path = $env:Path.TrimEnd(';') + ';' + $InstallDir
		}
		# Another rightnow earlier on this window's PATH (a new terminal gets
		# the same order: machine, then user) would run in place of this one
		# when a person types the name. It is never touched. The end names it, with
		# the line that puts this one first.
		$firstOther = ''
		try {
			$exts = @(([string]$env:PATHEXT) -split ';' | Where-Object { $_ })
			if ($exts.Count -eq 0) { $exts = @('.COM', '.EXE', '.BAT', '.CMD') }
			foreach ($dir in @(([string]$env:Path) -split ';' |ForEach-Object { $_.Trim().TrimEnd('\') } | Where-Object { $_ })) {
				if ($dir -ieq $InstallDir.TrimEnd('\')) { break }
				# PowerShell takes a script of that name first.
				foreach ($ext in @('.ps1') + $exts) {
					$candidate = Join-Path $dir ('rightnow' + $ext.ToLowerInvariant())
					if (Test-Path -LiteralPath $candidate -PathType Leaf) { $firstOther = $candidate; break }
				}
				if ($firstOther) { break }
			}
		} catch { }
		$tellOther = $firstOther -or ($leftAlone -and (-not $onUserPath -or $pathAdded))
		if ($pathAdded) {
			Say ''
			Say "Added $InstallDir to your user PATH."
		} elseif ($AddToPath -and -not $onUserPath) {
			Say ''
			Say "$InstallDir was not added to your user PATH: a folder there cannot have ; or % in its name."
		}
		# The name where typing it in this window runs this copy, else the full
		# path. PowerShell runs a quoted path only after &.
		# PowerShell treats U+2018 through U+201B as single quotes too. Double each mark in place.
		$psPath = $destination -replace "['\u2018\u2019\u201A\u201B]", '$&$&'
		$rn = if ($nameWorksHere -and -not $firstOther) { 'rightnow' } else { "& '$psPath'" }
		# Bun reads these before rightnow starts, and this window still has
		# them: the check above ran without them, the lines below would not.
		# Named, never their value.
		# Bun reads an empty BUN_BE_BUN, 0, false, no and off (in any case) as off.
		$bunSet = @(@('BUN_OPTIONS', 'BUN_BE_BUN') | Where-Object {
			$bunValue = [string][Environment]::GetEnvironmentVariable($_)
			if ($_ -eq 'BUN_BE_BUN') { $bunValue -notmatch '^(|0|false|no|off)$' } else { $bunValue -ne '' }
		})
		if ($bunSet.Count -gt 0) {
			$bunIt = if ($bunSet.Count -gt 1) { 'them' } else { 'it' }
			Say ''
			Say (($bunSet -join ' and ') + $(if ($bunSet.Count -gt 1) { ' are' } else { ' is' }) + " set in this window. rightnow is built with Bun, which reads $bunIt first, so it may not start.")
			Say ("Unset $bunIt" + ': Remove-Item ' + (($bunSet | ForEach-Object { "Env:$_" }) -join ', '))
		}
		# Claude Code reads the skill setup agent writes, in CLAUDE_CONFIG_DIR
		# when it is a full path, else in %USERPROFILE%\.claude. Where an older
		# rightnow wrote it (its stamp line names the version), the line says so.
		# A link or a file of the person's own is left to setup agent, which keeps it.
		$skillSay = ''
		try {
			$claudeDir = ''
			if ($env:CLAUDE_CONFIG_DIR -and [IO.Path]::IsPathRooted($env:CLAUDE_CONFIG_DIR)) { $claudeDir = $env:CLAUDE_CONFIG_DIR }
			elseif ($env:USERPROFILE) { $claudeDir = Join-Path $env:USERPROFILE '.claude' }
			if ($claudeDir) {
				$skillDir = Join-Path (Join-Path $claudeDir 'skills') 'rightnow'
				$skillFile = Join-Path $skillDir 'SKILL.md'
				$skillDirItem = Get-Item -LiteralPath $skillDir -Force -ErrorAction SilentlyContinue
				$skillItem = Get-Item -LiteralPath $skillFile -Force -ErrorAction SilentlyContinue
				$skillLinked = ($skillDirItem -and ($skillDirItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) -or ($skillItem -and ($skillItem.Attributes -band [IO.FileAttributes]::ReparsePoint))
				if ($skillItem -and -not $skillLinked -and -not $skillItem.PSIsContainer) {
					$skillFrom = [regex]::Match([IO.File]::ReadAllText($skillFile), '(?m)^<!-- written by rightnow setup agent ([0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6})[ -].*-->')
					$thisVersion = [regex]::Match($installedVersion, '^rightnow ([0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6})')
					if ($skillFrom.Success -and $thisVersion.Success -and ([version]$skillFrom.Groups[1].Value -lt [version]$thisVersion.Groups[1].Value)) {
						$skillSay = "The RightNow skill for Claude Code is from rightnow $($skillFrom.Groups[1].Value). To bring it to $($thisVersion.Groups[1].Value)"
					}
				}
			}
		} catch { $skillSay = '' }
		if ($skillSay) {
			Say ''
			Say "${skillSay}: $rn setup agent"
		}

		# ---------------------------------------------------------- the end
		Say ''
		if ($colour) { Write-Host $mark -ForegroundColor Green -NoNewline } else { Write-Host $mark -NoNewline }
		Say (" RightNow $newVersion is installed." + $(if ($signatureChecked) { ' Its signature was checked.' } else { '' }))
		# Behind another rightnow this folder would not be the one that is found, so
		# the line that puts it first is shown and nothing is offered.
		if ($tellOther) {
			$other = if (-not $firstOther) { $leftAlone } elseif ($leftAlone -and $leftAlone -ine $firstOther) { "$leftAlone, $firstOther" } else { $firstOther }
			$otherIs = if ((Test-HasText $other @('rightnow_cli')) -and (Get-Item -LiteralPath $other -Force).Length -le 1MB) { 'The old Python package rightnow-cli 1.x' } elseif (Test-OurProgram $other) { 'Another copy of RightNow' } else { 'Another program named rightnow' }
			Say ''
			Say "  $otherIs was left alone:  $other"
			Say "  RightNow is at:  $destination"
			if ($pathFits -and ($firstOther -or -not $onUserPath)) {
				$quotedDir = $InstallDir -replace "['\u2018\u2019\u201A\u201B]", '$&$&'
				$firstLine = "`$env:Path = '$quotedDir;' + `$env:Path"
				# Windows puts the machine PATH before the user's, so a program there
				# stays first in new windows.
				$machineFirst = $firstOther -and @($machinePath -split ';' | Where-Object { $_ -and ($_.TrimEnd('\') -ieq (Split-Path -Parent $firstOther).TrimEnd('\')) }).Count -gt 0
				if ($machineFirst) { Say "  To type only rightnow in this window, run this:  $firstLine" }
				else { Say ("  To type only rightnow, here and in new windows, run this:  $firstLine; " + ("[Environment]::SetEnvironmentVariable('Path', '{0};' + [Environment]::GetEnvironmentVariable('Path', {1}), {1})" -f $quotedDir, "'User'")) }
			}
		} elseif (-not $onUserPath -and $pathFits) {
			Say ''
			Say '  To type only rightnow in every new terminal, this line goes into your user PATH:'
			Say "  $InstallDir"
			Say '  Back again: delete that line.'
			if (-not $Connect -and (Test-PersonHere)) {
				# Only y and yes are a yes. Enter, the end of the input and any other
				# word are a no.
				Write-Host 'Write it? [y/N] ' -NoNewline
				if ([string][Console]::ReadLine() -match '\A(y|yes)\z') {
					try {
						Add-ToUserPath $InstallDir
						$pathAdded = $true
					} catch { Say '  It could not be written into your user PATH.' }
				}
			}
		}
		if ($sourceIsRelease -and $signatureChecked -and -not $Version -and $installNote -and [IO.File]::Exists($installNote)) {
			try {
				if ([IO.Directory]::Exists($marker)) { throw 'Automatic updates are off for this copy.' }
				Move-IntoPlace $installNote $marker
				Say '  RightNow updates itself after at least 24 hours. To turn it off, run rightnow upgrade --auto off.'
			} catch { Say '  Automatic updates are off for this copy.' }
		}
		Say ''
		if ($Connect) {
			if (-not (Test-PersonHere)) {
				Say '  Nothing was offered. To connect, run this in your own terminal:'
				Say "  $rn connect"
				return
			}
			# Quote for the screen only. Make literal backslashes distinct from controls.
			$line = "  Running  $rn connect"
			foreach ($word in $ConnectArgs) {
				$quoted = $word.Replace('\', '\\') -replace "['\u2018\u2019\u201A\u201B]", '$&$&'
				$quoted = [regex]::Replace($quoted, '[\p{Cc}\u200B-\u200F\u202A-\u202E\u2066-\u2069]', { param($m) '\x{0:X2}' -f [int][char]$m.Value })
				$line += " '$quoted'"
			}
			Say $line
		} else {
			Say $(if ($rightnowSignIn) { "  Signing in:  $rn login" } else { "  Next, type:  $rn" })
			if (-not $firstOther -and ($pathAdded -or ($onUserPath -and $rn -ne 'rightnow'))) { Say '  In a new terminal, rightnow is enough.' }
		}
		if ($Connect -or $rightnowSignIn) { Set-Variable -Name rightnowInstallAt -Value $destination -Scope 1 }
	} catch {
		Write-Host $_.Exception.Message -ForegroundColor Red
		# The block's caller reads this; nothing is returned through the
		# pipeline, so stray output can never turn a success into a failure.
		Set-Variable -Name rightnowInstallFailed -Value $true -Scope 1
	} finally {
		# An interruption can follow the rename before the next statement runs.
		# Decide which notices belong here before restoring or removing any file.
		if ($noticesReplaced -and $placing -and -not [IO.File]::Exists($staged) -and [IO.File]::Exists($destination)) {
			$noticesReplaced = $false
		}
		# Stopped between setting the older program aside and placing the new one: the older one goes back.
		if ($previous -and (Test-Path -LiteralPath $previous) -and -not (Test-Path -LiteralPath $destination)) {
			try { Move-Item -LiteralPath $previous -Destination $destination }
			catch { Write-Host "rightnow install: there is no rightnow now. The older one is kept at $previous" -ForegroundColor Red }
		}
		if ($noticesReplaced -and $noticesBackup -and $noticesDestination) {
			try { Move-Item -LiteralPath $noticesBackup -Destination $noticesDestination -Force }
			catch { Write-Host "rightnow install: could not restore the previous notices. They remain at $noticesBackup" -ForegroundColor Red }
		} elseif ($noticesReplaced -and -not $noticesBackup -and $noticesDestination) {
			Remove-Item -LiteralPath $noticesDestination -Force -ErrorAction SilentlyContinue
		} elseif ($placing -and $noticesBackup) {
			Remove-Item -LiteralPath $noticesBackup -Force -ErrorAction SilentlyContinue
		}
		if ($staged) { Remove-Item -LiteralPath $staged -Force -ErrorAction SilentlyContinue }
		if ($installNote) { Remove-Item -LiteralPath $installNote -Force -ErrorAction SilentlyContinue }
		if ($packed) { Remove-Item -LiteralPath $packed -Force -ErrorAction SilentlyContinue }
		if ($stagedNotices) { Remove-Item -LiteralPath $stagedNotices -Force -ErrorAction SilentlyContinue }
		if ($tempDir) { Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue }
		if ($null -ne $state.Client) { $state.Client.Dispose() }
		if ($null -ne $oldProtocols) { try { [Net.ServicePointManager]::SecurityProtocol = $oldProtocols } catch { } }
		if ($certHooksCleared) {
			try { [Net.ServicePointManager]::ServerCertificateValidationCallback = $oldCertCallback } catch { }
			try { [Net.ServicePointManager]::CertificatePolicy = $oldCertPolicy } catch { }
		}
	}
} $Version $InstallDir $BaseUrl ([bool]$AddToPath)

# Only the checked file, after cleanup. Connect handles sign-in itself.
try {
	if ($rightnowInstallFailed) {
		if ($PSCommandPath) { exit 1 }
		throw 'rightnow install did not finish (the reason is above).'
	}
	if ($rightnowInstallAt) {
		if ($Connect) {
			# As for --version, keep Bun from starting a different program.
			$PSNativeCommandUseErrorActionPreference = $false
			$bunKept = @{}
			try {
				foreach ($bunName in @('BUN_OPTIONS', 'BUN_BE_BUN', 'RIGHTNOW_INSTALL_COPY')) {
					$bunValue = [Environment]::GetEnvironmentVariable($bunName, 'Process')
					if ($null -ne $bunValue) { $bunKept[$bunName] = $bunValue; [Environment]::SetEnvironmentVariable($bunName, [NullString]::Value, 'Process') }
				}
				& $rightnowInstallAt connect @ConnectArgs
			} finally {
				foreach ($bunName in $bunKept.Keys) { [Environment]::SetEnvironmentVariable($bunName, $bunKept[$bunName], 'Process') }
			}
		} else {
			& $rightnowInstallAt login
		}
		if ($PSCommandPath) { exit $LASTEXITCODE }
	}
} finally {
	# Under `irm | iex` the parameters above land in your window. Take them back out.
	Remove-Variable rightnowInstallFailed, rightnowInstallAsFile, rightnowInstallAt, rightnowSignIn -ErrorAction SilentlyContinue
	if (-not $PSCommandPath) { Remove-Variable Version, InstallDir, BaseUrl, AddToPath, Login, Connect, ConnectArgs -ErrorAction SilentlyContinue }
}
}