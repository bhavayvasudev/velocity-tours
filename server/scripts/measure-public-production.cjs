// Public, unauthenticated GET probes only. No credentials or business data.
const fs = require('node:fs');
async function run() {
  const results = { measuredAt: new Date().toISOString(), note: 'Existing deployment, unchanged by this task. First observation is not proof of a cold function. Timings include this machine/network.', probes: [] };
  for (const origin of ['https://velocitytours.vercel.app', 'https://velocity-tours.vercel.app']) {
    for (const pathname of ['/api/health', '/api/auth/session']) {
      for (let i = 0; i < 3; i++) {
        const start = performance.now();
        try {
          const response = await fetch(origin + pathname, { signal: AbortSignal.timeout(40000), cache: 'no-store' });
          await response.arrayBuffer();
          results.probes.push({ origin, pathname, sample: i + 1, ms: performance.now() - start, status: response.status,
            vercelId: response.headers.get('x-vercel-id'), serverTiming: response.headers.get('server-timing'), cacheControl: response.headers.get('cache-control') });
        } catch (error) { results.probes.push({ origin, pathname, sample: i + 1, ms: performance.now() - start, error: error.name }); }
      }
    }
  }
  fs.writeFileSync(process.argv[2], JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify(results, null, 2));
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
