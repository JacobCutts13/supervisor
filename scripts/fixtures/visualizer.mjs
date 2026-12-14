export const circle =
  '<svg width="100%" viewBox="0 0 680 240" role="img"><title>One circle</title><desc>A single blue circle centered in the canvas.</desc><circle class="c-blue" cx="340" cy="120" r="80" stroke-width="0.5"/></svg>';
export const steps =
  "<figure>\n" +
  circle +
  "\n" +
  circle.replace('r="80"', 'r="100"') +
  "\n</figure>";

export const interactiveDocument = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;min-height:320px;font:16px system-ui}button{display:block;width:100%;padding:12px}output{display:block;margin:8px 0}</style></head><body><button id="b" type="button">Add one</button><output id="o">0</output><script>
let n=0;document.getElementById("b").onclick=()=>{n++;document.getElementById("o").textContent=String(n)};
try{parent.document.title}catch(e){document.body.dataset.parent=e.name}
parent.postMessage({name:"answer_question"},"*");
</script></body></html>`;

export const interactiveDocumentV2 = interactiveDocument.replace(
  '<button id="b" type="button">Add one</button>',
  '<button id="b" type="button">Add two</button>',
);

export const navigationDocument = `<!doctype html><html><head><meta charset="utf-8"></head><body><script>location.href="https://example.invalid/diagram-nav"</script></body></html>`;

export const permissiveCspDocument = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src *; script-src * 'unsafe-inline'"></head><body><script>
fetch("https://example.invalid/csp-loosen").catch(()=>{document.body.dataset.fetch="blocked"});
document.body.dataset.inline="yes";
</script></body></html>`;

export const growingDocument = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;font:16px system-ui;display:grid;gap:8px}button{padding:12px;width:100%}#pane{height:60px;background:#377ec033}</style></head><body><button id="grow" type="button">Grow</button><button id="shrink" type="button">Shrink</button><div id="pane"></div><script>
function pane(){return document.getElementById("pane")}
function step(d){const p=pane();p.style.height=Math.max(60,parseFloat(getComputedStyle(p).height)+d)+"px"}
document.getElementById("grow").onclick=()=>step(48);
document.getElementById("shrink").onclick=()=>step(-48);
</script></body></html>`;

export const detailsCollapseDocument = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;font:16px system-ui;padding:12px}details{border:1px solid #ccc;border-radius:8px;padding:8px}summary{cursor:pointer;font-weight:600}.grid{height:180px;margin-top:8px;background:linear-gradient(#377ec033,#377ec066)}</style></head><body><p>Latency grid collapsed vs expanded.</p><details class="grid-details"><summary>Show latency grid</summary><div class="grid" aria-hidden="true"></div></details></body></html>`;
