// The decoder worker, built by build.mjs and bundled into extension.js as text.
declare module 'decode-worker' { const code: string; export default code; }
declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' { const factory: () => Promise<any>; export default factory; }
declare module 'utif2' { const UTIF: any; export default UTIF; }
