# mPaka TypeScript SDK

Official asynchronous Node.js client for the mPaka API. The package is `@mpaka/sdk` and exports TypeScript declarations with its ESM build.

## Install

```bash
npm install @mpaka/sdk
```

For a local source checkout, install the development compiler, build, and test, then create and install the tarball:

```bash
npm ci
npm test
npm pack
npm install ./mpaka-sdk-0.1.0.tgz
```

The package requires Node.js 20 or newer. The artifact in this release was built and verified with Node.js 26.13.1 and npm 11.20.0. Node's built-in `fetch` is used at runtime; TypeScript is only a development dependency used to emit the JavaScript and declarations.

TypeScript applications that read `process.env` should include the Node.js type definitions (`npm install --save-dev @types/node`).

## Configure and submit a job

Create an mPaka API key and load it from the environment. Keep it out of source code and logs.

```bash
export MPAKA_API_KEY="your-key"
```

```typescript
import { MpakaClient } from "@mpaka/sdk";

const client = new MpakaClient({
  apiKey: process.env.MPAKA_API_KEY!,
  baseUrl: process.env.MPAKA_API_BASE_URL ?? "https://api.mpaka.dev",
});

try {
  const accepted = await client.submit("console.log(1 + 1)", {
    language: "javascript",
    idempotencyKey: "job-2026-01-15-001",
  });
  console.log(`Accepted ${accepted.id}: ${accepted.status}`);

  const result = await client.waitForExecution(accepted.id, {
    timeoutMs: 30_000,
    pollIntervalMs: 500,
  });
  console.log(result.stdout);
  if (result.status !== "completed") console.error(result.stderr);
} finally {
  client.close();
}
```

The default base URL is `https://api.mpaka.dev`. Pass another `baseUrl` for staging or a local test server. Non-loopback URLs must use HTTPS. Every submission needs a stable idempotency key (1–128 visible ASCII characters); the client reuses it on a transient retry.

Use the individual `submit`, `getExecution`, `listExecutions`, and `cancelExecution` methods when you want to control polling. `waitForExecution` applies a total deadline and returns only on `completed`, `failed`, `timed_out`, or `cancelled`.

## JavaScript and TypeScript jobs

The instance may enable JavaScript and TypeScript independently of the SDK. Check `await client.getLimits()` and its `enabled_languages` field. TypeScript accepts a single `.mts` file using erasable types only; syntax requiring transformation, such as enums, is rejected by Node.

```typescript
const js = await client.submit("console.log(42)", {
  language: "javascript",
  idempotencyKey: "node-js-001",
});
const ts = await client.submit("const answer: number = 42; console.log(answer)", {
  language: "typescript",
  idempotencyKey: "node-ts-001",
});
```

## Reusable dependency environments

### Python dependencies

```typescript
const environment = await client.createEnvironment({
  language: "python",
  requirements: ["requests==2.32.3"],
  idempotencyKey: "python-env-001",
});
const ready = await client.waitForEnvironment(environment.id, {
  timeoutMs: 300_000,
  pollIntervalMs: 2_000,
});
const job = await client.submit("import requests; print(requests.__version__)", {
  language: "python",
  environmentId: ready.id,
  idempotencyKey: "python-env-job-001",
});
```

### Node dependencies shared by JavaScript and TypeScript

Generate a complete npm lockfile v3 locally so the API receives pinned versions and integrity hashes:

```bash
mkdir mpaka-node-env && cd mpaka-node-env
npm init -y
npm install lodash@4.17.21 --package-lock-only
```

```typescript
import { readFile } from "node:fs/promises";
import { MpakaClient } from "@mpaka/sdk";

const packageJson = JSON.parse(await readFile("package.json", "utf8"));
const packageLock = JSON.parse(await readFile("package-lock.json", "utf8"));
const nodeEnvironment = await client.createEnvironment({
  language: "node",
  packageJson,
  packageLock,
  idempotencyKey: "node-env-001",
});
const readyNode = await client.waitForEnvironment(nodeEnvironment.id, {
  timeoutMs: 300_000,
  pollIntervalMs: 2_000,
});

const jsJob = await client.submit(
  "const _ = require('lodash'); console.log(_.camelCase('mPaka SDK'))",
  { language: "javascript", environmentId: readyNode.id, idempotencyKey: "node-js-env-001" },
);
const tsJob = await client.submit(
  "import _ from 'lodash'; console.log(_.camelCase('mPaka SDK'))",
  { language: "typescript", environmentId: readyNode.id, idempotencyKey: "node-ts-env-001" },
);
```

The same ready Node environment can be selected by JavaScript and TypeScript jobs. Node execution is instance-gated, and environment creation can return `node_builder_unavailable` until the approved npm proxy is configured. Python environments use pinned requirements. Package build constraints are enforced by the API.

## Errors

```typescript
import {
  ApiError,
  AuthenticationError,
  MpakaTimeoutError,
  NetworkError,
  QuotaError,
  ValidationError,
} from "@mpaka/sdk";

try {
  await client.submit("console.log('hello')", { idempotencyKey: "example-001" });
} catch (error) {
  if (error instanceof AuthenticationError) {
    // Check that MPAKA_API_KEY is valid.
  } else if (error instanceof ValidationError || error instanceof QuotaError) {
    console.error(error.code, error.statusCode, error.requestId);
  } else if (error instanceof MpakaTimeoutError) {
    console.error("The HTTP request or total wait deadline expired");
  } else if (error instanceof NetworkError) {
    console.error("The API could not be reached");
  } else if (error instanceof ApiError) {
    console.error(error.code, error.statusCode, error.requestId);
  }
}
```

API exceptions retain `statusCode`, server `code`, and `requestId` from the `x-request-id` response header when present. The SDK does not log the key and redacts it if a server error message echoes it.

`Execution.mode` is part of each result. A value of `mock_no_code_execution` means the submitted source was not run; the SDK does not claim that a mock is a production sandbox.

## Feature coverage

| Feature | Supported |
| --- | --- |
| Python, JavaScript, and TypeScript submission | Yes; Node languages depend on instance capability |
| Get execution status and result | Yes |
| List execution history | Yes |
| Cancel execution | Yes |
| Wait with total timeout and poll interval | Yes |
| Create, get, list, and wait for reusable environments | Yes |
| Reuse Node environment for JavaScript and TypeScript | Yes |
| Read runtime limits and tenant quota | Yes |
| Safe bounded retries | GET reads; POST only with a stable idempotency key |
| Typed auth, validation, quota, API, network, and timeout errors | Yes |

## Contract source

The SDK contract is based on RustBox revision `130004a7d5e073ea966bb1e8fc99f26da802c6a9` and cross-checked against the mPaka CLI revision `a907c5411d6409df1e898be806d68d14bc4aa314` and MCP revision `8c361d582016bc301468c6cd5cd8630adcf210a7`. The OpenAPI schema recognizes Python, JavaScript, and TypeScript, while `/v1/limits` reports which languages are enabled on a particular instance. Node environment creation can return HTTP 503 when its approved builder or npm proxy is unavailable. See `CONTRACT.md` for the schema hash and route details.
