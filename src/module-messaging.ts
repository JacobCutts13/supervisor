import type { App } from "@modelcontextprotocol/ext-apps";

export function moduleMessaging(app: App) {
  const supported = () => app.getHostCapabilities()?.message?.text !== undefined;
  return {
    supported,
    async sendMessage(text: string) {
      if (!supported()) return false;
      try {
        const reply = await app.sendMessage({
          role: "user",
          content: [{ type: "text", text }],
        }, { timeout: 15_000 });
        return reply.isError !== true;
      } catch {
        return false;
      }
    },
  };
}
