const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');

const browserGlobalsPlugin = {
  name: 'browser-globals',
  setup(build) {
    build.onResolve({ filter: /^(opentype\.js|wawoff2)$/ }, args => ({
      path: args.path,
      namespace: 'browser-global'
    }));
    build.onLoad({ filter: /.*/, namespace: 'browser-global' }, args => {
      const globalName = args.path === 'opentype.js' ? 'opentype' : 'wawoff2';
      return { contents: `module.exports = globalThis.${globalName};`, loader: 'js' };
    });
  }
};

const workerSkipWawoff2Plugin = {
  name: 'worker-skip-wawoff2',
  setup(build) {
    build.onResolve({ filter: /^wawoff2$/ }, () => ({
      path: 'wawoff2',
      namespace: 'empty-wawoff2'
    }));
    build.onLoad({ filter: /.*/, namespace: 'empty-wawoff2' }, () => ({
      contents: 'module.exports = null;',
      loader: 'js'
    }));
  }
};

const wawoff2WorkerPlugin = {
  name: 'wawoff2-worker-esm',
  setup(build) {
    build.onResolve({ filter: /^(fs|path)$/ }, args => ({
      path: args.path,
      namespace: 'node-stub'
    }));
    build.onLoad({ filter: /.*/, namespace: 'node-stub' }, () => ({
      contents: 'module.exports = {};',
      loader: 'js'
    }));
    build.onLoad({ filter: /decompress_binding\.js$/ }, args => {
      let code = fs.readFileSync(args.path, 'utf8');
      code = code.replaceAll(
        'typeof importScripts==="function"',
        '(typeof importScripts==="function"||typeof self==="object")'
      );
      code = code.replaceAll(
        'if(!wasmBinary&&(ENVIRONMENT_IS_WEB||ENVIRONMENT_IS_WORKER)){',
        'if(!wasmBinary&&(ENVIRONMENT_IS_WEB||ENVIRONMENT_IS_WORKER)&&!isDataURI(wasmBinaryFile)){'
      );
      code += '\nif(typeof module!=="undefined"){module["exports"]=Module;}\n';
      return { contents: code, loader: 'js' };
    });
  }
};

async function buildSite() {
  const rootDir = path.resolve(__dirname, '..');
  const siteDir = path.join(rootDir, 'site');
  const siteFontsDir = path.join(siteDir, 'fonts');
  fs.rmSync(siteDir, { recursive: true, force: true });
  fs.mkdirSync(siteFontsDir, { recursive: true });

  await Promise.all([
    esbuild.build({
      entryPoints: [path.join(rootDir, 'web/app.js')],
      bundle: true,
      minify: true,
      outfile: path.join(siteDir, 'app.js'),
      platform: 'browser',
      target: ['chrome111', 'firefox125', 'safari17'],
      format: 'esm',
      sourcemap: true,
      logLevel: 'info'
    }),
    esbuild.build({
      entryPoints: [path.join(rootDir, 'web/worker.js')],
      bundle: true,
      minify: true,
      outfile: path.join(siteDir, 'worker.js'),
      external: ['./woff2.js'],
      platform: 'browser',
      target: ['chrome111', 'firefox125', 'safari17'],
      format: 'esm',
      plugins: [workerSkipWawoff2Plugin],
      sourcemap: true,
      logLevel: 'info'
    }),
    esbuild.build({
      entryPoints: [path.join(rootDir, 'web/woff2.js')],
      bundle: true,
      outfile: path.join(siteDir, 'woff2.js'),
      platform: 'browser',
      target: ['chrome111', 'firefox125', 'safari17'],
      format: 'esm',
      plugins: [wawoff2WorkerPlugin],
      logLevel: 'info'
    })
  ]);

  fs.copyFileSync(path.join(rootDir, 'web/index.html'), path.join(siteDir, 'index.html'));
  fs.copyFileSync(path.join(rootDir, 'web/privacy.html'), path.join(siteDir, 'privacy.html'));
  fs.copyFileSync(path.join(rootDir, 'web/style.css'), path.join(siteDir, 'style.css'));
  fs.copyFileSync(path.join(rootDir, 'web/og-image.png'), path.join(siteDir, 'og-image.png'));

  const fontsDir = path.join(rootDir, 'web/fonts');
  for (const file of fs.readdirSync(fontsDir)) {
    if (file.endsWith('.ttf')) {
      fs.copyFileSync(path.join(fontsDir, file), path.join(siteFontsDir, file));
    }
  }
  fs.copyFileSync(
    path.join(rootDir, 'tests/fonts/Roboto-Regular.ttf'),
    path.join(siteFontsDir, 'Roboto-Regular.ttf')
  );
  console.log('Static web app built to site/.');
}

async function build() {
  try {
    await esbuild.build({
      entryPoints: [path.resolve(__dirname, '../src/digitgrouper.js')],
      bundle: true,
      outfile: path.resolve(__dirname, '../dist/digitgrouper.js'),
      platform: 'browser',
      target: ['chrome111'],
      format: 'iife',
      globalName: 'DigitGrouper',
      plugins: [browserGlobalsPlugin],
      sourcemap: true,
      logLevel: 'info'
    });

    await esbuild.build({
      entryPoints: [path.resolve(__dirname, '../src/digitgrouper.js')],
      bundle: true,
      external: ['wawoff2'],
      outfile: path.resolve(__dirname, '../dist/index.js'),
      platform: 'node',
      target: ['node22'],
      format: 'cjs',
      logLevel: 'info'
    });

    await esbuild.build({
      entryPoints: [path.resolve(__dirname, '../src/cli.js')],
      bundle: true,
      external: ['wawoff2'],
      outfile: path.resolve(__dirname, '../dist/cli.js'),
      platform: 'node',
      target: ['node22'],
      format: 'cjs',
      logLevel: 'info'
    });
    fs.chmodSync(path.resolve(__dirname, '../dist/cli.js'), 0o755);

    await esbuild.build({
      entryPoints: [
        path.resolve(__dirname, '../extension/src/background.js'),
        path.resolve(__dirname, '../extension/src/content.js'),
        path.resolve(__dirname, '../extension/src/inject.js')
      ],
      bundle: true,
      external: ['fs', 'path'],
      outdir: path.resolve(__dirname, '../extension/dist'),
      platform: 'browser',
      target: ['chrome111'], // MV3 main world support
      format: 'iife', // Safe for extension contexts
      sourcemap: true,
      logLevel: 'info'
    });
    console.log('Build succeeded!');

    // Post-build patch for CSP compliance (wawoff2 Emscripten unsafe-eval fix)
    const bgPath = path.resolve(__dirname, '../extension/dist/background.js');
    let bgContent = fs.readFileSync(bgPath, 'utf8');
    
    const target = `      function createNamedFunction(name, body) {
        name = makeLegalFunctionName(name);
        return new Function("body", "return function " + name + '() {\\n    "use strict";    return body.apply(this, arguments);\\n};\\n')(body);
      }`;
      
    const replacement = `      function createNamedFunction(name, body) {
        return function() {
          "use strict";
          return body.apply(this, arguments);
        };
      }`;
      
    if (bgContent.includes(target)) {
      bgContent = bgContent.replaceAll(target, replacement);
      console.log('Post-build: Patched createNamedFunction for CSP compliance.');
    } else {
      console.warn('Post-build: Target createNamedFunction not found in background.js!');
    }

    // Patch craftInvokerFunction for CSP compliance (avoid new Function in embind)
    const craftInvokerRegex = /function craftInvokerFunction\(humanName, argTypes, classType, cppInvokerFunc, cppTargetFunc\) \{[\s\S]*?var invokerFunction = new_\(Function, args1\)\.apply\(null, args2\);\s*return invokerFunction;\s*\}/g;
    
    const craftInvokerReplacement = `function craftInvokerFunction(humanName, argTypes, classType, cppInvokerFunc, cppTargetFunc) {
        var argCount = argTypes.length;
        if (argCount < 2) {
          throwBindingError("argTypes array size mismatch! Must at least get return value and 'this' types!");
        }
        var isClassMethodFunc = argTypes[1] !== null && classType !== null;
        var needsDestructorStack = false;
        for (var i = 1; i < argTypes.length; ++i) {
          if (argTypes[i] !== null && argTypes[i].destructorFunction === void 0) {
            needsDestructorStack = true;
            break;
          }
        }
        var returns = argTypes[0].name !== "void";
        var retType = argTypes[0];
        var classParam = argTypes[1];
        
        return function() {
          if (arguments.length !== (argCount - 2)) {
            throwBindingError('function ' + humanName + ' called with ' + arguments.length + ' arguments, expected ' + (argCount - 2) + ' args!');
          }
          var destructors = needsDestructorStack ? [] : null;
          var wiredArgs = [];
          
          if (isClassMethodFunc) {
            wiredArgs.push(classParam.toWireType(destructors, this));
          }
          for (var i = 0; i < arguments.length; ++i) {
            wiredArgs.push(argTypes[i + 2].toWireType(destructors, arguments[i]));
          }
          
          var invokerArgs = [cppTargetFunc].concat(wiredArgs);
          var rv = cppInvokerFunc.apply(null, invokerArgs);
          
          if (needsDestructorStack) {
            runDestructors(destructors);
          } else {
            var argTypesOffset = isClassMethodFunc ? 1 : 2;
            for (var i = 0; i < wiredArgs.length; ++i) {
              var paramType = argTypes[i + argTypesOffset];
              if (paramType.destructorFunction !== null) {
                paramType.destructorFunction(wiredArgs[i]);
              }
            }
          }
          
          if (returns) {
            return retType.fromWireType(rv);
          }
        };
      }`;

    if (craftInvokerRegex.test(bgContent)) {
      bgContent = bgContent.replace(craftInvokerRegex, craftInvokerReplacement);
      console.log('Post-build: Patched craftInvokerFunction for CSP compliance.');
    } else {
      console.warn('Post-build: Target craftInvokerFunction not found in background.js!');
    }

    // Patch getBinaryPromise to bypass fetch/readAsync for data URIs (prevents hanging/XHR errors in Service Worker)
    const getBinaryPromiseTarget = 'if (!wasmBinary && (ENVIRONMENT_IS_WEB || ENVIRONMENT_IS_WORKER)) {';
    const getBinaryPromiseReplacement = 'if (!wasmBinary && (ENVIRONMENT_IS_WEB || ENVIRONMENT_IS_WORKER) && !isDataURI(wasmBinaryFile)) {';
    if (bgContent.includes(getBinaryPromiseTarget)) {
      bgContent = bgContent.replaceAll(getBinaryPromiseTarget, getBinaryPromiseReplacement);
      console.log('Post-build: Patched getBinaryPromise to bypass fetch/readAsync for data URIs.');
    } else {
      console.warn('Post-build: Target getBinaryPromise not found in background.js!');
    }

    // Patch Emscripten bindings to export Module even when not in Node (fixes browser/worker loading)
    const exportTarget = 'var out = Module["print"] || console.log.bind(console);';
    const exportReplacement = 'if (typeof module !== "undefined") { module["exports"] = Module; } var out = Module["print"] || console.log.bind(console);';
    if (bgContent.includes(exportTarget)) {
      bgContent = bgContent.replaceAll(exportTarget, exportReplacement);
      console.log('Post-build: Patched Emscripten bindings to force export in browser.');
    } else {
      console.warn('Post-build: Target for Emscripten export patch not found in background.js!');
    }



    fs.writeFileSync(bgPath, bgContent, 'utf8');

    // Generate corporate extension clone if CORP_EXTENSION_KEY env var is present
    try {
      process.loadEnvFile(path.resolve(__dirname, '../.env'));
    } catch (err) {
      // .env file is optional
    }

    const corpKey = process.env.CORP_EXTENSION_KEY;
    if (corpKey) {
      const destDir = path.resolve(__dirname, '../extension-corp');
      fs.mkdirSync(destDir, { recursive: true });
      fs.mkdirSync(path.join(destDir, 'dist'), { recursive: true });

      // Read and modify manifest.json
      const manifestPath = path.resolve(__dirname, '../extension/manifest.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.name = `${manifest.name} (Corp)`;
      manifest.key = corpKey;

      fs.writeFileSync(path.join(destDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
      console.log('Corporate manifest.json generated.');

      // Copy dist files
      const distSrcDir = path.resolve(__dirname, '../extension/dist');
      const files = fs.readdirSync(distSrcDir);
      for (const file of files) {
        const srcFile = path.join(distSrcDir, file);
        const destFile = path.join(destDir, 'dist', file);
        if (fs.statSync(srcFile).isFile()) {
          fs.copyFileSync(srcFile, destFile);
        }
      }
      console.log('Corporate extension files copied.');
    } else {
      console.log('CORP_EXTENSION_KEY not set; skipping corporate extension generation.');
    }

    await buildSite();
  } catch (error) {
    console.error('Build failed:', error);
    process.exit(1);
  }
}

build();
