importScripts("/firebase-config.js");
importScripts("https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js");
if (self.FIREBASE_CONFIG && self.FIREBASE_CONFIG.apiKey && !self.FIREBASE_CONFIG.apiKey.includes("PASTE_")) {
  firebase.initializeApp(self.FIREBASE_CONFIG);
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage(payload => {
    const title = payload.notification?.title || "FarmDesk reminder";
    const options = { body: payload.notification?.body || "A farm task is due.", icon: "/icons/icon-192.svg", badge: "/icons/icon-192.svg", data: { url: "/" } };
    self.registration.showNotification(title, options);
  });
}
self.addEventListener("notificationclick", event => { event.notification.close(); event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => { for (const client of list) { if ("focus" in client) return client.focus(); } if (clients.openWindow) return clients.openWindow("/"); })); });
