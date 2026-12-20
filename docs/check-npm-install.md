# Verify an npm installation

Check the copy you intend to run before you invoke `rightnow`. A project, a global install and an `npx` download can use different files.

## 1. Check the package origin

Use a current npm client in a dedicated project. The audit contacts your configured registry. Review what that registry can see before running it.

```sh
npm ls --all
npm audit signatures
```

Look for the same approved version at every layer.

| Layer | What to check |
| --- | --- |
| `rightnow-cli` | The wrapper depends on `@rightnowai/cli` at that exact version. Skip the wrapper if you installed the scoped package directly. |
| `@rightnowai/cli` | The launcher selects the package for your operating system, CPU and Linux runtime. |
| Platform package | For example, `@rightnowai/cli-linux-x64` contains the Linux x64 glibc program and its signed checksum list. |

For each package, check the provenance attestation for that exact version. Match the digest to the package archive. Check the public packaging commit, the `main` branch of [RightNow's source repository](https://github.com/RightNow-AI/rightnow) and the workflow `.github/workflows/registries.yml`. A successful registry audit alone cannot establish that every package has an attestation.

Compare the installed manifests, JavaScript files and bundled public key with the verified archives. A nested dependency can differ from a copy at the project root. Check the wrapper's dependency, then the launcher's dependency. If the evidence your organization requires is missing or differs, stop before running the command.

## 2. Check the native program independently

Use a trusted copy of Node 18 or newer with its normal module resolution and no preload scripts. Use a copy of [check-npm-install.cjs](../scripts/check-npm-install.cjs) you reviewed separately from the installation. It reads files locally. It does not import the installed JavaScript, run the program or contact the registry.

Have the following items ready outside the installation.

- The exact version your organization approved, without a leading `v`.
- An independent copy of `SHA256SUMS` for that version from the signed downloads link in the package README.
- Your organization's approved RightNow Ed25519 **public** key in PEM format. Obtain it independently of the package you are checking. Never supply a private key.

From the project directory, replace each uppercase placeholder with its actual path or value.

```sh
node --no-global-search-paths "REVIEWED_SOURCE/scripts/check-npm-install.cjs" "node_modules/rightnow-cli" "VERSION" "APPROVED_SUMS" "TRUSTED_PUBLIC_PEM"
```

For a direct scoped install use `node_modules/@rightnowai/cli`. For a global installation, give the full package directory under its own `node_modules`. A project audit in step 1 covers only that project.

The checker follows Node's resolution from the selected entry, checks package names and versions, compares the bundled key and checksum list with your independent copies, verifies the signature and checks the program's SHA-256 against the single entry for your platform. It expects a standard npm layout. If it cannot identify that layout, it stops.

Require exit code zero and a message naming the expected platform package and version. This verifies the selected native program at the time of the check. The package provenance and the installed JavaScript still need step 1. Run the reviewed copy with the same Node environment and repeat these checks when the installation changes.
