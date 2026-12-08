import { z } from 'zod'

// Zod 4 JIT-compiles object validators with `new Function`, which needs a CSP
// `script-src 'unsafe-eval'` the site deliberately withholds. Disabling the JIT
// keeps validation on the interpreted path — fast enough for these schemas and
// free of eval. Zod probes for eval as soon as a schema is built, so app code
// imports `z` from here rather than from 'zod': module order then guarantees the
// config runs first, whichever chunk the bundler puts a schema in.
z.config({ jitless: true })

export { z }
