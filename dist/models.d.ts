export type Language = "python" | "javascript" | "typescript";
export type EnvironmentLanguage = "python" | "node";
export type ExecutionStatus = "queued" | "assigned" | "leased" | "provisioning" | "running" | "completed" | "failed" | "timed_out" | "cancelled";
export type EnvironmentStatus = "queued" | "building" | "ready" | "failed";
export declare const TERMINAL_EXECUTION_STATUSES: ReadonlySet<ExecutionStatus>;
export declare const TERMINAL_ENVIRONMENT_STATUSES: ReadonlySet<EnvironmentStatus>;
export interface Execution {
    id: string;
    status: ExecutionStatus;
    language: Language;
    timeout_ms: number;
    memory_mb: number;
    vcpu_count: number;
    created_at: string;
    finished_at: string | null;
    stdout: string;
    stderr: string;
    exit_code: number | null;
    mode: string;
}
export interface ExecutionSummary {
    id: string;
    status: ExecutionStatus;
    language: Language;
    created_at: string;
    finished_at: string | null;
}
export interface ExecutionPage {
    items: ExecutionSummary[];
    page: number;
    page_size: number;
    total: number;
    has_next: boolean;
}
export interface Environment {
    id: string;
    language: EnvironmentLanguage;
    status: EnvironmentStatus;
    requirements: string[];
    package_json: Record<string, unknown> | null;
    package_lock: Record<string, unknown> | null;
    artifact_sha256: string | null;
    artifact_size_bytes: number | null;
    resolved_digest: string | null;
    created_at: string;
    updated_at: string;
}
export interface EnvironmentPage {
    items: Environment[];
    page: number;
    page_size: number;
    total: number;
    has_next: boolean;
}
export interface RequestBounds {
    language: string;
    supported_languages: Language[];
    enabled_languages: Language[];
    max_code_bytes: number;
    min_timeout_ms: number;
    max_timeout_ms: number;
    default_timeout_ms: number;
    min_memory_mb: number;
    max_memory_mb: number;
    default_memory_mb: number;
    guest_memory_profiles: Array<"standard" | "high_memory">;
    guest_cpu_profiles: Array<"standard" | "high_cpu">;
    min_vcpu_count: number;
    max_vcpu_count: number;
    default_vcpu_count: number;
}
export interface Quota {
    used_units: number;
    limit_units: number;
    active_count: number;
    active_limit: number;
}
export interface SubmitOptions {
    language?: Language;
    idempotencyKey: string;
    environmentId?: string;
    timeoutMs?: number;
    memoryProfile?: "standard" | "high_memory";
    cpuProfile?: "standard" | "high_cpu";
    memoryMb?: number;
    vcpuCount?: number;
}
export interface CreateEnvironmentOptions {
    idempotencyKey: string;
    language?: EnvironmentLanguage;
    requirements?: string[];
    packageJson?: Record<string, unknown>;
    packageLock?: Record<string, unknown>;
}
export interface WaitOptions {
    timeoutMs?: number;
    pollIntervalMs?: number;
}
