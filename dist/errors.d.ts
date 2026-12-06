export declare class MpakaError extends Error {
    readonly statusCode?: number;
    readonly code?: string;
    readonly requestId?: string;
    constructor(message: string, metadata?: {
        statusCode?: number;
        code?: string;
        requestId?: string;
    });
}
export declare class ApiError extends MpakaError {
}
export declare class AuthenticationError extends ApiError {
}
export declare class ValidationError extends ApiError {
}
export declare class QuotaError extends ApiError {
}
export declare class NetworkError extends MpakaError {
}
export declare class MpakaTimeoutError extends MpakaError {
}
export declare class InvalidResponseError extends MpakaError {
}
