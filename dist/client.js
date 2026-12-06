import { TERMINAL_ENVIRONMENT_STATUSES, TERMINAL_EXECUTION_STATUSES, } from "./models.js";
import { MpakaTimeoutError } from "./errors.js";
import { Transport, validateIdempotencyKey, validatePathId } from "./transport.js";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export class MpakaClient {
    transport;
    constructor(options) {
        this.transport = new Transport(options);
    }
    get baseUrl() {
        return this.transport.baseUrl;
    }
    close() {
        this.transport.close();
    }
    async submit(code, options) {
        validateIdempotencyKey(options.idempotencyKey);
        const body = {
            language: options.language ?? "python",
            code,
        };
        if (options.environmentId !== undefined)
            body.environment_id = options.environmentId;
        if (options.timeoutMs !== undefined)
            body.timeout_ms = options.timeoutMs;
        if (options.memoryProfile !== undefined)
            body.memory_profile = options.memoryProfile;
        if (options.cpuProfile !== undefined)
            body.cpu_profile = options.cpuProfile;
        if (options.memoryMb !== undefined)
            body.memory_mb = options.memoryMb;
        if (options.vcpuCount !== undefined)
            body.vcpu_count = options.vcpuCount;
        return this.transport.request("/v1/executions", {
            method: "POST",
            body,
            idempotencyKey: options.idempotencyKey,
        });
    }
    async getExecution(id) {
        return this.transport.request(`/v1/executions/${validatePathId(id)}`);
    }
    async listExecutions(options = {}) {
        const query = {
            page: options.page,
            page_size: options.pageSize,
            status: options.status,
            language: options.language,
            q: options.query,
            created_on: options.createdOn,
        };
        return this.transport.request("/v1/executions", { query });
    }
    async cancelExecution(id) {
        return this.transport.request(`/v1/executions/${validatePathId(id)}/cancel`, {
            method: "POST",
        });
    }
    async waitForExecution(id, options = {}) {
        const timeoutMs = options.timeoutMs ?? 30_000;
        const pollIntervalMs = options.pollIntervalMs ?? 500;
        this.validateWait(timeoutMs, pollIntervalMs);
        const deadline = performance.now() + timeoutMs;
        while (true) {
            const remaining = deadline - performance.now();
            if (remaining <= 0)
                throw new MpakaTimeoutError("mPaka wait deadline expired");
            const execution = await this.transport.request(`/v1/executions/${validatePathId(id)}`, { timeoutMs: remaining, retries: 0 });
            if (TERMINAL_EXECUTION_STATUSES.has(execution.status))
                return execution;
            const sleepMs = Math.min(pollIntervalMs, deadline - performance.now());
            if (sleepMs <= 0)
                throw new MpakaTimeoutError("mPaka wait deadline expired");
            await sleep(sleepMs);
        }
    }
    async createEnvironment(options) {
        validateIdempotencyKey(options.idempotencyKey);
        const language = options.language ?? "python";
        const body = { language };
        if (language === "python") {
            if (options.packageJson !== undefined || options.packageLock !== undefined) {
                throw new TypeError("Python environments accept requirements only");
            }
            body.requirements = options.requirements ?? [];
        }
        else {
            if (options.requirements !== undefined) {
                throw new TypeError("Node environments accept packageJson and packageLock only");
            }
            if (options.packageJson === undefined || options.packageLock === undefined) {
                throw new TypeError("Node environments require packageJson and packageLock");
            }
            body.package_json = options.packageJson;
            body.package_lock = options.packageLock;
        }
        return this.transport.request("/v1/environments", {
            method: "POST",
            body,
            idempotencyKey: options.idempotencyKey,
        });
    }
    async getEnvironment(id) {
        return this.transport.request(`/v1/environments/${validatePathId(id)}`);
    }
    async listEnvironments(options = {}) {
        return this.transport.request("/v1/environments", {
            query: { page: options.page, page_size: options.pageSize },
        });
    }
    async waitForEnvironment(id, options = {}) {
        const timeoutMs = options.timeoutMs ?? 60_000;
        const pollIntervalMs = options.pollIntervalMs ?? 1_000;
        this.validateWait(timeoutMs, pollIntervalMs);
        const deadline = performance.now() + timeoutMs;
        while (true) {
            const remaining = deadline - performance.now();
            if (remaining <= 0)
                throw new MpakaTimeoutError("mPaka wait deadline expired");
            const environment = await this.transport.request(`/v1/environments/${validatePathId(id)}`, { timeoutMs: remaining, retries: 0 });
            if (TERMINAL_ENVIRONMENT_STATUSES.has(environment.status))
                return environment;
            const sleepMs = Math.min(pollIntervalMs, deadline - performance.now());
            if (sleepMs <= 0)
                throw new MpakaTimeoutError("mPaka wait deadline expired");
            await sleep(sleepMs);
        }
    }
    async getLimits() {
        return this.transport.request("/v1/limits");
    }
    async getQuota() {
        return this.transport.request("/v1/quota");
    }
    validateWait(timeoutMs, pollIntervalMs) {
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(pollIntervalMs) || pollIntervalMs <= 0) {
            throw new TypeError("timeoutMs and pollIntervalMs must be positive");
        }
    }
}
