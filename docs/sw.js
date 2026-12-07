self.addEventListener("push", event => {
  const data = event.data?.json();
  if (!data?.day || !Array.isArray(data.times)) return;
  const custom = typeof data.rule === "string";
  event.waitUntil(self.registration.showNotification(custom ? data.movie + " · 새 관람일" : "광교 SCREENX · 둠스데이 추가 예매", {
    body: [custom && data.cinema, custom && data.format, data.day, data.times.join(", ")].filter(Boolean).join(" · "),
    tag: (custom ? data.rule : "screenx") + "-" + data.day,
    data: {page: custom ? "./#watches" : "gwanggyo.html"}
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.openWindow(new URL(event.notification.data?.page === "gwanggyo.html" ? "gwanggyo.html" : "./#watches", self.registration.scope).href));
});
