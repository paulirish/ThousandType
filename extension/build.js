const esbuild = require('esbuild');
const path = require('path');

async function build() {
  try {
    await esbuild.build({
      entryPoints: [
        path.resolve(__dirname, 'src/background.js'),
        path.resolve(__dirname, 'src/content.js'),
        path.resolve(__dirname, 'src/inject.js')
      ],
      bundle: true,
      external: ['fs', 'path'],
      outdir: path.resolve(__dirname, 'dist'),
      platform: 'browser',
      target: ['chrome111'], // MV3 main world support
      format: 'iife', // Safe for extension contexts
      sourcemap: true,
      logLevel: 'info'
    });
    console.log('Build succeeded!');
  } catch (error) {
    console.error('Build failed:', error);
    process.exit(1);
  }
}

build();
