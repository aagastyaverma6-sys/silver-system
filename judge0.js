const J0_BASE = "https://ce.judge0.com";
const J0_SUBMIT = J0_BASE + "/submissions/?base64_encoded=true&wait=false";
const J0_STATUS = (token) => J0_BASE + "/submissions/" + token + "?base64_encoded=true";

function encodeBase64Utf8(str) {
  return btoa(unescape(encodeURIComponent(str || "")));
}

function decodeBase64Utf8(b64) {
  if (!b64) return "";
  try {
    return decodeURIComponent(escape(atob(b64)));
  } catch {
    try { return atob(b64); } catch { return ""; }
  }
}

async function runOnJudge0(code, languageId, stdin = "") {
  const payload = {
    source_code: encodeBase64Utf8(code),
    language_id: languageId,
    stdin: encodeBase64Utf8(stdin)
  };

  const submitResp = await fetch(J0_SUBMIT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  if (!submitResp.ok) throw new Error("Judge0 failed: HTTP " + submitResp.status);
  const { token } = await submitResp.json();
  if (!token) throw new Error("Judge0 returned no submission token");

  const maxPolls = 30;
  for (let i = 0; i < maxPolls; i++) {
    const r = await fetch(J0_STATUS(token));
    if (!r.ok) throw new Error("Judge0 status failed: HTTP " + r.status);
    const data = await r.json();
    if (data.status && data.status.id >= 3) {
      return {
        status: data.status,
        stdout: decodeBase64Utf8(data.stdout),
        stderr: decodeBase64Utf8(data.stderr),
        compile_output: decodeBase64Utf8(data.compile_output),
        message: decodeBase64Utf8(data.message)
      };
    }
    await new Promise(res => setTimeout(res, 1000));
  }
  throw new Error("Judge0 execution timed out");
}
window.runOnJudge0 = runOnJudge0;
