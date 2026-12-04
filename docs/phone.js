const setupPush = document.querySelector("#push-setup");
const copyPush = document.querySelector("#push-copy");
const pushMessage = document.querySelector("#push-message");
let connection;
function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
setupPush.addEventListener("click", async () => {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    pushMessage.textContent = "아이폰에서는 홈 화면에 추가한 사이트에서 다시 열어 주세요.";
    return;
  }
  setupPush.disabled = true;
  try {
    if (await Notification.requestPermission() !== "granted") throw Error("기기 설정에서 알림을 허용해 주세요.");
    await navigator.serviceWorker.register("./sw.js");
    const reg = await navigator.serviceWorker.ready;
    let subscription = await reg.pushManager.getSubscription();
    let saved = JSON.parse(localStorage.getItem("screenx-private-push") || "null");
    if (subscription && !saved) throw Error("이 사이트의 알림 구독을 기기 설정에서 초기화한 뒤 다시 시도해 주세요.");
    if (!saved) {
      const keys = await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"}, true, ["sign","verify"]);
      const raw = await crypto.subtle.exportKey("raw", keys.publicKey);
      const jwk = await crypto.subtle.exportKey("jwk", keys.privateKey);
      saved = {publicKey:base64url(raw),privateKey:jwk.d,since:new Date().toISOString()};
      localStorage.setItem("screenx-private-push",JSON.stringify(saved));
    }
    subscription ??= await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(saved.publicKey.replaceAll("-","+").replaceAll("_","/")), c=>c.charCodeAt(0))});
    connection = JSON.stringify({...saved,subscription:subscription.toJSON()});
    copyPush.hidden = false;
    pushMessage.textContent = "기기 구독 준비 완료. 비공개 연결값을 복사한 뒤 아래 GitHub 링크에 저장해 주세요.";
  } catch (error) {
    pushMessage.textContent = "연결하지 못했어요. " + error.message;
  } finally {
    setupPush.disabled = false;
  }
});
copyPush.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(connection);
    pushMessage.textContent = "복사했어요. GitHub Secret 이름은 SCREENX_PHONE_PUSH예요.";
  } catch {
    pushMessage.textContent = "복사가 차단됐어요. 이 사이트의 클립보드 사용을 허용해 주세요.";
  }
});
