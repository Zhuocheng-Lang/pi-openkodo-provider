import assert from "node:assert/strict";
import test from "node:test";

import openKodoExtension, {
	createOpenKodoProvider,
	fetchOpenKodoModels,
	resolveInitialCredential,
} from "../src/index.ts";

const KEY = "ok_live_test_secret";
const MODEL_ID = "deepseek-v4.1-flash-1017";
const ACCOUNT_URL = "https://api.openkodo.dev/v1/models";
const PUBLIC_URL = "https://api.openkodo.dev/api/public/models";
const USAGE_URL = "https://api.openkodo.dev/api/plugin/usage";

function jsonResponse(body, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

function accountCatalog() {
	return {
		data: [{
			id: MODEL_ID,
			name: "DeepSeek V4.1 Flash 1017",
			context_length: 1_000_000,
			max_output_tokens: 65_536,
			architecture: {
				input_modalities: ["text", "image"],
				output_modalities: ["text"],
			},
			supported_parameters: ["stream", "max_tokens", "tools", "reasoning_effort"],
			reasoning_efforts: ["none", "low", "high", "max"],
		}],
	};
}

function publicCatalog() {
	return {
		models: [{
			code: MODEL_ID,
			name: "DeepSeek V4.1 Flash 1017",
			kind: "chat",
			is_active: true,
			context_window: 999_999,
			max_output: 99_999,
			capabilities: ["text", "reasoning", "vision", "tools"],
			input_price_micros_per_mtok: 300_000,
			output_price_micros_per_mtok: 1_200_000,
			cached_input_price_micros_per_mtok: 6_000,
			cache_write_price_micros_per_mtok: 10_000,
			offpeak_input_price_micros_per_mtok: 150_000,
			offpeak_output_price_micros_per_mtok: 600_000,
			offpeak_cached_input_price_micros_per_mtok: 3_000,
			high_rate_threshold_tokens: 500_000,
			high_input_price_micros_per_mtok: 400_000,
			high_output_price_micros_per_mtok: 1_500_000,
			high_cached_input_price_micros_per_mtok: 8_000,
			high_cache_write_price_micros_per_mtok: 20_000,
		}],
	};
}

function catalogFetch(account = accountCatalog(), publicResult = publicCatalog()) {
	const calls = [];
	const fetchImplementation = async (url, init) => {
		calls.push({ url: String(url), init });
		const result = String(url) === ACCOUNT_URL ? account : publicResult;
		if (result instanceof Error) throw result;
		if (typeof result === "number") return jsonResponse({}, result);
		return jsonResponse(result);
	};
	return { calls, fetchImplementation };
}

function refreshContext(fetchOverrides = {}) {
	return {
		credential: { type: "api_key", key: KEY },
		signal: new AbortController().signal,
		allowNetwork: true,
		publish: async (publication) => {
			publication.update?.();
			return true;
		},
		...fetchOverrides,
	};
}

test("authenticated discovery combines account capabilities with public pricing", async () => {
	const { calls, fetchImplementation } = catalogFetch();
	const [model] = await fetchOpenKodoModels({
		credential: { type: "api_key", key: KEY },
		signal: new AbortController().signal,
		fetch: fetchImplementation,
	});

	assert.equal(model.id, MODEL_ID);
	assert.equal(model.provider, "openkodo");
	assert.equal(model.api, "openai-completions");
	assert.equal(model.baseUrl, "https://api.openkodo.dev/v1");
	assert.equal(model.contextWindow, 1_000_000);
	assert.equal(model.maxTokens, 65_536);
	assert.deepEqual(model.input, ["text", "image"]);
	assert.deepEqual(model.cost, {
		input: 0.15,
		output: 0.6,
		cacheRead: 0.003,
		cacheWrite: 0.01,
		tiers: [{
			inputTokensAbove: 500_000,
			input: 0.4,
			output: 1.5,
			cacheRead: 0.008,
			cacheWrite: 0.02,
		}],
	});
	assert.deepEqual(model.thinkingLevelMap, {
		off: "none",
		minimal: null,
		low: "low",
		medium: null,
		high: "high",
		max: "max",
	});
	assert.equal(model.compat.maxTokensField, "max_tokens");
	assert.equal(model.compat.thinkingFormat, "deepseek");
	assert.equal(model.compat.supportsReasoningEffort, true);
	assert.equal(calls.find((call) => call.url === ACCOUNT_URL).init.headers.Authorization, `Bearer ${KEY}`);
	assert.equal(calls.find((call) => call.url === PUBLIC_URL).init.headers.Authorization, undefined);
});

test("public fallback filters non-chat and unavailable models and maps supported efforts", async () => {
	const publicResult = {
		models: [
			{
				code: "glm-5.3",
				kind: "chat",
				capabilities: ["reasoning", "tools"],
				reasoning_efforts: ["low", "medium", "high"],
			},
			{ code: "video-model", kind: "video" },
			{ code: "inactive", kind: "chat", is_active: false },
			{ code: "coming", kind: "chat", coming_soon: true },
		],
	};
	const { fetchImplementation } = catalogFetch(401, publicResult);
	const models = await fetchOpenKodoModels({
		credential: { type: "api_key", key: KEY },
		signal: new AbortController().signal,
		fetch: fetchImplementation,
	});

	assert.deepEqual(models.map((model) => model.id), ["glm-5.3"]);
	assert.equal(models[0].reasoning, true);
	assert.deepEqual(models[0].thinkingLevelMap, {
		off: null,
		minimal: null,
		low: "low",
		medium: "medium",
		high: "high",
	});
	assert.equal(models[0].contextWindow, 128_000);
	assert.equal(models[0].maxTokens, 16_384);
});

test("account metadata survives public catalog failure with conservative defaults", async () => {
	const account = {
		data: [{
			id: "future-model",
			supported_parameters: ["reasoning_effort"],
			architecture: { output_modalities: ["text"] },
		}],
	};
	const { fetchImplementation } = catalogFetch(account, 503);
	const [model] = await fetchOpenKodoModels({
		credential: { type: "api_key", key: KEY },
		signal: new AbortController().signal,
		fetch: fetchImplementation,
	});

	assert.equal(model.id, "future-model");
	assert.equal(model.reasoning, true);
	assert.equal(model.thinkingLevelMap, undefined);
	assert.equal(model.contextWindow, 128_000);
	assert.equal(model.maxTokens, 16_384);
	assert.deepEqual(model.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
});

test("catalog errors retain no payloads or credentials in thrown messages", async () => {
	const { fetchImplementation } = catalogFetch(new Error("offline"), new Error("also offline"));
	await assert.rejects(
		fetchOpenKodoModels({
			credential: { type: "api_key", key: KEY },
			signal: new AbortController().signal,
			fetch: fetchImplementation,
		}),
		(error) => {
			assert.match(error.message, /model catalog was unavailable/);
			assert.doesNotMatch(error.message, new RegExp(KEY));
			return true;
		},
	);
});

test("API key resolution supports stored credentials and both environment names", async () => {
	const provider = createOpenKodoProvider({ fetch: async () => { throw new Error("unused"); } });
	const signal = new AbortController().signal;
	const environment = { OPENKODO_API_KEY: "primary", OPENKODO_KEY: "official-docs" };
	const ctx = { env: async (name) => environment[name], fileExists: async () => false };

	const ambient = await provider.auth.apiKey.resolve({ ctx, signal });
	assert.equal(ambient.auth.apiKey, "primary");
	assert.equal(ambient.source, "OPENKODO_API_KEY");
	delete environment.OPENKODO_API_KEY;
	const fallback = await provider.auth.apiKey.resolve({ ctx, signal });
	assert.equal(fallback.auth.apiKey, "official-docs");
	assert.equal(fallback.source, "OPENKODO_KEY");
	const stored = await provider.auth.apiKey.resolve({
		ctx,
		credential: { type: "api_key", key: KEY, env: { REGION: "test" } },
		signal,
	});
	assert.equal(stored.auth.apiKey, KEY);
	assert.deepEqual(stored.env, { REGION: "test" });
});

test("interactive login validates the key without logging it", async () => {
	let requestedUrl;
	let requestedInit;
	const provider = createOpenKodoProvider({
		fetch: async (url, init) => {
			requestedUrl = String(url);
			requestedInit = init;
			return jsonResponse({ api_version: 1, plan: "Go" });
		},
	});
	const prompts = [];
	const interaction = {
		signal: new AbortController().signal,
		prompt: async (prompt) => {
			prompts.push(prompt);
			return `  ${KEY}  `;
		},
		notify: () => { throw new Error("unexpected notification"); },
	};
	const credential = await provider.auth.apiKey.login(interaction);
	assert.deepEqual(credential, { type: "api_key", key: KEY });
	assert.equal(prompts[0].type, "secret");
	assert.equal(prompts[0].placeholder, "ok_live_...");
	assert.equal(requestedUrl, USAGE_URL);
	assert.equal(requestedInit.headers.Authorization, `Bearer ${KEY}`);

	const invalidProvider = createOpenKodoProvider({
		fetch: async () => { throw new Error("validation must not run"); },
	});
	await assert.rejects(
		invalidProvider.auth.apiKey.login({ ...interaction, prompt: async () => "not-a-key" }),
		/starting with ok_live_/,
	);
});

test("provider restores its persisted catalog and keeps it after refresh failures", async () => {
	const previous = {
		type: "chat",
		id: "cached-model",
		name: "Cached model",
		api: "openai-completions",
		provider: "openkodo",
		baseUrl: "https://api.openkodo.dev/v1",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 128_000,
		maxTokens: 16_384,
	};
	const provider = createOpenKodoProvider({
		fetch: async () => { throw new Error("offline"); },
	});
	await provider.refreshModels(refreshContext({
		stored: { models: [previous], checkedAt: 1 },
		allowNetwork: false,
	}));
	assert.deepEqual(provider.getModels(), [previous]);
	await assert.rejects(provider.refreshModels(refreshContext()), /offline/);
	assert.deepEqual(provider.getModels(), [previous]);
});

test("successful provider refresh publishes a persistable live catalog", async () => {
	const { fetchImplementation } = catalogFetch();
	const provider = createOpenKodoProvider({ fetch: fetchImplementation });
	let persisted;
	await provider.refreshModels(refreshContext({
		publish: async (publication) => {
			persisted = publication.persist;
			publication.update?.();
			return true;
		},
	}));
	assert.equal(provider.getModels()[0].id, MODEL_ID);
	assert.equal(persisted.models[0].id, MODEL_ID);
	assert.equal(typeof persisted.checkedAt, "number");
});

test("extension performs initial discovery and registers a native OpenKodo provider", async () => {
	let registered;
	const { fetchImplementation } = catalogFetch();
	await openKodoExtension(
		{ registerProvider: (provider) => { registered = provider; } },
		{ fetch: fetchImplementation, readStoredCredential: () => undefined },
	);
	assert.equal(registered.id, "openkodo");
	assert.equal(registered.name, "OpenKodo");
	assert.equal(registered.baseUrl, "https://api.openkodo.dev/v1");
	assert.equal(registered.getModels()[0].id, MODEL_ID);
	assert.equal(typeof registered.refreshModels, "function");
	assert.equal(typeof registered.streamSimple, "function");
});

test("initial credential follows stored-first priority and ignores blank values", () => {
	const stored = { type: "api_key", key: "stored-key" };
	assert.equal(resolveInitialCredential({ OPENKODO_API_KEY: "env-key" }, stored), stored);
	assert.deepEqual(
		resolveInitialCredential({ OPENKODO_API_KEY: "env-key" }, { type: "api_key", key: "   " }),
		{ type: "api_key", key: "env-key" },
	);
	const oauth = { type: "oauth", access: "oauth-access", refresh: "oauth-refresh", expires: 1 };
	assert.equal(resolveInitialCredential({}, oauth), oauth);
	assert.deepEqual(resolveInitialCredential({ OPENKODO_API_KEY: "primary", OPENKODO_KEY: "fallback" }), {
		type: "api_key",
		key: "primary",
	});
	assert.deepEqual(resolveInitialCredential({ OPENKODO_KEY: "fallback" }), { type: "api_key", key: "fallback" });
	assert.equal(resolveInitialCredential({ OPENKODO_API_KEY: " ", OPENKODO_KEY: "" }), undefined);
});

test("initial discovery authenticates with the credential Pi stored", async () => {
	const account = {
		data: [{
			id: "account-only",
			supported_parameters: ["tools"],
			architecture: { output_modalities: ["text"] },
		}],
	};
	const publicResult = {
		models: [
			{ code: "account-only", kind: "chat", capabilities: ["tools"], context_window: 111_111 },
			{ code: "switched-off", kind: "chat", capabilities: ["tools"] },
		],
	};
	const calls = [];
	const fetchImplementation = async (url, init) => {
		calls.push({ url: String(url), init });
		return jsonResponse(String(url) === ACCOUNT_URL ? account : publicResult);
	};
	let registered;
	let requestedProvider;
	await openKodoExtension(
		{ registerProvider: (provider) => { registered = provider; } },
		{
			fetch: fetchImplementation,
			readStoredCredential: (providerId) => {
				requestedProvider = providerId;
				return { type: "api_key", key: KEY };
			},
		},
	);

	assert.equal(requestedProvider, "openkodo");
	assert.deepEqual(registered.getModels().map((model) => model.id), ["account-only"]);
	assert.equal(
		calls.find((call) => call.url === ACCOUNT_URL).init.headers.Authorization,
		`Bearer ${KEY}`,
	);
});

test("initial discovery falls back to environment credentials without a stored one", async () => {
	const previous = {
		OPENKODO_API_KEY: process.env.OPENKODO_API_KEY,
		OPENKODO_KEY: process.env.OPENKODO_KEY,
	};
	process.env.OPENKODO_API_KEY = "env-only-key";
	delete process.env.OPENKODO_KEY;
	try {
		const calls = [];
		const fetchImplementation = async (url, init) => {
			calls.push({ url: String(url), init });
			return jsonResponse(accountCatalog());
		};
		await openKodoExtension(
			{ registerProvider: () => {} },
			{ fetch: fetchImplementation, readStoredCredential: () => undefined },
		);
		assert.equal(
			calls.find((call) => call.url === ACCOUNT_URL).init.headers.Authorization,
			"Bearer env-only-key",
		);
	} finally {
		for (const [name, value] of Object.entries(previous)) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
});

test("a failing credential store never blocks provider registration", async () => {
	const previous = {
		OPENKODO_API_KEY: process.env.OPENKODO_API_KEY,
		OPENKODO_KEY: process.env.OPENKODO_KEY,
	};
	delete process.env.OPENKODO_API_KEY;
	delete process.env.OPENKODO_KEY;
	try {
		let registered;
		const { fetchImplementation } = catalogFetch();
		await openKodoExtension(
			{ registerProvider: (provider) => { registered = provider; } },
			{
				fetch: fetchImplementation,
				readStoredCredential: () => { throw new Error("auth store unavailable"); },
			},
		);
		assert.equal(registered.id, "openkodo");
		assert.equal(registered.getModels()[0].id, MODEL_ID);
	} finally {
		for (const [name, value] of Object.entries(previous)) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
});

test("built-in streaming sends OpenKodo-compatible thinking and parses text usage", async () => {
	const { fetchImplementation } = catalogFetch();
	const provider = createOpenKodoProvider({ fetch: fetchImplementation });
	await provider.refreshModels(refreshContext());
	const model = provider.getModels()[0];
	let requestBody;
	let authorization;
	const streamFetch = async (_url, init) => {
		requestBody = JSON.parse(init.body);
		authorization = init.headers.get("authorization");
		const chunks = [
			{ id: "chatcmpl-test", object: "chat.completion.chunk", created: 1, model: MODEL_ID, choices: [{ index: 0, delta: { role: "assistant", content: "Hello" }, finish_reason: null }] },
			{ id: "chatcmpl-test", object: "chat.completion.chunk", created: 1, model: MODEL_ID, choices: [{ index: 0, delta: { content: " world" }, finish_reason: null }] },
			{ id: "chatcmpl-test", object: "chat.completion.chunk", created: 1, model: MODEL_ID, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 4 } } },
		];
		const body = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n";
		return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
	};
	let finalMessage;
	for await (const event of provider.streamSimple(model, {
		messages: [{ role: "user", content: "Say hello", timestamp: Date.now() }],
	}, {
		apiKey: KEY,
		fetch: streamFetch,
		maxTokens: 128,
		reasoning: "high",
	})) {
		if (event.type === "error") throw new Error(event.error.errorMessage);
		if (event.type === "done") finalMessage = event.message;
	}

	assert.equal(requestBody.model, MODEL_ID);
	assert.equal(requestBody.max_tokens, 128);
	assert.equal(requestBody.max_completion_tokens, undefined);
	assert.deepEqual(requestBody.thinking, { type: "enabled" });
	assert.equal(requestBody.reasoning_effort, "high");
	assert.equal(requestBody.stream, true);
	assert.deepEqual(requestBody.stream_options, { include_usage: true });
	assert.equal(authorization, `Bearer ${KEY}`);
	assert.equal(finalMessage.stopReason, "stop");
	assert.deepEqual(finalMessage.content, [{ type: "text", text: "Hello world" }]);
	assert.equal(finalMessage.usage.input, 6);
	assert.equal(finalMessage.usage.cacheRead, 4);
	assert.equal(finalMessage.usage.output, 2);
	assert.equal(finalMessage.usage.totalTokens, 12);
});

test("built-in streaming reconstructs tool calls", async () => {
	const { fetchImplementation } = catalogFetch();
	const provider = createOpenKodoProvider({ fetch: fetchImplementation });
	await provider.refreshModels(refreshContext());
	const model = provider.getModels()[0];
	const streamFetch = async () => {
		const chunks = [
			{ id: "chatcmpl-tools", object: "chat.completion.chunk", created: 1, model: MODEL_ID, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "read", arguments: "{\"path\":" } }] }, finish_reason: null }] },
			{ id: "chatcmpl-tools", object: "chat.completion.chunk", created: 1, model: MODEL_ID, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: "\"README.md\"}" } }] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } },
		];
		const body = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n";
		return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
	};
	let finalMessage;
	for await (const event of provider.streamSimple(model, {
		messages: [{ role: "user", content: "Read the README", timestamp: Date.now() }],
	}, { apiKey: KEY, fetch: streamFetch })) {
		if (event.type === "error") throw new Error(event.error.errorMessage);
		if (event.type === "done") finalMessage = event.message;
	}

	assert.equal(finalMessage.stopReason, "toolUse");
	assert.equal(finalMessage.content.length, 1);
	assert.equal(finalMessage.content[0].type, "toolCall");
	assert.equal(finalMessage.content[0].name, "read");
	assert.deepEqual(finalMessage.content[0].arguments, { path: "README.md" });
});
