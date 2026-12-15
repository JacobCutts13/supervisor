import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";
import { mountUpload } from "./upload-widget";
import { mountModules } from "./module-widget";
const root = document.querySelector("main")!;
const app = new App({ name: "Supervisor", version: "0.1.0" },
  root.dataset.upload ? {} : { availableDisplayModes: ["inline", "fullscreen"] });
function applyHostContext() {
  const context = app.getHostContext();
  if (context?.theme) applyDocumentTheme(context.theme);
  if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
  if (context?.styles?.css?.fonts) applyHostFonts(context.styles.css.fonts);
}
app.onhostcontextchanged = applyHostContext;
const connected = () => app.connect().then(applyHostContext);
root.dataset.modules = "true";
if (root.dataset.upload) mountUpload(app, root, connected);
else mountModules(app, root, connected);
