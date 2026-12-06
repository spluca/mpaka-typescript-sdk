export interface TransportOptions {
    apiKey: string;
    baseUrl?: string;
    timeoutMs?: number;
    retries?: number;
}
export interface RequestOptions {
    method?: "GET" | "POST";
    body?: Record<string, unknown>;
    idempotencyKey?: string;
    query?: Record<string, string | number | undefined>;
    timeoutMs?: number;
    retries?: number;
}
export declare class Transport {
    #private;
    readonly baseUrl: string;
    private readonly timeoutMs;
    private readonly retries;
    private closed;
    constructor(options: TransportOptions);
    close(): void;
    request<T>(path: string, options?: RequestOptions): Promise<T>;
    private apiError;
}
export declare function validateIdempotencyKey(value: string): void;
export declare function validatePathId(value: string): string;
