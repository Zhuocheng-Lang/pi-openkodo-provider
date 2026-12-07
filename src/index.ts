import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";
import { fetchOpenKodoModels, OPENKODO_REQUEST_TIMEOUT_MS } from "./openkodo.ts";
import { createOpenKodoProvider, type OpenKodoProviderOptions } from "./provider.ts";

export { createOpenKodoProvider } from "./provider.ts";
export { fetchOpenKodoModels, validateOpenKodoApiKey } from "./openkodo.ts";
export type { OpenKodoProviderOptions } from "./provider.ts";

export default async function openKodoExtension(
	pi: ExtensionAPI,
	options: OpenKodoProviderOptions = {},
): Promise<void> {
	let initialModels: Model<"openai-completions">[] = [...(options.initialModels ?? [])];
	if (options.initialModels === undefined && process.env.PI_OFFLINE === undefined) {
		const key = process.env.OPENKODO_API_KEY || process.env.OPENKODO_KEY;
		try {
			initialModels = await fetchOpenKodoModels({
				credential: key ? { type: "api_key", key } : undefined,
				baseUrl: options.baseUrl,
				signal: AbortSignal.timeout(options.timeoutMs ?? OPENKODO_REQUEST_TIMEOUT_MS),
				fetch: options.fetch,
				timeoutMs: options.timeoutMs,
			});
		} catch {
			// Offline starts and temporary catalog failures stay non-fatal. Pi restores
			// the last persisted catalog and can refresh it from the model selector.
		}
	}
	pi.registerProvider(createOpenKodoProvider({ ...options, initialModels }));
}
