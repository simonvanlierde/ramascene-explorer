// The error src/lib/range.js gives when the data host answers a read with an error status.
export const HOST_ERROR = "the data host failed";

// Runs a scenario, and once more when it failed on the data host. The first failure is
// logged, so a flaky host stays visible in a passing check; a second one is thrown.
export async function retryHostError(label, run, log = console.log) {
	try {
		return await run();
	} catch (e) {
		if (!String(e?.message).includes(HOST_ERROR)) throw e;
		log(`${label}: ${e.message.split("\n")[0]}; running it again`);
		return run();
	}
}
