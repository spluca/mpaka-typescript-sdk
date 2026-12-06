import {
  TERMINAL_ENVIRONMENT_STATUSES,
  TERMINAL_EXECUTION_STATUSES,
  type CreateEnvironmentOptions,
  type Environment,
  type EnvironmentPage,
  type Execution,
  type ExecutionPage,
  type ExecutionStatus,
  type Language,
  type Quota,
  type RequestBounds,
  type SubmitOptions,
  type WaitOptions,
} from "./models.js";
import { MpakaTimeoutError } from "./errors.js";
import { Transport, validateIdempotencyKey, validatePathId, type TransportOptions } from "./transport.js";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface MpakaClientOptions extends TransportOptions {}

export interface ListExecutionsOptions {
  page?: number;
  pageSize?: number;
  status?: ExecutionStatus;
  language?: Language;
  query?: string;
  createdOn?: string;
}

export interface ListEnvironmentsOptions {
  page?: number;
  pageSize?: number;
}

export class MpakaClient {
  private readonly transport: Transport;

  constructor(options: MpakaClientOptions) {
    this.transport = new Transport(options);
  }

  get baseUrl(): string {
    return this.transport.baseUrl;
  }

  close(): void {
    this.transport.close();
  }

  async submit(code: string, options: SubmitOptions): Promise<Execution> {
    validateIdempotencyKey(options.idempotencyKey);
    const body: Record<string, unknown> = {
      language: options.language ?? "python",
      code,
    };
    if (options.environmentId !== undefined) body.environment_id = options.environmentId;
    if (options.timeoutMs !== undefined) body.timeout_ms = options.timeoutMs;
    if (options.memoryProfile !== undefined) body.memory_profile = options.memoryProfile;
    if (options.cpuProfile !== undefined) body.cpu_profile = options.cpuProfile;
    if (options.memoryMb !== undefined) body.memory_mb = options.memoryMb;
    if (options.vcpuCount !== undefined) body.vcpu_count = options.vcpuCount;
    return this.transport.request<Execution>("/v1/executions", {
      method: "POST",
      body,
      idempotencyKey: options.idempotencyKey,
    });
  }

  async getExecution(id: string): Promise<Execution> {
    return this.transport.request<Execution>(`/v1/executions/${validatePathId(id)}`);
  }

  async listExecutions(options: ListExecutionsOptions = {}): Promise<ExecutionPage> {
    const query: Record<string, string | number | undefined> = {
      page: options.page,
      page_size: options.pageSize,
      status: options.status,
      language: options.language,
      q: options.query,
      created_on: options.createdOn,
    };
    return this.transport.request<ExecutionPage>("/v1/executions", { query });
  }

  async cancelExecution(id: string): Promise<Execution> {
    return this.transport.request<Execution>(`/v1/executions/${validatePathId(id)}/cancel`, {
      method: "POST",
    });
  }

  async waitForExecution(id: string, options: WaitOptions = {}): Promise<Execution> {
    const timeoutMs = options.timeoutMs ?? 30_000;
    const pollIntervalMs = options.pollIntervalMs ?? 500;
    this.validateWait(timeoutMs, pollIntervalMs);
    const deadline = performance.now() + timeoutMs;
    while (true) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new MpakaTimeoutError("mPaka wait deadline expired");
      const execution = await this.transport.request<Execution>(
        `/v1/executions/${validatePathId(id)}`,
        { timeoutMs: remaining, retries: 0 },
      );
      if (TERMINAL_EXECUTION_STATUSES.has(execution.status)) return execution;
      const sleepMs = Math.min(pollIntervalMs, deadline - performance.now());
      if (sleepMs <= 0) throw new MpakaTimeoutError("mPaka wait deadline expired");
      await sleep(sleepMs);
    }
  }

  async createEnvironment(options: CreateEnvironmentOptions): Promise<Environment> {
    validateIdempotencyKey(options.idempotencyKey);
    const language = options.language ?? "python";
    const body: Record<string, unknown> = { language };
    if (language === "python") {
      if (options.packageJson !== undefined || options.packageLock !== undefined) {
        throw new TypeError("Python environments accept requirements only");
      }
      body.requirements = options.requirements ?? [];
    } else {
      if (options.requirements !== undefined) {
        throw new TypeError("Node environments accept packageJson and packageLock only");
      }
      if (options.packageJson === undefined || options.packageLock === undefined) {
        throw new TypeError("Node environments require packageJson and packageLock");
      }
      body.package_json = options.packageJson;
      body.package_lock = options.packageLock;
    }
    return this.transport.request<Environment>("/v1/environments", {
      method: "POST",
      body,
      idempotencyKey: options.idempotencyKey,
    });
  }

  async getEnvironment(id: string): Promise<Environment> {
    return this.transport.request<Environment>(`/v1/environments/${validatePathId(id)}`);
  }

  async listEnvironments(options: ListEnvironmentsOptions = {}): Promise<EnvironmentPage> {
    return this.transport.request<EnvironmentPage>("/v1/environments", {
      query: { page: options.page, page_size: options.pageSize },
    });
  }

  async waitForEnvironment(id: string, options: WaitOptions = {}): Promise<Environment> {
    const timeoutMs = options.timeoutMs ?? 60_000;
    const pollIntervalMs = options.pollIntervalMs ?? 1_000;
    this.validateWait(timeoutMs, pollIntervalMs);
    const deadline = performance.now() + timeoutMs;
    while (true) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw new MpakaTimeoutError("mPaka wait deadline expired");
      const environment = await this.transport.request<Environment>(
        `/v1/environments/${validatePathId(id)}`,
        { timeoutMs: remaining, retries: 0 },
      );
      if (TERMINAL_ENVIRONMENT_STATUSES.has(environment.status)) return environment;
      const sleepMs = Math.min(pollIntervalMs, deadline - performance.now());
      if (sleepMs <= 0) throw new MpakaTimeoutError("mPaka wait deadline expired");
      await sleep(sleepMs);
    }
  }

  async getLimits(): Promise<RequestBounds> {
    return this.transport.request<RequestBounds>("/v1/limits");
  }

  async getQuota(): Promise<Quota> {
    return this.transport.request<Quota>("/v1/quota");
  }

  private validateWait(timeoutMs: number, pollIntervalMs: number): void {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(pollIntervalMs) || pollIntervalMs <= 0) {
      throw new TypeError("timeoutMs and pollIntervalMs must be positive");
    }
  }
}
