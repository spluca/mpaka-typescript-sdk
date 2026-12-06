export class MpakaError extends Error {
    statusCode;
    code;
    requestId;
    constructor(message, metadata = {}) {
        super(message);
        this.name = new.target.name;
        this.statusCode = metadata.statusCode;
        this.code = metadata.code;
        this.requestId = metadata.requestId;
    }
}
export class ApiError extends MpakaError {
}
export class AuthenticationError extends ApiError {
}
export class ValidationError extends ApiError {
}
export class QuotaError extends ApiError {
}
export class NetworkError extends MpakaError {
}
export class MpakaTimeoutError extends MpakaError {
}
export class InvalidResponseError extends MpakaError {
}
