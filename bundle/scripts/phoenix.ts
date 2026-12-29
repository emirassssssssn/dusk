import { rolldown } from 'rolldown'

/**
 * Builds `phoenix.js`, the layer that the Duskcord bundle runs on in Discord's Phoenix client.
 * It is plain JavaScript for the engine Duskcord brings there, so nothing is lowered for Hermes.
 */
export default async function buildPhoenix(dev: boolean, outDir: string) {
    const bundle = await rolldown({
        input: 'phoenix/index.ts',
        platform: 'browser',
        transform: {
            jsx: { runtime: 'automatic' },
            define: {
                // React picks its production build by this
                'process.env.NODE_ENV': '"production"',
                __DEV__: String(dev),
            },
        },
        tsconfig: 'tsconfig.json',
        treeshake: true,
    })

    await bundle.write({
        file: `${outDir}/phoenix.js`,
        format: 'iife',
        minify: dev
            ? 'dce-only'
            : {
                  mangle: { keepNames: true },
                  compress: { keepNames: { class: true, function: true } },
              },
        keepNames: true,
        postFooter: '//# sourceURL=DuskcordPhoenix',
    })

    await bundle.close()
}

if (import.meta.main) {
    const out = process.argv.indexOf('--out')
    await buildPhoenix(
        process.argv.includes('--dev'),
        out === -1 ? 'dist' : process.argv[out + 1]!,
    )
}
