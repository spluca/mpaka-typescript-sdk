import { type CreateEnvironmentOptions, type Environment, type EnvironmentPage, type Execution, type ExecutionPage, type ExecutionStatus, type Language, type Quota, type RequestBounds, type SubmitOptions, type WaitOptions } from "./models.js";
import { type TransportOptions } from "./transport.js";
export interface MpakaClientOptions extends TransportOptions {
}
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
export declare class MpakaClient {
    private readonly transport;
    constructor(options: MpakaClientOptions);
    get baseUrl(): string;
    close(): void;
    submit(code: string, options: SubmitOptions): Promise<Execution>;
    getExecution(id: string): Promise<Execution>;
    listExecutions(options?: ListExecutionsOptions): Promise<ExecutionPage>;
    cancelExecution(id: string): Promise<Execution>;
    waitForExecution(id: string, options?: WaitOptions): Promise<Execution>;
    createEnvironment(options: CreateEnvironmentOptions): Promise<Environment>;
    getEnvironment(id: string): Promise<Environment>;
    listEnvironments(options?: ListEnvironmentsOptions): Promise<EnvironmentPage>;
    waitForEnvironment(id: string, options?: WaitOptions): Promise<Environment>;
    getLimits(): Promise<RequestBounds>;
    getQuota(): Promise<Quota>;
    private validateWait;
}
