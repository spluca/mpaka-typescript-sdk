import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { inspect } from "node:util";
import test from "node:test";
import {
  ApiError,
  AuthenticationError,
  MpakaClient,
  MpakaTimeoutError,
  NetworkError,
  QuotaError,
  ValidationError,
} from "../dist/index.js";

function execution(status = "queued", fields = {}) {
  return {
    id: "exec-1",
    status,
    language: "python",
    timeout_ms: 3000,
    memory_mb: 128,
    vcpu_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    finished_at: null,
    stdout: "",
    stderr: "",
    exit_code: null,
    mode: "mock_no_code_execution",
    ...fields,
  };
}

async function fakeApi() {
  const replies = new Map();
  const requests = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    requests.push({
      method: request.method,
      path: request.url,
      headers: request.headers,
      body: text ? JSON.parse(text) : undefined,
    });
    const queue = replies.get(request.url) ?? [];
    const reply = queue.length > 1 ? queue.shift() : queue[0];
    if (!reply) {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { code: "not_found", message: "missing" } }));
      return;
    }
    if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
    response.writeHead(reply.status, {
      "content-type": "application/json",
      ...(reply.requestId ? { "x-request-id": reply.requestId } : {}),
      ...(reply.headers ?? {}),
    });
    response.end(JSON.stringify(reply.body));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/`;
  return {
    baseUrl,
    requests,
    add(path, ...items) {
      replies.set(path, [...items]);
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function withApi(fn) {
  const api = await fakeApi();
  const client = new MpakaClient({ apiKey: "test-secret", baseUrl: api.baseUrl, timeoutMs: 1000, retries: 1 });
  try {
    await fn(api, client);
  } finally {
    client.close();
    api.close();
  }
}

test("uses the canonical default base URL", async () => {
  const client = new MpakaClient({ apiKey: "secret" });
  assert.equal(client.baseUrl, "https://api.mpaka.dev");
  assert.ok(!inspect(client).includes("secret"));
  client.close();
});

test("submits each supported language with bearer and idempotency headers", async () => {
  await withApi(async (api, client) => {
    for (const language of ["python", "javascript", "typescript"]) {
      api.add("/v1/executions", { status: 202, body: execution("queued", { language }) });
      const options = language === "python"
        ? { language, idempotencyKey: "stable-key", timeoutMs: 1250, cpuProfile: "high_cpu" }
        : { language, idempotencyKey: "stable-key", timeoutMs: 1250, memoryMb: 256, vcpuCount: 2 };
      const result = await client.submit("console.log(1)", options);
      const request = api.requests.at(-1);
      assert.equal(request.path, "/v1/executions");
      assert.equal(request.headers.authorization, "Bearer test-secret");
      assert.equal(request.headers["idempotency-key"], "stable-key");
      assert.equal(request.body.language, language);
      assert.equal(request.body.timeout_ms, 1250);
      if (language === "python") assert.equal(request.body.cpu_profile, "high_cpu");
      else {
        assert.equal(request.body.memory_mb, 256);
        assert.equal(request.body.vcpu_count, 2);
      }
      assert.equal(result.language, language);
    }
  });
});

test("retries a transient submit response with the same idempotency key", async () => {
  await withApi(async (api, client) => {
    api.add(
      "/v1/executions",
      { status: 503, body: { error: { code: "queue_busy", message: "retry" } } },
      { status: 202, body: execution() },
    );
    await client.submit("pass", { idempotencyKey: "stable-key" });
    assert.deepEqual(api.requests.map((request) => request.headers["idempotency-key"]), ["stable-key", "stable-key"]);
  });
});

test("retries safe GET reads and returns the later response", async () => {
  await withApi(async (api, client) => {
    api.add(
      "/v1/executions/exec-1",
      { status: 503, body: { error: { code: "busy", message: "retry" } } },
      { status: 200, body: execution("running") },
    );
    assert.equal((await client.getExecution("exec-1")).status, "running");
    assert.equal(api.requests.length, 2);
  });
});

test("wait returns only after a terminal execution and preserves output", async () => {
  await withApi(async (api, client) => {
    api.add(
      "/v1/executions/exec-1",
      { status: 200, body: execution("running") },
      { status: 200, body: execution("completed", { stdout: "done", exit_code: 0 }) },
    );
    const result = await client.waitForExecution("exec-1", { timeoutMs: 1000, pollIntervalMs: 1 });
    assert.equal(result.status, "completed");
    assert.equal(result.stdout, "done");
    assert.equal(api.requests.length, 2);
  });
});

test("wait returns for failed, timed out, and cancelled executions", async () => {
  await withApi(async (api, client) => {
    for (const status of ["failed", "timed_out", "cancelled"]) {
      api.add(`/v1/executions/exec-1`, { status: 200, body: execution(status) });
      assert.equal(
        (await client.waitForExecution("exec-1", { timeoutMs: 1000, pollIntervalMs: 1 })).status,
        status,
      );
    }
  });
});

test("lists executions with API query parameter names", async () => {
  await withApi(async (api, client) => {
    api.add("/v1/executions?page=2&page_size=5&status=completed&language=python&q=hello&created_on=2026-01-01", {
      status: 200,
      body: { items: [], page: 2, page_size: 5, total: 0, has_next: false },
    });
    const page = await client.listExecutions({
      page: 2, pageSize: 5, status: "completed", language: "python", query: "hello", createdOn: "2026-01-01",
    });
    assert.equal(page.page, 2);
    assert.equal(page.has_next, false);
  });
});

test("wait deadline includes the in-flight response", async () => {
  await withApi(async (api, client) => {
    api.add("/v1/executions/exec-1", { status: 200, body: execution("running"), delayMs: 100 });
    const started = performance.now();
    await assert.rejects(
      client.waitForExecution("exec-1", { timeoutMs: 20, pollIntervalMs: 1 }),
      MpakaTimeoutError,
    );
    assert.ok(performance.now() - started < 80);
  });
});

test("cancel posts to the cancel route", async () => {
  await withApi(async (api, client) => {
    api.add("/v1/executions/exec-1/cancel", { status: 200, body: execution("cancelled") });
    assert.equal((await client.cancelExecution("exec-1")).status, "cancelled");
    assert.equal(api.requests[0].path, "/v1/executions/exec-1/cancel");
  });
});

test("errors preserve status, code, request ID, and redact the API key", async () => {
  await withApi(async (api, client) => {
    api.add("/v1/executions", {
      status: 401,
      body: { error: { code: "invalid_api_key", message: "credential test-secret rejected" } },
      requestId: "request-123",
    });
    await assert.rejects(client.submit("pass", { idempotencyKey: "key-1" }), (error) => {
      assert.ok(error instanceof AuthenticationError);
      assert.equal(error.statusCode, 401);
      assert.equal(error.code, "invalid_api_key");
      assert.equal(error.requestId, "request-123");
      assert.ok(!error.message.includes("test-secret"));
      return true;
    });
  });
});

test("validation and quota responses have distinct error types", async () => {
  await withApi(async (api, client) => {
    for (const [status, errorType] of [[400, ValidationError], [429, QuotaError]]) {
      api.add("/v1/executions", {
        status,
        body: { error: { code: "rejected", message: "not accepted" } },
      });
      await assert.rejects(client.submit("pass", { idempotencyKey: "key-1" }), errorType);
    }
  });
});

test("redacts the API key from every server error field", async () => {
  await withApi(async (api, client) => {
    api.add("/v1/executions", {
      status: 403,
      body: {
        error: { code: "test-secret", message: "server echoed test-secret" },
        request_id: "test-secret",
      },
    });
    await assert.rejects(client.submit("pass", { idempotencyKey: "key-1" }), (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, "[REDACTED]");
      assert.equal(error.requestId, "[REDACTED]");
      assert.ok(!error.message.includes("test-secret"));
      return true;
    });
  });
});

test("a Node environment is reused by JavaScript and TypeScript jobs", async () => {
  await withApi(async (api, client) => {
    const env = {
      id: "env-node", language: "node", status: "ready", requirements: [],
      package_json: { name: "demo", version: "1.0.0" },
      package_lock: { name: "demo", version: "1.0.0", lockfileVersion: 3, packages: {} },
      created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
    };
    api.add("/v1/environments", { status: 202, body: env });
    const created = await client.createEnvironment({
      language: "node", packageJson: env.package_json, packageLock: env.package_lock,
      idempotencyKey: "node-env-key",
    });
    assert.equal(created.id, "env-node");
    for (const language of ["javascript", "typescript"]) {
      api.add("/v1/executions", { status: 202, body: execution("queued", { language }) });
      await client.submit("console.log(1)", {
        language, environmentId: created.id, idempotencyKey: `job-${language}`,
      });
      assert.equal(api.requests.at(-1).body.environment_id, "env-node");
    }
  });
});

test("gets, lists, and waits for reusable environments and reads limits and quota", async () => {
  await withApi(async (api, client) => {
    const environment = {
      id: "env-python", language: "python", status: "ready", requirements: ["requests==2.32.3"],
      package_json: null, package_lock: null, artifact_sha256: "abc", artifact_size_bytes: 10,
      resolved_digest: "sha256:abc", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
    };
    api.add("/v1/environments/env-python", { status: 200, body: environment });
    api.add("/v1/environments?page=1&page_size=5", {
      status: 200, body: { items: [environment], page: 1, page_size: 5, total: 1, has_next: false },
    });
    api.add("/v1/environments/env-wait", { status: 200, body: { ...environment, id: "env-wait", status: "building" } }, {
      status: 200, body: { ...environment, id: "env-wait", status: "ready" },
    });
    api.add("/v1/limits", { status: 200, body: {
      language: "python", supported_languages: ["python", "javascript", "typescript"], enabled_languages: ["python"],
      max_code_bytes: 16384, min_timeout_ms: 100, max_timeout_ms: 10000, default_timeout_ms: 3000,
      min_memory_mb: 32, max_memory_mb: 512, default_memory_mb: 128,
      guest_memory_profiles: ["standard", "high_memory"], guest_cpu_profiles: ["standard", "high_cpu"],
      min_vcpu_count: 1, max_vcpu_count: 2, default_vcpu_count: 1,
    } });
    api.add("/v1/quota", { status: 200, body: { used_units: 2, limit_units: 100, active_count: 1, active_limit: 3 } });

    assert.deepEqual((await client.getEnvironment("env-python")).requirements, ["requests==2.32.3"]);
    assert.equal((await client.listEnvironments({ page: 1, pageSize: 5 })).items[0].id, "env-python");
    assert.equal((await client.waitForEnvironment("env-wait", { timeoutMs: 1000, pollIntervalMs: 1 })).status, "ready");
    assert.deepEqual((await client.getLimits()).enabled_languages, ["python"]);
    assert.equal((await client.getQuota()).active_limit, 3);
  });
});

test("environment wait returns failed as a terminal state", async () => {
  await withApi(async (api, client) => {
    api.add("/v1/environments/env-failed", {
      status: 200,
      body: {
        id: "env-failed", language: "python", status: "failed", requirements: [],
        created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
      },
    });
    assert.equal(
      (await client.waitForEnvironment("env-failed", { timeoutMs: 1000, pollIntervalMs: 1 })).status,
      "failed",
    );
  });
});

test("network failures are distinct from HTTP API errors", async () => {
  const client = new MpakaClient({ apiKey: "secret", baseUrl: "http://127.0.0.1:1", timeoutMs: 50, retries: 0 });
  try {
    await assert.rejects(client.getExecution("exec-1"), NetworkError);
  } finally {
    client.close();
  }
});

test("does not forward the API key through redirects", async () => {
  await withApi(async (api, client) => {
    api.add("/v1/executions/exec-1", {
      status: 302,
      body: { error: { code: "redirect_rejected", message: "redirects are not followed" } },
      headers: { location: `${api.baseUrl}redirect-target` },
    });
    await assert.rejects(client.getExecution("exec-1"), (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.statusCode, 302);
      assert.equal(error.code, "redirect_rejected");
      return true;
    });
    assert.equal(api.requests.length, 1);
    assert.equal(api.requests[0].path, "/v1/executions/exec-1");
  });
});
