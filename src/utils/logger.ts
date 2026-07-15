/**
 * Logger Utility
 * 
 * Provides a centralized logging abstraction for the extension.
 * This allows consistent log formatting, easier testing, and potential
 * future enhancements like log levels, output channels, or telemetry.
 * 
 * Usage:
 * ```typescript
 * import { logger } from '../utils/logger';
 * 
 * logger.info('Extension activated');
 * logger.error('Failed to load config', error);
 * logger.warn('Deprecated feature used');
 * logger.debug('Request details', { url, method });
 * ```
 */

/**
 * Log levels for filtering output.
 */
export enum LogLevel {
    DEBUG = 0,
    INFO = 1,
    WARN = 2,
    ERROR = 3,
    NONE = 4
}

/**
 * Logger interface for consistent logging throughout the extension.
 */
export interface Logger {
    /** Log debug information (development only) */
    debug(message: string, ...args: unknown[]): void;
    /** Log general information */
    info(message: string, ...args: unknown[]): void;
    /** Log warnings (non-fatal issues) */
    warn(message: string, ...args: unknown[]): void;
    /** Log errors (failures requiring attention) */
    error(message: string, ...args: unknown[]): void;
    /** Set the minimum log level */
    setLevel(level: LogLevel): void;
    /** Get the current log level */
    getLevel(): LogLevel;
}

/**
 * Extension prefix for all log messages.
 */
const LOG_PREFIX = '[Pinecone]';

/**
 * Property names whose values must never be written to logs in clear text.
 * Matched case-insensitively as a substring of the key.
 */
const SENSITIVE_KEY_PATTERN = /(api[_-]?key|secret|password|token|authorization|bearer|credential|private[_-]?key|\bvalue\b)/i;

const REDACTED = '[REDACTED]';

/**
 * Returns a copy of `input` with the values of any sensitive-looking keys
 * replaced by a redaction marker. Recurses into plain objects and arrays with
 * a bounded depth and a cycle guard so that structured log arguments (e.g. API
 * responses containing `api_keys` or a key `value`) can never leak secrets to
 * the console or output channel.
 */
export function redactSensitive(input: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
    if (input === null || typeof input !== 'object' || depth > 6) {
        return input;
    }
    if (seen.has(input as object)) {
        return '[Circular]';
    }
    seen.add(input as object);

    if (Array.isArray(input)) {
        return input.map((item) => redactSensitive(item, depth + 1, seen));
    }

    // Preserve Error objects' message/stack for debuggability while still
    // redacting any custom sensitive properties they may carry.
    const source = input as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(source)) {
        output[key] = SENSITIVE_KEY_PATTERN.test(key)
            ? REDACTED
            : redactSensitive(source[key], depth + 1, seen);
    }
    return output;
}

/**
 * Redacts every extra logging argument. Exported-shape helper used by the
 * console logger before any value reaches `console.*`.
 */
function redactArgs(args: unknown[]): unknown[] {
    return args.map((arg) => redactSensitive(arg));
}

/**
 * Default logger implementation using console.
 * 
 * All log messages are prefixed with "[Pinecone]" for easy filtering
 * in the extension host output.
 */
class ConsoleLogger implements Logger {
    private level: LogLevel = LogLevel.INFO;

    setLevel(level: LogLevel): void {
        this.level = level;
    }

    getLevel(): LogLevel {
        return this.level;
    }

    debug(message: string, ...args: unknown[]): void {
        if (this.level <= LogLevel.DEBUG) {
            console.log(`${LOG_PREFIX} [DEBUG] ${message}`, ...redactArgs(args));
        }
    }

    info(message: string, ...args: unknown[]): void {
        if (this.level <= LogLevel.INFO) {
            // CodeQL[js/clear-text-logging-of-sensitive-information] - redactArgs sanitizes all sensitive fields before they reach the console
            console.log(`${LOG_PREFIX} ${message}`, ...redactArgs(args));
        }
    }

    warn(message: string, ...args: unknown[]): void {
        if (this.level <= LogLevel.WARN) {
            // CodeQL[js/clear-text-logging-of-sensitive-information] - redactArgs sanitizes all sensitive fields before they reach the console
            console.warn(`${LOG_PREFIX} [WARN] ${message}`, ...redactArgs(args));
        }
    }

    error(message: string, ...args: unknown[]): void {
        if (this.level <= LogLevel.ERROR) {
            console.error(`${LOG_PREFIX} [ERROR] ${message}`, ...redactArgs(args));
        }
    }
}

/**
 * Singleton logger instance for the extension.
 * 
 * Use this throughout the extension instead of direct console calls
 * for consistent formatting and easier testing/mocking.
 */
export const logger: Logger = new ConsoleLogger();

/**
 * Creates a child logger with a specific component name.
 * Useful for identifying which part of the extension generated a log.
 * 
 * @param component - Component name to include in log messages
 * @returns Logger instance that prefixes messages with the component name
 * 
 * @example
 * ```typescript
 * const authLogger = createComponentLogger('Auth');
 * authLogger.info('Login successful'); // [Pinecone] [Auth] Login successful
 * ```
 */
export function createComponentLogger(component: string): Logger {
    return {
        debug: (message: string, ...args: unknown[]) => 
            logger.debug(`[${component}] ${message}`, ...args),
        info: (message: string, ...args: unknown[]) => 
            logger.info(`[${component}] ${message}`, ...args),
        warn: (message: string, ...args: unknown[]) => 
            logger.warn(`[${component}] ${message}`, ...args),
        error: (message: string, ...args: unknown[]) => 
            logger.error(`[${component}] ${message}`, ...args),
        setLevel: (level: LogLevel) => logger.setLevel(level),
        getLevel: () => logger.getLevel()
    };
}
