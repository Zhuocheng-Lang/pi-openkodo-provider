import type { Credential, Model, ThinkingLevelMap } from "@earendil-works/pi-ai";

export const OPENKODO_PROVIDER_ID = "openkodo";
export const OPENKODO_BASE_URL = "https://api.openkodo.dev/v1";
export const OPENKODO_REQUEST_TIMEOUT_MS = 15_000;

export type FetchImplementation = typeof globalThis.fetch;

/**
 * A catalog model with its upstream vendor attached. The vendor comes from the public
 * catalog only; it survives into the persisted catalog so protocol routing still works
 * after an offline start.
 */
export interface OpenKodoCatalogModel extends Model<"openai-completions"> {
	/** Lower-case vendor slug from the public catalog, such as `openai`. Absent when unknown. */
	openKodoVendor?: string;
}

export interface OpenKodoModelDescriptor {
	id?: unknown;
	code?: unknown;
	name?: unknown;
	kind?: unknown;
	is_active?: unknown;
	coming_soon?: unknown;
	provider?: unknown;
	context_length?: unknown;
	context_window?: unknown;
	max_output_tokens?: unknown;
	max_completion_tokens?: unknown;
	max_output?: unknown;
	limit?: { context?: unknown; output?: unknown };
	top_provider?: { context_length?: unknown; max_completion_tokens?: unknown };
	architecture?: { input_modalities?: unknown; output_modalities?: unknown };
	supported_parameters?: unknown;
	reasoning_efforts?: unknown;
	reasoning?: boolean | { supported?: unknown; efforts?: unknown };
	capabilities?: unknown;
	input_price_micros_per_mtok?: unknown;
	output_price_micros_per_mtok?: unknown;
	cached_input_price_micros_per_mtok?: unknown;
	cache_write_price_micros_per_mtok?: unknown;
	offpeak_input_price_micros_per_mtok?: unknown;
	offpeak_output_price_micros_per_mtok?: unknown;
	offpeak_cached_input_price_micros_per_mtok?: unknown;
	high_rate_threshold_tokens?: unknown;
	high_input_price_micros_per_mtok?: unknown;
	high_output_price_micros_per_mtok?: unknown;
	high_cached_input_price_micros_per_mtok?: unknown;
	high_cache_write_price_micros_per_mtok?: unknown;
}

export interface FetchOpenKodoModelsOptions {
	credential?: Credential;
	baseUrl?: string;
	signal: AbortSignal;
	fetch?: FetchImplementation;
	timeoutMs?: number;
}

function normalizeBaseUrl(baseUrl: string | undefined): string {
	return (baseUrl?.trim() || OPENKODO_BASE_URL).replace(/\/+$/, "");
}

/**
 * Upstream vendor of a catalog entry. Only the public catalog reports `provider`; the
 * account catalog reports `owned_by`, which names OpenKodo itself and never an upstream
 * vendor, so it is ignored. Model IDs and names are never used to infer a vendor.
 */
function upstreamVendor(descriptor: OpenKodoModelDescriptor | undefined): string | undefined {
	if (typeof descriptor?.provider !== "string") return undefined;
	const vendor = descriptor.provider.trim().toLowerCase();
	return vendor && vendor !== OPENKODO_PROVIDER_ID ? vendor : undefined;
}

function modelId(model: OpenKodoModelDescriptor): string | undefined {
	for (const candidate of [model.code, model.id]) {
		if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
	}
	return undefined;
}

function strings(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function numberValue(...values: unknown[]): number | undefined {
	for (const value of values) {
		if (value === null || value === undefined || value === "") continue;
		const parsed = Number(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return undefined;
}

function positiveNumber(...values: unknown[]): number | undefined {
	for (const value of values) {
		const parsed = numberValue(value);
		if (parsed !== undefined && parsed > 0) return parsed;
	}
	return undefined;
}

function micros(...values: unknown[]): number {
	return (numberValue(...values) ?? 0) / 1_000_000;
}

function capabilities(model: OpenKodoModelDescriptor): string[] {
	return strings(model.capabilities);
}

function reasoningEfforts(model: OpenKodoModelDescriptor): string[] {
	const declared = typeof model.reasoning === "object" && model.reasoning !== null
		? model.reasoning.efforts
		: model.reasoning_efforts;
	return [...new Set(strings(declared).map((effort) => effort.trim()).filter(Boolean))];
}

function thinkingLevelMap(efforts: readonly string[]): ThinkingLevelMap | undefined {
	if (efforts.length === 0) return undefined;
	return {
		off: efforts.includes("none") ? "none" : null,
		minimal: efforts.includes("minimal") ? "minimal" : null,
		low: efforts.includes("low") ? "low" : null,
		medium: efforts.includes("medium") ? "medium" : null,
		high: efforts.includes("high") ? "high" : null,
		...(efforts.includes("xhigh") ? { xhigh: "xhigh" } : {}),
		...(efforts.includes("max") ? { max: "max" } : {}),
	};
}

function supportsReasoning(model: OpenKodoModelDescriptor, efforts: readonly string[]): boolean {
	if (efforts.length > 0 || model.reasoning === true) return true;
	if (typeof model.reasoning === "object" && model.reasoning?.supported === true) return true;
	if (capabilities(model).includes("reasoning")) return true;
	if (typeof model.capabilities === "object" && model.capabilities !== null && !Array.isArray(model.capabilities)) {
		if ((model.capabilities as { reasoning?: unknown }).reasoning === true) return true;
	}
	const parameters = strings(model.supported_parameters);
	return parameters.includes("reasoning") || parameters.includes("reasoning_effort");
}

function isChatModel(model: OpenKodoModelDescriptor): boolean {
	if (model.is_active === false || model.coming_soon === true) return false;
	if (typeof model.kind === "string" && model.kind !== "chat") return false;
	const output = model.architecture?.output_modalities;
	if (Array.isArray(output) && output.length > 0 && !output.includes("text")) return false;
	return true;
}

function toPiModel(
	descriptor: OpenKodoModelDescriptor,
	baseUrl: string,
): OpenKodoCatalogModel | undefined {
	const id = modelId(descriptor);
	if (!id || !isChatModel(descriptor)) return undefined;

	const efforts = reasoningEfforts(descriptor);
	const reasoning = supportsReasoning(descriptor, efforts);
	const supportedParameters = strings(descriptor.supported_parameters);
	const inputModalities = strings(descriptor.architecture?.input_modalities);
	const hasVision = inputModalities.includes("image") || capabilities(descriptor).includes("vision");
	const input = micros(descriptor.offpeak_input_price_micros_per_mtok)
		|| micros(descriptor.input_price_micros_per_mtok);
	const output = micros(descriptor.offpeak_output_price_micros_per_mtok)
		|| micros(descriptor.output_price_micros_per_mtok);
	const cacheRead = micros(descriptor.offpeak_cached_input_price_micros_per_mtok)
		|| micros(descriptor.cached_input_price_micros_per_mtok);
	const cacheWrite = micros(descriptor.cache_write_price_micros_per_mtok);
	const vendor = upstreamVendor(descriptor);
	const highRateThreshold = positiveNumber(descriptor.high_rate_threshold_tokens);
	const tiers = highRateThreshold
		? [{
			inputTokensAbove: highRateThreshold,
			input: micros(descriptor.high_input_price_micros_per_mtok) || input,
			output: micros(descriptor.high_output_price_micros_per_mtok) || output,
			cacheRead: micros(descriptor.high_cached_input_price_micros_per_mtok) || cacheRead,
			cacheWrite: micros(descriptor.high_cache_write_price_micros_per_mtok) || cacheWrite,
		}]
		: undefined;

	return {
		type: "chat",
		id,
		name: typeof descriptor.name === "string" && descriptor.name.trim() ? descriptor.name.trim() : id,
		api: "openai-completions",
		provider: OPENKODO_PROVIDER_ID,
		baseUrl,
		reasoning,
		thinkingLevelMap: thinkingLevelMap(efforts),
		input: hasVision ? ["text", "image"] : ["text"],
		cost: { input, output, cacheRead, cacheWrite, ...(tiers ? { tiers } : {}) },
		contextWindow: positiveNumber(
			descriptor.context_length,
			descriptor.top_provider?.context_length,
			descriptor.limit?.context,
			descriptor.context_window,
		) ?? 128_000,
		maxTokens: positiveNumber(
			descriptor.max_completion_tokens,
			descriptor.max_output_tokens,
			descriptor.top_provider?.max_completion_tokens,
			descriptor.limit?.output,
			descriptor.max_output,
		) ?? 16_384,
		...(vendor ? { openKodoVendor: vendor } : {}),
		compat: {
			supportsDeveloperRole: false,
			supportsReasoningEffort: supportedParameters.length > 0
				? supportedParameters.includes("reasoning_effort")
				: efforts.length > 0,
			supportsUsageInStreaming: true,
			maxTokensField: "max_tokens",
			thinkingFormat: /^(?:deepseek|glm)(?:[.-]|$)/i.test(id) ? "deepseek" : "openai",
		},
	};
}

const CREDENTIAL_ENVIRONMENT_NAMES = ["OPENKODO_API_KEY", "OPENKODO_KEY"] as const;

function credentialSecret(credential: Credential): string | undefined {
	const secret = credential.type === "oauth" ? credential.access : credential.key;
	return typeof secret === "string" && secret.trim() ? secret : undefined;
}

/**
 * Resolve the credential for load-time catalog discovery with the same priority Pi
 * applies to requests: a stored credential first, then the documented environment
 * variables. Without a credential the discovery can only read the public catalog,
 * which also lists models the account has switched off.
 */
export function resolveInitialCredential(
	environment: Readonly<Record<string, string | undefined>>,
	stored?: Credential,
): Credential | undefined {
	if (stored && credentialSecret(stored)) return stored;
	for (const name of CREDENTIAL_ENVIRONMENT_NAMES) {
		const key = environment[name]?.trim();
		if (key) return { type: "api_key", key };
	}
	return undefined;
}

function requestSignal(signal: AbortSignal, timeoutMs: number): AbortSignal {
	return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
}

async function readJson(response: Response): Promise<unknown> {
	try {
		return await response.json();
	} catch {
		return undefined;
	}
}

function responseError(body: unknown, status: number): Error {
	const message = typeof body === "object" && body !== null && "error" in body
		? (body as { error?: { message?: unknown } }).error?.message
		: undefined;
	const suffix = typeof message === "string" && message.trim() ? `: ${message.trim().slice(0, 300)}` : "";
	return new Error(`OpenKodo request failed (${status})${suffix}`);
}

async function fetchModelList(
	url: string,
	apiKey: string | undefined,
	signal: AbortSignal,
	fetchImplementation: FetchImplementation,
	timeoutMs: number,
): Promise<OpenKodoModelDescriptor[]> {
	const response = await fetchImplementation(url, {
		headers: {
			Accept: "application/json",
			...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
		},
		signal: requestSignal(signal, timeoutMs),
	});
	const body = await readJson(response);
	if (!response.ok) throw responseError(body, response.status);
	let entries: unknown;
	if (typeof body === "object" && body !== null) {
		if ("data" in body) entries = body.data;
		else if ("models" in body) entries = body.models;
	}
	if (!Array.isArray(entries)) throw new Error("OpenKodo model list response was invalid");
	return entries.filter((entry): entry is OpenKodoModelDescriptor => typeof entry === "object" && entry !== null);
}

export async function fetchOpenKodoModels(
	options: FetchOpenKodoModelsOptions,
): Promise<OpenKodoCatalogModel[]> {
	const fetchImplementation = options.fetch ?? globalThis.fetch;
	const timeoutMs = options.timeoutMs ?? OPENKODO_REQUEST_TIMEOUT_MS;
	const baseUrl = normalizeBaseUrl(options.baseUrl);
	const key = options.credential?.type === "oauth"
		? options.credential.access
		: options.credential?.key;
	const accountUrl = `${baseUrl}/models`;
	const publicUrl = new URL("/api/public/models", `${baseUrl}/`).toString();

	const [accountResult, publicResult] = await Promise.allSettled([
		key
			? fetchModelList(accountUrl, key, options.signal, fetchImplementation, timeoutMs)
			: Promise.resolve([]),
		fetchModelList(publicUrl, undefined, options.signal, fetchImplementation, timeoutMs),
	]);
	const account = accountResult.status === "fulfilled" ? accountResult.value : [];
	const catalog = publicResult.status === "fulfilled" ? publicResult.value : [];
	const publicById = new Map(catalog.flatMap((entry) => {
		const id = modelId(entry);
		return id ? [[id, entry] as const] : [];
	}));
	const source = account.length > 0 ? account : catalog;
	const models = source.flatMap((descriptor) => {
		const id = modelId(descriptor);
		if (!id) return [];
		const publicDescriptor = publicById.get(id);
		const merged: OpenKodoModelDescriptor = {
			...publicDescriptor,
			...descriptor,
			// Only the public catalog names the upstream vendor, so it outranks the account entry.
			provider: publicDescriptor?.provider ?? descriptor.provider,
			architecture: descriptor.architecture ?? publicDescriptor?.architecture,
			reasoning: descriptor.reasoning ?? publicDescriptor?.reasoning,
			reasoning_efforts: descriptor.reasoning_efforts ?? publicDescriptor?.reasoning_efforts,
			capabilities: descriptor.capabilities ?? publicDescriptor?.capabilities,
		};
		const model = toPiModel(merged, baseUrl);
		return model ? [model] : [];
	});

	if (models.length > 0) return models;
	const failures = [accountResult, publicResult]
		.filter((result) => result.status === "rejected")
		.map((result) => result.reason instanceof Error ? result.reason.message : String(result.reason));
	throw new Error(failures.length > 0
		? `OpenKodo model catalog was unavailable: ${failures.join("; ")}`
		: "OpenKodo model catalog contained no selectable chat models");
}

export async function validateOpenKodoApiKey(
	key: string,
	signal: AbortSignal,
	fetchImplementation: FetchImplementation = globalThis.fetch,
	baseUrl = OPENKODO_BASE_URL,
	timeoutMs = OPENKODO_REQUEST_TIMEOUT_MS,
): Promise<void> {
	const url = new URL("/api/plugin/usage", `${normalizeBaseUrl(baseUrl)}/`);
	const response = await fetchImplementation(url, {
		headers: { Accept: "application/json", Authorization: `Bearer ${key}` },
		signal: requestSignal(signal, timeoutMs),
	});
	const body = await readJson(response);
	if (!response.ok) throw responseError(body, response.status);
	if (typeof body !== "object" || body === null) {
		throw new Error("OpenKodo key validation returned an invalid response");
	}
}
