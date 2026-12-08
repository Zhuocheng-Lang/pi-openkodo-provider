import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Credential } from "@earendil-works/pi-ai";
import {
	fetchOpenKodoModels,
	type OpenKodoCatalogModel,
	OPENKODO_PROVIDER_ID,
	OPENKODO_REQUEST_TIMEOUT_MS,
	resolveInitialCredential,
} from "./openkodo.ts";
import { createOpenKodoProvider, type OpenKodoProviderOptions, resolveOpenKodoApi } from "./provider.ts";

export { createOpenKodoProvider, apiForVendor, OPENKODO_AUTO_API, resolveOpenKodoApi } from "./provider.ts";
export { fetchOpenKodoModels, resolveInitialCredential, validateOpenKodoApiKey } from "./openkodo.ts";
export type {
	OpenKodoApi,
	OpenKodoApiSelection,
	OpenKodoProviderOptions,
} from "./provider.ts";
export type { OpenKodoCatalogModel } from "./openkodo.ts";

export type StoredCredentialReader = (
	providerId: string,
) => Credential | undefined | Promise<Credential | undefined>;

export interface OpenKodoExtensionOptions extends OpenKodoProviderOptions {
	/** Credential source for load-time discovery; defaults to the host auth store. */
	readStoredCredential?: StoredCredentialReader;
}

async function readHostStoredCredential(providerId: string): Promise<Credential | undefined> {
	try {
		const host = await import("@earendil-works/pi-coding-agent");
		const read = (host as { readStoredCredential?: StoredCredentialReader }).readStoredCredential;
		return typeof read === "function" ? await read(providerId) : undefined;
	} catch {
		return undefined;
	}
}

async function storedCredential(read: StoredCredentialReader): Promise<Credential | undefined> {
	try {
		return (await read(OPENKODO_PROVIDER_ID)) ?? undefined;
	} catch {
		return undefined;
	}
}

export default async function openKodoExtension(
	pi: ExtensionAPI,
	options: OpenKodoExtensionOptions = {},
): Promise<void> {
	const { readStoredCredential, ...providerOptions } = options;
	const api = options.api ?? resolveOpenKodoApi(process.env.OPENKODO_API);
	let initialModels: OpenKodoCatalogModel[] = [...(options.initialModels ?? [])];
	if (options.initialModels === undefined && process.env.PI_OFFLINE === undefined) {
		const stored = await storedCredential(readStoredCredential ?? readHostStoredCredential);
		try {
			initialModels = await fetchOpenKodoModels({
				credential: resolveInitialCredential(process.env, stored),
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
	pi.registerProvider(createOpenKodoProvider({ ...providerOptions, api, initialModels }));
}
