/**
 * Minimal ambient types for Cloudflare-specific APIs used by worker/ code.
 *
 * The repo tsconfig only includes packages/ and excalidraw-app/ (not worker/);
 * wrangler bundles worker code with esbuild, which does not typecheck. These
 * declarations exist so editors (and humans) still get useful hints.
 */

declare interface DurableObjectId {
  name?: string;
  toString(): string;
}

declare interface DurableObjectStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

declare interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

/** Durable Object state with the SQLite storage API (new_sqlite_classes). */
declare interface DurableObjectState {
  storage: {
    sql: {
      exec(
        query: string,
        ...params: (string | number | null)[]
      ): Iterable<Record<string, string | number | null>> & {
        rowsWritten?: number;
      };
    };
  };
}

declare module "cloudflare:workers" {
  export class DurableObject {
    ctx: DurableObjectState;
    env: unknown;
    constructor(ctx: DurableObjectState, env?: unknown);
  }
}
