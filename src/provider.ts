import {
	type ApiKeyAuth,
	envApiKeyAuth,
	isModelType,
	type Model,
	type Provider,
} from "@earendil-works/pi-ai";
import { anthropicMessagesApi, openAICompletionsApi, openAIResponsesApi } from "@earendil-works/pi-ai/compat";
import {
	fetchOpenKodoModels,
	type FetchImplementation,
	type OpenKodoCatalogModel,
	OPENKODO_BASE_URL,
	OPENKODO_PROVIDER_ID,
	OPENKODO_REQUEST_TIMEOUT_MS,
	validateOpenKodoApiKey,
} from "./openkodo.ts";

const streamFactories = {
	"openai-completions": openAICompletionsApi,
	"openai-responses": openAIResponsesApi,
	"anthropic-messages": anthropicMessagesApi,
};

export type OpenKodoApi = keyof typeof streamFactories;

/** Route every model by its catalog vendor. This is the default. */
export const OPENKODO_AUTO_API = "auto";

/** An explicit protocol for every model, or `auto` for per-vendor routing. */
export type OpenKodoApiSelection = OpenKodoApi | typeof OPENKODO_AUTO_API;

/**
 * Verified default protocol per upstream vendor. Only vendors whose tested protocol is
 * confirmed appear here; every other vendor, and every catalog without a vendor, keeps
 * Chat Completions.
 */
const VENDOR_APIS: Readonly<Record<string, OpenKodoApi>> = {
	anthropic: "anthropic-messages",
	openai: "openai-responses",
};

const FALLBACK_API: OpenKodoApi = "openai-completions";

/** Protocol for one upstream vendor. Unknown and missing vendors fall back to Chat Completions. */
export function apiForVendor(vendor: string | undefined): OpenKodoApi {
	const normalized = vendor?.trim().toLowerCase();
	if (normalized !== undefined && Object.hasOwn(VENDOR_APIS, normalized)) return VENDOR_APIS[normalized];
	return FALLBACK_API;
}

export function resolveOpenKodoApi(value: string | undefined): OpenKodoApiSelection {
	const api = value?.trim().toLowerCase();
	if (!api || api === OPENKODO_AUTO_API) return OPENKODO_AUTO_API;
	if (Object.hasOwn(streamFactories, api)) return api as OpenKodoApi;
	throw new Error(`OPENKODO_API must be ${[...Object.keys(streamFactories), OPENKODO_AUTO_API].join(", ")}`);
}

function messagesBaseUrl(baseUrl: string): string {
	return baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
}

function withApi(model: OpenKodoCatalogModel, api: OpenKodoApi): Model<OpenKodoApi> {
	if (api === "openai-completions") return model;
	const { compat: _compat, thinkingLevelMap: _thinkingLevelMap, ...metadata } = model;
	if (api === "openai-responses") {
		return { ...metadata, api, compat: { supportsDeveloperRole: false } };
	}
	return { ...metadata, api, baseUrl: messagesBaseUrl(model.baseUrl) };
}

export interface OpenKodoProviderOptions {
	/** Explicit protocol for every model; defaults to `auto`, which routes by catalog vendor. */
	api?: OpenKodoApiSelection;
	baseUrl?: string;
	fetch?: FetchImplementation;
	timeoutMs?: number;
	initialModels?: readonly OpenKodoCatalogModel[];
}

export function createOpenKodoProvider(
	options: OpenKodoProviderOptions = {},
): Provider<OpenKodoApi> {
	const fetchImplementation = options.fetch ?? globalThis.fetch;
	const timeoutMs = options.timeoutMs ?? OPENKODO_REQUEST_TIMEOUT_MS;
	const baseUrl = (options.baseUrl ?? OPENKODO_BASE_URL).replace(/\/+$/, "");
	const selection = options.api ?? OPENKODO_AUTO_API;
	const streams = {
		"openai-completions": openAICompletionsApi(),
		"openai-responses": openAIResponsesApi(),
		"anthropic-messages": anthropicMessagesApi(),
	};
	const selectApi = (catalog: readonly OpenKodoCatalogModel[]) => catalog.map((model) => withApi(
		model,
		selection === OPENKODO_AUTO_API ? apiForVendor(model.openKodoVendor) : selection,
	));
	const requestModel = (model: Model<OpenKodoApi>): Model<OpenKodoApi> => model.api === "anthropic-messages"
		? { ...model, baseUrl: messagesBaseUrl(model.baseUrl) }
		: model;
	let models = selectApi(options.initialModels ?? []);
	const standardAuth = envApiKeyAuth("OpenKodo API key", ["OPENKODO_API_KEY", "OPENKODO_KEY"]);
	const apiKeyAuth: ApiKeyAuth = {
		...standardAuth,
		login: async (interaction) => {
			interaction.signal.throwIfAborted();
			const enteredKey = await interaction.prompt({
				type: "secret",
				message: "OpenKodo API key (Console → API keys)",
				placeholder: "ok_live_...",
			});
			const key = enteredKey.trim();
			if (!key.startsWith("ok_live_")) {
				throw new Error("Enter an OpenKodo API key starting with ok_live_");
			}
			await validateOpenKodoApiKey(key, interaction.signal, fetchImplementation, baseUrl, timeoutMs);
			return { type: "api_key", key };
		},
	};

	return {
		id: OPENKODO_PROVIDER_ID,
		name: "OpenKodo",
		baseUrl,
		auth: { apiKey: apiKeyAuth },
		getModels: () => models,
		refreshModels: async (context) => {
			if (context.stored) {
				// Persisted entries keep the protocol-neutral Chat Completions mapping plus the
				// upstream vendor, so routing is recomputed here. Entries written before the vendor
				// was recorded have no vendor and therefore restore as Chat Completions.
				const restored = context.stored.models
					.filter((model): model is OpenKodoCatalogModel => model.provider === OPENKODO_PROVIDER_ID
						&& isModelType(model, "chat") && model.api === "openai-completions")
					.map((model) => ({ ...model }));
				if (!(await context.publish({ update: () => { models = selectApi(restored); } }))) return;
			}
			if (!context.allowNetwork || context.signal.aborted) return;
			const refreshed = await fetchOpenKodoModels({
				credential: context.credential,
				baseUrl: context.baseUrl ?? baseUrl,
				signal: context.signal,
				fetch: fetchImplementation,
				timeoutMs,
			});
			if (context.signal.aborted) return;
			await context.publish({
				// Persist the protocol-neutral source mapping and vendor so changing OPENKODO_API,
				// or the default routing, also works offline.
				persist: { models: refreshed, checkedAt: Date.now() },
				update: () => { models = selectApi(refreshed); },
			});
		},
		stream: (model, context, options) => streams[model.api].stream(requestModel(model), context, options),
		streamSimple: (model, context, options) => streams[model.api].streamSimple(requestModel(model), context, options),
	};
}
