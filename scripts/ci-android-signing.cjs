const fs = require("node:fs");
const path = require("node:path");
const { Buffer } = require("node:buffer");

function prepareSigning() {
  const runnerTemporary = process.env.RUNNER_TEMP;
  if (!runnerTemporary || !path.isAbsolute(runnerTemporary))
    throw new Error("RUNNER_TEMP must name the runner temporary directory.");
  const keyPath = path.join(runnerTemporary, "jingkan-release-key.jks");
  if (process.argv[2] === "--cleanup") {
    fs.rmSync(keyPath, { force: true });
    return;
  }
  if (process.argv.length !== 2)
    throw new Error("Usage: node scripts/ci-android-signing.cjs [--cleanup]");

  const required = [
    "JINGKAN_UPLOAD_KEYSTORE_BASE64",
    "JINGKAN_UPLOAD_STORE_PASSWORD",
    "JINGKAN_UPLOAD_KEY_ALIAS",
    "JINGKAN_UPLOAD_KEY_PASSWORD",
  ];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length)
    throw new Error(`Missing GitHub signing secrets: ${missing.join(", ")}`);
  const environmentFile = process.env.GITHUB_ENV;
  if (!environmentFile || /[\r\n]/.test(keyPath))
    throw new Error("GitHub runner environment file is unavailable.");

  const encoded = process.env.JINGKAN_UPLOAD_KEYSTORE_BASE64.replace(/\s/g, "");
  const key = Buffer.from(encoded, "base64");
  if (
    !key.length ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) ||
    key.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")
  )
    throw new Error("JINGKAN_UPLOAD_KEYSTORE_BASE64 is not valid Base64.");

  fs.writeFileSync(keyPath, key, { mode: 0o600, flag: "wx" });
  try {
    fs.appendFileSync(
      environmentFile,
      `JINGKAN_UPLOAD_STORE_FILE=${keyPath}\n`,
    );
  } catch {
    fs.rmSync(keyPath, { force: true });
    throw new Error("Could not register the temporary Android signing key.");
  }
  console.log("Prepared the existing Android signing key in RUNNER_TEMP.");
}

try {
  prepareSigning();
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Signing setup failed.",
  );
  process.exitCode = 1;
}
