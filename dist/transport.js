import { ApiError, AuthenticationError, InvalidResponseError, MpakaTimeoutError, NetworkError, QuotaError, ValidationError, } from "./errors.js";
const TRANSIENT_STATUSES = new Set([502, 503, 504]);
const DEFAULT_BASE_URL = "https://api.mpaka.dev";
export class Transport {
    baseUrl;
    #apiKey;
    timeoutMs;
    retries;
    closed = false;
    constructor(options) {
        if (!options.apiKey?.trim())
            throw new TypeError("apiKey must not be empty");
        const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
        let url;
        try {
            url = new URL(baseUrl);
        }
        catch {
            throw new TypeError("baseUrl must be a valid HTTPS URL or loopback HTTP URL");
        }
        const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
        if (!["http:", "https:"].includes(url.protocol) ||
            url.username || url.password || url.search || url.hash ||
            (url.protocol !== "https:" && !loopback)) {
            throw new TypeError("baseUrl must use HTTPS, or HTTP on loopback");
        }
        this.baseUrl = baseUrl.replace(/\/+$/, "");
        this.#apiKey = options.apiKey;
        this.timeoutMs = options.timeoutMs ?? 15_000;
        this.retries = options.retries ?? 2;
        if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) {
            throw new TypeError("timeoutMs must be positive");
        }
        if (!Number.isInteger(this.retries) || this.retries < 0) {
            throw new TypeError("retries must be a non-negative integer");
        }
    }
    close() {
        this.closed = true;
    }
    async request(path, options = {}) {
        if (this.closed)
            throw new Error("client is closed");
        const method = options.method ?? "GET";
        const url = new URL(`${this.baseUrl}${path}`);
        for (const [key, value] of Object.entries(options.query ?? {})) {
            if (value !== undefined)
                url.searchParams.set(key, String(value));
        }
        const headers = {
            Authorization: `Bearer ${this.#apiKey}`,
            Accept: "application/json",
        };
        if (options.body !== undefined)
            headers["Content-Type"] = "application/json";
        if (options.idempotencyKey !== undefined)
            headers["Idempotency-Key"] = options.idempotencyKey;
        const retryable = method === "GET" || (method === "POST" && options.idempotencyKey !== undefined);
        const retryCount = options.retries ?? (retryable ? this.retries : 0);
        const deadline = performance.now() + (options.timeoutMs ?? this.timeoutMs);
        for (let attempt = 0; attempt <= retryCount; attempt += 1) {
            const remaining = deadline - performance.now();
            if (remaining <= 0)
                throw new MpakaTimeoutError("mPaka API request timed out");
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), remaining);
            let response;
            let payload;
            try {
                response = await fetch(url, {
                    method,
                    headers,
                    body: options.body === undefined ? undefined : JSON.stringify(options.body),
                    signal: controller.signal,
                    redirect: "manual",
                });
                payload = await response.text();
            }
            catch (error) {
                clearTimeout(timer);
                if (controller.signal.aborted) {
                    if (attempt < retryCount && retryable && performance.now() < deadline)
                        continue;
                    throw new MpakaTimeoutError("mPaka API request timed out");
                }
                if (attempt < retryCount && retryable)
                    continue;
                throw new NetworkError("mPaka API could not be reached");
            }
            clearTimeout(timer);
            if (TRANSIENT_STATUSES.has(response.status) && attempt < retryCount && retryable) {
                continue;
            }
            let data;
            try {
                data = payload ? JSON.parse(payload) : {};
            }
            catch {
                if (!response.ok) {
                    throw this.apiError(response.status, response.headers.get("x-request-id"), undefined);
                }
                throw new InvalidResponseError("mPaka API returned invalid JSON", {
                    statusCode: response.status,
                    requestId: response.headers.get("x-request-id") ?? undefined,
                });
            }
            if (!response.ok) {
                throw this.apiError(response.status, response.headers.get("x-request-id"), data);
            }
            if (typeof data !== "object" || data === null || Array.isArray(data)) {
                throw new InvalidResponseError("mPaka API returned an invalid response", {
                    statusCode: response.status,
                    requestId: response.headers.get("x-request-id") ?? undefined,
                });
            }
            return data;
        }
        throw new NetworkError("mPaka API request could not be completed");
    }
    apiError(statusCode, headerRequestId, data) {
        const body = typeof data === "object" && data !== null ? data : {};
        const detail = typeof body.error === "object" && body.error !== null
            ? body.error
            : {};
        const code = typeof detail.code === "string" ? detail.code : "http_error";
        const rawMessage = typeof detail.message === "string"
            ? detail.message
            : `mPaka API returned HTTP ${statusCode}`;
        const message = rawMessage.split(this.#apiKey).join("[REDACTED]");
        const rawRequestId = headerRequestId ?? (typeof body.request_id === "string" ? body.request_id : undefined);
        const requestId = rawRequestId?.split(this.#apiKey).join("[REDACTED]");
        const metadata = { statusCode, code: code.split(this.#apiKey).join("[REDACTED]"), requestId };
        if (statusCode === 401)
            return new AuthenticationError(message, metadata);
        if (statusCode === 429)
            return new QuotaError(message, metadata);
        if ([400, 409, 422].includes(statusCode))
            return new ValidationError(message, metadata);
        return new ApiError(message, metadata);
    }
}
export function validateIdempotencyKey(value) {
    if (!/^[\x21-\x7e]{1,128}$/.test(value)) {
        throw new TypeError("idempotencyKey must be 1 to 128 visible ASCII characters");
    }
}
export function validatePathId(value) {
    if (!value || /[/?#]/.test(value))
        throw new TypeError("identifier is invalid");
    return value;
}
