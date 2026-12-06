import {
  ApiError,
  AuthenticationError,
  MpakaClient,
  MpakaTimeoutError,
  type ExecutionStatus,
  type Language,
} from "@mpaka/sdk";

const language: Language = "typescript";
const status: ExecutionStatus = "completed";
const client = new MpakaClient({ apiKey: "consumer-test-key" });
const isApiError = new ApiError("example") instanceof ApiError;
const isAuthError = new AuthenticationError("example") instanceof ApiError;
const isTimeoutError = new MpakaTimeoutError("example").name === "MpakaTimeoutError";
void [language, status, client, isApiError, isAuthError, isTimeoutError];
