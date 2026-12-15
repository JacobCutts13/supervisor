import { uploadFile } from "./upload-file.js";
export const uploadPage = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Upload a PDF · Supervisor</title>
<style>
body{margin:0;background:#fffcf3;color:#20392e;font:1.1rem/1.5 system-ui}main{max-width:34rem;margin:10vh auto;padding:1.5rem}
h1{font:2rem Georgia,serif}label,input{display:block}input{margin:1rem 0;max-width:100%}button{font:inherit;padding:.5rem 1rem;background:#274f40;color:white;border:0;border-radius:.35rem}
</style>
<main><h1>Upload a PDF to Supervisor</h1><form><label for="file">Choose a text-based PDF (up to 16 MiB and 800 pages).</label>
<input id="file" type="file" accept=".pdf,application/pdf" required><button>Upload PDF</button></form><p role="status" aria-live="polite"></p></main>
<script>
const uploadFile = ${uploadFile.toString()};
const form=document.querySelector('form'), input=document.querySelector('input'), button=document.querySelector('button'), status=document.querySelector('[role=status]');
form.onsubmit=async e=>{
  e.preventDefault();
  const file=input.files[0];
  if(!file) return;
  if(file.size>16*1024*1024){status.textContent='Choose a PDF under 16 MiB.';return}
  button.disabled=true;status.textContent='Uploading…';
  try{
    const response=await uploadFile(location.href, file);
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Upload failed. Try again.');
    form.hidden=true;status.textContent=data.title+' is ready. Return to Claude and say “Continue”.';
  }catch(error){status.textContent=error.message;button.disabled=false}
};
</script></html>`;
