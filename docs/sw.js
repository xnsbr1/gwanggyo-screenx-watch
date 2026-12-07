self.addEventListener("push", event => {
  const data = event.data?.json();
  if (!data?.day || !Array.isArray(data.times)) return;
  const custom = typeof data.rule === "string";
  event.waitUntil(self.registration.showNotification(custom ? data.movie + " · 새 관람일" : "광교 SCREENX · 둠스데이 추가 예매", {
    body: [custom && data.cinema, custom && data.format, data.day, data.times.join(", ")].filter(Boolean).join(" · "),
    tag: (custom ? data.rule : "screenx") + "-" + data.day,
    data: {page: custom ? "./#rule-" + data.rule + "-" + data.day : "gwanggyo.html"}
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const page = event.notification.data?.page || "";
  const target = page === "gwanggyo.html" || /^\.\/#rule-[a-zA-Z0-9-]{1,80}-\d{4}-\d{2}-\d{2}$/.test(page) ? page : "./#watches";
  event.waitUntil(clients.openWindow(new URL(target, self.registration.scope).href));
});
