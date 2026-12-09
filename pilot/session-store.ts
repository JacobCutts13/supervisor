import { readSavedModule } from "./saved-module.js";
import { get, put } from "@vercel/blob";
import { initial, type Session } from "./state.js";
import type { Store } from "./server.js";
export function sessionStore(userId: string): Store {
 const path = "sessions/" + userId + ".json";
 return {
      async unchanged(etag) {
        const blob = await get(path, { access: "private", useCache: false, ifNoneMatch: etag,
          headers: { "accept-encoding": "identity" } });
        if (blob?.statusCode === 304) return true;
        await blob?.stream?.cancel();
        return false;
      },
      async load() {
        // Compressed JSON has a weak ETag, which Blob rejects for conditional writes.
        const blob = await get(path, {
          access: "private",
          useCache: false,
          headers: { "accept-encoding": "identity" },
        });
        if (!blob) return { session: initial() };
        if (blob.statusCode !== 200) throw Error("Could not load session");
        return {
          session: JSON.parse(
            await new Response(blob.stream).text(),
            (key, value: unknown) => key === "modules" && Array.isArray(value)
              ? value.map(readSavedModule)
              : value,
          ) as Session,
          etag: blob.blob.etag,
        };
      },
      async save(s, etag) {
        await put(path, JSON.stringify(s), {
          access: "private",
          addRandomSuffix: false,
          allowOverwrite: Boolean(etag),
          ...(etag ? { ifMatch: etag } : {}),
          contentType: "application/json",
        });
      },
    };
}
