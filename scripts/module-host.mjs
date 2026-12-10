import { build } from "esbuild";

// A host delivers the tool invocation/result to the sandbox and forwards app calls to the real endpoint.
export async function mountActivity(page, html, toolArgs, result, onCall, onMessage, hostContext, onOpenLink) {
  const mount = await prepareActivity(page, onCall, onMessage, hostContext, onOpenLink);
  return mount(html, toolArgs, result);
}

export async function prepareActivity(page, onCall, onMessage, hostContext, onOpenLink) {
  const host = await build({
    stdin: {
      contents: `import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";
        window.mount = async ({ html, args, result, messages, hostContext }) => {
          const frame = document.querySelector("iframe");
          const bridge = new AppBridge(null, { name: "Supervisor test host", version: "1" }, { serverTools: {}, openLinks: {}, ...(messages && { message: { text: {} } }) }, { hostContext });
          window.changeHostContext = patch => {
            hostContext = { ...hostContext, ...patch };
            bridge.setHostContext(hostContext);
          };
          window.changeTheme = theme => window.changeHostContext({ theme });
          window.deliverToolResult = result => bridge.sendToolResult(result);
          if (window.requestDisplayMode) bridge.onrequestdisplaymode = ({ mode }) => window.requestDisplayMode(mode);
          if (messages) bridge.onmessage = params => window.receiveMessage(params);
          bridge.oncalltool = params => window.forward(params);
          bridge.onopenlink = ({ url }) => { window.openedSource = url; return window.openSource ? window.openSource(url) : {}; };
          bridge.oninitialized = async () => {
            window.appCapabilities = bridge.getAppCapabilities();
            await bridge.sendToolInput({ arguments: args });
            await bridge.sendToolResult(result);
          };
          await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
          frame.srcdoc = html;
        };`,
      resolveDir: process.cwd(),
    },
    bundle: true, write: false,
  });
  await page.route("https://learner.test/", route => route.fulfill({
    contentType: "text/html",
    body: '<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{display:block;border:0}</style><iframe title="Supervisor" sandbox="allow-scripts" style="width:100%;height:780px"></iframe>',
  }));
  if (onOpenLink) await page.exposeFunction("openSource", onOpenLink);
  if (onMessage) await page.exposeFunction("receiveMessage", onMessage);
  await page.exposeFunction("forward", onCall);
  await page.goto("https://learner.test/");
  await page.addScriptTag({ content: host.outputFiles[0].text });
  return async (html, args, result) => {
    await page.evaluate(payload => window.mount(payload), { html, args, result, messages: Boolean(onMessage), hostContext });
    return page.frameLocator("iframe");
  };
}
