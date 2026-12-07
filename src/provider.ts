import {
	type ApiKeyAuth,
	envApiKeyAuth,
	isModelType,
	type Model,
	type Provider,
} from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/compat";
import {
	fetchOpenKodoModels,
	type FetchImplementation,
	OPENKODO_BASE_URL,
	OPENKODO_PROVIDER_ID,
	OPENKODO_REQUEST_TIMEOUT_MS,
	validateOpenKodoApiKey,
} from "./openkodo.ts";

export interface OpenKodoProviderOptions {
	baseUrl?: string;
	fetch?: FetchImplementation;
	timeoutMs?: number;
	initialModels?: readonly Model<"openai-completions">[];
}

export function createOpenKodoProvider(
	options: OpenKodoProviderOptions = {},
): Provider<"openai-completions"> {
	const fetchImplementation = options.fetch ?? globalThis.fetch;
	const timeoutMs = options.timeoutMs ?? OPENKODO_REQUEST_TIMEOUT_MS;
	const baseUrl = (options.baseUrl ?? OPENKODO_BASE_URL).replace(/\/+$/, "");
	const streams = openAICompletionsApi();
	let models = [...(options.initialModels ?? [])];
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
				const restored = context.stored.models
					.filter((model): model is Model<"openai-completions"> => model.provider === OPENKODO_PROVIDER_ID
						&& isModelType(model, "chat") && model.api === "openai-completions")
					.map((model) => ({ ...model }));
				if (!(await context.publish({ update: () => { models = restored; } }))) return;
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
				persist: { models: refreshed, checkedAt: Date.now() },
				update: () => { models = refreshed; },
			});
		},
		stream: streams.stream,
		streamSimple: streams.streamSimple,
	};
}
