self.addEventListener("push", event => {
  const data = event.data?.json();
  if (!data?.day) return;
  event.waitUntil(self.registration.showNotification("광교 SCREENX · 둠스데이 추가 예매", {
    body: data.day + " · " + data.times.join(", "),
    tag: "screenx-" + data.day
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.openWindow(self.registration.scope));
});
