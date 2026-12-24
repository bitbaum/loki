/**
 * The page a visitor sees before entering the access code, and the page that
 * says previews are switched off. The frame (and every colour) is
 * lib/previews/page-shell, shared with the before-and-after tour.
 */
import { esc, previewShell as shell } from "@/lib/previews/page-shell";

/**
 * Ask for the code. The script posts it and reloads the same address, which
 * keeps the `#loki-owner=…` fragment the link may carry — a plain form post
 * would drop it, and with it the person's right to have their notes built.
 *
 * The gate does not say whose site this is: a preview is client work, and
 * every address under /p/ answers before any code is checked, so a name here
 * would tell anyone guessing addresses who the studio is talking to.
 *
 * A link that carries `#code=…` (lib/previews/code-request: the owner's Share)
 * opens without typing: the script posts that code and takes it out of the
 * address. Without a code, "Ask for the code" sends an email address to the
 * same address; the owner gets one button that mails the code back. The page
 * still names nobody: "the person who runs this site".
 */
/** The ask: one quiet line under the code until it is opened. */
const GATE_STYLE = `
details{border-top:1px solid rgba(127,127,127,.25);padding-top:16px}
summary{cursor:pointer;min-height:44px;display:flex;align-items:center;font-size:15px;list-style:none;text-decoration:underline;text-underline-offset:3px}
details[open] summary{text-decoration:none;color:inherit}
summary::-webkit-details-marker{display:none}
details form{margin-top:8px}
#ask-email{font-family:inherit;font-size:16px;font-weight:400;letter-spacing:0}
`;

export function previewGatePage(opts: { postUrl: string; error?: string }): string {
  return shell(
    "A private site",
    `<div style="display:grid;gap:8px">
  <h1>This site is private for now</h1>
  <p>Enter the access code you were sent to open it.</p>
</div>
<form id="gate" method="post" action="${esc(opts.postUrl)}" autocomplete="off">
  <label for="code">Access code</label>
  <div class="row">
    <input id="code" name="code" required autocapitalize="none" spellcheck="false" aria-describedby="msg">
    <button id="go" type="submit">Open</button>
  </div>
  <p class="msg${opts.error ? " err" : ""}" id="msg" role="status">${esc(opts.error ?? "")}</p>
</form>
<details id="ask">
  <summary>No code? Ask for it</summary>
  <form id="askform" autocomplete="on">
    <p>The person who runs this site gets your request and can send you the code with one tap.</p>
    <label for="ask-email">Your email</label>
    <div class="row">
      <input id="ask-email" name="email" type="email" required autocomplete="email" inputmode="email">
      <button id="ask-go" type="submit">Ask</button>
    </div>
    <p class="msg" id="ask-msg" role="status"></p>
  </form>
</details>
<script>
(function(){
  var form=document.getElementById("gate"),input=document.getElementById("code"),btn=document.getElementById("go"),msg=document.getElementById("msg");
  var hash=new URLSearchParams(location.hash.slice(1)),given=hash.get("code");
  // The owner looking at their own site is not "they opened it" (lib/previews/standing).
  function isOwner(){
    if(hash.get("loki-owner"))return true;
    try{for(var i=0;i<localStorage.length;i++){if((localStorage.key(i)||"").indexOf("loki-owner:")===0)return true;}}catch(e){}
    return false;
  }
  function send(){
    btn.disabled=true;msg.className="msg";msg.textContent="Opening…";
    fetch(form.action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:input.value,owner:isOwner()}),credentials:"same-origin"})
      .then(function(r){return r.json().catch(function(){return {};}).then(function(b){return {ok:r.ok,b:b};});})
      .then(function(res){
        if(res.ok){location.reload();return;}
        btn.disabled=false;msg.className="msg err";
        msg.textContent=(res.b&&res.b.error)||"That did not work. Try again.";
        input.select();
      })
      .catch(function(){btn.disabled=false;msg.className="msg err";msg.textContent="Could not reach the server. Check your connection and try again.";});
  }
  form.addEventListener("submit",function(e){e.preventDefault();send();});
  if(given){
    hash.delete("code");
    var rest=hash.toString();
    history.replaceState(null,"",location.pathname+location.search+(rest?"#"+rest:""));
    input.value=given;send();
  }else{input.focus();}
  var ask=document.getElementById("askform"),askBtn=document.getElementById("ask-go"),askMsg=document.getElementById("ask-msg"),email=document.getElementById("ask-email");
  ask.addEventListener("submit",function(e){
    e.preventDefault();
    askBtn.disabled=true;askMsg.className="msg";askMsg.textContent="Sending…";
    fetch(form.action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ask:{email:email.value}}),credentials:"same-origin"})
      .then(function(r){return r.json().catch(function(){return {};}).then(function(b){return {ok:r.ok,b:b};});})
      .then(function(res){
        if(res.ok){askMsg.textContent="Asked. The code will come to "+email.value+" once they send it.";return;}
        askBtn.disabled=false;askMsg.className="msg err";
        askMsg.textContent=(res.b&&res.b.error)||"That did not work. Try again.";
      })
      .catch(function(){askBtn.disabled=false;askMsg.className="msg err";askMsg.textContent="Could not reach the server. Check your connection and try again.";});
  });
})();
</script>`,
    { style: GATE_STYLE },
  );
}

/** No access code is set yet (or previews are off here): say so, and to whom. */
export function previewsOffPage(): string {
  return shell(
    "Not open yet",
    `<h1>This site is not open yet</h1>
<p>It is being set up. If you were sent this link, reply to the person who sent it and they will open it for you.</p>`,
  );
}

/** No preview at this address. */
export function previewNotFoundPage(): string {
  return shell(
    "Nothing here",
    `<h1>There is no site here</h1>
<p>Check the link you were sent. If it came from us, reply and we will send the right one.</p>`,
  );
}
