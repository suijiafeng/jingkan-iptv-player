const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const withAppUpdate = require("../plugins/withAppUpdate.js");
const {
  configureManifest,
  registerUpdatePackage,
  addTvInstallerDependency,
  PATHS,
} = require("../plugins/withAppUpdate.js");

test("update plugin registers once alongside the TV package and rejects unknown application templates", () => {
  const application = [
    "class MainApplication {",
    "  val packages =",
    "    PackageList(this).packages.apply {",
    "      add(TvAudioPackage())",
    "      // Existing packages remain registered.",
    "    }",
    "}",
    "",
  ].join("\n");
  for (const template of [application, application.replaceAll("\n", "\r\n")]) {
    const result = registerUpdatePackage(template);
    assert.equal(registerUpdatePackage(result), result);
    assert.equal(result.match(/add\(JingkanAppUpdatePackage\(\)\)/g).length, 1);
    assert.ok(result.includes("add(TvAudioPackage())"));
    assert.ok(result.includes("// Existing packages remain registered."));
    assert.ok(!result.includes("JingkanTvInstallerPackage"));
    const phone = registerUpdatePackage(result, true);
    assert.equal(registerUpdatePackage(phone, true), phone);
    assert.equal(phone.match(/add\(JingkanTvInstallerPackage\(\)\)/g).length, 1);
  }
  assert.throws(
    () => registerUpdatePackage("PackageList(this).packages"),
    /PackageList/,
  );
  assert.throws(
    () => registerUpdatePackage(application.replace("    }", "  }")),
    /PackageList body/,
  );
});

test("the phone installer dependency is added once to a known Gradle template", () => {
  const phone = addTvInstallerDependency("dependencies {\n}\n");
  assert.match(phone, /dev\.mobile:dadb:2\.0\.0/);
  assert.equal(addTvInstallerDependency(phone), phone);
  assert.throws(() => addTvInstallerDependency("android {}"), /dependencies/);
});

test("phone and TV get distinct private read-grant providers without broad file roots or storage permission", () => {
  for (const packageName of [
    "com.jingkan.personal",
    "com.jingkan.television",
  ]) {
    const existing = {
      $: {
        "android:name": "existing.Provider",
        "android:authorities": "existing.files",
      },
    };
    const manifest = {
      manifest: {
        $: {},
        application: [
          { $: { "android:name": ".MainApplication" }, provider: [existing] },
        ],
      },
    };
    configureManifest(manifest, packageName);
    configureManifest(manifest, packageName);
    const providers = manifest.manifest.application[0].provider;
    assert.equal(providers.length, 2);
    assert.equal(providers[0], existing);
    assert.deepEqual(providers[1].$, {
      "android:name": `${packageName}.JingkanUpdateFileProvider`,
      "android:authorities": `${packageName}.jingkan.update.files`,
      "android:exported": "false",
      "android:grantUriPermissions": "true",
    });
    const permissions = manifest.manifest["uses-permission"].map(
      (row) => row.$["android:name"],
    );
    assert.equal(
      permissions.filter(
        (name) => name === "android.permission.REQUEST_INSTALL_PACKAGES",
      ).length,
      1,
    );
    assert.ok(!permissions.some((name) => name.includes("STORAGE")));
    assert.ok(
      PATHS.includes(
        '<files-path name="verified_updates" path="app-updates/" />',
      ),
    );
    assert.ok(!PATHS.includes("root-path"));
    providers[1].$["android:name"] = "conflicting.Provider";
    assert.throws(() => configureManifest(manifest, packageName), /conflicts/);
  }
});

test("native generation stays repeatable and uses the selected phone or TV package", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "jingkan-update-plugin-"));
  try {
    for (const packageName of [
      "com.jingkan.personal",
      "com.jingkan.television",
    ]) {
      const platformProjectRoot = path.join(root, packageName);
      const config = withAppUpdate({
        name: "Test",
        slug: "test",
        android: { package: packageName },
      });
      const input = {
        ...config,
        modResults: {},
        modRequest: { platformProjectRoot },
      };
      await config.mods.android.dangerous(input);
      const file = path.join(
        platformProjectRoot,
        "app/src/main/java",
        ...packageName.split("."),
        "AppUpdateModule.kt",
      );
      const first = fs.readFileSync(file, "utf8");
      await config.mods.android.dangerous(input);
      const phone = packageName === "com.jingkan.personal";
      assert.equal(!!config.mods.android.appBuildGradle, phone);
      for (const name of ["TvInstallerModule.kt", "TvApkStore.kt", "TvDiscovery.kt"]) {
        assert.equal(fs.existsSync(path.join(path.dirname(file), name)), phone);
      }
      assert.equal(
        fs.existsSync(path.join(platformProjectRoot, "app/src/main/assets/licenses/Dadb.LICENSE.txt")),
        phone,
      );
      assert.equal(fs.readFileSync(file, "utf8"), first);
      assert.ok(first.startsWith(`package ${packageName}\n\n`));
      assert.equal(
        fs.readFileSync(
          path.join(
            platformProjectRoot,
            "app/src/main/res/xml/jingkan_update_paths.xml",
          ),
          "utf8",
        ),
        PATHS,
      );
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
